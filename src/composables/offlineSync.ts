/**
 * 离线同步编排（模块级纯函数，非 hook，模式同 sessionActions）：
 * 1. 拉取活跃会话，对 server seq > 本地 max_seq 的会话按 seq 区间增量补拉离线消息
 *    （离线期间服务端只存不推，上线/重连后由客户端拉齐）
 * 2. 拉取用户会话列表，以服务端计算的 unread_count（基于已读游标点查）覆盖本地未读数
 * 原为 chatService 内部流程，因需驱动 sessionStore/messageStore，按分层上移至编排层。
 */
import { toRaw } from 'vue';
import { ImTypes } from '@shared/types';
import type { IChatMessage } from '@shared/types/chatMessage';
import { toSeq, seqGt, seqLt, seqMax } from '@shared/utils/seq';
import { judgeSessionType } from '@/src/utils/sessionUtils';
import { useSessionStore } from '@/src/store/session';
import { useMessageStore } from '@/src/store/message';
import { useUserStore } from '@/src/store/user';
import { getOfflineTimestamp } from '@/src/store/init';
import { chatService, type OfflineMessages } from '@/src/services/chatService';
import { sessionService } from '@/src/services/sessionService';
import { messageService } from '@/src/services/messageService';
import { windowService } from '@/src/services/windowService';
import { getLastContent, isSystemNotificationMessage } from '@/src/utils/messageConverter';
import { isMessageMentioningUser } from '@/src/utils/messageMention';
import { reportSessionRead } from './sessionActions';
import { warmupSessionsAfterOfflineSync } from './sessionWarmup';

// 离线同步在途标记：防止挂载同步与重连同步并发重入
let syncInFlight = false;
// 离线同步取消令牌：登出/离开主界面时中止分页拉取序列
let syncAbort: AbortController | null = null;
// 中途退出、补拉失败或达到分页上限时，保留原来的离线时间，下次上线继续补齐。
let syncedUserId = 0;

export function canAdvanceOfflineTimestamp(): boolean {
    return !!syncedUserId && syncedUserId === useUserStore().getUserID();
}

export async function syncOfflineActiveSessions(): Promise<void> {
    if (syncInFlight) return;
    syncInFlight = true;
    syncedUserId = 0;
    const abort = new AbortController();
    syncAbort = abort;
    try {
        await doSync(abort.signal);
    } finally {
        syncInFlight = false;
        if (syncAbort === abort) {
            syncAbort = null;
        }
    }
}

/** 中止在途的离线同步（登出、离开主界面时调用） */
export function cancelOfflineSync(): void {
    syncAbort?.abort();
}

