import { SESSION_WARMUP_CONFIG } from '@shared/config/message';
import type { IChatMessage } from '@shared/types/chatMessage';
import { seqLt, seqPositive, toSeq } from '@shared/utils/seq';

/** 参与预热选品的最小会话字段集（同时兼容主进程 StoredSession 与渲染层 LocalSession） */
export interface WarmupCandidateSession {
    session_key?: string;
    type?: number;
    is_in_list?: number;
    is_top?: number;
    is_disturb?: number;
    unread_count?: number;
    has_at_me?: number;
    last_message_time?: number;
    update_time?: number;
    max_seq?: string;
}

export interface SelectWarmupOptions {
    /** 最多选出的会话数量（默认 SESSION_WARMUP_CONFIG.maxWarmupSessions） */
    limit?: number;
    /** 上次退出前停留的会话 key（若仍在候选列表中，优先给 1 个名额） */
    lastActiveSessionKey?: string | null;
    /** 需要排除的会话 key（如当前已打开或已命中缓存的会话） */
    excludeSessionKeys?: ReadonlySet<string>;
    /** 有未读 / @我 会话最多占用的名额 */
    maxUnreadSlots?: number;
    /** 置顶会话最多占用的名额 */
    maxPinnedSlots?: number;
}

const sessionSortTime = (s: WarmupCandidateSession): number =>
    Number(s.last_message_time) || Number(s.update_time) || 0;

const isTopSession = (s: WarmupCandidateSession): boolean => Number(s.is_top) === 2;

const isDisturbSession = (s: WarmupCandidateSession): boolean => Number(s.is_disturb) === 2;

const hasAtMe = (s: WarmupCandidateSession): boolean => Number(s.has_at_me) === 1;

const unreadCountOf = (s: WarmupCandidateSession): number => Number(s.unread_count) || 0;

/**
 * 与侧边栏展示顺序一致的纯排序函数：置顶在前，其次按最近消息时间降序。
 */
export function sortSessionsForDisplay<T extends WarmupCandidateSession>(sessions: readonly T[]): T[] {
    return [...sessions].sort((a, b) => {
        const topA = isTopSession(a) ? 1 : 0;
        const topB = isTopSession(b) ? 1 : 0;
        if (topA !== topB) return topB - topA;
        return sessionSortTime(b) - sessionSortTime(a);
    });
}

/**
 * 从 session_key 提取目标 ID（私聊返回对端 userId，群聊返回 groupId），解析失败返回 null。
 * 纯函数，供主进程启动预读与渲染层共用。
 */
export function extractSessionTargetId(sessionKey: string, currentUserId: number): number | null {
    if (!sessionKey) return null;

    const parts = sessionKey.split('_');
    if (parts.length === 2) {
        const uid1 = parseInt(parts[0], 10);
        const uid2 = parseInt(parts[1], 10);
        if (isNaN(uid1) || isNaN(uid2)) return null;
        return uid1 === currentUserId ? uid2 : uid1;
    }
    if (parts.length === 1) {
        const groupId = parseInt(sessionKey, 10);
        return isNaN(groupId) ? null : groupId;
    }
    return null;
}

/**
 * 分桶选出最值得预热的 Top K 会话 key（按优先级从高到低返回）：
 * 1. 上次活跃会话（1 席）：无新未读时用户重开常继续上次对话；
 * 2. 有 @我 或未读的非免打扰会话（最多 maxUnreadSlots 席，@我 优先、再按时间倒序）；
 * 3. 置顶会话（最多 maxPinnedSlots 席，防置顶过多挤占普通近期会话）；
 * 4. 兜底顺延补齐至 limit：非免打扰会话优先于免打扰会话，组内按列表展示序。
 */
