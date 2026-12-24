/**
 * 消息构建器
 * 负责构建用于 WebSocket 发送的各类消息载荷，以及对应的本地占位消息
 */

import {
    ImTypes, IChatMessage,
    ILocalTextMessage, ILocalImageMessage, ILocalStickerMessage,
    ILocalVideoMessage, ILocalAudioMessage, ILocalFileMessage, ILocalForwardMessage,
    ForwardSnapshotItem,
} from '@shared/types';
import { getWsMessageVersion } from '@shared/config/websocket';
import { ulid } from 'ulid';
import { extractTargetIdFromSessionId } from './sessionUtils';
import type { StickerDetails } from '@shared/types/sticker';
import { stickerFields } from './messageSticker';

// ─── Content type definitions ────────────────────────────────────────────────

export interface ImageContent {
    url: string;
    thumbnailUrl?: string;
    localPath?: string;
    uploadProgress?: number;
    width?: number;
    height?: number;
    thumbnailWidth?: number;
    thumbnailHeight?: number;
    size?: number;
    format?: string;
    fileName?: string;
}

export interface FileContent {
    url: string;
    localPath?: string;
    uploadProgress?: number;
    fileName?: string;
    size?: number;
    format?: string;
}

export interface AudioContent {
    url: string;
    ext?: Record<string, string>;
    localPath?: string;      // 本地文件路径（发送时预览用）
    uploadProgress?: number;
    duration?: number;       // 时长（秒），发送时若获取不到填 0
    size?: number;
    format?: string;         // 音频 MIME 类型，如 audio/mp3
}

export interface VideoContent {
    url: string;
    localPath?: string;
    uploadProgress?: number;
    thumbnailUrl?: string;
    duration?: number;
    width?: number;
    height?: number;
    thumbnailWidth?: number;
    thumbnailHeight?: number;
    size?: number;
    format?: string;
    fileName?: string;
}

export interface ForwardContent {
    title: string;
    previewLines: string[];
    totalCount: number;
    items: ForwardSnapshotItem[];
}

// ─── Return type ─────────────────────────────────────────────────────────────

export interface WsMessageResult<T extends IChatMessage = IChatMessage> {
    msg: ImTypes.WSMessage;
    clientId: string;
    localMsg: T;
}

// ─── Shared base builder (private) ───────────────────────────────────────────

function buildBase(
    type: ImTypes.MessageType,
    sessionKey: string,
    sessionId: string,
    meId: number,
    existingClientId?: string,
    existingExt?: Record<string, string>
) {
    const clientId = existingClientId || ulid();

    const isGroupMsg = [
        ImTypes.MessageType.GROUP_TEXT,
        ImTypes.MessageType.GROUP_STICKER,
        ImTypes.MessageType.GROUP_IMAGE,
        ImTypes.MessageType.GROUP_VIDEO,
        ImTypes.MessageType.GROUP_FILE,
        ImTypes.MessageType.GROUP_AUDIO,
        ImTypes.MessageType.GROUP_FORWARD,
        ImTypes.MessageType.GROUP_OP_NOTIFICATION
    ].includes(type);

    let targetId: number;
    let targetType: ImTypes.TargetType;
    if (isGroupMsg) {
        targetType = ImTypes.TargetType.GROUP;
    } else {
        targetType = ImTypes.TargetType.USER;
    }

    targetId = extractTargetIdFromSessionId(sessionKey, meId) || 0;
    const normalizedExt = existingExt && Object.keys(existingExt).length > 0 ? { ...existingExt } : undefined;

    const baseMsg: ImTypes.BaseMessage = {
        msg_id: '',
        session_id: sessionId,
        session_key: sessionKey,
        from_user_id: meId,
        target: targetId,
        send_time: Date.now(),
        msg_seq: '0',
        status: ImTypes.MessageStatus.MESSAGE_STATUS_SENDING,
        client_id: clientId,
        ext: normalizedExt ? { ...normalizedExt } : {}
    };

    const wsMsg: ImTypes.WSMessage = {
        type,
        timestamp: Date.now(),
        version: getWsMessageVersion(),
        payload: new Uint8Array(),
        sender_id: 0,
        route_target: [targetId],
        route_target_type: targetType,
        // 服务端回填字段，客户端发送时置空占位
        msg_id: '',
        session_id: '',
        msg_seq: '0',
        deliver_to: [],
    };

    const commonFields = {
        msgId: '',
        sessionId: sessionId,
        sessionKey,
        fromUserId: meId,
        sendTime: baseMsg.send_time,
        seq: '0',
        status: ImTypes.MessageStatus.MESSAGE_STATUS_SENDING,
        isRead: true,
        clientId,
        preview: '',
        ext: normalizedExt,
    };

    return { clientId, baseMsg, wsMsg, commonFields };
}

