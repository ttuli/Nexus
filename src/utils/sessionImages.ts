import { CacheOptionType, ImTypes } from '@shared/types';
import type { IChatMessage, ILocalImageMessage } from '@shared/types/chatMessage';
import { toResourceUrl } from '@/src/utils/resourceUrl';
import { fileService } from '@/src/services/fileService';

const MessageType = ImTypes.MessageType;
const MessageStatus = ImTypes.MessageStatus;

export interface CollectedViewerImages {
    urls: string[];
    index: number;
}

function isImageMessage(msg: IChatMessage): msg is ILocalImageMessage {
    return msg.type === MessageType.CHAT_IMAGE || msg.type === MessageType.GROUP_IMAGE;
}

function isSameMessage(a: IChatMessage, b: IChatMessage): boolean {
    if (a === b) return true;
    if (a.msgId && b.msgId && a.msgId === b.msgId) return true;
    if (a.clientId && b.clientId && a.clientId === b.clientId) return true;
    return false;
}

/**
 * 解析单条图片消息的原图资源地址：本地文件仍在则优先读本地，否则回退网络原图经 localcache 加载。
 */
export async function resolveImageMessageResourceUrl(msg: ILocalImageMessage): Promise<string> {
    if (msg.localPath) {
        try {
            if (await fileService.checkLocalFileExists(msg.localPath)) {
                return toResourceUrl(msg.localPath, { cacheType: CacheOptionType.IMAGE });
            }
        } catch {
            // 本地检查异常时降级回退到网络地址
        }
    }
    if (msg.url) {
        return toResourceUrl(msg.url, { cacheType: CacheOptionType.IMAGE });
    }
    return '';
}

/**
 * 从当前已加载到内存的消息列表中收集所有可浏览的图片，并精准定位目标消息的索引。
 *
 * - 按消息在列表中的原有时间/seq 顺序排列；
 * - 跳过已撤回、尚未发送完成（且非当前目标）以及无有效地址的图片消息；
 * - 按消息身份（引用 / msgId / clientId）定位索引，避免同一会话重复发送相同图片时跳错位置。
 */
export async function collectMemoryImages(
    messages: readonly IChatMessage[],
    target: ILocalImageMessage,
): Promise<CollectedViewerImages> {
    const candidates: ILocalImageMessage[] = [];
    for (const msg of messages) {
        if (!isImageMessage(msg)) continue;
        if (msg.status === MessageStatus.MESSAGE_STATUS_RECALLED) continue;
        const isTarget = isSameMessage(msg, target);
        if (
            !isTarget
            && msg.status === MessageStatus.MESSAGE_STATUS_SENDING
            && msg.uploadProgress !== 100
        ) {
            continue;
        }
        if (!msg.localPath && !msg.url) continue;
        candidates.push(msg);
    }

    const resolvedUrls = await Promise.all(candidates.map(resolveImageMessageResourceUrl));

    const urls: string[] = [];
    let targetIndex = -1;

    for (let i = 0; i < candidates.length; i++) {
        const url = resolvedUrls[i];
        if (!url) continue;
        if (targetIndex === -1 && isSameMessage(candidates[i], target)) {
            targetIndex = urls.length;
        }
        urls.push(url);
    }

    if (targetIndex === -1) {
        const fallbackUrl = await resolveImageMessageResourceUrl(target);
        if (!fallbackUrl) return { urls: [], index: 0 };
        return { urls: [fallbackUrl], index: 0 };
    }

    return { urls, index: targetIndex };
}