export function selectWarmupSessionKeys(
    sessions: readonly WarmupCandidateSession[],
    options: SelectWarmupOptions = {},
): string[] {
    const limit = options.limit ?? SESSION_WARMUP_CONFIG.maxWarmupSessions;
    if (limit <= 0 || sessions.length === 0) return [];

    const maxUnreadSlots = options.maxUnreadSlots ?? SESSION_WARMUP_CONFIG.maxUnreadSlots;
    const maxPinnedSlots = options.maxPinnedSlots ?? SESSION_WARMUP_CONFIG.maxPinnedSlots;
    const exclude = options.excludeSessionKeys;

    const candidates = sessions.filter((s): s is WarmupCandidateSession & { session_key: string } => {
        const key = s.session_key;
        if (!key) return false;
        if (s.is_in_list !== undefined && s.is_in_list !== 1) return false;
        if (exclude?.has(key)) return false;
        return true;
    });
    if (candidates.length === 0) return [];

    const selected: string[] = [];
    const picked = new Set<string>();
    const add = (key: string): boolean => {
        if (selected.length >= limit || picked.has(key)) return false;
        picked.add(key);
        selected.push(key);
        return true;
    };

    // ── 1. 上次活跃会话（1 席） ──────────────────────────────────────────
    const lastActiveKey = options.lastActiveSessionKey?.trim();
    if (lastActiveKey && candidates.some(s => s.session_key === lastActiveKey)) {
        add(lastActiveKey);
    }

    // ── 2. @我 或未读（非免打扰）会话 ────────────────────────────────────
    if (selected.length < limit && maxUnreadSlots > 0) {
        const unreadCandidates = candidates
            .filter(s => !picked.has(s.session_key) && (hasAtMe(s) || (unreadCountOf(s) > 0 && !isDisturbSession(s))))
            .sort((a, b) => {
                const atA = hasAtMe(a) ? 1 : 0;
                const atB = hasAtMe(b) ? 1 : 0;
                if (atA !== atB) return atB - atA;
                return sessionSortTime(b) - sessionSortTime(a);
            });

        let taken = 0;
        for (const s of unreadCandidates) {
            if (taken >= maxUnreadSlots || selected.length >= limit) break;
            if (add(s.session_key)) taken++;
        }
    }

    // ── 3. 置顶会话 ──────────────────────────────────────────────────────
    if (selected.length < limit && maxPinnedSlots > 0) {
        const pinnedCandidates = candidates
            .filter(s => !picked.has(s.session_key) && isTopSession(s))
            .sort((a, b) => sessionSortTime(b) - sessionSortTime(a));

        let taken = 0;
        for (const s of pinnedCandidates) {
            if (taken >= maxPinnedSlots || selected.length >= limit) break;
            if (add(s.session_key)) taken++;
        }
    }

    // ── 4. 兜底顺延补齐（非免打扰优先，免打扰降权后置） ───────────────────
    if (selected.length < limit) {
        const remaining = sortSessionsForDisplay(candidates.filter(s => !picked.has(s.session_key)));
        const normal = remaining.filter(s => !isDisturbSession(s));
        const disturbed = remaining.filter(s => isDisturbSession(s));
        for (const s of [...normal, ...disturbed]) {
            if (selected.length >= limit) break;
            add(s.session_key);
        }
    }

    return selected;
}

/**
 * 判断预读出的本地首页消息是否适合写入 sessionMessageCache。
 *
 * 缓存命中后切会话会短路跳过 loadInitialMessages（不再触发 getHistoryMessages 回源），
 * 因此必须同时满足：
 * 1. 本地非空（空会话留给点击时按需回源）；
 * 2. 不存在 topGap：若会话已知 max_seq > 0，本地最新一条已确认消息的 seq 必须 ≥ max_seq。
 */
export function isWarmupMessagesCacheable(
    messages: readonly IChatMessage[],
    sessionMaxSeq?: string,
): boolean {
    if (messages.length === 0) return false;
    if (!seqPositive(sessionMaxSeq)) return true;

    let newestConfirmed: string | undefined;
    for (let i = messages.length - 1; i >= 0; i--) {
        if (seqPositive(messages[i].seq)) {
            newestConfirmed = toSeq(messages[i].seq);
            break;
        }
    }
    if (newestConfirmed === undefined) return false;
    return !seqLt(newestConfirmed, sessionMaxSeq);
}
