import { markRaw } from 'vue';
import type { VoiceDraft } from '@/src/utils/voice';
import { defineStore } from 'pinia';
import { ImTypes } from '@shared/types';
import { SESSION_CONFIG } from '@shared/config/message';
import { judgeSessionType } from '@/src/utils/sessionUtils';
import { seqGt, seqLt, seqMax, seqPositive, toSeq } from '@shared/utils/seq';

export type LocalSession = ImTypes.Session & {
    is_in_list?: number;
    /** 群聊是否存在未读的 @自己 / @所有人 消息（0=无，1=有） */
    has_at_me?: number;
};

export interface SessionDraft {
    html: string;
    previewText: string;
    images: Array<{ fileId: string; file: File; url: string; previewPath?: string }>;
    files: Array<{ fileId: string; file: File }>;
}

const revokeDraftUrls = (draft?: SessionDraft | null) => {
    if (!draft) return;
    for (const img of draft.images) {
        URL.revokeObjectURL(img.url);
    }
};

/** 新会话、普通会话的新消息和置顶状态切换只移动该会话，保留其余会话的相对顺序。 */
function moveToSectionStart(list: LocalSession[], chat: LocalSession) {
    const from = list.indexOf(chat);
    if (from !== -1) list.splice(from, 1);
    const to = chat.is_top === 2 ? 0 : list.findIndex(item => item.is_top !== 2);
    list.splice(to === -1 ? list.length : to, 0, chat);
}

/** 本地设置和服务端同步共用分区规则，重复同步同一状态时不移动。 */
function updateSessionPosition(list: LocalSession[], chat: LocalSession, isTop?: number, hasNewMessage = false) {
    const pinChanged = !!isTop && isTop !== chat.is_top;
    if (isTop) chat.is_top = isTop;
    if (pinChanged || (hasNewMessage && chat.is_top !== 2)) moveToSectionStart(list, chat);
}