// ─── Per-type builders ────────────────────────────────────────────────────────

/**
 * 根据已有的文本本地消息构建 WS 发送载荷
 */
export function buildTextWsPayload(
    localMsg: ILocalTextMessage,
    sessionId: string,
    sessionKey: string,
    sessionType: ImTypes.SessionType,
    meId: number
): ImTypes.WSMessage {
    const isGroup = sessionType === ImTypes.SessionType.SESSION_TYPE_GROUP;
    const type = isGroup ? ImTypes.MessageType.GROUP_TEXT : ImTypes.MessageType.CHAT_TEXT;
    const { baseMsg, wsMsg } = buildBase(type, sessionKey, sessionId, meId, localMsg.clientId, localMsg.ext);

    wsMsg.payload = ImTypes.TextMessage.encode({
        base: baseMsg,
        content: localMsg.content,
        at_list: localMsg.atList || [],
    }).finish();
    return wsMsg;
}

/**
 * 构建文本消息的 WS 包和占位本地消息
 */
export function buildTextWsMessage(
    content: string,
    sessionId: string,
    sessionKey: string,
    sessionType: ImTypes.SessionType,
    meId: number,
    ext?: Record<string, string>,
    atList?: ImTypes.AtInfo[]
): WsMessageResult<ILocalTextMessage> {
    const isGroup = sessionType === ImTypes.SessionType.SESSION_TYPE_GROUP;
    const type = isGroup ? ImTypes.MessageType.GROUP_TEXT : ImTypes.MessageType.CHAT_TEXT;
    const { clientId, commonFields } = buildBase(type, sessionKey, sessionId, meId, undefined, ext);

    // 仅群聊支持 @ 提及，私聊始终保持空列表
    const normalizedAtList = isGroup && Array.isArray(atList) && atList.length > 0
        ? atList.map(at => ({ ...at }))
        : [];
    const localMsg: ILocalTextMessage = { ...commonFields, type, content, atList: normalizedAtList };
    const msg = buildTextWsPayload(localMsg, sessionId, sessionKey, sessionType, meId);
    return { msg, clientId, localMsg };
}

export function buildStickerLocalMsg(
    sticker: StickerDetails,
    sessionId: string,
    sessionKey: string,
    sessionType: ImTypes.SessionType,
    meId: number,
    ext?: Record<string, string>,
): ILocalStickerMessage {
    const type = sessionType === ImTypes.SessionType.SESSION_TYPE_GROUP
        ? ImTypes.MessageType.GROUP_STICKER : ImTypes.MessageType.CHAT_STICKER;
    const { commonFields } = buildBase(type, sessionKey, sessionId, meId, undefined, ext);
    return { ...commonFields, type, ...stickerFields(sticker) };
}

function buildStickerWsPayload(
    localMsg: ILocalStickerMessage, sessionId: string, sessionKey: string, meId: number,
): ImTypes.WSMessage {
    const { baseMsg, wsMsg } = buildBase(localMsg.type, sessionKey, sessionId, meId, localMsg.clientId, localMsg.ext);
    const { packId, id, version, name } = localMsg.sticker;
    wsMsg.payload = ImTypes.StickerMessage.encode({
        base: baseMsg, pack_id: packId, sticker_id: id, version, name,
    }).finish();
    return wsMsg;
}

/**
 * 仅构建图片占位本地消息（不含 WS payload），用于上传前立即塞入 store 显示预览
 */
export function buildImageLocalMsg(
    content: ImageContent,
    sessionId: string,
    sessionKey: string,
    sessionType: ImTypes.SessionType,
    meId: number
): { clientId: string; localMsg: ILocalImageMessage } {
    const isGroup = sessionType === ImTypes.SessionType.SESSION_TYPE_GROUP;
    const type = isGroup ? ImTypes.MessageType.GROUP_IMAGE : ImTypes.MessageType.CHAT_IMAGE;
    const { clientId, commonFields } = buildBase(type, sessionKey, sessionId, meId);

    const localMsg: ILocalImageMessage = {
        ...commonFields,
        type,
        url: content.url,
        localPath: content.localPath,
        thumbnailUrl: content.thumbnailUrl,
        uploadProgress: content.uploadProgress,
        width: content.width || 0,
        height: content.height || 0,
        thumbnailWidth: content.thumbnailWidth || 0,
        thumbnailHeight: content.thumbnailHeight || 0,
        size: content.size || 0,
        format: content.format || '',
        fileName: content.fileName || ''
    };
    return { clientId, localMsg };
}

