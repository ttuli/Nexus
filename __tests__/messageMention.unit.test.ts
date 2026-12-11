import { ImTypes } from '@shared/types';
import type { ILocalTextMessage } from '@shared/types/chatMessage';
import {
    AT_ALL_LABEL,
    AT_ALL_USER_ID,
    buildMentionPayloadFromParts,
    filterMentionCandidates,
    isMessageMentioningUser,
    normalizeAtList,
    splitTextWithMentions,
    type MentionCandidate,
} from '@/src/utils/messageMention';

function makeTextMsg(overrides: Partial<ILocalTextMessage> = {}): ILocalTextMessage {
    return {
        msgId: 'msg_1',
        sessionId: 'sess_1',
        sessionKey: 'group_100',
        fromUserId: 200,
        sendTime: Date.now(),
        seq: '100',
        status: ImTypes.MessageStatus.MESSAGE_STATUS_DELIVERED,
        isRead: false,
        type: ImTypes.MessageType.GROUP_TEXT,
        content: '@小明 吃午饭吗',
        atList: [{ user_id: 100, user_name: '小明', offset: 0, length: 3 }],
        ...overrides,
    };
}

describe('src/utils/messageMention', () => {
    test('normalizeAtList 兼容 WS snake_case、MongoDB 小写 BSON 与 camelCase', () => {
        const list = normalizeAtList([
            { user_id: 101, user_name: '张三', offset: 0, length: 3 },
            { userid: 102, username: '李四', offset: 4, length: 3 },
            { userId: 0, userName: '所有人', offset: 8, length: 4 },
            { userid: 0, username: '' }, // 无效空条目应丢弃
            null,
        ]);

        expect(list).toEqual([
            { user_id: 101, user_name: '张三', offset: 0, length: 3 },
            { user_id: 102, user_name: '李四', offset: 4, length: 3 },
            { user_id: AT_ALL_USER_ID, user_name: AT_ALL_LABEL, offset: 8, length: 4 },
        ]);
    });

    test('isMessageMentioningUser 正确识别 @自己 与 @所有人，并排除私聊/自己发送/已撤回', () => {
        const meId = 100;

        // 群聊 @自己
        expect(isMessageMentioningUser(makeTextMsg(), meId)).toBe(true);

        // 群聊 @所有人
        expect(
            isMessageMentioningUser(
                makeTextMsg({
                    content: '@所有人 开会啦',
                    atList: [{ user_id: AT_ALL_USER_ID, user_name: AT_ALL_LABEL, offset: 0, length: 4 }],
                }),
                meId,
            ),
        ).toBe(true);

        // 群聊 @别人
        expect(
            isMessageMentioningUser(
                makeTextMsg({
                    atList: [{ user_id: 999, user_name: '路人', offset: 0, length: 3 }],
                }),
                meId,
            ),
        ).toBe(false);

        // 自己发的消息（即便 @所有人 或 @自己）不触发提醒
        expect(
            isMessageMentioningUser(
                makeTextMsg({
                    fromUserId: meId,
                    atList: [{ user_id: AT_ALL_USER_ID, user_name: AT_ALL_LABEL, offset: 0, length: 4 }],
                }),
                meId,
            ),
        ).toBe(false);

        // 已撤回消息不触发提醒
        expect(
            isMessageMentioningUser(
                makeTextMsg({ status: ImTypes.MessageStatus.MESSAGE_STATUS_RECALLED }),
                meId,
            ),
        ).toBe(false);

        // 私聊不使用 @ 功能
        expect(
            isMessageMentioningUser(
                makeTextMsg({ type: ImTypes.MessageType.CHAT_TEXT }),
                meId,
            ),
        ).toBe(false);
    });

    test('buildMentionPayloadFromParts 正确拼接分隔空格并校正首尾 trim 后的 offset', () => {
        const payload = buildMentionPayloadFromParts([
            { type: 'text', text: '   你好 ' },
            { type: 'mention', userId: 101, userName: '张三' },
            { type: 'text', text: '看一下' },
            { type: 'mention', userId: AT_ALL_USER_ID, userName: AT_ALL_LABEL },
            { type: 'text', text: '  ' },
        ]);

        expect(payload.content).toBe('你好 @张三 看一下@所有人');
        expect(payload.atList).toEqual([
            { user_id: 101, user_name: '张三', offset: 3, length: 3 },
            { user_id: AT_ALL_USER_ID, user_name: AT_ALL_LABEL, offset: 10, length: 4 },
        ]);
        expect(
            payload.content.slice(payload.atList[0].offset, payload.atList[0].offset + payload.atList[0].length),
        ).toBe('@张三');
        expect(
            payload.content.slice(payload.atList[1].offset, payload.atList[1].offset + payload.atList[1].length),
        ).toBe('@所有人');
    });

    test('buildMentionPayloadFromParts 连续两个 @ 自动以单空格隔开，已有空格不重复添加', () => {
        const payload = buildMentionPayloadFromParts([
            { type: 'mention', userId: 1, userName: 'Alice' },
            { type: 'mention', userId: 2, userName: 'Bob' },
            { type: 'text', text: ' 你好' },
        ]);

        expect(payload.content).toBe('@Alice @Bob 你好');
        expect(payload.atList).toEqual([
            { user_id: 1, user_name: 'Alice', offset: 0, length: 6 },
            { user_id: 2, user_name: 'Bob', offset: 7, length: 4 },
        ]);
    });

    test('splitTextWithMentions 精确切分文本与高亮标记，支持缺失 offset 时按名称兜底', () => {
        const segments = splitTextWithMentions(
            '请 @所有人 和 @张三 确认一下',
            [
                { user_id: AT_ALL_USER_ID, user_name: AT_ALL_LABEL, offset: 2, length: 4 },
                { user_id: 202, user_name: '张三', offset: 9, length: 3 },
            ],
            100,
        );

        expect(segments).toEqual([
            { text: '请 ' },
            {
                text: '@所有人',
                mention: { user_id: 0, user_name: '所有人', offset: 2, length: 4 },
                isMentioningMe: true,
            },
            { text: ' 和 ' },
            {
                text: '@张三',
                mention: { user_id: 202, user_name: '张三', offset: 9, length: 3 },
                isMentioningMe: false,
            },
            { text: ' 确认一下' },
        ]);

        // 兜底匹配（offset/length 缺失时）
        const fallbackSegments = splitTextWithMentions(
            'hi @张三',
            [{ user_id: 202, user_name: '张三', offset: 0, length: 0 }],
            202,
        );
        expect(fallbackSegments).toEqual([
            { text: 'hi ' },
            {
                text: '@张三',
                mention: { user_id: 202, user_name: '张三', offset: 3, length: 3 },
                isMentioningMe: true,
            },
        ]);
    });

    test('filterMentionCandidates 支持按群昵称、备注/用户名、ID 与 @所有人 关键词筛选', () => {
        const candidates: MentionCandidate[] = [
            { userId: AT_ALL_USER_ID, name: AT_ALL_LABEL, isAll: true, searchTokens: ['all', '所有人', '全体'] },
            { userId: 1001, name: '产品小明', searchTokens: ['产品小明', 'xiaoming', '1001'] },
            { userId: 1002, name: '后端老王', searchTokens: ['后端老王', 'wang', '1002'] },
        ];

        expect(filterMentionCandidates(candidates, '')).toHaveLength(3);
        expect(filterMentionCandidates(candidates, 'all').map(c => c.name)).toEqual(['所有人']);
        expect(filterMentionCandidates(candidates, '全体').map(c => c.name)).toEqual(['所有人']);
        expect(filterMentionCandidates(candidates, 'xiao').map(c => c.userId)).toEqual([1001]);
        expect(filterMentionCandidates(candidates, '1002').map(c => c.userId)).toEqual([1002]);
        expect(filterMentionCandidates(candidates, '不存在')).toEqual([]);
    });

    test('Protobuf TextMessage at_list（含 user_id=0 的 @所有人）编解码 round-trip', () => {
        const encoded = ImTypes.TextMessage.encode({
            base: undefined,
            content: '@所有人 @张三 晚上聚餐',
            at_list: [
                { user_id: AT_ALL_USER_ID, user_name: AT_ALL_LABEL, offset: 0, length: 4 },
                { user_id: 1001, user_name: '张三', offset: 5, length: 3 },
            ],
        }).finish();

        const decoded = ImTypes.TextMessage.decode(encoded);
        expect(decoded.at_list).toEqual([
            { user_id: 0, user_name: '所有人', offset: 0, length: 4 },
            { user_id: 1001, user_name: '张三', offset: 5, length: 3 },
        ]);
    });
});