export const useSessionStore = defineStore('session', {
    state: () => ({
        sessionList: [] as LocalSession[],
        currentSessionKey: '', // 唯一的本地 session_key
        /** 按会话隔离的未发送草稿（纯内存，应用退出时统一释放 blob URL） */
        drafts: {} as Record<string, SessionDraft>,
        voiceDrafts: {} as Record<string, VoiceDraft>,
    }),
    actions: {
        /**
         * 根据服务端会话数据更新聊天列表（纯内存操作）
         * 已存在：更新 max_seq / update_time，并回填 session_id（如果有的话）
         * 不存在：新建条目，并加入侧边栏列表 (is_in_list = 1)
         * @returns 更新/新建后的 session 对象，供调用方按需持久化
         */
        upsertSession(sessionObj: {
            session_id?: string;
            session_type?: number;
            type?: ImTypes.SessionType;
            session_key: string;
            max_seq?: string;
            update_time?: number;
            last_content?: string;
            last_sender?: number;
            create_time?: number;
            is_top?: number;
            is_disturb?: number;
            has_at_me?: number;
        }): LocalSession | null {
            const sessionId = sessionObj.session_id;
            const sessionKey = sessionObj.session_key;
            const type = sessionObj.type !== undefined
                ? sessionObj.type
                : judgeSessionType(sessionKey)

            // 优先通过 session_id，其次通过 session_key 检索本地已存在的会话
            const existing = this.sessionList.find(
                c => (sessionId && c.session_id === sessionId) ||
                    (sessionKey && c.session_key === sessionKey)
            );

            let sessionToUpdate: LocalSession;

            if (existing) {
                // 仅更新游标的 ACK 和重连时重复下发的会话都不应覆盖手动顺序。
                const hasNewMessage = sessionObj.update_time !== undefined && (
                    seqPositive(sessionObj.max_seq)
                        ? seqGt(sessionObj.max_seq, existing.max_seq)
                        : sessionObj.update_time > existing.last_message_time
                );
                // 同一 session_key 的服务端 ID 可能已变化，旧回执不能把它改回去。
                if (sessionId && (!existing.session_id || (seqPositive(sessionObj.max_seq)
                    && !seqLt(sessionObj.max_seq, existing.max_seq)))) {
                    existing.session_id = sessionId;
                }
                if (sessionKey && !existing.session_key) {
                    existing.session_key = sessionKey;
                }

                if (type !== undefined) existing.type = type;

                if (sessionObj.max_seq !== undefined) {
                    // Lamport seq 单调不回退：只允许前进
                    existing.max_seq = seqMax(existing.max_seq, sessionObj.max_seq);
                }

                if (sessionObj.update_time !== undefined) {
                    existing.update_time = sessionObj.update_time;
                    existing.last_message_time = sessionObj.update_time;
                }
                if (sessionObj.last_content !== undefined) existing.last_content = sessionObj.last_content;
                if (sessionObj.last_sender !== undefined) existing.last_sender = sessionObj.last_sender;
                if (sessionObj.is_disturb !== undefined) existing.is_disturb = sessionObj.is_disturb;
                if (sessionObj.has_at_me !== undefined) existing.has_at_me = sessionObj.has_at_me ? 1 : 0;

                updateSessionPosition(this.sessionList, existing, sessionObj.is_top, hasNewMessage);
                sessionToUpdate = existing;
            } else {
                if (!sessionKey && !sessionId) return null; // 无法创建

                // 不存在，新建会话
                const newChat: LocalSession = {
                    session_id: sessionId || '',
                    session_key: sessionKey || '',
                    type: type || ImTypes.SessionType.SESSION_TYPE_PRIVATE,
                    max_seq: toSeq(sessionObj.max_seq),
                    last_sender: sessionObj.last_sender || 0,
                    last_content: sessionObj.last_content || '',
                    last_message_time: sessionObj.update_time || Date.now(),
                    unread_count: 0,
                    create_time: sessionObj.create_time || Date.now(),
                    update_time: sessionObj.update_time || Date.now(),
                    is_top: sessionObj.is_top !== undefined ? sessionObj.is_top : 1,
                    is_disturb: sessionObj.is_disturb !== undefined ? sessionObj.is_disturb : 1,
                    is_in_list: 1, // 服务端推送的活动会话默认加入列表
                    has_at_me: sessionObj.has_at_me ? 1 : 0,
                };
                moveToSectionStart(this.sessionList, newChat);

                // 超过最大数量时，移除最后一个
                if (this.sessionList.length > SESSION_CONFIG.maxSessionListCount) {
                    this.sessionList.pop();
                }
                sessionToUpdate = newChat;
            }

            return sessionToUpdate;
        },

        /**
         * 增加未读数
         */
        incrementUnread(sessionkey: string) {
            const chat = this.getSession(sessionkey);
            if (chat) {
                chat.unread_count++
            }
        },

        /**
         * 新建或移至普通会话首位，已置顶的会话保持原位。
         */
        addOrPinToTop(sessionKey: string) {
            if (sessionKey === '') return;
            const existing = this.getSession(sessionKey);
            if (!existing) {
                this.upsertSession({ session_key: sessionKey });
            } else if (existing.is_top !== 2) {
                moveToSectionStart(this.sessionList, existing);
            }
        },

        /**
         * 更新会话摘要信息（最后消息、时间、发送人等）
         */
        updateSessionSummary(
            sessionKey: string,
            patch: {
                last_content?: string;
                last_message_time?: number;
                last_sender?: number;
                max_seq?: string;
                isNewMessage?: boolean;
            }
        ): ImTypes.Session | null {
            const chat = this.getSession(sessionKey);
            if (chat) {
                if (patch.last_content !== undefined) chat.last_content = patch.last_content;
                if (patch.last_sender !== undefined) chat.last_sender = patch.last_sender;
                // last_message_time 单调不回退：点击会话重算摘要时，最后一条消息的
                // sendTime（群通知为 op_time）可能早于收到时记录的服务端投递时间戳。
                // 若在此回退，落库时会触发 sessionStore SQL 的
                // last_message_time 门控，导致 last_content / last_sender 无法写入。
                if (patch.last_message_time !== undefined) {
                    chat.last_message_time = Math.max(chat.last_message_time || 0, patch.last_message_time);
                }
                if (patch.max_seq !== undefined) chat.max_seq = seqMax(chat.max_seq, patch.max_seq);
                if (patch.isNewMessage && chat.is_top !== 2) moveToSectionStart(this.sessionList, chat);
                return chat;
            }
            return null
        },

        setCurrentSession(sessionkey: string) {
            if (!sessionkey) {
                this.currentSessionKey = '';
                return;
            }
            // 仅在会话不存在时创建并加入列表（好友详情"发消息"等入口可能指向
            // 尚无会话的对象）；已存在的会话保持原位，点击不重排列表顺序
            if (!this.getSession(sessionkey)) {
                this.addOrPinToTop(sessionkey);
            }
            this.currentSessionKey = sessionkey;
            this.clearUnread(sessionkey);
            // 已读游标上报（I/O）不在此处：由编排层（sessionActions.reportSessionRead）
            // 在切换会话等入口处显式触发，store 保持纯状态
        },

        /**
         * 标记群聊存在未读的 @自己 / @所有人 提醒
         */
        markSessionAtMe(sessionkey: string) {
            const chat = this.getSession(sessionkey);
            if (chat && chat.type === ImTypes.SessionType.SESSION_TYPE_GROUP) {
                chat.has_at_me = 1;
            }
        },

        /**
         * 清除群聊未读 @ 提醒
         */
        clearSessionAtMe(sessionkey: string) {
            const chat = this.getSession(sessionkey);
            if (chat) {
                chat.has_at_me = 0;
            }
        },

        /**
         * 清除未读数（同步清除群聊 [有人@] 提醒）
         */
        clearUnread(sessionkey: string) {
            const chat = this.getSession(sessionkey);
            if (chat) {
                chat.unread_count = 0;
                chat.has_at_me = 0;
            }
        },

        /**
         * 移除会话（纯内存操作）
         */
        removeSession(sessionkey: string) {
            const index = this.sessionList.findIndex((c) => c.session_key === sessionkey);
            if (index !== -1) {
                this.sessionList.splice(index, 1);
            }
            this.clearDraft(sessionkey);
            this.setVoiceDraft(sessionkey, null);
        },

        /**
         * 保存某个会话的输入草稿（空草稿自动清除）
         */
        setDraft(sessionKey: string, draft: SessionDraft | null) {
            if (!sessionKey) return;
            if (!draft) {
                this.clearDraft(sessionKey);
                return;
            }
            const prev = this.drafts[sessionKey];
            if (prev && prev !== draft) {
                revokeDraftUrls(prev);
            }
            // markRaw 避免对原生 File 对象套深层响应式代理
            this.drafts[sessionKey] = markRaw(draft);
        },

        /**
         * 取出并移除会话草稿（blob URL 所有权移交编辑器，不在此释放）
         */
        takeDraft(sessionKey: string): SessionDraft | null {
            if (!sessionKey) return null;
            const draft = this.drafts[sessionKey] || null;
            if (draft) {
                delete this.drafts[sessionKey];
            }
            return draft;
        },

        clearDraft(sessionKey: string) {
            if (!sessionKey) return;
            const draft = this.drafts[sessionKey];
            if (draft) {
                revokeDraftUrls(draft);
                delete this.drafts[sessionKey];
            }
        },

        // 语音与富文本可同时存在，切换会话时不跟随 takeDraft 消费。
        setVoiceDraft(sessionKey: string, draft: VoiceDraft | null) {
            if (draft) this.voiceDrafts[sessionKey] = markRaw(draft);
            else delete this.voiceDrafts[sessionKey];
        },

        clearAllDrafts() {
            this.voiceDrafts = {};
            for (const key of Object.keys(this.drafts)) {
                revokeDraftUrls(this.drafts[key]);
            }
            this.drafts = {};
        },

        /** 放下时按 key 重新定位，拖动期间可能有新消息或置顶状态变化。 */
        moveSession(sourceKey: string, targetKey: string, after: boolean) {
            const list = this.sessionList;
            const from = list.findIndex(item => item.session_key === sourceKey);
            const target = list.findIndex(item => item.session_key === targetKey);
            if (from < 0 || target < 0 || from === target || list[from].is_top !== list[target].is_top) return;

            const insertion = after ? target + 1 : target;
            const to = from < target ? insertion - 1 : insertion;
            if (from === to) return;
            const [source] = list.splice(from, 1);
            list.splice(to, 0, source);
        },

        /** 只在加载列表时排序。置顶状态以会话数据为准，未保存过位置的会话按时间排列。 */
        restoreSessionOrder(keys: string[] = []) {
            const rank = new Map(keys.map((key, index) => [key, index]));
            this.sessionList.sort((a, b) => {
                if (a.is_top !== b.is_top) {
                    return a.is_top === 2 ? -1 : 1;
                }
                const order = (rank.get(a.session_key) ?? keys.length) - (rank.get(b.session_key) ?? keys.length);
                if (order) return order;
                const timeA = a.last_message_time || a.update_time || 0;
                const timeB = b.last_message_time || b.update_time || 0;
                return timeB - timeA;
            });
        },

        /**
         * 用从 SQLite 加载的数据填充 store（由 sessionService 配合调用）
         */
        hydrateFromStorage(sessions: LocalSession[]) {
            this.sessionList = sessions
                .filter((c) => c.is_in_list === 1)
                .map((c) => {
                    const unreadCount = c.unread_count || 0;
                    const sessionType = c.type || ImTypes.SessionType.SESSION_TYPE_PRIVATE;
                    return {
                        ...c,
                        type: sessionType,
                        session_key: c.session_key || '',
                        max_seq: toSeq(c.max_seq),
                        last_message_time: c.last_message_time || 0,
                        unread_count: unreadCount,
                        create_time: c.create_time || 0,
                        update_time: c.update_time || 0,
                        is_top: Number(c.is_top) || 1,
                        is_disturb: Number(c.is_disturb) || 1,
                        has_at_me: sessionType === ImTypes.SessionType.SESSION_TYPE_GROUP && unreadCount > 0 && Number(c.has_at_me) === 1 ? 1 : 0,
                    };
                });
            this.restoreSessionOrder();
        },

        /**
         * 更新会话配置（置顶、免打扰等，纯内存操作）
         * @returns 更新后的 session，供编排层（sessionActions）同步服务端；无效入参返回 null
         */
        setSessionOptions(sessionKey: string, isTop?: number, isDisturb?: number): ImTypes.Session | null {
            const chat = this.getSession(sessionKey);
            if (!chat) return null;
            if (isTop === undefined && isDisturb === undefined) return null;

            updateSessionPosition(this.sessionList, chat, isTop);
            chat.is_disturb = isDisturb ?? chat.is_disturb;
            return chat;
        },

        /**
         * 以服务端下发的会话元数据对齐本地（未读数/置顶/免打扰，纯内存操作）。
         * unread_count 传 undefined 表示不覆盖（正在查看的会话以本地已读为准）；
         * is_top/is_disturb 仅在服务端有值（非 0）时覆盖。
         * @returns 对齐后的 session，供调用方持久化；本地无此会话返回 null
         */
        syncServerSessionMeta(
            sessionId: string,
            meta: { unread_count?: number; is_top?: number; is_disturb?: number }
        ): LocalSession | null {
            const local = this.sessionList.find(c => c.session_id === sessionId);
            if (!local) return null;
            if (meta.unread_count !== undefined) {
                local.unread_count = meta.unread_count;
                if (meta.unread_count <= 0) {
                    local.has_at_me = 0;
                }
            }
            updateSessionPosition(this.sessionList, local, meta.is_top);
            if (meta.is_disturb) local.is_disturb = meta.is_disturb;
            return local;
        },

        /**
         * 清空全部本地聊天消息后重置所有会话的最后消息预览与未读计数（保留会话列表及置顶/免打扰设置），
         * 同时退出当前选中会话，再次点击任意会话即可重新触发从云端拉取历史消息。
         */
        clearAllSessionSummaries() {
            this.currentSessionKey = '';
            for (const session of this.sessionList) {
                session.last_content = '';
                session.last_sender = 0;
                session.last_message_time = 0;
                session.unread_count = 0;
                session.has_at_me = 0;
            }
        },
    },
    getters: {
        /**
         * 获取当前聊天
         */
        currentSession: (state) => {
            if (!state.currentSessionKey) {
                return null;
            }
            return state.sessionList.find(c => c.session_key === state.currentSessionKey) || null;
        },
        /**
         * 获取所有聊天的未读消息总数
         */
        totalUnreadCount: (state) => {
            return state.sessionList.reduce((acc, current) => {
                return acc + (current.is_disturb === 2 ? 0 : current.unread_count || 0);
            }, 0);
        },
        /**
         * 获取聊天
         */
        getSession: (state) => (keyOrId: string) => {
            if (!keyOrId) {
                return null;
            }
            return state.sessionList.find(c => c.session_key === keyOrId) || null;
        },

        currentSessionType: (state) => {
            return judgeSessionType(state.currentSessionKey);
        }
    },
});
