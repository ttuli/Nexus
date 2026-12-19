/**
 * WebSocket 业务通知监听器
 * 处理 WS_NOTIFICATION IPC 频道
 * 负责处理好友请求、好友变更、群组申请、群操作通知、消息撤回等业务事件
 */

import { ipcService } from '../ipcService'
import { useUserStore } from '@/src/store/user'
import { useGroupStore } from '@/src/store/group'
import { ResourceType, IpcChannels, UpdateAction, ImTypes, ValidationType, ILocalSystemMessage } from '@shared/types'
import { currentValidationTab } from '@/src/composables/useValidationTab'
import { reportSessionRead } from '@/src/composables/sessionActions'
import { useRouter } from 'vue-router'
import { useSessionStore } from '@/src/store/session'
import { useMessageStore } from '@/src/store/message'
import { toRaw } from 'vue'
import { seqGt, seqMax, seqPositive } from '@shared/utils/seq'
import { generateGroupSessionId, generateSessionId } from '@/src/utils/sessionUtils';
import { convertApplySrc2FriendSrc, formatSystemMessage, getLastContent } from '@/src/utils/messageConverter';
import { createGroupNameResolver } from '@/src/utils/displayName';
import windowService from '../windowService'
import cacheService from '../cacheService'
import groupService from '../groupService'
import userService from '../userService'
import { sessionService } from '../sessionService'
import { chatService } from '../chatService'
import { messageService } from '../messageService'

