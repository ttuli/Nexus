import { ref, toRaw, reactive } from 'vue';
import { ulid } from 'ulid';
import { ImTypes, ApiTypes, CacheOptionType } from '@shared/types';
import type { IChatMessage, ILocalAudioMessage, ILocalImageMessage, ILocalVideoMessage, ILocalFileMessage } from '@shared/types/chatMessage';
import type { VoiceDraft } from '@/src/utils/voice';
import { VOICE_CONFIG } from '@shared/config/message';
import type { StickerDetails } from '@shared/types/sticker';
import { settingService } from '@/src/services/settingService';
import { APP_CONSTANTS } from '@shared/config/constants';
import { ElMessage } from 'element-plus';
import { useSessionStore } from '@/src/store/session';
import { useMessageStore } from '@/src/store/message';
import { useUserStore } from '@/src/store/user';
import type { IHistoryFetcher } from '@/src/store/message';
import { getLastContent } from '@/src/utils/messageConverter';
import {
    buildTextWsMessage,
    buildStickerLocalMsg,
    buildImageLocalMsg,
    buildFileLocalMsg,
    buildVideoLocalMsg,
    buildAudioLocalMsg,
    buildWsPayloadFromLocalMsg,
} from '@/src/utils/messageBuilder';
import {
    buildForwardedLocalMsg,
    buildMergedForwardLocalMsg,
    canForwardMessage,
    sortMessagesForForward,
    type ForwardSenderInfo,
    type ForwardTarget,
} from '@/src/utils/messageForward';
import { toResourceUrl } from '@/src/utils/resourceUrl';
import { extractVideoFrame } from '@/src/utils/mediaUtils';
import { seqGt, seqPositive } from '@shared/utils/seq';
import { returnToLatest } from '@/src/composables/messageJump';

// ─── Service Imports（仅在 Composable 层引入，直接编排 I/O）─────────────────────
import { chatService } from '@/src/services/chatService';
import { websocketService } from '@/src/services/websocketService';
import { fileService } from '@/src/services/fileService';
import { messageService } from '@/src/services/messageService';
import { sessionService } from '@/src/services/sessionService';

// ─── 历史拉取 DI 适配器（loadMore 仍由 store 编排，chatService 作为 fetcher 注入）──
const fetcher: IHistoryFetcher = chatService;

/**
 * 在途上传取消句柄：clientId → abort。发送媒体消息时登记，完成/失败/取消时移除。
 * 上传编排在本层，故取消句柄也归本层；由消息气泡组件直接调用 cancelUpload 取消。
 */
const uploadAbortControllers = new Map<string, () => void>();

/**
 * 撤回在途标记（响应式 Set）：防双击/并发重复撤回，二次触发静默忽略。
 * 包装为 reactive 以便 Vue 组件能实时响应撤回动画与加载状态。
 */
const recallingMsgIds = reactive(new Set<string>());

/**
 * 取消正在进行的上传（供消息气泡组件调用）
 */
export function cancelUpload(clientId: string) {
    const abort = uploadAbortControllers.get(clientId);
    if (abort) {
        abort();
        uploadAbortControllers.delete(clientId);
    }
}

/**
 * 判断消息是否正处于撤回请求在途中（模块级共享状态，供消息气泡直接读取）
 */
export function isRecalling(msgId?: string): boolean {
    if (!msgId) return false;
    return recallingMsgIds.has(msgId);
}

/**
 * 媒体消息发送规格：描述各媒体类型的差异化部分。
 * sendMediaMessage 通用流水线通过此接口接入具体的消息构建逻辑。
 */
interface MediaMessageSpec {
    /** 待上传的文件对象 */
    file: File;
    /** 文件上传接口所需的媒体类型标识 */
    fileType: ApiTypes.file.FileType;
    onEnqueued?: () => void;
    /** 构建本地占位消息（元数据已由调用方预处理） */
    buildLocalMsg(
        sessionId: string,
        sessionKey: string,
        chatType: ImTypes.SessionType,
        userId: number
    ): { clientId: string; localMsg: IChatMessage };
}

