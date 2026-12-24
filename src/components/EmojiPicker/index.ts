import { ref, shallowRef } from 'vue';
import { contextMenu } from '@/src/components/ContextMenu';
import { userProfilePopover } from '@/src/components/UserProfilePopover';
import type { EmojiPickerOpenOptions } from './types';
import type { StickerItem } from '@shared/types/sticker';

export type { EmojiPickerOpenOptions } from './types';

export const emojiPickerState = {
    visible: ref(false),
    anchorRect: shallowRef<DOMRect | null>(null),
    triggerEl: shallowRef<HTMLElement | null>(null),
    id: ref<string | null>(null),
    openSeq: ref(0),
    onSelect: shallowRef<((emoji: string) => void) | undefined>(undefined),
    onSelectSticker: shallowRef<EmojiPickerOpenOptions['onSelectSticker']>(),
    onClose: shallowRef<(() => void) | undefined>(undefined),
};

export function selectEmoji(emoji: string): void {
    const onSelect = emojiPickerState.onSelect.value;
    emojiPicker.close();
    onSelect?.(emoji);
}

export function selectSticker(sticker: StickerItem): void {
    const callback = emojiPickerState.onSelectSticker.value;
    emojiPicker.close();
    callback?.(sticker);
}

export function clearEmojiPickerDisplayState(): void {
    if (emojiPickerState.visible.value) return;
    emojiPickerState.anchorRect.value = null;
}

export const emojiPicker = {
    open(options: EmojiPickerOpenOptions): void {
        // 与右键菜单、个人名片弹层互斥，避免多个浮层同时悬在页面上
        contextMenu.close();
        userProfilePopover.close();

        if (emojiPickerState.visible.value && emojiPickerState.onClose.value) {
            const prevClose = emojiPickerState.onClose.value;
            emojiPickerState.onClose.value = undefined;
            prevClose();
        }

        emojiPickerState.anchorRect.value = options.anchorRect;
        emojiPickerState.triggerEl.value = options.triggerEl ?? null;
        emojiPickerState.id.value = options.id ?? null;
        emojiPickerState.onSelect.value = options.onSelect;
        emojiPickerState.onSelectSticker.value = options.onSelectSticker;
        emojiPickerState.onClose.value = options.onClose;
        emojiPickerState.openSeq.value += 1;
        emojiPickerState.visible.value = true;
    },

    toggle(options: EmojiPickerOpenOptions): void {
        if (emojiPicker.isOpen(options.id)) {
            emojiPicker.close(options.id);
            return;
        }
        emojiPicker.open(options);
    },

    close(id?: string): void {
        if (!emojiPickerState.visible.value) return;
        if (id !== undefined && emojiPickerState.id.value !== id) return;

        const prevClose = emojiPickerState.onClose.value;
        emojiPickerState.visible.value = false;
        emojiPickerState.id.value = null;
        emojiPickerState.triggerEl.value = null;
        emojiPickerState.onSelect.value = undefined;
        emojiPickerState.onSelectSticker.value = undefined;
        emojiPickerState.onClose.value = undefined;
        // 保留 anchorRect 至离场动画结束，避免退场淡出期间面板跳回视口中央
        prevClose?.();
    },

    isOpen(id?: string): boolean {
        return emojiPickerState.visible.value && (id === undefined || emojiPickerState.id.value === id);
    },
};

export default emojiPicker;
