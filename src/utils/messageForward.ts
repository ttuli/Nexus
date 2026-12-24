import { MESSAGE_FORWARD_CONFIG } from '@shared/config/message';
import { ImTypes } from '@shared/types';
import { MESSAGE_EXT_QUOTE_KEY } from '@shared/types/chatMessage';
import type {
    ForwardSnapshotItem,
    IChatMessage,
    ILocalFileMessage,
    ILocalForwardMessage,
    ILocalImageMessage,
    ILocalTextMessage,
    ILocalVideoMessage,
} from '@shared/types/chatMessage';
import { seqCompare, seqPositive } from '@shared/utils/seq';
import { isSystemOrRecalled } from '@/src/composables/useMessageContextMenu';
import {
    buildFileLocalMsg,
    buildForwardLocalMsg,
    buildImageLocalMsg,
    buildStickerLocalMsg,
    buildTextWsMessage,
    buildVideoLocalMsg,
} from './messageBuilder';
import { getLastContent } from './messageConverter';
import { stickerPayload } from './messageSticker';

export interface ForwardTarget {
    sessionKey: string;
    sessionType: ImTypes.SessionType;
    targetId: number;
    name: string;
}

export interface ForwardSenderInfo {
    name: string;
    avatar?: string;
}

/**
 * 与 MessageList 虚拟列表一致的消息选择主键
 */
export function getMessageSelectionKey(msg: IChatMessage): string {
    return msg.clientId || msg.msgId;
}

/**
 * 是否允许在多选模式中被勾选（排除系统通知与已撤回消息；发送失败消息允许选中用于批量删除）
 */
export function canSelectMessage(msg: IChatMessage): boolean {
    return !isSystemOrRecalled(msg);
}

/**
 * 是否允许转发：已落库、非发送中/失败、非系统/撤回，且媒体消息具备网络 URL。
 * 注：CHAT_CALL 通话记录（不论已接通/已拒绝/已取消/未接）及 CHAT_AUDIO / GROUP_AUDIO 语音消息均不可转发，
 * 仅允许在多选中勾选删除。
 */
export function canForwardMessage(msg: IChatMessage): boolean {
    if (!canSelectMessage(msg)) return false;
    if (!msg.msgId) return false;
    if (
        msg.status === ImTypes.MessageStatus.MESSAGE_STATUS_FAILED
        || (msg.status === ImTypes.MessageStatus.MESSAGE_STATUS_SENDING && !seqPositive(msg.seq))
    ) {
        return false;
    }

    switch (msg.type) {
        case ImTypes.MessageType.CHAT_STICKER:
        case ImTypes.MessageType.GROUP_STICKER:
            return !!stickerPayload(msg.sticker) && !!msg.sticker.name;
        case ImTypes.MessageType.CHAT_TEXT:
        case ImTypes.MessageType.GROUP_TEXT:
            return Boolean((msg as ILocalTextMessage).content?.trim());
        case ImTypes.MessageType.CHAT_IMAGE:
        case ImTypes.MessageType.GROUP_IMAGE:
            return Boolean((msg as ILocalImageMessage).url);
        case ImTypes.MessageType.CHAT_VIDEO:
        case ImTypes.MessageType.GROUP_VIDEO:
            return Boolean((msg as ILocalVideoMessage).url);
        case ImTypes.MessageType.CHAT_FILE:
        case ImTypes.MessageType.GROUP_FILE:
            return Boolean((msg as ILocalFileMessage).url);
        case ImTypes.MessageType.CHAT_FORWARD:
        case ImTypes.MessageType.GROUP_FORWARD:
            return Array.isArray((msg as ILocalForwardMessage).items) && (msg as ILocalForwardMessage).items.length > 0;
        default:
            return false;
    }
}

/**
 * 按会话内时序升序排列待转发消息（优先 Lamport seq，兜底 sendTime）
 */
