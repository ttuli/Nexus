import type { StickerItem, StickerManifest, StickerPack, StickerPayload } from '@shared/types/sticker';
import { isStickerId } from './messageSticker';
import { STICKER_CONFIG } from '@shared/config/sticker';

/** 入口清单和资源映射分离，只有本地构建时收集的文件能成为贴纸地址。 */
export function createStickerCatalog(manifests: Record<string, StickerManifest>, files: Record<string, string>) {
    const packs: StickerPack[] = [];
    const byPack = new Map<string, Map<string, StickerItem>>();

    for (const [path, manifest] of Object.entries(manifests)) {
        const dir = path.slice(0, path.lastIndexOf('/') + 1);
        const { id: packId, version, name, stickers, cover } = manifest;
        if (!isStickerId(packId) || byPack.has(packId) || !Number.isInteger(version) || version < 1 || version > STICKER_CONFIG.maxVersion
            || !name || !Array.isArray(stickers)) continue;

        const index = new Map<string, StickerItem>();
        const visible: StickerItem[] = [];
        for (const item of stickers) {
            const src = files[dir + item.file];
            const preview = files[dir + item.preview];
            if (!isStickerId(item.id) || index.has(item.id) || !item.name || !src || !preview) continue;
            const sticker = { packId, version, id: item.id, name: item.name, src, preview };
            index.set(item.id, sticker);
            if (!item.hidden) visible.push(sticker);
        }
        // 下架只隐藏入口，仍允许解析旧消息。
        byPack.set(packId, index);
        if (visible.length) packs.push({ id: packId, name, cover: files[dir + cover] || visible[0].preview, stickers: visible });
    }

    function resolveSticker(payload?: StickerPayload) {
        if (!payload) return;
        // 版本用于标识包的发布批次，同 ID 的已有贴纸可跨版本查看。
        return byPack.get(payload.packId)?.get(payload.id);
    }

    return { packs, resolveSticker };
}
