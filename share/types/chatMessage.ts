import { MessageType, MessageStatus, AtInfo, GroupOperationType } from './proto';
import type { StickerDetails, StickerPayload } from './sticker';

/** BaseMessage.ext 中承载消息引用快照的键名 */
export const MESSAGE_EXT_QUOTE_KEY = 'reply';

/** 消息引用快照（序列化为 JSON 存于 BaseMessage.ext.reply） */
export interface QuotePayload {
    /** 被引用消息的 msgId（用于跳转定位与撤回匹配） */
    msgId: string;
    /** 被引用消息的 Lamport seq（用于跨页跳转窗口锚点） */
    seq: string;
    /** 被引用消息的发送者 ID（展示时优先取最新昵称） */
    fromUserId: number;
    /** 发送时快照的发送者昵称（查不到用户时兜底） */
    senderName: string;
    /** 被引用消息的类型 */
    type: MessageType;
    /** 截断后的消息预览摘要 */
    summary: string;
    /** 图片/视频缩略图地址（可选，供引用卡片展示小图） */
    thumbUrl?: string;
    /** 引用贴纸时仅带标识，在接收端查找静态预览。 */
    sticker?: StickerPayload;
}

/**
 * 基础消息结构 (本地扁平化)
 * 对应 proto 中的 BaseMessage，但为了方便使用，将其字段提升到顶级
 */
export interface ILocalMessageBase {
    // 基础字段 (来自 BaseMessage)
    msgId: string;           // 消息ID (int64 转 string)
    sessionId: string;       // 会话ID
    sessionKey?: string;        // 前端会话 Key (用于标识没有 ID 的会话)
    fromUserId: number;      // 发送者ID
    sendTime: number;        // 发送时间
    seq: string;             // 消息序号 (Lamport, uint64 超出 JS 安全整数，以 string 承载)
    status: MessageStatus;   // 消息状态
    // 客户端/本地 额外字段
    clientId?: string;       // 客户端ID
    ext?: Record<string, string>; // 扩展字段 (Map<string, string>)

    // 本地特有状态
    isRead: boolean;         // 是否已读
}

/**
 * 文本消息
 */
export interface ILocalTextMessage extends ILocalMessageBase {
    type: MessageType.CHAT_TEXT | MessageType.GROUP_TEXT;
    content: string;
    atList?: AtInfo[];
}

/** content 仅用于会话摘要、关键词检索与缺失资源时的显示。 */
export interface ILocalStickerMessage extends ILocalMessageBase {
    type: MessageType.CHAT_STICKER | MessageType.GROUP_STICKER;
    sticker: StickerDetails;
    content: string;
}

/**
 * 图片消息
 */
export interface ILocalImageMessage extends ILocalMessageBase {
    type: MessageType.CHAT_IMAGE | MessageType.GROUP_IMAGE;
    url: string;            // OSS 网络地址（上传完成后填充）
    localPath?: string;     // 本地文件路径（发送时预览用）
    uploadProgress?: number; // 上传进度 0-100，上传完成后 undefined
    thumbnailUrl?: string;
    width: number;
    height: number;
    thumbnailWidth?: number;
    thumbnailHeight?: number;
    size: number;
    format: string;
    fileName?: string;
}

/**
 * 视频消息
 */
export interface ILocalVideoMessage extends ILocalMessageBase {
    type: MessageType.CHAT_VIDEO | MessageType.GROUP_VIDEO;
    url: string;
    localPath?: string;      // 本地文件路径（发送时预览用）
    uploadProgress?: number; // 上传进度 0-100，上传完成后 undefined
    thumbnailUrl?: string;
    duration: number;
    width: number;
    height: number;
    thumbnailWidth?: number;
    thumbnailHeight?: number;
    size: number;
    format: string;
    fileName: string;
}

/**
 * 音频消息
 */
export interface ILocalAudioMessage extends ILocalMessageBase {
    type: MessageType.CHAT_AUDIO | MessageType.GROUP_AUDIO;
    url: string;
    localPath?: string;      // 本地文件路径（发送时预览用）
    uploadProgress?: number; // 上传进度 0-100，上传完成后 undefined
    duration: number;
    /** 当前账号在本机是否播放过，与会话已读游标无关。 */
    isPlayed?: boolean;
    size?: number;
    format?: string;
}