export function sortMessagesForForward(msgs: IChatMessage[]): IChatMessage[] {
    return [...msgs].sort((a, b) => {
        if (seqPositive(a.seq) && seqPositive(b.seq)) {
            const cmp = seqCompare(a.seq, b.seq);
            if (cmp !== 0) return cmp;
        }
        return (a.sendTime || 0) - (b.sendTime || 0);
    });
}

/**
 * 根据原消息克隆出目标会话的新本地消息（单条/逐条转发）：
 * - 重新生成 clientId，清空 msgId/seq
 * - 自动映射 CHAT_* ↔ GROUP_*
 * - 仅保留贴纸标识，剥离引用卡片、清空 atList、不携带本机 localPath/uploadProgress
 */
export function buildForwardedLocalMsg(
    source: IChatMessage,
    targetSessionId: string,
    targetSessionKey: string,
    targetSessionType: ImTypes.SessionType,
    meId: number,
): IChatMessage | null {
    if (!canForwardMessage(source)) return null;

    switch (source.type) {
        case ImTypes.MessageType.CHAT_STICKER:
        case ImTypes.MessageType.GROUP_STICKER:
            return buildStickerLocalMsg(source.sticker, targetSessionId, targetSessionKey, targetSessionType, meId);
        case ImTypes.MessageType.CHAT_TEXT:
        case ImTypes.MessageType.GROUP_TEXT: {
            const src = source as ILocalTextMessage;
            const { localMsg } = buildTextWsMessage(
                src.content,
                targetSessionId,
                targetSessionKey,
                targetSessionType,
                meId,
            );
            return localMsg;
        }
        case ImTypes.MessageType.CHAT_IMAGE:
        case ImTypes.MessageType.GROUP_IMAGE: {
            const src = source as ILocalImageMessage;
            if (!src.url) return null;
            const { localMsg } = buildImageLocalMsg(
                {
                    url: src.url,
                    thumbnailUrl: src.thumbnailUrl,
                    width: src.width,
                    height: src.height,
                    thumbnailWidth: src.thumbnailWidth,
                    thumbnailHeight: src.thumbnailHeight,
                    size: src.size,
                    format: src.format,
                    fileName: src.fileName,
                },
                targetSessionId,
                targetSessionKey,
                targetSessionType,
                meId,
            );
            return localMsg;
        }
        case ImTypes.MessageType.CHAT_VIDEO:
        case ImTypes.MessageType.GROUP_VIDEO: {
            const src = source as ILocalVideoMessage;
            if (!src.url) return null;
            const { localMsg } = buildVideoLocalMsg(
                {
                    url: src.url,
                    thumbnailUrl: src.thumbnailUrl,
                    duration: src.duration,
                    width: src.width,
                    height: src.height,
                    thumbnailWidth: src.thumbnailWidth,
                    thumbnailHeight: src.thumbnailHeight,
                    size: src.size,
                    format: src.format,
                    fileName: src.fileName,
                },
                targetSessionId,
                targetSessionKey,
                targetSessionType,
                meId,
            );
            return localMsg;
        }
        case ImTypes.MessageType.CHAT_FILE:
        case ImTypes.MessageType.GROUP_FILE: {
            const src = source as ILocalFileMessage;
            if (!src.url) return null;
            const { localMsg } = buildFileLocalMsg(
                {
                    url: src.url,
                    fileName: src.fileName,
                    size: src.size,
                    format: src.format,
                },
                targetSessionId,
                targetSessionKey,
                targetSessionType,
                meId,
            );
            return localMsg;
        }
        case ImTypes.MessageType.CHAT_FORWARD:
        case ImTypes.MessageType.GROUP_FORWARD: {
            const src = source as ILocalForwardMessage;
            if (!src.items?.length) return null;
            const { localMsg } = buildForwardLocalMsg(
                {
                    title: src.title,
                    previewLines: [...src.previewLines],
                    totalCount: src.totalCount || src.items.length,
                    items: src.items.map(item => {
                        // 再次转发其他端生成的记录时，也不要带出引用快照。
                        const meta = item.meta && { ...item.meta };
                        if (meta) delete meta[MESSAGE_EXT_QUOTE_KEY];
                        return { ...item, meta };
                    }),
                },
                targetSessionId,
                targetSessionKey,
                targetSessionType,
                meId,
            );
            return localMsg;
        }
        default:
            return null;
    }
}

