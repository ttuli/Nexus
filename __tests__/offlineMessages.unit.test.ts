import { createPinia, setActivePinia } from 'pinia';
import { DatabaseSync, type SQLInputValue } from 'node:sqlite';
import { readFileSync } from 'node:fs';
import { IpcChannels, ImTypes, type IChatMessage } from '@shared/types';
import { messageStore as localMessages } from '@/electron/db/messageStore';
import { chatService } from '@/src/services/chatService';
import { useMessageStore } from '@/src/store/message';
import { useSessionStore } from '@/src/store/session';
import { useUserStore } from '@/src/store/user';
import { canAdvanceOfflineTimestamp, syncOfflineActiveSessions } from '@/src/composables/offlineSync';

jest.mock('@shared/config/env', () => ({ getEnv: () => '' }));
jest.mock('@/src/store/init', () => ({ getOfflineTimestamp: () => 0 }));
jest.mock('@/src/composables/sessionActions', () => ({ reportSessionRead: jest.fn() }));
jest.mock('@/src/composables/sessionWarmup', () => ({ warmupSessionsAfterOfflineSync: jest.fn() }));
jest.mock('@/src/services/cacheService', () => ({}));
jest.mock('@/src/services/groupService', () => ({}));
jest.mock('@/src/services/windowService', () => ({ windowService: { playNotificationSound: jest.fn() } }));
jest.mock('@/src/services/sessionService', () => ({ sessionService: { saveMany: jest.fn().mockResolvedValue(true) } }));
jest.mock('@/src/apis/message', () => ({
    getHistory: (params: unknown) => mockHistory(params),
    getUserActiveSessions: () => ({ code: 200, data: { sessions: [active] } }),
    getUserSessions: () => ({ code: 200, data: { sessions: [] } }),
}));
jest.mock('@/electron/db/dbWorkerBridge', () => ({
    dbBridge: {
        query: (_: string, sql: string, params: SQLInputValue[]) => {
            const stmt = db.prepare(sql);
            stmt.setReadBigInts(true);
            return stmt.all(...params);
        },
        transaction: (_: string, ops: { sql: string; params: SQLInputValue[] }[]) => {
            for (const { sql, params } of ops) db.prepare(sql).run(...params);
        },
    },
}));
jest.mock('@/src/services/ipcService', () => ({
    ipcService: {
        invoke: async (channel: string, arg: string | IChatMessage[], before?: string, limit?: number) => {
            if (channel === IpcChannels.MSG_SAVE_MANY) {
                if (failWrite) return { success: false, error: 'test write failure' };
                await localMessages.saveMessages(arg as IChatMessage[]);
                return { success: true };
            }
            if (channel === IpcChannels.MSG_GET_HISTORY) {
                return { success: true, data: await localMessages.getLocalHistoryMessages(arg as string, before, limit!) };
            }
            throw new Error(channel);
        },
    },
}));

let db: DatabaseSync;
let failWrite = false;
const mockHistory = jest.fn();
const key = '42';
const previous = '1000000000000000001';
const latest = '1000000000012582915';
const active = {
    session_id: 'correct', session_key: key, max_seq: latest, actual_seq: latest,
    update_time: 2000, last_sender: 2, last_content: '😋',
};
const emoji = {
    session_id: 'correct', msg_id: 'new', msg_type: ImTypes.MessageType.GROUP_TEXT,
    seq: latest, from_user_id: 2, content: '😋', create_time: 2000,
};
const old: IChatMessage = {
    sessionKey: key, sessionId: 'correct', msgId: 'notice', seq: previous,
    type: ImTypes.MessageType.GROUP_OP_NOTIFICATION, fromUserId: 1, sendTime: 1000,
    status: ImTypes.MessageStatus.MESSAGE_STATUS_DELIVERED, isRead: true, content: '取消管理员',
};

beforeEach(async () => {
    setActivePinia(createPinia());
    useUserStore().userID = 1;
    useSessionStore().upsertSession({ session_key: key, session_id: 'stale', max_seq: previous, update_time: 1000 });
    db = new DatabaseSync(':memory:');
    db.exec(readFileSync('electron/db/schema_user.sql', 'utf8'));
    await localMessages.saveMessages([old]);
    failWrite = false;
    mockHistory.mockReset().mockImplementation(({ session_id }) => ({
        code: 200, data: { list: session_id === 'correct' ? [emoji] : [] },
    }));
});

afterEach(() => {
    db.close();
    jest.restoreAllMocks();
});

