/**
 * 会话预热编排（模块级纯函数，模式同 offlineSync / sessionActions）：
 * 1. 启动快照消费：在 Home 窗口 signalWindowReady() 前消费主进程登录过渡期并行预读的本地数据；
 * 2. 离线同步后补热：离线增量落库并对齐未读/免打扰后，对高优会话从本地 SQLite 补回内存缓存；
 * 3. 交互期按需预热：鼠标左键按下 SessionCard（早于 click 约 60~150ms）时触发纯本地只读预读。
 */
import { SESSION_WARMUP_CONFIG } from '@shared/config/message';
import { isWarmupMessagesCacheable, selectWarmupSessionKeys } from '@shared/utils/sessionWarmup';
import { useSessionStore } from '@/src/store/session';
import { useMessageStore } from '@/src/store/message';
import { useUserStore } from '@/src/store/user';
import { useGroupStore } from '@/src/store/group';
import { sessionService } from '@/src/services/sessionService';
import { messageService } from '@/src/services/messageService';

/** 生命周期代次：主窗口卸载/登出时自增，确保迟到的异步预读结果不会回写旧状态 */
let warmupEpoch = 0;

/** 交互期按需预热的在途去重集合，防止快速重复 mousedown 发送重复 IPC */
const inFlightPrefetches = new Set<string>();

/**
 * 清理预热在途状态并递增代次（离开主界面 / 登出时调用）。
 */
export function clearSessionWarmupState(): void {
    warmupEpoch++;
    inFlightPrefetches.clear();
}

/**
 * 消费主进程在登录过渡期并行预读的启动快照，并一次性 hydrate 到各 Store。
 * @returns true 表示命中并完成 hydrate；false 表示未命中快照，调用方应降级走常规 sessionService.loadAll()
 */
export async function hydrateFromStartupWarmup(): Promise<boolean> {
    const epoch = warmupEpoch;
    const snapshot = await sessionService.consumeStartupWarmup();
    if (!snapshot || epoch !== warmupEpoch) return false;

    const sessionStore = useSessionStore();
    const messageStore = useMessageStore();
    const userStore = useUserStore();
    const groupStore = useGroupStore();

    userStore.hydrateUserId(snapshot.userId);
    sessionStore.hydrateFromStorage(snapshot.sessions);

    if (snapshot.users.length > 0) userStore.setUsers(snapshot.users);
    if (snapshot.friends.length > 0) userStore.setFriends(snapshot.friends);
    if (snapshot.groups.length > 0) groupStore.setGroups(snapshot.groups);
    if (snapshot.joinedGroupIds.length > 0) groupStore.addJoinedGroups(snapshot.joinedGroupIds);

    // 逆序写入 LRU：snapshot.warmedSessions 按优先级从高到低排列，
    // 低优先级先写、最高优先级最后写，确保最高优先级留在 Map 队尾最晚被淘汰
    for (let i = snapshot.warmedSessions.length - 1; i >= 0; i--) {
        const item = snapshot.warmedSessions[i];
        messageStore.primeSessionCache(item.sessionKey, item.messages, item.hasMore);
    }

    return true;
}

/**
 * 降级路径（未命中主进程启动快照时，如开发环境刷新）在窗口显示后后台补热本地 Top K 会话。
 */
export async function warmupTopSessionsFromLocal(): Promise<void> {
    const epoch = warmupEpoch;
    const sessionStore = useSessionStore();
    const messageStore = useMessageStore();

    const exclude = new Set<string>();
    if (sessionStore.currentSessionKey) exclude.add(sessionStore.currentSessionKey);

    const targetKeys = selectWarmupSessionKeys(sessionStore.sessionList, {
        limit: SESSION_WARMUP_CONFIG.maxWarmupSessions,
        excludeSessionKeys: exclude,
    }).filter(key => !messageStore.hasCachedSession(key));

    if (targetKeys.length === 0) return;
    await batchPrimeFromLocal(targetKeys, epoch, { overwrite: false });
}

