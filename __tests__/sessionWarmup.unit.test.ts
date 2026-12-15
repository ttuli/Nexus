import {
    extractSessionTargetId,
    isWarmupMessagesCacheable,
    selectWarmupSessionKeys,
    type WarmupCandidateSession,
} from '@shared/utils/sessionWarmup';
import type { IChatMessage } from '@shared/types/chatMessage';
import { MessageStatus, MessageType } from '@shared/types/proto';

function makeSession(overrides: Partial<WarmupCandidateSession> & { session_key: string }): WarmupCandidateSession {
    return {
        type: overrides.session_key.includes('_') ? 0 : 1,
        is_in_list: 1,
        is_top: 1,
        is_disturb: 1,
        unread_count: 0,
        has_at_me: 0,
        last_message_time: 1000,
        update_time: 1000,
        max_seq: '10',
        ...overrides,
    };
}

function makeMsg(seq: string, overrides: Partial<IChatMessage> = {}): IChatMessage {
    return {
        msgId: seq === '0' ? '' : `m_${seq}`,
        clientId: `c_${seq}`,
        sessionId: 's1',
        sessionKey: '1_2',
        fromUserId: 2,
        sendTime: 1000,
        seq,
        status: MessageStatus.MESSAGE_STATUS_DELIVERED,
        isRead: true,
        type: MessageType.CHAT_TEXT,
        content: 'hi',
        ...overrides,
    } as IChatMessage;
}

describe('selectWarmupSessionKeys', () => {
    it('按 上次活跃 > @我/未读(非免打扰) > 置顶(限额) > 普通近期 > 免打扰 顺序选品', () => {
        const sessions: WarmupCandidateSession[] = [
            makeSession({ session_key: 'last', last_message_time: 100 }),
            makeSession({ session_key: 'at_disturb', is_disturb: 2, unread_count: 3, has_at_me: 1, last_message_time: 200 }),
            makeSession({ session_key: 'unread_1', unread_count: 2, last_message_time: 500 }),
            makeSession({ session_key: 'unread_2', unread_count: 1, last_message_time: 400 }),
            makeSession({ session_key: 'unread_disturb', is_disturb: 2, unread_count: 99, last_message_time: 900 }),
            makeSession({ session_key: 'pinned_1', is_top: 2, last_message_time: 300 }),
            makeSession({ session_key: 'pinned_2', is_top: 2, last_message_time: 250 }),
            makeSession({ session_key: 'pinned_3', is_top: 2, last_message_time: 240 }),
            makeSession({ session_key: 'recent_normal', last_message_time: 800 }),
        ];

        const picked = selectWarmupSessionKeys(sessions, {
            limit: 6,
            lastActiveSessionKey: 'last',
            maxUnreadSlots: 2,
            maxPinnedSlots: 2,
        });

        expect(picked).toEqual([
            'last',         // 梯队 1：上次活跃
            'at_disturb',   // 梯队 2：@我 优先（即便免打扰）
            'unread_1',     // 梯队 2：最新未读（凑满 maxUnreadSlots=2）
            'pinned_1',     // 梯队 3：置顶（最多 2 席）
            'pinned_2',     // 梯队 3：置顶
            'pinned_3',     // 梯队 4：兜底按非免打扰展示序（置顶在前）
        ]);
    });

    it('置顶上限可避免置顶过多时挤占普通近期会话（在有未读和普通近期会话的预算下）', () => {
        const sessions: WarmupCandidateSession[] = [
            makeSession({ session_key: 'p1', is_top: 2, last_message_time: 100 }),
            makeSession({ session_key: 'p2', is_top: 2, last_message_time: 90 }),
            makeSession({ session_key: 'p3', is_top: 2, last_message_time: 80 }),
            makeSession({ session_key: 'u1', unread_count: 1, last_message_time: 50 }),
            makeSession({ session_key: 'disturb_hot', is_disturb: 2, last_message_time: 999 }),
            makeSession({ session_key: 'normal_recent', last_message_time: 500 }),
        ];

        const picked = selectWarmupSessionKeys(sessions, {
            limit: 4,
            maxUnreadSlots: 2,
            maxPinnedSlots: 2,
        });

        // u1 进未读梯队，p1/p2 进置顶梯队；兜底时非免打扰置顶 p3 优先于普通和免打扰，免打扰热群被降权排除
        expect(picked).toEqual(['u1', 'p1', 'p2', 'p3']);
        expect(picked).not.toContain('disturb_hot');
    });

    it('兜底补齐时非免打扰会话优先于免打扰会话', () => {
        const sessions: WarmupCandidateSession[] = [
            makeSession({ session_key: 'disturb_newest', is_disturb: 2, last_message_time: 9000 }),
            makeSession({ session_key: 'normal_older', is_disturb: 1, last_message_time: 1000 }),
        ];

        expect(selectWarmupSessionKeys(sessions, { limit: 2 })).toEqual([
            'normal_older',
            'disturb_newest',
        ]);
    });

    it('过滤掉不在列表(is_in_list !== 1)与被排除(excludeSessionKeys)的会话', () => {
        const sessions: WarmupCandidateSession[] = [
            makeSession({ session_key: 'hidden', is_in_list: 0, unread_count: 5 }),
            makeSession({ session_key: 'current', unread_count: 5, last_message_time: 500 }),
            makeSession({ session_key: 'valid', last_message_time: 200 }),
        ];

        const picked = selectWarmupSessionKeys(sessions, {
            limit: 5,
            lastActiveSessionKey: 'current',
            excludeSessionKeys: new Set(['current']),
        });

        expect(picked).toEqual(['valid']);
    });
});

describe('isWarmupMessagesCacheable', () => {
    it('空消息列表不允许入缓存', () => {
        expect(isWarmupMessagesCacheable([], '10')).toBe(false);
        expect(isWarmupMessagesCacheable([], '0')).toBe(false);
    });

    it('本地已对齐 sessionMaxSeq 时允许入缓存（包含末尾存在本地未确认失败消息的场景）', () => {
        const msgs = [
            makeMsg('100'),
            makeMsg('120'),
            makeMsg('0', { status: MessageStatus.MESSAGE_STATUS_FAILED }),
        ];
        expect(isWarmupMessagesCacheable(msgs, '120')).toBe(true);
        expect(isWarmupMessagesCacheable(msgs, '119')).toBe(true);
    });

    it('存在 topGap（本地最新已确认 seq < sessionMaxSeq）或仅有未确认消息时拒绝入缓存', () => {
        expect(isWarmupMessagesCacheable([makeMsg('100'), makeMsg('119')], '120')).toBe(false);
        expect(isWarmupMessagesCacheable([makeMsg('0', { status: MessageStatus.MESSAGE_STATUS_FAILED })], '10')).toBe(false);
    });

    it('会话尚无服务端 max_seq 时非空本地消息允许入缓存', () => {
        expect(isWarmupMessagesCacheable([makeMsg('0')], '0')).toBe(true);
        expect(isWarmupMessagesCacheable([makeMsg('0')], undefined)).toBe(true);
    });
});

describe('extractSessionTargetId', () => {
    it('正确解析私聊对端 uid 与群聊 groupId', () => {
        expect(extractSessionTargetId('100_200', 100)).toBe(200);
        expect(extractSessionTargetId('100_200', 200)).toBe(100);
        expect(extractSessionTargetId('8888', 100)).toBe(8888);
        expect(extractSessionTargetId('', 100)).toBeNull();
        expect(extractSessionTargetId('bad_key_extra', 100)).toBeNull();
    });
});