/**
 * 构建合并转发卡片标题
 */
export function buildMergeForwardTitle(
    sessionType: ImTypes.SessionType,
    meName: string,
    peerName: string,
): string {
    if (sessionType === ImTypes.SessionType.SESSION_TYPE_GROUP) {
        return '群聊的聊天记录';
    }
    const left = meName.trim() || '我';
    const right = peerName.trim() || '对方';
    return `${left}和${right}的聊天记录`;
}

function toMetaRecord(entries: Record<string, string | number | undefined>): Record<string, string> | undefined {
    const out: Record<string, string> = {};
    for (const [key, val] of Object.entries(entries)) {
        if (val === undefined || val === null || val === '' || val === 0) continue;
        out[key] = String(val);
    }
    return Object.keys(out).length > 0 ? out : undefined;
}

/**
 * 将选中的多条消息打包为单条合并转发聊天记录消息。
 * 禁止嵌套：若其中包含聊天记录卡片，折叠为纯文本 "[聊天记录]" 展示。
 */
export function buildMergedForwardLocalMsg(
    sourceMessages: IChatMessage[],
    title: string,
    targetSessionId: string,
    targetSessionKey: string,
    targetSessionType: ImTypes.SessionType,
    meId: number,
    resolveSender: (userId: number) => ForwardSenderInfo,
): ILocalForwardMessage | null {
    const ordered = sortMessagesForForward(sourceMessages.filter(canForwardMessage));
    if (ordered.length === 0) return null;

    const items: ForwardSnapshotItem[] = [];
    const previewLines: string[] = [];

    for (const msg of ordered) {
        const sender = resolveSender(msg.fromUserId);
        const senderName = sender.name.trim() || `用户${msg.fromUserId}`;
        const senderAvatar = sender.avatar || undefined;
        const sendTime = msg.sendTime || Date.now();

        let item: ForwardSnapshotItem | null = null;
        let previewSummary = '';

        switch (msg.type) {
            case ImTypes.MessageType.CHAT_STICKER:
            case ImTypes.MessageType.GROUP_STICKER: {
                const { packId, id, version } = msg.sticker;
                item = {
                    senderId: msg.fromUserId,
                    senderName,
                    senderAvatar,
                    sendTime,
                    msgType: ImTypes.MessageType.CHAT_STICKER,
                    content: msg.content,
                    meta: { packId, stickerId: id, version: String(version) },
                };
                previewSummary = msg.content;
                break;
            }
            case ImTypes.MessageType.CHAT_TEXT:
            case ImTypes.MessageType.GROUP_TEXT: {
                const rawText = (msg as ILocalTextMessage).content || '';
                const content = rawText.length > MESSAGE_FORWARD_CONFIG.maxMergeItemTextLength
                    ? `${rawText.slice(0, MESSAGE_FORWARD_CONFIG.maxMergeItemTextLength)}…`
                    : rawText;
                item = {
                    senderId: msg.fromUserId,
                    senderName,
                    senderAvatar,
                    sendTime,
                    msgType: ImTypes.MessageType.CHAT_TEXT,
                    content,
                };
                const singleLine = content.replace(/\s+/g, ' ').trim();
                previewSummary = singleLine.length > MESSAGE_FORWARD_CONFIG.maxMergePreviewLineLength
                    ? `${singleLine.slice(0, MESSAGE_FORWARD_CONFIG.maxMergePreviewLineLength)}…`
                    : singleLine;
                break;
            }
            case ImTypes.MessageType.CHAT_IMAGE:
            case ImTypes.MessageType.GROUP_IMAGE: {
                const img = msg as ILocalImageMessage;
                item = {
                    senderId: msg.fromUserId,
                    senderName,
                    senderAvatar,
                    sendTime,
                    msgType: ImTypes.MessageType.CHAT_IMAGE,
                    content: '[图片]',
                    mediaUrl: img.url,
                    meta: toMetaRecord({
                        width: img.width,
                        height: img.height,
                        size: img.size,
                        format: img.format,
                        fileName: img.fileName,
                    }),
                };
                previewSummary = '[图片]';
                break;
            }
            case ImTypes.MessageType.CHAT_VIDEO:
            case ImTypes.MessageType.GROUP_VIDEO: {
                const video = msg as ILocalVideoMessage;
                item = {
                    senderId: msg.fromUserId,
                    senderName,
                    senderAvatar,
                    sendTime,
                    msgType: ImTypes.MessageType.CHAT_VIDEO,
                    content: '[视频]',
                    mediaUrl: video.url,
                    meta: toMetaRecord({
                        width: video.width,
                        height: video.height,
                        duration: video.duration,
                        size: video.size,
                        format: video.format,
                        fileName: video.fileName,
                    }),
                };
                previewSummary = '[视频]';
                break;
            }
            case ImTypes.MessageType.CHAT_FILE:
            case ImTypes.MessageType.GROUP_FILE: {
                const file = msg as ILocalFileMessage;
                item = {
                    senderId: msg.fromUserId,
                    senderName,
                    senderAvatar,
                    sendTime,
                    msgType: ImTypes.MessageType.CHAT_FILE,
                    content: file.fileName || '[文件]',
                    mediaUrl: file.url,
                    meta: toMetaRecord({
                        fileName: file.fileName,
                        size: file.size,
                        format: file.format,
                    }),
                };
                previewSummary = file.fileName ? `[文件] ${file.fileName}` : '[文件]';
                break;
            }
            case ImTypes.MessageType.CHAT_FORWARD:
            case ImTypes.MessageType.GROUP_FORWARD: {
                // 禁止嵌套：仅保留 "[聊天记录]" 纯文本展示
                item = {
                    senderId: msg.fromUserId,
                    senderName,
                    senderAvatar,
                    sendTime,
                    msgType: ImTypes.MessageType.CHAT_TEXT,
                    content: '[聊天记录]',
                };
                previewSummary = '[聊天记录]';
                break;
            }
            default:
                break;
        }

        if (!item) continue;
        items.push(item);
        if (previewLines.length < MESSAGE_FORWARD_CONFIG.maxMergePreviewLines) {
            previewLines.push(`${senderName}: ${previewSummary}`);
        }
    }

    if (items.length === 0) return null;

    const { localMsg } = buildForwardLocalMsg(
        {
            title: title.trim() || '聊天记录',
            previewLines,
            totalCount: items.length,
            items,
        },
        targetSessionId,
        targetSessionKey,
        targetSessionType,
        meId,
    );
    return localMsg;
}

/**
 * 构建转发确认弹窗底部展示的摘要文案
 */
export function buildForwardPreviewText(
    msgs: IChatMessage[],
    meId?: number,
    getUserName?: (id: number) => string,
    options?: { mode?: 'single' | 'merge'; title?: string },
): string {
    if (options?.mode === 'merge') {
        return `[聊天记录] ${options.title || '聊天记录'}`;
    }
    if (msgs.length === 0) return '';
    if (msgs.length === 1) {
        const raw = getLastContent(msgs[0], meId, getUserName).replace(/\s+/g, ' ').trim();
        return raw.length > MESSAGE_FORWARD_CONFIG.maxPreviewLength
            ? `${raw.slice(0, MESSAGE_FORWARD_CONFIG.maxPreviewLength)}…`
            : raw;
    }
    return `[逐条转发] 共 ${msgs.length} 条消息`;
}
