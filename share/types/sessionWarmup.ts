import type { IChatMessage } from './chatMessage';
import type * as ImTypes from './proto';

/** 持久化在本地 SQLite 的会话记录（含本地展示与 @ 提醒扩展字段） */
export type StoredSessionRecord = ImTypes.Session & {
    is_in_list?: number;
    has_at_me?: number;
};

/** 单个已预热会话的消息快照（已通过非空及 topGap 校验，可直接写入消息内存缓存） */
export interface WarmedSessionMessages {
    sessionKey: string;
    messages: IChatMessage[];
    hasMore: boolean;
}

/**
 * 主进程在登录过渡期并行预读的启动快照（纯本地 SQLite，无网络请求）。
 * Home 窗口挂载时通过 SESSION_CONSUME_WARMUP 一次性取走并 hydrate 到各 Store。
 */
export interface StartupWarmupSnapshot {
    userId: number;
    sessions: StoredSessionRecord[];
    lastActiveSessionKey: string;
    /** 按预热优先级从高到低排列（写入 LRU 缓存时需逆序写入，保证最高优先级留在队尾） */
    warmedSessions: WarmedSessionMessages[];
    /** 首屏会话及预热消息涉及的本地已缓存用户信息 */
    users: ImTypes.UserInfo[];
    /** 首屏会话涉及的本地已缓存群组信息 */
    groups: ImTypes.GroupInfo[];
    /** 本地已缓存的好友列表（用于首屏好友备注与好友关系判定） */
    friends: ImTypes.Friend[];
    /** 本地已缓存的当前用户已加入群 ID 列表 */
    joinedGroupIds: number[];
}