export function initWsNotificationListener(): void {
    // 监听在 App.vue 的 setup 顶层初始化，需在此同步捕获 router，避免在 IPC 异步回调内调用 useRouter() 返回 undefined
    const router = useRouter()

    ipcService.on(IpcChannels.WS_NOTIFICATION, async (_event, data: { type: ImTypes.MessageType; payload: ImTypes.WSMessage }) => {
        const userStore = useUserStore()
        const sessionStore = useSessionStore()
        const messageStore = useMessageStore()
        const groupStore = useGroupStore()

        switch (data.type) {
            case ImTypes.MessageType.FRIEND_REQUEST: {
                const friendRequest = ImTypes.FriendRequest.decode(data.payload.payload)
                await cacheService.updateItems(UpdateAction.Update, ResourceType.FRIEND_REQUEST, [friendRequest])
                // 预取申请对端用户信息，确保验证消息列表立即展示昵称与头像（缓存优先，未命中由主进程回源）
                const targetUserId = friendRequest.from_user_id === userStore.getUserID()
                    ? friendRequest.to_user_id
                    : friendRequest.from_user_id
                if (targetUserId > 0 && !userStore.getUser(targetUserId)) {
                    try {
                        const users = await userService.fetchByIds([targetUserId])
                        users.forEach(u => userStore.setUser(u))
                    } catch (e) {
                        console.error('[WsNotificationListener] fetch user for friend request failed:', e)
                    }
                }
                if (friendRequest.status === ImTypes.ApplyStatus.APPLY_STATUS_AGREED) {
                    await cacheService.updateItems(UpdateAction.Add, ResourceType.FRIEND, [{
                        user_id: userStore.getUserID(),
                        friend_id: friendRequest.to_user_id,
                        remark: '',
                        starred: false,
                        blocked: false,
                        source: convertApplySrc2FriendSrc(friendRequest.source),
                        create_time: friendRequest.handle_time,
                        extra: '',
                    }])
                    sessionStore.addOrPinToTop(generateSessionId(friendRequest.from_user_id, friendRequest.to_user_id))
                }
                if (router?.currentRoute.value.path.includes('contacts') && await windowService.isFocused() && currentValidationTab.value === ValidationType.Friend) {
                    userStore.updateLastReadFriendRequestTime()
                }
                break
            }

            case ImTypes.MessageType.FRIEND_ADD: {
                const friend = ImTypes.Friend.decode(data.payload.payload)
                await cacheService.updateItems(UpdateAction.Update, ResourceType.FRIEND, [friend])
                sessionStore.addOrPinToTop(generateSessionId(friend.friend_id, friend.user_id))
                break
            }

            case ImTypes.MessageType.FRIEND_DELETED: {
                const friend = ImTypes.Friend.decode(data.payload.payload)
                await cacheService.updateItems(UpdateAction.Delete, ResourceType.FRIEND, [friend])
                break
            }

            case ImTypes.MessageType.GROUP_REQUEST: {
                const groupRequest = ImTypes.GroupApply.decode(data.payload.payload)
                await cacheService.updateItems(UpdateAction.Update, ResourceType.GROUP_APPLY, [groupRequest])
                // 预取群与申请人信息供群聊通知列表展示
                const reqPrefetch: Promise<unknown>[] = []
                if (groupRequest.group_id > 0 && !groupStore.getGroup(groupRequest.group_id)) {
                    reqPrefetch.push(groupService.fetchByIds([groupRequest.group_id]).then(groups => {
                        groups.forEach(g => groupStore.setGroup(g))
                    }))
                }
                if (groupRequest.sender_id > 0 && !userStore.getUser(groupRequest.sender_id)) {
                    reqPrefetch.push(userService.fetchByIds([groupRequest.sender_id]).then(users => {
                        users.forEach(u => userStore.setUser(u))
                    }))
                }
                if (reqPrefetch.length > 0) {
                    await Promise.allSettled(reqPrefetch)
                }
                if (groupRequest.status === ImTypes.GroupApplyStatus.GROUP_APPLY_STATUS_ACCEPTED) {
                    const groups = await groupService.fetchByIds([groupRequest.group_id])
                    if (groups.length > 0) {
                        const updated = { ...groups[0], member_count: groups[0].member_count + 1 }
                        await cacheService.updateItems(UpdateAction.Update, ResourceType.GROUP, [updated])
                        await cacheService.updateItems(UpdateAction.Add, ResourceType.GROUP_JOINED, [updated.id])
                    }
                }
                if (router?.currentRoute.value.path.includes('contacts') && await windowService.isFocused() && currentValidationTab.value === ValidationType.Group) {
                    groupStore.updateLastReadGroupRequestTime(userStore.userID)
                }
                sessionStore.addOrPinToTop(generateGroupSessionId(groupRequest.group_id))
                break
            }

            // 入群邀请：经路由表定向投递给被邀请者本人（social.GroupInvite 载荷）。
            // 写入邀请收件箱即可，此时用户尚未入群，不建立群会话。
            case ImTypes.MessageType.GROUP_INVITE: {
                const invite = ImTypes.GroupInvite.decode(data.payload.payload)
                groupStore.setGroupInvites([invite])
                // 预取群与邀请人信息供收件箱展示（缓存优先，未命中由主进程回源）
                const prefetch: Promise<unknown>[] = []
                if (invite.group_id && !groupStore.getGroup(invite.group_id)) {
                    prefetch.push(groupService.fetchByIds([invite.group_id]).then(groups => {
                        groups.forEach(g => groupStore.setGroup(g))
                    }))
                }
                if (invite.inviter_id && !userStore.getUser(invite.inviter_id)) {
                    prefetch.push(userService.fetchByIds([invite.inviter_id]).then(users => {
                        users.forEach(u => userStore.setUser(u))
                    }))
                }
                await Promise.allSettled(prefetch)
                // 正在查看群聊通知标签时即时标记已读，避免红点闪烁
                if (router?.currentRoute.value.path.includes('contacts') && await windowService.isFocused() && currentValidationTab.value === ValidationType.Group) {
                    groupStore.updateLastReadGroupRequestTime(userStore.userID)
                }
                break
            }

            // 统一通知消息：群操作、消息撤回等控制类事件的统一载体。
            // 载荷为 NotifyMessage 信封（base + oneof body），落库分配的
            // msg_id / session_id / seq 在 WSMessage 顶层回填。
            // 撤回通知的顶层 Type 是 MSG_OP_RECALL（服务端按落库 MsgType 原样扇出），
            // 与群操作通知共用本块，块内按 oneof body 分派
            case ImTypes.MessageType.MSG_OP_RECALL:
            case ImTypes.MessageType.GROUP_OP_NOTIFICATION: {
                const notify = ImTypes.NotifyMessage.decode(data.payload.payload)
                const envelope = {
                    msgId: data.payload.msg_id,
                    sessionId: data.payload.session_id || notify.base?.session_id,
                    seq: data.payload.msg_seq,
                }

                if (notify.group_notify) {
                    // 职位变更通知：先行更新内存 store 中已加载成员的角色，保证 0ms 响应与主进程缓存 TTL 过期兜底；
                    // 随后 parseGroupNotification 内仍会触发 syncGroupMembers 对齐服务端真值与本地 SQLite 缓存
                    if (
                        notify.group_notify.op_type === ImTypes.GroupOperationType.GROUP_OP_SET_ADMIN
                        || notify.group_notify.op_type === ImTypes.GroupOperationType.GROUP_OP_REMOVE_ADMIN
                    ) {
                        const targetRole = notify.group_notify.op_type === ImTypes.GroupOperationType.GROUP_OP_SET_ADMIN
                            ? ImTypes.GroupRole.GROUP_ROLE_ADMIN
                            : ImTypes.GroupRole.GROUP_ROLE_MEMBER
                        const cachedMembers = groupStore.getGroupMembers(notify.group_notify.group_id)
                        if (cachedMembers.length > 0 && notify.group_notify.target_ids?.length) {
                            const targetSet = new Set(notify.group_notify.target_ids)
                            for (const member of cachedMembers) {
                                if (targetSet.has(member.user_id)) {
                                    member.role = targetRole
                                }
                            }
                        }
                    }

                    const result = await chatService.parseGroupNotification(notify.group_notify, userStore.getUserID(), envelope)
                    if (result.msg) {
                        // session_key 由 group_id 派生恒有值；base.session_key 可能缺失，不可依赖
                        const sessionKey = result.sessionKey || ''
                        const isFromSelf = notify.group_notify.operator_id === userStore.getUserID()
                        const isCurrentSession = sessionStore.currentSessionKey === sessionKey

                        // 操作者/目标用户可能从未缓存过（非好友被拉群、群成员互不相识、换设备后本地无数据），
                        // fetchByIds 为缓存优先：命中时零网络开销，未命中由主进程自动回源 API 并落盘
                        const missingIds = Array.from(new Set(
                            [notify.group_notify.operator_id, ...(notify.group_notify.target_ids || [])]
                                .filter(id => id && id !== userStore.getUserID() && !userStore.getUser(id))
                        ))
                        if (missingIds.length > 0) {
                            try {
                                const users = await userService.fetchByIds(missingIds)
                                users.forEach(u => userStore.setUser(u))
                            } catch (e) {
                                // 拉取失败不阻塞通知处理，名字降级为 "用户{id}"
                                console.error('[WsNotificationListener] fetch users for group notification failed:', e)
                            }
                        }

                        const updatedSession = sessionStore.upsertSession({
                            session_id: envelope.sessionId,
                            session_key: sessionKey,
                            type: ImTypes.SessionType.SESSION_TYPE_GROUP,
                            // 真实 seq 由服务端在 WSMessage 顶层回填，base 内为发送方原值，仅作兜底
                            max_seq: seqMax(envelope.seq, notify.base?.msg_seq),
                            update_time: data.payload.timestamp || result.msg.sendTime,
                            // 实时路径本地信息更全（含被操作者），直接渲染成完整文案，
                            // 不走服务端的 {sender} 模板；置 0 避免会话预览再叠加 "xx:" 前缀
                            last_sender: 0,
                            last_content: formatSystemMessage(result.msg as ILocalSystemMessage, userStore.getUserID(), createGroupNameResolver(notify.group_notify.group_id)),
                        })
                        messageStore.upsertMessage(result.msg)

                        // 正在查看的会话不累计未读，改为即时前进服务端已读游标
                        if (isCurrentSession) {
                            reportSessionRead(sessionKey)
                        } else if (result.shouldIncrementUnread && !isFromSelf) {
                            sessionStore.incrementUnread(sessionKey)
                        }
                        // 正在查看的会话与免打扰会话静默（is_disturb: 2=开启）
                        const isDisturbMuted = sessionStore.getSession(sessionKey)?.is_disturb === 2
                        if (result.shouldPlaySound && !isFromSelf && !isCurrentSession && !isDisturbMuted) {
                            windowService.playNotificationSound()
                        }
                        // 持久化通知消息与会话摘要到本地 SQLite
                        void ipcService.invoke(IpcChannels.MSG_SAVE, JSON.parse(JSON.stringify(toRaw(result.msg))));
                        if (updatedSession) {
                            void sessionService.saveMany([toRaw(updatedSession) as ImTypes.Session])
                        }
                    }
                } else if (notify.recall) {
                    // 撤回者 / 会话由信封 base 承载；msg_id 指被撤回的消息
                    const sessionId = envelope.sessionId || ''
                    const updatedMsg = messageStore.updateMessageStatus(sessionId, notify.recall.msg_id, '', ImTypes.MessageStatus.MESSAGE_STATUS_RECALLED)
                    if (updatedMsg) {
                        // 同步更新本地 SQLite 的消息撤回状态
                        void messageService.saveMessage(updatedMsg)
                    } else {
                        // 原消息不在内存（会话未打开/缓存被 LRU 淘汰）：按 msgId 直接更新
                        // SQLite，否则本地库中的原消息将永远保持未撤回状态
                        void messageService.updateMessageStatus(sessionId, '', ImTypes.MessageStatus.MESSAGE_STATUS_RECALLED, notify.recall.msg_id)
                    }
                    // 推进本地已有会话的 max_seq 至撤回通知的 seq（通知行本身不落本地库），
                    // 避免下次离线同步把这条已处理的通知再拉一遍
                    const localSession = sessionId ? sessionStore.sessionList.find(c => c.session_id === sessionId) : null
                    if (localSession) {
                        // 撤回的是会话最新一条时刷新预览——须在 max_seq 前进到通知 seq 之前判断。
                        // 原消息不在内存（updatedMsg 为空）时无法判定，预览交由下次离线同步
                        // 用服务端摘要对齐
                        if (updatedMsg && seqPositive(updatedMsg.seq) && !seqGt(localSession.max_seq, updatedMsg.seq)) {
                            sessionStore.updateSessionSummary(localSession.session_key, {
                                last_content: getLastContent(updatedMsg, userStore.getUserID(), (id) => userStore.getDisplayName(id)),
                                last_message_time: notify.recall.recall_time || Date.now(),
                                // 撤回预览文案已含操作者语义，置 0 避免会话卡片再加 "xx:" 前缀
                                last_sender: 0,
                            })
                        }
                        const updatedSession = sessionStore.upsertSession({
                            session_id: sessionId,
                            session_key: localSession.session_key,
                            max_seq: seqMax(envelope.seq, notify.base?.msg_seq),
                        })
                        if (updatedSession) {
                            // updateSessionSummary 与 upsertSession 改的是同一对象，一次落盘即可
                            void sessionService.saveMany([toRaw(updatedSession) as ImTypes.Session])
                        }
                    }
                }
                break
            }
        }
    })
}