/**
 * 离线同步完成后，对本轮补拉到新消息（因此旧缓存已失效）的高优会话从本地 SQLite 补热回缓存。
 * 此时服务端最新的 unread_count / is_top / is_disturb 已对齐完毕，分桶选品使用最新元数据。
 */
export async function warmupSessionsAfterOfflineSync(
    invalidatedSessionKeys: ReadonlySet<string>,
    signal?: AbortSignal,
): Promise<void> {
    if (invalidatedSessionKeys.size === 0 || signal?.aborted) return;

    const epoch = warmupEpoch;
    const sessionStore = useSessionStore();

    const candidates = sessionStore.sessionList.filter(
        s => s.session_key && invalidatedSessionKeys.has(s.session_key)
    );
    if (candidates.length === 0) return;

    const exclude = new Set<string>();
    if (sessionStore.currentSessionKey) exclude.add(sessionStore.currentSessionKey);

    const targetKeys = selectWarmupSessionKeys(candidates, {
        limit: SESSION_WARMUP_CONFIG.maxPostSyncWarmupSessions,
        excludeSessionKeys: exclude,
    });
    if (targetKeys.length === 0) return;

    await batchPrimeFromLocal(targetKeys, epoch, { overwrite: true, signal });
}

/**
 * 交互期按需预热（供会话列表卡片 @mousedown.left 调用）：
 * 左键按下到松手触发 click 之间通常有 60~150ms，足够完成 1~3ms 的本地 SQLite 只读预读。
 * 不修改选中态、不清未读、不触发网络请求，也不阻止事件传播。
 */
export function prefetchSessionOnIntent(sessionKey: string): void {
    if (!sessionKey) return;

    const sessionStore = useSessionStore();
    const messageStore = useMessageStore();

    if (sessionStore.currentSessionKey === sessionKey) return;
    if (messageStore.hasCachedSession(sessionKey)) return;
    if (!sessionStore.getSession(sessionKey)) return;
    if (inFlightPrefetches.has(sessionKey)) return;

    const epoch = warmupEpoch;
    inFlightPrefetches.add(sessionKey);

    void messageService
        .getLocalLatestMessagesBatch([sessionKey], SESSION_WARMUP_CONFIG.messagesPerSession)
        .then((result) => {
            if (epoch !== warmupEpoch) return;
            // 等待期间用户可能已切入该会话、已删掉该会话，或缓存已被填充
            if (sessionStore.currentSessionKey === sessionKey) return;
            if (messageStore.hasCachedSession(sessionKey)) return;

            const session = sessionStore.getSession(sessionKey);
            if (!session) return;

            const messages = result[sessionKey] ?? [];
            if (!isWarmupMessagesCacheable(messages, session.max_seq)) return;

            messageStore.primeSessionCache(sessionKey, messages, true, { overwrite: false });
        })
        .catch((err) => {
            console.error(`[SessionWarmup] prefetch ${sessionKey} failed:`, err);
        })
        .finally(() => {
            inFlightPrefetches.delete(sessionKey);
        });
}

/**
 * 批量从本地 SQLite 只读拉取并按逆序写入 LRU 缓存（保持 targetKeys[0] 位于最晚淘汰的队尾）。
 */
async function batchPrimeFromLocal(
    targetKeys: string[],
    epoch: number,
    options: { overwrite: boolean; signal?: AbortSignal },
): Promise<void> {
    if (targetKeys.length === 0 || options.signal?.aborted) return;

    const result = await messageService.getLocalLatestMessagesBatch(
        targetKeys,
        SESSION_WARMUP_CONFIG.messagesPerSession,
    );
    if (epoch !== warmupEpoch || options.signal?.aborted) return;

    const sessionStore = useSessionStore();
    const messageStore = useMessageStore();

    for (let i = targetKeys.length - 1; i >= 0; i--) {
        const key = targetKeys[i];
        if (sessionStore.currentSessionKey === key) continue;
        const session = sessionStore.getSession(key);
        if (!session) continue;

        const messages = result[key] ?? [];
        if (!isWarmupMessagesCacheable(messages, session.max_seq)) continue;

        messageStore.primeSessionCache(key, messages, true, { overwrite: options.overwrite });
    }
}
