import { ImTypes, ResourceType, type StartupWarmupSnapshot, type WarmedSessionMessages } from '@shared/types';
import { SESSION_WARMUP_CONFIG } from '@shared/config/message';
import {
    extractSessionTargetId,
    isWarmupMessagesCacheable,
    selectWarmupSessionKeys,
    sortSessionsForDisplay,
} from '@shared/utils/sessionWarmup';
import { kvCache, messageStore, sessionStore } from '@/electron/db';
import { cacheManager } from './cacheManager';

/** 存于用户私有库 resource_cache 中的最近活跃会话键名（固定 id = 0，随用户库加密隔离） */
const LAST_ACTIVE_SESSION_KV_TYPE = 'last_active_session';
const LAST_ACTIVE_SESSION_KV_ID = 0;

interface LastActiveSessionPayload {
    sessionKey: string;
}

interface ReadySnapshotEntry {
    userId: number;
    snapshot: StartupWarmupSnapshot;
    createdAt: number;
}

interface InFlightWarmupEntry {
    userId: number;
    generation: number;
    promise: Promise<StartupWarmupSnapshot | null>;
}

/**
 * 主进程启动预热管理器。
 *
 * 利用「登录鉴权完成 & 用户 DB 已打开 → Home 渲染进程冷启动完成」之间的并行空档，
 * 在主进程提前从本地 SQLite 读取：
 * 1. 全量 sessions 列表；
 * 2. 按分桶策略选出的 Top K 会话最新一页本地消息（过非空与 topGap 校验）；
 * 3. 首屏会话与预热消息涉及的本地 user / group / friend / joinedGroupIds 缓存。
 *
 * 全程纯本地 SQLite（零网络 I/O），且通过 generation 隔离账号切换与登出。
 */
class StartupWarmupManager {
    private generation = 0;
    private inFlight: InFlightWarmupEntry | null = null;
    private readySnapshot: ReadySnapshotEntry | null = null;

    /**
     * 触发登录过渡期并行预读（非阻塞调用，不拖慢登录响应返回）。
     */
    public startWarmup(userId: number): void {
        if (!userId) return;
        const gen = ++this.generation;
        this.readySnapshot = null;

        const promise = this.buildSnapshot(userId, gen)
            .then((snapshot) => {
                if (snapshot && gen === this.generation) {
                    this.readySnapshot = {
                        userId,
                        snapshot,
                        createdAt: Date.now(),
                    };
                }
                return snapshot;
            })
            .catch((err) => {
                console.error('[StartupWarmupManager] buildSnapshot failed:', err);
                return null;
            })
            .finally(() => {
                if (this.inFlight?.generation === gen) {
                    this.inFlight = null;
                }
            });

        this.inFlight = { userId, generation: gen, promise };
    }

    /**
     * Home 窗口挂载时一次性消费启动快照。
     * - 正在预读同一账号：等待预读完成（大概率已在窗口加载期间跑完）；
     * - 已就绪且未过 TTL：取出并立即清空内存副本；
     * - 不匹配或异常：返回 null，由渲染层降级走常规加载。
     */
    public async consumeSnapshot(expectedUserId: number): Promise<StartupWarmupSnapshot | null> {
        if (!expectedUserId) return null;

        if (this.inFlight && this.inFlight.userId === expectedUserId) {
            await this.inFlight.promise;
        }

        const entry = this.readySnapshot;
        if (!entry) return null;

        // 无论是否过期/匹配都清掉旧缓存，避免常驻一份副本
        this.readySnapshot = null;

        if (entry.userId !== expectedUserId) return null;
        if (Date.now() - entry.createdAt > SESSION_WARMUP_CONFIG.snapshotTtlMs) return null;
        return entry.snapshot;
    }

    /**
     * 登出 / 切号 / 退出时作废所有在途与已就绪快照，防止跨账号数据串用。
     */
    public clear(): void {
        this.generation++;
        this.inFlight = null;
        this.readySnapshot = null;
    }

    /**
     * 记录当前账号最近打开的会话 key，供下次启动预热优先命中。
     */
    public async saveLastActiveSessionKey(sessionKey: string): Promise<void> {
        const key = sessionKey.trim();
        if (!key) return;
        try {
            const payload: LastActiveSessionPayload = { sessionKey: key };
            await kvCache.set(
                LAST_ACTIVE_SESSION_KV_TYPE,
                LAST_ACTIVE_SESSION_KV_ID,
                payload,
                Date.now() + SESSION_WARMUP_CONFIG.lastActiveSessionTtlMs,
            );
        } catch (err) {
            console.error('[StartupWarmupManager] saveLastActiveSessionKey failed:', err);
        }
    }

