import { onBeforeUnmount, onDeactivated, toValue, type MaybeRefOrGetter } from 'vue';
import { emojiPicker, type EmojiPickerOpenOptions } from '@/src/components/EmojiPicker';

export interface UseEmojiPickerOptions extends Omit<EmojiPickerOpenOptions, 'anchorRect' | 'triggerEl'> {
    /** 触发按钮元素，用于 toggle 与点击按钮自身时防误关闭 */
    triggerEl?: MaybeRefOrGetter<HTMLElement | null | undefined>;
}

export function useEmojiPicker(options: UseEmojiPickerOptions) {
    const resolveAnchor = (anchor?: DOMRect | HTMLElement | null) => {
        const trigger = (anchor instanceof HTMLElement ? anchor : toValue(options.triggerEl)) ?? null;
        const anchorRect = anchor instanceof DOMRect
            ? anchor
            : (trigger?.getBoundingClientRect() ?? null);
        return { ...options, triggerEl: trigger, anchorRect };
    };

    const openEmojiPicker = (anchor?: DOMRect | HTMLElement | null) => {
        emojiPicker.open(resolveAnchor(anchor));
    };

    const toggleEmojiPicker = (anchor?: DOMRect | HTMLElement | null) => {
        emojiPicker.toggle(resolveAnchor(anchor));
    };

    const closeEmojiPicker = () => {
        emojiPicker.close(options.id);
    };

    const isEmojiPickerOpen = () => emojiPicker.isOpen(options.id);

    onDeactivated(() => {
        closeEmojiPicker();
    });

    onBeforeUnmount(() => {
        closeEmojiPicker();
    });

    return {
        openEmojiPicker,
        toggleEmojiPicker,
        closeEmojiPicker,
        isEmojiPickerOpen,
    };
}