/**
 * 根据已有的图片本地消息（clientId）和最终 OSS URL 构建 WS 发送载荷
 * 用于上传完成后发送 WebSocket 消息
 */
export function buildImageWsPayload(
    localMsg: ILocalImageMessage,
    ossUrl: string,
    sessionId: string,
    sessionKey: string,
    sessionType: ImTypes.SessionType,
    meId: number
): ImTypes.WSMessage {
    const isGroup = sessionType === ImTypes.SessionType.SESSION_TYPE_GROUP;
    const type = isGroup ? ImTypes.MessageType.GROUP_IMAGE : ImTypes.MessageType.CHAT_IMAGE;
    const { baseMsg, wsMsg } = buildBase(type, sessionKey, sessionId, meId, localMsg.clientId);

    wsMsg.payload = ImTypes.ImageMessage.encode({
        base: baseMsg,
        url: ossUrl,
        thumbnail_url: '',
        width: localMsg.width || 0,
        height: localMsg.height || 0,
        thumbnail_width: localMsg.thumbnailWidth || 0,
        thumbnail_height: localMsg.thumbnailHeight || 0,
        size: localMsg.size || 0,
        format: localMsg.format || '',
        file_name: localMsg.fileName || ''
    }).finish();

    return wsMsg;
}

/**
 * 仅构建文件占位本地消息（不含 WS payload），用于上传前立即塞入 store 显示占位
 */
export function buildFileLocalMsg(
    content: FileContent,
    sessionId: string,
    sessionKey: string,
    sessionType: ImTypes.SessionType,
    meId: number
): { clientId: string; localMsg: ILocalFileMessage } {
    const isGroup = sessionType === ImTypes.SessionType.SESSION_TYPE_GROUP;
    const type = isGroup ? ImTypes.MessageType.GROUP_FILE : ImTypes.MessageType.CHAT_FILE;
    const { clientId, commonFields } = buildBase(type, sessionKey, sessionId, meId);

    const localMsg: ILocalFileMessage = {
        ...commonFields,
        type,
        url: content.url,
        localPath: content.localPath,
        uploadProgress: content.uploadProgress,
        fileName: content.fileName || '',
        size: content.size || 0,
        format: content.format || '',
    };
    return { clientId, localMsg };
}

/**
 * 根据已有的文件本地消息和最终 OSS URL 构建 WS 发送载荷
 * 用于上传完成后发送 WebSocket 消息
 */
export function buildFileWsPayload(
    localMsg: ILocalFileMessage,
    ossUrl: string,
    sessionId: string,
    sessionKey: string,
    sessionType: ImTypes.SessionType,
    meId: number
): ImTypes.WSMessage {
    const isGroup = sessionType === ImTypes.SessionType.SESSION_TYPE_GROUP;
    const type = isGroup ? ImTypes.MessageType.GROUP_FILE : ImTypes.MessageType.CHAT_FILE;
    const { baseMsg, wsMsg } = buildBase(type, sessionKey, sessionId, meId, localMsg.clientId);

    wsMsg.payload = ImTypes.FileMessage.encode({
        base: baseMsg,
        url: ossUrl,
        file_name: localMsg.fileName || '',
        size: localMsg.size || 0,
        format: localMsg.format || '',
        md5: ''
    }).finish();

    return wsMsg;
}

/**
 * 仅构建音频占位本地消息（不含 WS payload）
 */
export function buildAudioLocalMsg(
    content: AudioContent,
    sessionId: string,
    sessionKey: string,
    sessionType: ImTypes.SessionType,
    meId: number
): { clientId: string; localMsg: ILocalAudioMessage } {
    const isGroup = sessionType === ImTypes.SessionType.SESSION_TYPE_GROUP;
    const type = isGroup ? ImTypes.MessageType.GROUP_AUDIO : ImTypes.MessageType.CHAT_AUDIO;
    const { clientId, commonFields } = buildBase(type, sessionKey, sessionId, meId, undefined, content.ext);

    const localMsg: ILocalAudioMessage = {
        ...commonFields,
        type,
        url: content.url,
        localPath: content.localPath,
        uploadProgress: content.uploadProgress,
        duration: content.duration || 0,
        size: content.size || 0,
        format: content.format || '',
    };
    return { clientId, localMsg };
}