async function doSync(signal: AbortSignal): Promise<void> {
    const sessionStore = useSessionStore();
    const messageStore = useMessageStore();
    const userStore = useUserStore();
    const meId = userStore.getUserID();
    const timestamp = getOfflineTimestamp();

    // ── 1. 活跃会话 + 离线消息增量补拉 ─────────────────────────────
    const activeSessions = await chatService.fetchActiveSessions(timestamp);
    // 收到新消息的普通会话会逐个移到首位，先处理较早的消息，保证最新的排在最前。
    activeSessions.sort((a, b) => a.update_time - b.update_time);
    const updatedSessions: ImTypes.Session[] = [];
    // 记录本次补拉到对方新消息的会话，等阶段 2 同步完 is_disturb / unread_count 后统一决定是否播一次提示音
    const newIncomingSessionKeys = new Set<string>();
    // 记录本次因离线补拉而使旧消息缓存失效的非当前会话，等阶段 2 对齐未读/免打扰后择优补热
    const invalidatedSessionKeys = new Set<string>();
    let complete = true;
    for (const ss of activeSessions) {
        if (signal.aborted) break;
        if (!ss.session_key) continue;
        const localMaxSeq = toSeq(sessionStore.getSession(ss.session_key)?.max_seq);
        // Lamport 语义下 max_seq 与 actual_seq 等价（服务端兼容返回）
        const serverMaxSeq = seqMax(ss.max_seq, ss.actual_seq);
        const hasNewEvents = seqGt(serverMaxSeq, localMaxSeq);

        // 用本次服务端返回的 ID 拉取。正文落库前不推进 max_seq，避免失败后被误判为已同步。
        let delta: OfflineMessages | undefined;
        if (hasNewEvents) {
            try {
                delta = await chatService.fetchMessagesSince(ss.session_key, localMaxSeq, meId, 50, 20, signal, ss.session_id);
            } catch (error) {
                complete = false;
                console.error(`[OfflineSync] backfill offline messages for ${ss.session_key} failed:`, error);
                continue;
            }
            if (signal.aborted) return;
            if (seqLt(delta.maxSeq, serverMaxSeq)) complete = false;
            if (!seqGt(delta.maxSeq, localMaxSeq)) continue;
        }

        // 拉取期间可能已收到实时消息，不用较旧的离线摘要覆盖它。
        const currentSeq = sessionStore.getSession(ss.session_key)?.max_seq;
        const syncedSeq = delta?.maxSeq ?? serverMaxSeq;
        const hasNewerLocal = seqGt(currentSeq, syncedSeq);
        const useServerPreview = delta && !hasNewerLocal && !seqLt(syncedSeq, serverMaxSeq);
        const latestTime = delta && seqLt(syncedSeq, serverMaxSeq)
            ? delta.messages[delta.messages.length - 1]?.sendTime
            : ss.update_time;
        const updated = sessionStore.upsertSession({
            session_id: ss.session_id,
            session_key: ss.session_key,
            // 服务端 type 为 model 值(1/2)，与前端枚举(0/1)不同，统一由 session_key 推导
            type: judgeSessionType(ss.session_key),
            max_seq: syncedSeq,
            // 有离线新事件时用服务端摘要作基线（覆盖"仅撤回"等无可展示消息的场景，至少
            // 显示无主语的"撤回了一条消息"）；无新事件则不写，保留本地已渲染好的预览。
            // 下方若补拉到可展示消息，会用它重算成带操作人的文案覆盖此基线。
            last_content: useServerPreview ? (ss.last_content || undefined) : undefined,
            last_sender: useServerPreview && ss.last_content ? ss.last_sender : undefined,
            create_time: ss.create_time,
            update_time: hasNewerLocal ? undefined : latestTime,
        });
        if (updated) updatedSessions.push(toRaw(updated) as ImTypes.Session);

        // 本地落后于服务端：按 (localMaxSeq, +∞) 分页拉齐离线消息
        if (delta) {
            try {
                const { messages: missing, recalls } = delta;
                if (missing.length > 0) {
                    if (sessionStore.currentSessionKey === ss.session_key) {
                        messageStore.mergeHistoryMessages(ss.session_key, missing);
                    } else {
                        // 补拉的消息只写了库未进内存，该会话的消息缓存已过期
                        messageStore.invalidateMessageCache(ss.session_key);
                        invalidatedSessionKeys.add(ss.session_key);
                        // 离线期间群聊有 @自己 / @所有人 消息，在列表预览前标出 [有人@]
                        if (missing.some(m => isMessageMentioningUser(m, meId))) {
                            sessionStore.markSessionAtMe(ss.session_key);
                        }
                    }
                    // 与在线推送（wsMessageListener）保持一致：排除本人、通话记录、系统通知和已撤回消息
                    const hasIncomingChatMsg = missing.some(m =>
                        m.fromUserId !== meId
                        && m.type !== ImTypes.MessageType.CHAT_CALL
                        && !isSystemNotificationMessage(m.type)
                        && m.status !== ImTypes.MessageStatus.MESSAGE_STATUS_RECALLED
                    );
                    if (hasIncomingChatMsg) {
                        newIncomingSessionKeys.add(ss.session_key);
                    }
                }
                // 离线撤回对齐（内存侧）：SQLite 已在 service 侧落库；原消息仍在内存
                // （当前列表或 LRU 缓存，updateMessageStatus 两处都搜）时就地更新
                recalls.forEach(r => messageStore.updateMessageStatus(
                    r.sessionId, r.msgId, '', ImTypes.MessageStatus.MESSAGE_STATUS_RECALLED
                ));

                // 按会话真正的"最新一条"重算预览（带操作人），覆盖服务端无主语基线：
                // - 补拉到可展示消息：其末条即最新一条
                // - 本批只有撤回（被撤回消息 seq 低于本地游标、不进 missing）：查本地最新一条——
                //   若它正是被撤回的 → getLastContent 渲染成"xx撤回了一条消息"；
                //   若撤回的是更早消息 → 如实展示当前最新一条（撤回状态已落库）
                let newest: IChatMessage | undefined = missing[missing.length - 1];
                if (!newest && recalls.length > 0) {
                    const localPage = await messageService.getLocalHistoryMessages(ss.session_key, undefined, 1);
                    newest = localPage[localPage.length - 1];
                }
                if (newest && !seqGt(sessionStore.getSession(ss.session_key)?.max_seq, syncedSeq)) {
                    sessionStore.updateSessionSummary(ss.session_key, {
                        last_content: getLastContent(newest, meId, (id) => userStore.getDisplayName(id)),
                        last_sender: isSystemNotificationMessage(newest.type) ? 0 : newest.fromUserId,
                    });
                }
            } catch (e) {
                complete = false;
                console.error(`[OfflineSync] backfill offline messages for ${ss.session_key} failed:`, e);
            }
        }
    }
    if (updatedSessions.length > 0 && !(await sessionService.saveMany(updatedSessions))) {
        complete = false;
    }
    if (complete && !signal.aborted) syncedUserId = meId;

    // ── 2. 服务端未读数对齐（按 session_id 匹配本地会话）─────────────
    if (signal.aborted) return;
    let serverMetaSynced = false;
    try {
        const userSessions = await chatService.fetchUserSessions();
        const toPersist: ImTypes.Session[] = [];
        for (const us of userSessions) {
            const local = sessionStore.sessionList.find(c => c.session_id === us.session_id);
            if (!local) continue;
            const isCurrent = local.session_key === sessionStore.currentSessionKey;
            if (isCurrent) {
                // 正在查看的会话：本地已读为准，反向推进服务端游标
                reportSessionRead(local.session_key);
            }
            const updated = sessionStore.syncServerSessionMeta(us.session_id, {
                // 正在查看的会话不覆盖未读（保持本地已清零状态）
                unread_count: isCurrent ? undefined : (Number(us.unread_count) || 0),
                is_top: us.is_top,
                is_disturb: us.is_disturb,
            });
            if (updated) toPersist.push(toRaw(updated) as ImTypes.Session);
        }
        serverMetaSynced = true;
        if (toPersist.length > 0) {
            void sessionService.saveMany(toPersist);
        }
    } catch (e) {
        console.error('[OfflineSync] sync server unread counts failed:', e);
    }

    // ── 3. 离线新消息提示音（合并为单次提醒，避免多条离线消息连续刷屏）──
    if (!signal.aborted && newIncomingSessionKeys.size > 0) {
        const shouldPlaySound = Array.from(newIncomingSessionKeys).some((sessionKey) => {
            if (sessionKey === sessionStore.currentSessionKey) return false;
            const session = sessionStore.getSession(sessionKey);
            // 免打扰会话静默（is_disturb: 2=开启）
            if (session?.is_disturb === 2) return false;
            // 服务端未读数同步成功时，确认该会话确实存在未读（排除首次换设备同步已读历史时误响）
            if (serverMetaSynced && (Number(session?.unread_count) || 0) <= 0) return false;
            return true;
        });
        if (shouldPlaySound) {
            windowService.playNotificationSound();
        }
    }

    // ── 4. 离线同步后补热：对本轮收到新消息的高优会话从本地 SQLite 重新回填内存缓存 ──
    if (!signal.aborted && invalidatedSessionKeys.size > 0) {
        void warmupSessionsAfterOfflineSync(invalidatedSessionKeys, signal);
    }
}