test('离线同步使用活跃会话 ID，将群表情写入 SQLite 再更新会话和当前窗口', async () => {
    const sessions = useSessionStore();
    sessions.setCurrentSession(key);
    const messages = useMessageStore();
    messages.enterLatestWindow([old]);
    await syncOfflineActiveSessions();
    expect(mockHistory).toHaveBeenCalledWith(expect.objectContaining({
        session_id: 'correct', start_seq: '1000000000000000002',
    }));
    expect(sessions.getSession(key)).toMatchObject({ session_id: 'correct', last_content: '😋', max_seq: latest });
    expect(messages.messages.map(m => m.msgId)).toEqual(['notice', 'new']);
    expect(await localMessages.getLocalHistoryMessages(key, undefined, 20)).toMatchObject([
        { msgId: 'notice' }, { content: '😋', sessionKey: key, seq: latest },
    ]);
    expect(canAdvanceOfflineTimestamp()).toBe(true);
});

test.each([1, 20])('旧摘要领先正文时，过期缓存失效，首屏按同群历史 ID 补回表情（每页 %i 条）', async limit => {
    const sessions = useSessionStore();
    const messages = useMessageStore();
    messages.primeSessionCache(key, [old]);
    sessions.upsertSession({ ...active, session_id: 'stale' });
    sessions.setCurrentSession(key);
    expect(messages.restoreMessagesFromCache(key)).toBe(false);
    messages.pageSize = limit;
    await messages.loadMore(key, chatService);
    await new Promise(resolve => setImmediate(resolve));
    expect(mockHistory.mock.calls.map(([params]) => params.session_id)).toEqual(['stale', 'correct']);
    expect(sessions.getSession(key)?.session_id).toBe('correct');
    expect(messages.messages.map(m => m.msgId)).toEqual(['notice', 'new']);
});

test.each(['空页', '写库失败'])('%s 时不越过缺失的消息，重试仍能补齐', async reason => {
    jest.spyOn(console, 'error').mockImplementation(() => {});
    if (reason === '空页') mockHistory.mockResolvedValueOnce({ data: { list: [] } });
    else failWrite = true;
    await syncOfflineActiveSessions();
    expect(useSessionStore().getSession(key)?.max_seq).toBe(previous);
    expect(canAdvanceOfflineTimestamp()).toBe(false);
    failWrite = false;
    await syncOfflineActiveSessions();
    expect(useSessionStore().getSession(key)?.max_seq).toBe(latest);
    expect(canAdvanceOfflineTimestamp()).toBe(true);
});

test('一整页只有撤回通知时继续翻页，不能跳过下一页的表情', async () => {
    const recall = { ...emoji, msg_type: ImTypes.MessageType.MSG_OP_RECALL, seq: '1000000000000000010' };
    mockHistory.mockResolvedValueOnce({ data: { list: [recall] } })
        .mockResolvedValueOnce({ data: { list: [emoji] } });
    const page = await chatService.fetchMessagesSince(key, previous, 1, 1, 2, undefined, 'correct');
    expect(mockHistory.mock.calls[1][0].start_seq).toBe('1000000000000000011');
    expect(page.messages).toMatchObject([{ content: '😋' }]);
    expect(page.maxSeq).toBe(latest);
});

test('备用 ID 的响应无法证实缺失序号时保留既有记录和 ID', async () => {
    const sessions = useSessionStore();
    sessions.upsertSession({ ...active, session_id: 'stale' });
    mockHistory.mockResolvedValueOnce({ data: { list: [] } })
        .mockResolvedValueOnce({ data: { list: [{ ...emoji, seq: previous }] } });
    const page = await chatService.getHistoryMessages(key, undefined, 20, latest);
    expect(page.messages.map(m => m.msgId)).toEqual(['notice']);
    expect(sessions.getSession(key)?.session_id).toBe('stale');
});

test('补拉期间收到更新的实时消息时，聊天按序补入且预览不回退', async () => {
    const sessions = useSessionStore();
    const messages = useMessageStore();
    sessions.setCurrentSession(key);
    messages.enterLatestWindow([old]);
    const realtimeSeq = '1000000000012582916';
    mockHistory.mockImplementationOnce(() => {
        sessions.upsertSession({ ...active, max_seq: realtimeSeq, last_content: '实时消息', update_time: 3000 });
        messages.upsertMessage({ ...old, msgId: 'realtime', seq: realtimeSeq, sendTime: 3000 });
        return { data: { list: [emoji] } };
    });
    await syncOfflineActiveSessions();
    expect(messages.messages.map(m => m.msgId)).toEqual(['notice', 'new', 'realtime']);
    expect(sessions.getSession(key)).toMatchObject({ max_seq: realtimeSeq, last_content: '实时消息', last_message_time: 3000 });
});

test('首屏请求与离线补拉同时拿到表情时只显示一次', async () => {
    const messages = useMessageStore();
    useSessionStore().setCurrentSession(key);
    const item: IChatMessage = {
        ...old, type: ImTypes.MessageType.GROUP_TEXT, msgId: 'new', seq: latest, content: '😋', sendTime: 2000,
    };
    const loading = messages.loadMore(key, { getHistoryMessages: async () => ({ messages: [old, item] }) });
    messages.upsertMessage(item);
    await loading;
    expect(messages.messages.map(m => m.msgId)).toEqual(['notice', 'new']);
});