/**
 * 根据已有的音频本地消息和最终 OSS URL 构建 WS 发送载荷
 */
export function buildAudioWsPayload(
    localMsg: ILocalAudioMessage,
    ossUrl: string,
    sessionId: string,
    sessionKey: string,
    sessionType: ImTypes.SessionType,
    meId: number
): ImTypes.WSMessage {
    const isGroup = sessionType === ImTypes.SessionType.SESSION_TYPE_GROUP;
    const type = isGroup ? ImTypes.MessageType.GROUP_AUDIO : ImTypes.MessageType.CHAT_AUDIO;
    const { baseMsg, wsMsg } = buildBase(type, sessionKey, sessionId, meId, localMsg.clientId, localMsg.ext);

    wsMsg.payload = ImTypes.AudioMessage.encode({
        base: baseMsg,
        url: ossUrl,
        duration: localMsg.duration || 0,
        size: localMsg.size || 0,
        format: localMsg.format || '',
        is_read: false,
    }).finish();

    return wsMsg;
}

/**
 * 构建音频消息的 WS 包和占位本地消息
 * content.url 为空时表示占位消息（上传前），有值时表示结果消息（上传后）
 */
export function buildAudioWsMessage(
    content: AudioContent,
    sessionId: string,
    sessionKey: string,
    sessionType: ImTypes.SessionType,
    meId: number
): WsMessageResult<ILocalAudioMessage> {
    const { clientId, localMsg } = buildAudioLocalMsg(content, sessionId, sessionKey, sessionType, meId);
    const msg = buildAudioWsPayload(localMsg, content.url, sessionId, sessionKey, sessionType, meId);
    return { msg, clientId, localMsg };
}

/**
 * 仅构建视频占位本地消息（不含 WS payload），用于上传前立即塞入 store 显示预览
 */
export function buildVideoLocalMsg(
    content: VideoContent,
    sessionId: string,
    sessionKey: string,
    sessionType: ImTypes.SessionType,
    meId: number
): { clientId: string; localMsg: ILocalVideoMessage } {
    const isGroup = sessionType === ImTypes.SessionType.SESSION_TYPE_GROUP;
    const type = isGroup ? ImTypes.MessageType.GROUP_VIDEO : ImTypes.MessageType.CHAT_VIDEO;
    const { clientId, commonFields } = buildBase(type, sessionKey, sessionId, meId);

    const localMsg: ILocalVideoMessage = {
        ...commonFields,
        type,
        url: content.url,
        localPath: content.localPath,
        uploadProgress: content.uploadProgress,
        thumbnailUrl: content.thumbnailUrl,
        duration: content.duration || 0,
        width: content.width || 0,
        height: content.height || 0,
        size: content.size || 0,
        format: content.format || '',
        fileName: content.fileName || '',
        thumbnailHeight: content.thumbnailHeight || 0,
        thumbnailWidth: content.thumbnailWidth || 0,
    };
    return { clientId, localMsg };
}

/**
 * 根据已有的视频本地消息和最终 OSS URL 构建 WS 发送载荷
 * 用于上传完成后发送 WebSocket 消息
 */
export function buildVideoWsPayload(
    localMsg: ILocalVideoMessage,
    ossUrl: string,
    sessionId: string,
    sessionKey: string,
    sessionType: ImTypes.SessionType,
    meId: number
): ImTypes.WSMessage {
    const isGroup = sessionType === ImTypes.SessionType.SESSION_TYPE_GROUP;
    const type = isGroup ? ImTypes.MessageType.GROUP_VIDEO : ImTypes.MessageType.CHAT_VIDEO;
    const { baseMsg, wsMsg } = buildBase(type, sessionKey, sessionId, meId, localMsg.clientId);

    wsMsg.payload = ImTypes.VideoMessage.encode({
        base: baseMsg,
        url: ossUrl,
        thumbnail_url: '',
        thumbnail_width: localMsg.thumbnailWidth || 0,
        thumbnail_height: localMsg.thumbnailHeight || 0,
        duration: localMsg.duration || 0,
        width: localMsg.width || 0,
        height: localMsg.height || 0,
        size: localMsg.size || 0,
        format: localMsg.format || '',
        file_name: localMsg.fileName || '',
    }).finish();

    return wsMsg;
}

