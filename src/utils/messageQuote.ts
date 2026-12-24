import { ImTypes } from '@shared/types';
import {
    MESSAGE_EXT_QUOTE_KEY,
    type IChatMessage,
    type ILocalImageMessage,
    type ILocalVideoMessage,
    type QuotePayload,
} from '@shared/types/chatMessage';
import { toSeq } from '@shared/utils/seq';
import { getLastContent, isSystemNotificationMessage } from './messageConverter';
import { isStickerMessage, stickerPayload } from './messageSticker';

const MAX_QUOTE_SUMMARY_LEN = 100;

/** 仅允许引用已落库（有 msgId）、未撤回、非系统通知的常规消息 */
export function canQuoteMessage(msg: IChatMessage): boolean {
    if (!msg.msgId) return false;
    if (msg.status === ImTypes.MessageStatus.MESSAGE_STATUS_RECALLED) return false;
    if (isSystemNotificationMessage(msg.type)) return false;
    return true;
}

/** 生成扁平化引用快照（不嵌套原消息的 ext.reply，防止套娃膨胀） */
export function buildQuotePayload(
    msg: IChatMessage,
    senderName: string,
    meId?: number,
    getUserName?: (userId: number) => string,
): QuotePayload {
    const rawSummary = getLastContent(msg, meId, getUserName).replace(/\s+/g, ' ').trim();
    const summary = rawSummary.length > MAX_QUOTE_SUMMARY_LEN
        ? `${rawSummary.slice(0, MAX_QUOTE_SUMMARY_LEN)}…`
        : rawSummary;

    const payload: QuotePayload = {
        msgId: msg.msgId,
        seq: toSeq(msg.seq),
        fromUserId: msg.fromUserId,
        senderName,
        type: msg.type,
        summary,
    };

    if (isStickerMessage(msg)) {
        payload.sticker = stickerPayload(msg.sticker);
    } else if (
        msg.type === ImTypes.MessageType.CHAT_IMAGE
        || msg.type === ImTypes.MessageType.GROUP_IMAGE
    ) {
        const img = msg as ILocalImageMessage;
        // 优先使用网络 URL（跨端/对端可见），不把发送方本机绝对路径塞进跨端 ext
        const url = img.url || '';
        if (url) payload.thumbUrl = url;
    } else if (
        msg.type === ImTypes.MessageType.CHAT_VIDEO
        || msg.type === ImTypes.MessageType.GROUP_VIDEO
    ) {
        const video = msg as ILocalVideoMessage;
        const url = video.url || '';
        if (url) payload.thumbUrl = url;
    }

    return payload;
}

export function serializeQuoteExt(quote: QuotePayload): Record<string, string> {
    return {
        [MESSAGE_EXT_QUOTE_KEY]: JSON.stringify(quote),
    };
}

/** 从消息的 ext.reply 中安全解析引用快照 */
export function parseQuoteFromMessage(msg: IChatMessage): QuotePayload | null {
    const raw = msg.ext?.[MESSAGE_EXT_QUOTE_KEY];
    if (!raw) return null;
    try {
        const parsed = JSON.parse(raw) as Partial<QuotePayload>;
        if (!parsed || typeof parsed !== 'object' || typeof parsed.msgId !== 'string' || !parsed.msgId) {
            return null;
        }
        return {
            msgId: parsed.msgId,
            seq: toSeq(parsed.seq),
            fromUserId: Number(parsed.fromUserId) || 0,
            senderName: typeof parsed.senderName === 'string' ? parsed.senderName : '',
            type: Number(parsed.type) as ImTypes.MessageType,
            summary: typeof parsed.summary === 'string' ? parsed.summary : '',
            sticker: parsed.type === ImTypes.MessageType.CHAT_STICKER || parsed.type === ImTypes.MessageType.GROUP_STICKER
                ? stickerPayload(parsed.sticker) : undefined,
            thumbUrl: typeof parsed.thumbUrl === 'string' && parsed.thumbUrl ? parsed.thumbUrl : undefined,
        };
    } catch {
        return null;
    }
}
