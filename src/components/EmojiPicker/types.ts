import type { StickerItem } from '@shared/types/sticker';

export interface EmojiPickerOpenOptions {
    /** 触发按钮的位置矩形 */
    anchorRect: DOMRect | null;
    /** 触发按钮元素：点击按钮本身时交由按钮 click 事件做 toggle，避免外部 mousedown 先关闭后 click 又打开 */
    triggerEl?: HTMLElement | null;
    /** 可选唯一标识，用于区分不同入口或精准关闭 */
    id?: string;
    /** 选中表情回调 */
    onSelect: (emoji: string) => void;
    /** 仅提供了发送回调的入口展示动态贴纸。 */
    onSelectSticker?: (sticker: StickerItem) => void;
    /** 弹层关闭回调 */
    onClose?: () => void;
}