/**
 * 构建合并转发聊天记录的本地占位消息
 */
export function buildForwardLocalMsg(
    content: ForwardContent,
    sessionId: string,
    sessionKey: string,
    sessionType: ImTypes.SessionType,
    meId: number
): { clientId: string; localMsg: ILocalForwardMessage } {
    const isGroup = sessionType === ImTypes.SessionType.SESSION_TYPE_GROUP;
    const type = isGroup ? ImTypes.MessageType.GROUP_FORWARD : ImTypes.MessageType.CHAT_FORWARD;
    const { clientId, commonFields } = buildBase(type, sessionKey, sessionId, meId);

    const localMsg: ILocalForwardMessage = {
        ...commonFields,
        type,
        title: content.title,
        previewLines: content.previewLines,
        totalCount: content.totalCount,
        items: content.items,
    };
    return { clientId, localMsg };
}

/**
 * 根据已有的合并转发本地消息构建 WS 发送载荷
 */
export function buildForwardWsPayload(
    localMsg: ILocalForwardMessage,
    sessionId: string,
    sessionKey: string,
    sessionType: ImTypes.SessionType,
    meId: number
): ImTypes.WSMessage {
    const isGroup = sessionType === ImTypes.SessionType.SESSION_TYPE_GROUP;
    const type = isGroup ? ImTypes.MessageType.GROUP_FORWARD : ImTypes.MessageType.CHAT_FORWARD;
    const { baseMsg, wsMsg } = buildBase(type, sessionKey, sessionId, meId, localMsg.clientId, localMsg.ext);

    wsMsg.payload = ImTypes.ForwardMessage.encode({
        base: baseMsg,
        title: localMsg.title,
        preview_lines: localMsg.previewLines,
        total_count: localMsg.totalCount,
        items: localMsg.items.map(item => ({
            sender_id: item.senderId,
            sender_name: item.senderName,
            sender_avatar: item.senderAvatar || '',
            send_time: item.sendTime,
            msg_type: item.msgType,
            content: item.content,
            media_url: item.mediaUrl || '',
            meta: item.meta || {},
        })),
    }).finish();

    return wsMsg;
}

/**
 * 根据任意已有的本地消息对象构建对应的 WS 发送载荷（供发送/重发统一调用）
 */
export function buildWsPayloadFromLocalMsg(
    localMsg: IChatMessage,
    sessionId: string,
    sessionKey: string,
    sessionType: ImTypes.SessionType,
    meId: number
): ImTypes.WSMessage | null {
    switch (localMsg.type) {
        case ImTypes.MessageType.CHAT_TEXT:
        case ImTypes.MessageType.GROUP_TEXT:
            return buildTextWsPayload(localMsg, sessionId, sessionKey, sessionType, meId);
        case ImTypes.MessageType.CHAT_STICKER:
        case ImTypes.MessageType.GROUP_STICKER:
            return buildStickerWsPayload(localMsg, sessionId, sessionKey, meId);
        case ImTypes.MessageType.CHAT_IMAGE:
        case ImTypes.MessageType.GROUP_IMAGE:
            return buildImageWsPayload(localMsg, localMsg.url, sessionId, sessionKey, sessionType, meId);
        case ImTypes.MessageType.CHAT_FILE:
        case ImTypes.MessageType.GROUP_FILE:
            return buildFileWsPayload(localMsg, localMsg.url, sessionId, sessionKey, sessionType, meId);
        case ImTypes.MessageType.CHAT_VIDEO:
        case ImTypes.MessageType.GROUP_VIDEO:
            return buildVideoWsPayload(localMsg, localMsg.url, sessionId, sessionKey, sessionType, meId);
        case ImTypes.MessageType.CHAT_AUDIO:
        case ImTypes.MessageType.GROUP_AUDIO:
            return buildAudioWsPayload(localMsg, localMsg.url, sessionId, sessionKey, sessionType, meId);
        case ImTypes.MessageType.CHAT_FORWARD:
        case ImTypes.MessageType.GROUP_FORWARD:
            return buildForwardWsPayload(localMsg, sessionId, sessionKey, sessionType, meId);
        default:
            return null;
    }
}