/**
 * 文件消息
 */
export interface ILocalFileMessage extends ILocalMessageBase {
    type: MessageType.CHAT_FILE | MessageType.GROUP_FILE;
    url: string;            // OSS 网络地址（上传完成后填充）
    localPath?: string;     // 本地文件路径（发送时预览用）
    uploadProgress?: number; // 上传进度 0-100，上传完成后 undefined
    fileName: string;
    size: number;
    format?: string;
}

/**
 * 系统消息 (用于群组通知、消息撤回等系统级提示)
 */
export interface ILocalSystemMessage extends ILocalMessageBase {
    type:
    | MessageType.MSG_OP_RECALL
    | MessageType.GROUP_OP_NOTIFICATION;

    // 可能包含直接显示的文本 (如撤回消息时的 "xxx撤回了一条消息")
    content?: string;

    // 群组操作相关字段
    opType?: GroupOperationType;
    groupId?: number;
    targetIds?: number[];
    reason?: string;
}

/**
 * 通话记录（CHAT_CALL）
 *
 * 由服务端在通话终态铸造，一通电话只有一条，客户端不产生本地乐观副本。
 * `fromUserId` 恒为**主叫**，客户端据此判断展示视角（我方「已取消」/ 对方「未接来电」）。
 */
export interface ILocalCallMessage extends ILocalMessageBase {
    type: MessageType.CHAT_CALL;
    callId: string;
    /** call.CallMediaType：0=语音 1=视频 */
    mediaType: number;
    /** call.CallEndReason */
    endReason: number;
    /** 通话秒数，仅 COMPLETED 有意义 */
    duration: number;
}

export interface ForwardSnapshotItem {
    senderId: number;
    senderName: string;
    senderAvatar?: string;
    sendTime: number;
    msgType: MessageType;
    content: string;
    mediaUrl?: string;
    meta?: Record<string, string>;
}

/**
 * 合并转发聊天记录消息 (CHAT_FORWARD / GROUP_FORWARD)
 */
export interface ILocalForwardMessage extends ILocalMessageBase {
    type: MessageType.CHAT_FORWARD | MessageType.GROUP_FORWARD;
    title: string;
    previewLines: string[];
    totalCount: number;
    items: ForwardSnapshotItem[];
}

/**
 * 联合类型：聊天消息
 */
export type IChatMessage =
    | ILocalTextMessage
    | ILocalStickerMessage
    | ILocalImageMessage
    | ILocalVideoMessage
    | ILocalAudioMessage
    | ILocalFileMessage
    | ILocalCallMessage
    | ILocalForwardMessage
    | ILocalSystemMessage;
// 未来可扩展其他类型

/**
 * 历史消息窗口的类型筛选，语音消息与通话记录分开。
 */
export type HistoryMessageCategory = 'text' | 'sticker' | 'call' | 'image' | 'file' | 'video' | 'audio';

/**
 * 本地历史消息检索条件（历史消息窗口用，只查本地 SQLite）
 */
export interface LocalHistoryQuery {
    /** 排他上界：返回 seq < beforeSeq 中最新的 limit 条（往更早翻）；与 afterSeq 都为空时取最新一页 */
    beforeSeq?: string;
    /** 排他下界：返回 seq > afterSeq 中最早的 limit 条（往更新翻）；与 beforeSeq 同时给出时以 afterSeq 为准 */
    afterSeq?: string;
    /** 最多返回条数 */
    limit: number;
    /** 只看这一类消息；为空不限类型 */
    category?: HistoryMessageCategory;
    /** 关键词：匹配文本正文、贴纸摘要，以及文件、图片、视频的文件名（英文不区分大小写） */
    keyword?: string;
}

/**
 * 辅助函数：将 Proto 消息转为本地结构
 */
// (具体转换逻辑可以在 Service 中实现，这里只定义类型)