    /**
     * 读取当前账号上次停留的会话 key（不存在或过期返回空串）。
     */
    public async getLastActiveSessionKey(): Promise<string> {
        try {
            const saved = await kvCache.get<LastActiveSessionPayload>(
                LAST_ACTIVE_SESSION_KV_TYPE,
                LAST_ACTIVE_SESSION_KV_ID,
            );
            return typeof saved?.sessionKey === 'string' ? saved.sessionKey : '';
        } catch (err) {
            console.error('[StartupWarmupManager] getLastActiveSessionKey failed:', err);
            return '';
        }
    }

    private async buildSnapshot(userId: number, gen: number): Promise<StartupWarmupSnapshot | null> {
        // 1. 并行读取本地会话列表、上次活跃会话、好友缓存
        const [sessions, lastActiveSessionKey, friends] = await Promise.all([
            sessionStore.getAll(),
            this.getLastActiveSessionKey(),
            kvCache.getAll<ImTypes.Friend>('friend').catch((err) => {
                console.error('[StartupWarmupManager] read cached friends failed:', err);
                return [] as ImTypes.Friend[];
            }),
        ]);
        if (gen !== this.generation) return null;

        const inListSessions = sortSessionsForDisplay(sessions.filter(s => s.is_in_list === 1));
        const sessionMap = new Map(inListSessions.map(s => [s.session_key, s]));

        // 2. 分桶选出最值得预热的 Top K 会话，批量读取最新一页本地消息
        //    冷启动期间不存在本进程在途发送，readOnly: false 可顺带将异常退出残留的未确认消息收敛为失败态
        const targetKeys = selectWarmupSessionKeys(inListSessions, {
            limit: SESSION_WARMUP_CONFIG.maxWarmupSessions,
            lastActiveSessionKey,
        });

        const messageMap = targetKeys.length > 0
            ? await messageStore.getLocalLatestMessagesBatch(
                targetKeys,
                SESSION_WARMUP_CONFIG.messagesPerSession,
                { readOnly: false },
            )
            : {};
        if (gen !== this.generation) return null;

        const warmedSessions: WarmedSessionMessages[] = [];
        const userIdSet = new Set<number>([userId]);
        const groupIdSet = new Set<number>();

        for (const key of targetKeys) {
            const messages = messageMap[key] ?? [];
            const session = sessionMap.get(key);
            if (!isWarmupMessagesCacheable(messages, session?.max_seq)) continue;
            warmedSessions.push({
                sessionKey: key,
                messages,
                // 与 messageStore.loadMore 口径一致：不足一页不代表无更早消息，仅整页为空才置 false
                hasMore: true,
            });
            // 收集预热消息内的发送者 ID（群聊点开瞬间气泡头像与昵称即可命中缓存）
            for (const msg of messages) {
                if (msg.fromUserId > 0) userIdSet.add(msg.fromUserId);
            }
        }

        // 3. 收集首屏会话列表涉及的对端用户 / 群组 / 群最后发送者 ID
        const firstScreenSessions = inListSessions.slice(0, SESSION_WARMUP_CONFIG.firstScreenMetaSessionCount);
        for (const session of firstScreenSessions) {
            const targetId = extractSessionTargetId(session.session_key, userId);
            if (session.type === ImTypes.SessionType.SESSION_TYPE_GROUP) {
                if (targetId && targetId > 0) groupIdSet.add(targetId);
                if (session.last_sender > 0) userIdSet.add(session.last_sender);
            } else {
                if (targetId && targetId > 0) userIdSet.add(targetId);
            }
        }

        // 4. 仅从主进程双层缓存（内存 LRU + 本地 SQLite）读取，不触发网络回源，同时顺带预热主进程 LRU
        const userIds = Array.from(userIdSet);
        const groupIds = Array.from(groupIdSet);
        const [userRes, groupRes] = await Promise.all([
            userIds.length > 0
                ? cacheManager.getItems<ImTypes.UserInfo>(ResourceType.USER, userIds)
                : Promise.resolve({ items: [] as ImTypes.UserInfo[], missingIds: [] as number[] }),
            groupIds.length > 0
                ? cacheManager.getItems<ImTypes.GroupInfo>(ResourceType.GROUP, groupIds)
                : Promise.resolve({ items: [] as ImTypes.GroupInfo[], missingIds: [] as number[] }),
        ]);
        if (gen !== this.generation) return null;

        return {
            userId,
            sessions,
            lastActiveSessionKey,
            warmedSessions,
            users: userRes.items,
            groups: groupRes.items,
            friends,
            joinedGroupIds: [...cacheManager.getUserGroupIds()],
        };
    }
}

export const startupWarmupManager = new StartupWarmupManager();
