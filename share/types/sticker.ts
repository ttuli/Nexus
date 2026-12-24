/** 跨端稳定标识。升级包时保留旧 ID，不能将它分配给其他贴纸。 */
export interface StickerPayload {
    packId: string;
    id: string;
    version: number;
}

export interface StickerManifest {
    id: string;
    name: string;
    version: number;
    cover: string;
    stickers: {
        id: string;
        name: string;
        file: string;
        preview: string;
        hidden?: boolean;
    }[];
}

/** 发送和落库的贴纸信息。 */
export interface StickerDetails extends StickerPayload {
    name: string;
}

/** src 和 preview 仅存在于本地，用于播放和静态预览。 */
export interface StickerItem extends StickerDetails {
    src: string;
    preview: string;
}

export interface StickerPack {
    id: string;
    name: string;
    cover: string;
    stickers: StickerItem[];
}
