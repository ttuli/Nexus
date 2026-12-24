import { STICKER_CONFIG } from '@shared/config/sticker';
import { MessageType } from '@shared/types/proto';
import type { StickerDetails, StickerPayload } from '@shared/types/sticker';
import type { ForwardSnapshotItem, IChatMessage, ILocalStickerMessage } from '@shared/types/chatMessage';

export function isStickerMessage(msg: IChatMessage): msg is ILocalStickerMessage {
    return msg.type === MessageType.CHAT_STICKER || msg.type === MessageType.GROUP_STICKER;
}

export function isStickerId(value: unknown): value is string {
    return typeof value === 'string' && /^[a-z0-9][a-z0-9_-]*$/i.test(value);
}

/** 只提取标识，避免把本地资源地址或消息里附加的字段带入引用和转发。 */
export function stickerPayload(value: unknown): StickerPayload | undefined {
    if (!value || typeof value !== 'object') return;
    const { packId, id, version } = value as Partial<StickerPayload>;
    if (!isStickerId(packId) || !isStickerId(id)
        || typeof version !== 'number' || !Number.isInteger(version) || version < 1 || version > STICKER_CONFIG.maxVersion) return;
    return { packId, id, version };
}

/** 从面板、WS 和历史记录得到相同的本地结构，避免存入打包路径。 */
export function stickerFields({ packId, id, version, name }: StickerDetails) {
    return {
        sticker: { packId, id, version, name },
        content: STICKER_CONFIG.summaryPrefix + name,
    };
}

/** 合并转发的快照只使用 ForwardItem.meta，不传原消息的 ext。 */
export function forwardedSticker(item: ForwardSnapshotItem): StickerPayload | undefined {
    if (item.msgType !== MessageType.CHAT_STICKER && item.msgType !== MessageType.GROUP_STICKER) return;
    const meta = item.meta;
    return stickerPayload({ packId: meta?.packId, id: meta?.stickerId, version: Number(meta?.version) });
}