export function useChatPage() {
    const sessionStore = useSessionStore();
    const messageStore = useMessageStore();
    const userStore = useUserStore();
    const inputText = ref('');
    const isSending = ref(false);

    /**
     * 发送成功后更新会话列表摘要并持久化（跨 Store 编排）
     */
    function refreshSessionSummary(sessionKey: string, msg: IChatMessage) {
        const updatedSession = sessionStore.updateSessionSummary(sessionKey, {
            isNewMessage: true,
            last_content: getLastContent(msg),
            last_message_time: msg.sendTime || Date.now(),
            last_sender: msg.fromUserId,
        });
        if (updatedSession) {
            void sessionService.saveMany([toRaw(updatedSession)]);
        }
    }

    /**
     * 统一的消息传输与落库流水线：可选媒体上传（带进度）→ 构建 WS 载荷并发送 → 错误兜底 → SQLite 持久化。
     * 首次发送（文本/媒体）与失败重发（断点续发）均复用此函数。
     */
    async function deliverMessage(
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        storedMsg: any,
        sessionId: string,
        sessionKey: string,
        chatType: ImTypes.SessionType,
        userId: number,
        uploadTask?: { file: File; fileType: ApiTypes.file.FileType },
        logTag: string = 'deliverMessage',
    ): Promise<void> {
        const clientId: string = storedMsg.clientId || '';
        try {
            if (uploadTask) {
                const { promise, abort } = fileService.uploadFile(
                    uploadTask.file,
                    uploadTask.fileType,
                    (progress) => { storedMsg.uploadProgress = progress; }
                );
                uploadAbortControllers.set(clientId, abort);

                const ossUrl = await promise;
                uploadAbortControllers.delete(clientId);
                storedMsg.url = ossUrl;
                storedMsg.uploadProgress = 100;
            }

            const finalMsg = buildWsPayloadFromLocalMsg(storedMsg, sessionId, sessionKey, chatType, userId);
            if (!finalMsg) {
                storedMsg.status = ImTypes.MessageStatus.MESSAGE_STATUS_FAILED;
                return;
            }
            if (clientId && sessionKey) {
                messageStore.registerPendingOutbound(clientId, sessionKey);
            }
            const result = await websocketService.send(finalMsg, clientId, sessionId);
            if (!result.success || !result.data?.sent) {
                storedMsg.status = ImTypes.MessageStatus.MESSAGE_STATUS_FAILED;
            }
        } catch (e) {
            console.error(`[useChatPage] ${logTag} failed:`, e);
            storedMsg.status = ImTypes.MessageStatus.MESSAGE_STATUS_FAILED;
            if (uploadTask && !storedMsg.url) {
                storedMsg.uploadProgress = 0;
            }
            uploadAbortControllers.delete(clientId);
        } finally {
            await messageService.saveMessage(toRaw(storedMsg) as IChatMessage);
        }
    }

    /** 文本和内置贴纸无需上传，共用入列、发送、落库和会话摘要更新。 */
    async function sendComposerMessage(
        content: string | StickerDetails | undefined,
        ext?: Record<string, string>,
        atList?: ImTypes.AtInfo[],
    ) {
        const body = typeof content === 'object' ? content : (content ?? inputText.value).trim();
        if (!body) return;
        const action = typeof body === 'string' ? 'sendTextMessage' : 'sendStickerMessage';

        isSending.value = true;
        try {
            // 跳转窗口里发消息：先回到最新，消息才能接在最新一条后面（跳转窗口不追加新消息）
            const sessionKey = sessionStore.currentSessionKey;
            if (messageStore.hasNewer) await returnToLatest();
            if (!sessionKey || sessionStore.currentSessionKey !== sessionKey) return;
            const chatType = sessionStore.currentSessionType;
            const session = sessionStore.getSession(sessionKey);
            const sessionId = session?.session_id || '';
            const userId = userStore.getUserID();

            const localMsg = typeof body === 'string'
                ? buildTextWsMessage(body, sessionId, sessionKey, chatType, userId, ext, atList).localMsg
                : buildStickerLocalMsg(body, sessionId, sessionKey, chatType, userId, ext);
            const storedMsg = messageStore.upsertMessage(localMsg);

            await deliverMessage(storedMsg, sessionId, sessionKey, chatType, userId, undefined, action);

            refreshSessionSummary(sessionKey, storedMsg);
            if (content === undefined) {
                inputText.value = '';
            }
        } catch (e) {
            console.error(`[useChatPage] ${action} failed:`, e);
        } finally {
            isSending.value = false;
        }
    }

    function sendTextMessage(content?: string, ext?: Record<string, string>, atList?: ImTypes.AtInfo[]) {
        return sendComposerMessage(content, ext, atList);
    }

    /** 独立发送，保留编辑器中的文本、@ 和附件草稿。 */
    function sendStickerMessage(sticker: StickerDetails, quoteExt?: Record<string, string>) {
        return sendComposerMessage(sticker, quoteExt);
    }

    /**
     * 媒体消息发送通用流水线：上传（带进度）→ WS 发送 → 错误处理 → SQLite 落库。
     * 具体消息类型通过 MediaMessageSpec 注入差异化逻辑。storedMsg 为 store 内响应式引用，
     * 上传进度 / URL / 状态就地更新（与消息气泡内直接改字段的既有模式一致）。
     */
    async function sendMediaMessage(
        spec: MediaMessageSpec,
        logTag: string,
        sessionKey = sessionStore.currentSessionKey,
    ): Promise<IChatMessage | undefined> {
        const session = sessionStore.getSession(sessionKey);
        if (!session) {
            ElMessage.error('获取会话失败');
            return undefined;
        }
        const sessionId = session.session_id || '';
        const chatType = session.type;
        const userId = userStore.getUserID();

        // 跳转窗口里发消息：先回到最新（同 sendTextMessage）
        if (messageStore.hasNewer && sessionKey === sessionStore.currentSessionKey) await returnToLatest();
        if (userStore.getUserID() !== userId || !sessionStore.getSession(sessionKey)) return;
        const { localMsg } = spec.buildLocalMsg(sessionId, sessionKey, chatType, userId);
        const storedMsg = messageStore.upsertMessage(localMsg);
        spec.onEnqueued?.();

        await deliverMessage(
            storedMsg,
            sessionId,
            sessionKey,
            chatType,
            userId,
            { file: spec.file, fileType: spec.fileType },
            logTag,
        );
        return storedMsg;
    }

    /**
     * 原位重发失败消息（支持断点续发：媒体已上传成功则仅重发 WS，未上传则从 localPath 恢复 File 重传）
     */
    async function resendMessage(msg: IChatMessage): Promise<void> {
        const storedMsg = messageStore.upsertMessage(msg) as any;
        if (storedMsg.status !== ImTypes.MessageStatus.MESSAGE_STATUS_FAILED) return;

        const sessionKey = storedMsg.sessionKey || sessionStore.currentSessionKey;
        const session = sessionStore.getSession(sessionKey);
        if (!session) {
            ElMessage.error('获取会话失败');
            return;
        }
        const sessionId = session.session_id || '';
        const chatType = session.type;
        const userId = userStore.getUserID();

        const isImage = storedMsg.type === ImTypes.MessageType.CHAT_IMAGE || storedMsg.type === ImTypes.MessageType.GROUP_IMAGE;
        const isVideo = storedMsg.type === ImTypes.MessageType.CHAT_VIDEO || storedMsg.type === ImTypes.MessageType.GROUP_VIDEO;
        const isFile = storedMsg.type === ImTypes.MessageType.CHAT_FILE || storedMsg.type === ImTypes.MessageType.GROUP_FILE;
        const isAudio = storedMsg.type === ImTypes.MessageType.CHAT_AUDIO || storedMsg.type === ImTypes.MessageType.GROUP_AUDIO;
        const isMedia = isImage || isVideo || isFile || isAudio;

        storedMsg.status = ImTypes.MessageStatus.MESSAGE_STATUS_SENDING;

        let uploadTask: { file: File; fileType: ApiTypes.file.FileType } | undefined;
        if (isMedia) {
            const mediaMsg = storedMsg as ILocalImageMessage | ILocalVideoMessage | ILocalFileMessage | ILocalAudioMessage;
            if (!mediaMsg.url) {
                if (!mediaMsg.localPath || !(await fileService.checkLocalFileExists(mediaMsg.localPath))) {
                    storedMsg.status = ImTypes.MessageStatus.MESSAGE_STATUS_FAILED;
                    ElMessage.error('原文件不存在或已被移除，无法重发');
                    return;
                }
                try {
                    const cacheType = isAudio ? CacheOptionType.AUDIO : isImage ? CacheOptionType.IMAGE
                        : isVideo ? CacheOptionType.VIDEO : CacheOptionType.FILE;
                    const res = await fetch(toResourceUrl(mediaMsg.localPath, { cacheType }));
                    if (!res.ok) throw new Error(`HTTP ${res.status}`);
                    const blob = await res.blob();
                    const name = 'fileName' in mediaMsg ? mediaMsg.fileName || 'file' : 'voice.webm';
                    const file = new File([blob], name, { type: mediaMsg.format || blob.type });
                    const fileType = isImage
                        ? ApiTypes.file.FileType.FileTypeChatImage
                        : ApiTypes.file.FileType.FileTypeChatFile;
                    uploadTask = { file, fileType };
                    storedMsg.uploadProgress = 0;
                } catch (e) {
                    console.error('[useChatPage] resendMessage read local file failed:', e);
                    storedMsg.status = ImTypes.MessageStatus.MESSAGE_STATUS_FAILED;
                    ElMessage.error('读取本地文件失败，无法重发');
                    return;
                }
            } else {
                storedMsg.uploadProgress = 100;
            }
        }

        // 手动重发换新 clientId 并清理旧 clientId 的未确认本地行，
        // 避免前次已进网关但落库/ACK 失败的消息在 10 分钟内被服务端 JetStream 去重窗口静默吞掉
        const oldClientId: string = storedMsg.clientId || '';
        storedMsg.clientId = ulid();
        if (oldClientId) {
            await messageService.deleteMessage(sessionKey, '', oldClientId);
        }

        await deliverMessage(storedMsg, sessionId, sessionKey, chatType, userId, uploadTask, 'resendMessage');
    }

    // 先把浏览器录音写入本地缓存。只有乐观消息入列后才消费草稿，上传失败仍可重试。
    const savingVoice = ref(false);
    async function sendAudioMessage(draft: VoiceDraft) {
        const key = sessionStore.currentSessionKey;
        const owner = userStore.getUserID();
        if (savingVoice.value || sessionStore.voiceDrafts[key] !== draft) return;
        savingVoice.value = true;
        let enqueued = false;
        try {
            const { file, duration, waveform } = draft;
            const localPath = await settingService.saveMediaBuffer(new Uint8Array(await file.arrayBuffer()), file.name);
            if (userStore.getUserID() !== owner || sessionStore.voiceDrafts[key] !== draft) return;
            if (!localPath) throw new Error('录音缓存写入失败');
            const message = await sendMediaMessage({
                file,
                fileType: ApiTypes.file.FileType.FileTypeChatFile,
                buildLocalMsg: (sessionId, sessionKey, chatType, userId) => buildAudioLocalMsg({
                    url: '', localPath, uploadProgress: 0, duration: Math.round(duration),
                    size: file.size, format: file.type, ext: { [VOICE_CONFIG.waveformKey]: waveform },
                }, sessionId, sessionKey, chatType, userId),
                onEnqueued: () => {
                    enqueued = true;
                    savingVoice.value = false;
                    if (sessionStore.voiceDrafts[key] === draft) sessionStore.setVoiceDraft(key, null);
                },
            }, 'sendAudioMessage', key);
            if (message && userStore.getUserID() === owner) refreshSessionSummary(key, message);
        } catch (error) {
            console.error('[useChatPage] sendAudioMessage failed:', error);
            ElMessage.error(enqueued ? '语音消息保存失败' : '无法保存录音，已保留语音草稿');
        } finally {
            if (!enqueued) savingVoice.value = false;
        }
    }

    /**
     * 发送图片消息
     */
    async function sendImageMessage(file: File) {
        try {
            const currentKey = sessionStore.currentSessionKey;
            // ── 图片专属：预读尺寸以计算缩略图维度 ──────────────────────────
            const bitmap = await createImageBitmap(file);
            const imgWidth = bitmap.width;
            const imgHeight = bitmap.height;
            let thumbnailWidth = imgWidth;
            let thumbnailHeight = imgHeight;
            if (imgWidth > APP_CONSTANTS.maxImageWidth || imgHeight > APP_CONSTANTS.maxImageHeight) {
                const ratio = Math.min(APP_CONSTANTS.maxImageWidth / imgWidth, APP_CONSTANTS.maxImageHeight / imgHeight);
                thumbnailWidth = Math.round(imgWidth * ratio);
                thumbnailHeight = Math.round(imgHeight * ratio);
            }
            bitmap.close();
            const filePath = window.webUtils.getPathForFile(file);

            const sentMsg = await sendMediaMessage({
                file,
                fileType: ApiTypes.file.FileType.FileTypeChatImage,
                buildLocalMsg: (sessionId, sessionKey, chatType, userId) =>
                    buildImageLocalMsg({
                        url: '',
                        localPath: filePath,
                        uploadProgress: 0,
                        width: imgWidth,
                        height: imgHeight,
                        thumbnailWidth,
                        thumbnailHeight,
                        size: file.size,
                        format: file.type,
                        thumbnailUrl: toResourceUrl(filePath, {
                            cacheType: CacheOptionType.IMAGE_THUMB,
                            width: thumbnailWidth,
                            height: thumbnailHeight
                        }),
                        fileName: file.name
                    }, sessionId, sessionKey, chatType, userId),
            }, 'sendImageMessage');

            if (sentMsg) refreshSessionSummary(currentKey, sentMsg);
        } catch (e) {
            console.error('[useChatPage] sendImageMessage failed:', e);
        }
    }

    /**
     * 发送文件消息
     */
    async function sendFileMessage(file: File) {
        try {
            const currentKey = sessionStore.currentSessionKey;
            const filePath = window.webUtils.getPathForFile(file);

            const sentMsg = await sendMediaMessage({
                file,
                fileType: ApiTypes.file.FileType.FileTypeChatFile,
                buildLocalMsg: (sessionId, sessionKey, chatType, userId) =>
                    buildFileLocalMsg({
                        url: '',
                        localPath: filePath,
                        uploadProgress: 0,
                        fileName: file.name,
                        size: file.size,
                        format: file.type,
                    }, sessionId, sessionKey, chatType, userId),
            }, 'sendFileMessage');

            if (sentMsg) refreshSessionSummary(currentKey, sentMsg);
        } catch (e) {
            console.error('[useChatPage] sendFileMessage failed:', e);
        }
    }

    /**
     * 发送视频消息
     */
    async function sendVideoMessage(file: File) {
        try {
            const currentKey = sessionStore.currentSessionKey;
            // ── 视频专属：提取封面帧以计算缩略图维度 ──────────────────────────
            const videoMeta = await extractVideoFrame(file);
            const filePath = window.webUtils.getPathForFile(file);

            let thumbnailWidth = videoMeta.width;
            let thumbnailHeight = videoMeta.height;
            if (videoMeta.width > APP_CONSTANTS.maxImageWidth || videoMeta.height > APP_CONSTANTS.maxImageHeight) {
                const ratio = Math.min(APP_CONSTANTS.maxImageWidth / videoMeta.width, APP_CONSTANTS.maxImageHeight / videoMeta.height);
                thumbnailWidth = Math.round(videoMeta.width * ratio);
                thumbnailHeight = Math.round(videoMeta.height * ratio);
            }

            const sentMsg = await sendMediaMessage({
                file,
                fileType: ApiTypes.file.FileType.FileTypeChatFile,
                buildLocalMsg: (sessionId, sessionKey, chatType, userId) =>
                    buildVideoLocalMsg({
                        url: '',
                        localPath: filePath,
                        thumbnailUrl: toResourceUrl(videoMeta.thumbnailUrl, {
                            cacheType: CacheOptionType.IMAGE_THUMB,
                            width: thumbnailWidth,
                            height: thumbnailHeight
                        }),
                        width: videoMeta.width,
                        height: videoMeta.height,
                        duration: videoMeta.duration,
                        thumbnailHeight,
                        thumbnailWidth,
                        uploadProgress: 0,
                        size: file.size,
                        format: file.type,
                        fileName: file.name
                    }, sessionId, sessionKey, chatType, userId),
            }, 'sendVideoMessage');

            if (sentMsg) refreshSessionSummary(currentKey, sentMsg);
        } catch (e) {
            console.error('[useChatPage] sendVideoMessage failed:', e);
        }
    }

    /**
     * 加载更多历史消息（向上翻页拉取更旧的消息）。
     * 不更新会话摘要：会话预览恒表示"最新"一条，由发送 / 接收 / 离线同步维护；
     * 本函数拿到的是更旧的历史页，用它覆盖 last_content 会把预览刷回旧消息。
     */
    async function loadMore() {
        const sessionKey = sessionStore.currentSessionKey;
        if (!sessionKey) return;
        // 将 chatService 作为 fetcher 注入
        await messageStore.loadMore(sessionKey, fetcher);
    }

    /**
     * 撤回消息：service 只做 I/O，成功后由本层做本地乐观更新并落库
     * （服务端随后广播的 MSG_OP_RECALL 通知会幂等对齐，覆盖多端/其他成员）。
     */
    async function recallMessage(msg: IChatMessage): Promise<boolean> {
        if (!msg.msgId) return false;
        // 在途去重：同一消息的撤回请求未返回前，重复触发直接忽略
        if (recallingMsgIds.has(msg.msgId)) return false;
        recallingMsgIds.add(msg.msgId);
        try {
            const ok = await chatService.recallMessage(msg.msgId, msg.sessionId);
            if (!ok) return false;

            const updated = messageStore.updateMessageStatus(
                msg.sessionId, msg.msgId, '', ImTypes.MessageStatus.MESSAGE_STATUS_RECALLED,
            );
            if (updated) {
                void messageService.saveMessage(toRaw(updated) as IChatMessage);
            }

            // 撤回的是会话最新一条（max_seq 尚未越过该消息 seq）时同步刷新会话预览。
            // 私聊的撤回通知只投递给对端，发送方本地必须自行更新；
            // 群聊通知回环到达后由 listener 同一套判断幂等覆盖。
            const sessionKey = msg.sessionKey || sessionStore.currentSessionKey;
            const session = sessionStore.getSession(sessionKey);
            if (session && seqPositive(msg.seq) && !seqGt(session.max_seq, msg.seq)) {
                const recalled = updated ?? { ...msg, status: ImTypes.MessageStatus.MESSAGE_STATUS_RECALLED };
                const updatedSession = sessionStore.updateSessionSummary(sessionKey, {
                    last_content: getLastContent(recalled, userStore.userID, (id) => userStore.getDisplayName(id)),
                    last_message_time: Date.now(),
                    // 撤回预览文案已含操作者语义（"你撤回了…"），置 0 避免会话卡片再加 "xx:" 前缀
                    last_sender: 0,
                });
                if (updatedSession) {
                    void sessionService.saveMany([toRaw(updatedSession)]);
                }
            }
            return true;
        } finally {
            recallingMsgIds.delete(msg.msgId);
        }
    }

    /**
     * 删除消息后重算会话预览。
     *
     * 不传 last_message_time：新的「最后一条」必然早于被删的那条，而内存层
     * updateSessionSummary 与 sessions 表的 SQL 都对 last_message_time 做单调门控，
     * 传更小的值会被挡掉、连带 last_content 一起写不进去。保持原值可让门控以
     * 「相等」放行，同时会话在列表中的位置不跳动。
     */
    async function refreshSummaryAfterDelete(sessionKey: string) {
        const latest = await messageService.getLatestMessage(sessionKey);
        const isRecalled = latest?.status === ImTypes.MessageStatus.MESSAGE_STATUS_RECALLED;
        const updatedSession = sessionStore.updateSessionSummary(sessionKey, {
            last_content: latest
                ? getLastContent(latest, userStore.userID, (id) => userStore.getDisplayName(id))
                : '',
            // 撤回预览文案已含操作者语义（"你撤回了…"），置 0 避免会话卡片再加 "xx:" 前缀；
            // 会话已无消息时同样置 0
            last_sender: latest && !isRecalled ? latest.fromUserId : 0,
        });
        if (updatedSession) {
            void sessionService.saveMany([toRaw(updatedSession)]);
        }
    }

    /**
     * 删除消息（纯本地，服务端无删除接口）。
     *
     * DB 侧在删行的同时记墓碑，避免翻页回源时被服务端重新下发。
     */
    async function deleteMessage(msg: IChatMessage): Promise<boolean> {
        const sessionKey = msg.sessionKey || sessionStore.currentSessionKey;
        const msgId = msg.msgId || '';
        const clientId = msg.clientId || '';
        if (!sessionKey || (!msgId && !clientId)) return false;

        // 删正在上传的消息：先掐断在途上传，否则上传完成后的回填会去更新一条已不存在的消息
        if (clientId) cancelUpload(clientId);

        const removedFromDb = await messageService.deleteMessage(sessionKey, msgId, clientId);
        // 即便 DB 未命中（如尚未落库的乐观消息）也要清内存，否则 UI 上残留
        const removedFromMemory = messageStore.removeMessage(msgId, clientId);
        if (!removedFromDb && !removedFromMemory) return false;

        await refreshSummaryAfterDelete(sessionKey);
        return true;
    }

    /**
     * 批量删除本地消息（并记墓碑），全部完成后按受影响的 sessionKey 仅重算一次会话预览。
     */
    async function deleteMessages(msgs: IChatMessage[]): Promise<number> {
        if (msgs.length === 0) return 0;

        let removedCount = 0;
        const affectedSessions = new Set<string>();

        for (const msg of msgs) {
            const sessionKey = msg.sessionKey || sessionStore.currentSessionKey;
            const msgId = msg.msgId || '';
            const clientId = msg.clientId || '';
            if (!sessionKey || (!msgId && !clientId)) continue;

            if (clientId) cancelUpload(clientId);

            const removedFromDb = await messageService.deleteMessage(sessionKey, msgId, clientId);
            const removedFromMemory = messageStore.removeMessage(msgId, clientId);
            if (removedFromDb || removedFromMemory) {
                removedCount++;
                affectedSessions.add(sessionKey);
            }
        }

        for (const key of affectedSessions) {
            await refreshSummaryAfterDelete(key);
        }

        return removedCount;
    }

    /**
     * 单条 / 逐条转发消息到一个或多个目标会话（复用已有 OSS URL，按时序串行发出）。
     */
    async function forwardMessages(
        sourceMessages: IChatMessage[],
        targets: ForwardTarget[],
        note?: string,
    ): Promise<{ sentCount: number; failedCount: number }> {
        const forwardable = sortMessagesForForward(sourceMessages.filter(canForwardMessage));
        if (forwardable.length === 0 || targets.length === 0) {
            return { sentCount: 0, failedCount: 0 };
        }

        const meId = userStore.getUserID();
        const noteText = (note ?? '').trim();
        let sentCount = 0;
        let failedCount = 0;

        for (const target of targets) {
            let session = sessionStore.getSession(target.sessionKey);
            if (!session) {
                session = sessionStore.upsertSession({
                    session_key: target.sessionKey,
                    type: target.sessionType,
                });
            }
            const sessionId = session?.session_id || '';

            if (target.sessionKey === sessionStore.currentSessionKey && messageStore.hasNewer) {
                await returnToLatest();
            }

            let lastMsg: IChatMessage | null = null;
            for (const source of forwardable) {
                const localMsg = buildForwardedLocalMsg(
                    source,
                    sessionId,
                    target.sessionKey,
                    target.sessionType,
                    meId,
                );
                if (!localMsg) {
                    failedCount++;
                    continue;
                }
                const storedMsg = messageStore.upsertMessage(localMsg);
                await deliverMessage(
                    storedMsg,
                    sessionId,
                    target.sessionKey,
                    target.sessionType,
                    meId,
                    undefined,
                    'forwardMessage',
                );
                if (storedMsg.status === ImTypes.MessageStatus.MESSAGE_STATUS_FAILED) {
                    failedCount++;
                } else {
                    sentCount++;
                }
                lastMsg = storedMsg;
            }

            if (noteText) {
                const { localMsg: noteLocal } = buildTextWsMessage(
                    noteText,
                    sessionId,
                    target.sessionKey,
                    target.sessionType,
                    meId,
                );
                const storedNote = messageStore.upsertMessage(noteLocal);
                await deliverMessage(
                    storedNote,
                    sessionId,
                    target.sessionKey,
                    target.sessionType,
                    meId,
                    undefined,
                    'forwardNote',
                );
                lastMsg = storedNote;
            }

            if (lastMsg) {
                refreshSessionSummary(target.sessionKey, lastMsg);
            }
        }

        return { sentCount, failedCount };
    }

    /**
     * 合并转发消息到一个或多个目标会话（将多条记录打包为 1 条聊天记录卡片发送，禁止嵌套）。
     */
    async function mergeForwardMessages(
        sourceMessages: IChatMessage[],
        title: string,
        targets: ForwardTarget[],
        resolveSender: (userId: number) => ForwardSenderInfo,
        note?: string,
    ): Promise<{ sentCount: number; failedCount: number }> {
        const forwardable = sortMessagesForForward(sourceMessages.filter(canForwardMessage));
        if (forwardable.length === 0 || targets.length === 0) {
            return { sentCount: 0, failedCount: 0 };
        }

        const meId = userStore.getUserID();
        const noteText = (note ?? '').trim();
        let sentCount = 0;
        let failedCount = 0;

        for (const target of targets) {
            let session = sessionStore.getSession(target.sessionKey);
            if (!session) {
                session = sessionStore.upsertSession({
                    session_key: target.sessionKey,
                    type: target.sessionType,
                });
            }
            const sessionId = session?.session_id || '';

            if (target.sessionKey === sessionStore.currentSessionKey && messageStore.hasNewer) {
                await returnToLatest();
            }

            const localMsg = buildMergedForwardLocalMsg(
                forwardable,
                title,
                sessionId,
                target.sessionKey,
                target.sessionType,
                meId,
                resolveSender,
            );
            if (!localMsg) {
                failedCount++;
                continue;
            }

            const storedMsg = messageStore.upsertMessage(localMsg);
            await deliverMessage(
                storedMsg,
                sessionId,
                target.sessionKey,
                target.sessionType,
                meId,
                undefined,
                'mergeForwardMessage',
            );

            let lastMsg: IChatMessage = storedMsg;
            if (storedMsg.status === ImTypes.MessageStatus.MESSAGE_STATUS_FAILED) {
                failedCount++;
            } else {
                sentCount++;
            }

            if (noteText) {
                const { localMsg: noteLocal } = buildTextWsMessage(
                    noteText,
                    sessionId,
                    target.sessionKey,
                    target.sessionType,
                    meId,
                );
                const storedNote = messageStore.upsertMessage(noteLocal);
                await deliverMessage(
                    storedNote,
                    sessionId,
                    target.sessionKey,
                    target.sessionType,
                    meId,
                    undefined,
                    'mergeForwardNote',
                );
                lastMsg = storedNote;
            }

            refreshSessionSummary(target.sessionKey, lastMsg);
        }

        return { sentCount, failedCount };
    }

    return {
        inputText,
        isSending,
        sendTextMessage,
        sendStickerMessage,
        sendImageMessage,
        sendAudioMessage,
        savingVoice,
        sendFileMessage,
        sendVideoMessage,
        resendMessage,
        loadMore,
        recallMessage,
        deleteMessage,
        deleteMessages,
        forwardMessages,
        mergeForwardMessages,
        recallingMsgIds,
        isRecalling,
    };
}
