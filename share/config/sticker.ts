/** 内置贴纸。消息只携带资源标识与名称，文件路径由客户端清单决定。 */
export const STICKER_CONFIG = {
    summaryPrefix: '[表情] ',
    /** 对齐 StickerMessage.version 的 uint32 范围。 */
    maxVersion: 0xffffffff,
    /** 每个账号独立记录最近使用的贴纸。 */
    recentKeyPrefix: 'nexus.recentStickers.',
    recentLimit: 16,
    pickerSizePx: 64,
    messageSizePx: 120,
} as const;
