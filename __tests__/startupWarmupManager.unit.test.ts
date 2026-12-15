jest.mock('@/electron/db', () => ({
    sessionStore: {
        getAll: jest.fn(async () => []),
    },
    messageStore: {
        getLocalLatestMessagesBatch: jest.fn(async () => ({})),
    },
    kvCache: {
        get: jest.fn(async () => null),
        set: jest.fn(async () => {}),
        getAll: jest.fn(async () => []),
    },
}));

jest.mock('@/electron/resource/cacheManager', () => ({
    cacheManager: {
        getItems: jest.fn(async () => ({ items: [], missingIds: [] })),
        getUserGroupIds: jest.fn(() => []),
    },
}));

import { startupWarmupManager } from '@/electron/resource/startupWarmupManager';
import { kvCache, messageStore, sessionStore } from '@/electron/db';
import { cacheManager } from '@/electron/resource/cacheManager';
import { ImTypes, ResourceType } from '@shared/types';
import { SESSION_WARMUP_CONFIG } from '@shared/config/message';

describe('StartupWarmupManager', () => {
    beforeEach(() => {
        startupWarmupManager.clear();
        jest.clearAllMocks();
    });

    it('并行预读本地 sessions + Top K 消息 + 首屏本地 user/group/friend 缓存，并过滤 topGap 会话', async () => {
        const meId = 1001;
        (sessionStore.getAll as jest.Mock).mockResolvedValueOnce([
            {
                session_id: 's1',
                session_key: '1001_1002',
                type: ImTypes.SessionType.SESSION_TYPE_PRIVATE,
                max_seq: '50',
                last_sender: 1002,
                last_content: 'hello',
                last_message_time: 5000,
                unread_count: 1,
                is_top: 1,
                is_disturb: 1,
                create_time: 1000,
                update_time: 5000,
                is_in_list: 1,
                has_at_me: 0,
            },
            {
                session_id: 's2',
                session_key: '9001',
                type: ImTypes.SessionType.SESSION_TYPE_GROUP,
                max_seq: '80',
                last_sender: 1003,
                last_content: 'group msg',
                last_message_time: 4000,
                unread_count: 0,
                is_top: 2,
                is_disturb: 1,
                create_time: 1000,
                update_time: 4000,
                is_in_list: 1,
                has_at_me: 0,
            },
            {
                session_id: 's3',
                session_key: '1001_1004',
                type: ImTypes.SessionType.SESSION_TYPE_PRIVATE,
                max_seq: '200',
                last_sender: 1004,
                last_content: 'gap',
                last_message_time: 3000,
                unread_count: 0,
                is_top: 1,
                is_disturb: 1,
                create_time: 1000,
                update_time: 3000,
                is_in_list: 1,
                has_at_me: 0,
            },
        ]);

        (kvCache.get as jest.Mock).mockResolvedValueOnce({ sessionKey: '9001' });
        (kvCache.getAll as jest.Mock).mockResolvedValueOnce([{ friend_id: 1002, remark: '小二' }]);
        (cacheManager.getUserGroupIds as jest.Mock).mockReturnValueOnce([9001]);

        (messageStore.getLocalLatestMessagesBatch as jest.Mock).mockResolvedValueOnce({
            '9001': [
                { msgId: 'm1', seq: '80', fromUserId: 1005, sendTime: 4000, type: ImTypes.MessageType.GROUP_TEXT, content: 'ok' },
            ],
            '1001_1002': [
                { msgId: 'm2', seq: '50', fromUserId: 1002, sendTime: 5000, type: ImTypes.MessageType.CHAT_TEXT, content: 'hi' },
            ],
            // 本地落后于 max_seq=200，存在 topGap，应被过滤不入缓存
            '1001_1004': [
                { msgId: 'm3', seq: '150', fromUserId: 1004, sendTime: 2500, type: ImTypes.MessageType.CHAT_TEXT, content: 'old' },
            ],
        });

        (cacheManager.getItems as jest.Mock).mockImplementation(async (type: ResourceType) => {
            if (type === ResourceType.USER) {
                return { items: [{ user_id: 1001, user_name: 'Me' }, { user_id: 1002, user_name: 'Bob' }], missingIds: [] };
            }
            if (type === ResourceType.GROUP) {
                return { items: [{ id: 9001, name: 'Core' }], missingIds: [] };
            }
            return { items: [], missingIds: [] };
        });

        startupWarmupManager.startWarmup(meId);
        const snapshot = await startupWarmupManager.consumeSnapshot(meId);

        expect(snapshot).not.toBeNull();
        expect(snapshot!.userId).toBe(meId);
        expect(snapshot!.lastActiveSessionKey).toBe('9001');
        // 9001 因上次活跃排第 1，1001_1002 排第 2；1001_1004 因 topGap 被过滤
        expect(snapshot!.warmedSessions.map(w => w.sessionKey)).toEqual(['9001', '1001_1002']);
        expect(snapshot!.friends).toEqual([{ friend_id: 1002, remark: '小二' }]);
        expect(snapshot!.joinedGroupIds).toEqual([9001]);

        // 验证拉取了本人 + 首屏对端 + 群 last_sender + 预热消息发送者
        const userCall = (cacheManager.getItems as jest.Mock).mock.calls.find(c => c[0] === ResourceType.USER);
        expect(userCall[1]).toEqual(expect.arrayContaining([1001, 1002, 1003, 1004, 1005]));
        const groupCall = (cacheManager.getItems as jest.Mock).mock.calls.find(c => c[0] === ResourceType.GROUP);
        expect(groupCall[1]).toEqual([9001]);

        // 一次性消费：第二次消费应返回 null
        expect(await startupWarmupManager.consumeSnapshot(meId)).toBeNull();
    });

    it('clear() 会作废在途预读，避免登出/切换账号串用数据', async () => {
        let resolveSessions!: (val: unknown[]) => void;
        (sessionStore.getAll as jest.Mock).mockReturnValueOnce(
            new Promise((resolve) => { resolveSessions = resolve; }),
        );

        startupWarmupManager.startWarmup(1001);
        startupWarmupManager.clear();
        resolveSessions([]);

        expect(await startupWarmupManager.consumeSnapshot(1001)).toBeNull();
    });

    it('不同账号消费返回 null', async () => {
        (sessionStore.getAll as jest.Mock).mockResolvedValueOnce([]);
        startupWarmupManager.startWarmup(1001);
        await new Promise(resolve => setImmediate(resolve));

        expect(await startupWarmupManager.consumeSnapshot(2002)).toBeNull();
    });

    it('超过 TTL 后消费返回 null', async () => {
        const nowSpy = jest.spyOn(Date, 'now');
        nowSpy.mockReturnValue(1_000_000);
        (sessionStore.getAll as jest.Mock).mockResolvedValueOnce([]);

        startupWarmupManager.startWarmup(1001);
        await new Promise(resolve => setImmediate(resolve));

        nowSpy.mockReturnValue(1_000_000 + SESSION_WARMUP_CONFIG.snapshotTtlMs + 1);
        expect(await startupWarmupManager.consumeSnapshot(1001)).toBeNull();
        nowSpy.mockRestore();
    });

    it('saveLastActiveSessionKey 与 getLastActiveSessionKey 正常委托 kvCache', async () => {
        await startupWarmupManager.saveLastActiveSessionKey('1001_1002');
        expect(kvCache.set).toHaveBeenCalledWith(
            'last_active_session',
            0,
            { sessionKey: '1001_1002' },
            expect.any(Number),
        );

        (kvCache.get as jest.Mock).mockResolvedValueOnce({ sessionKey: '1001_1002' });
        expect(await startupWarmupManager.getLastActiveSessionKey()).toBe('1001_1002');
    });
});
