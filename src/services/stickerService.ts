import type { StickerManifest } from '@shared/types/sticker';
import type { IChatMessage } from '@shared/types/chatMessage';
import { createStickerCatalog } from '@/src/utils/stickerCatalog';
import { isStickerMessage } from '@/src/utils/messageSticker';

// 只导入清单和打包后的 URL，图片由实际挂载的 img 按需加载。
const manifests = import.meta.glob<StickerManifest>('../assets/stickers/*/manifest.json', {
    eager: true, import: 'default',
});
const files = import.meta.glob<string>('../assets/stickers/*/*.webp', {
    eager: true, query: '?url', import: 'default',
});

export const { packs: stickerPacks, resolveSticker } = createStickerCatalog(manifests, files);

export function resolveMessageSticker(message: IChatMessage) {
    return isStickerMessage(message) ? resolveSticker(message.sticker) : undefined;
}
