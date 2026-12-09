import { onBeforeUnmount, onDeactivated, toValue, type MaybeRefOrGetter } from 'vue';
import { emojiPicker } from '@/src/components/EmojiPicker';

export interface UseEmojiPickerOptions {
    /** 触发按钮元素，用于 toggle 与点击按钮自身时防误关闭 */
    triggerEl?: MaybeRefOrGetter<HTMLElement | null | undefined>;
    /** 可选唯一标识，区分不同调用方 */
    id?: string;
    /** 选中表情回调 */
    onSelect: (emoji: string) => void;
    /** 弹层关闭回调 */
    onClose?: () => void;
}

export function useEmojiPicker(options: UseEmojiPickerOptions) {
    const resolveAnchor = (anchor?: DOMRect | HTMLElement | null) => {
        const trigger = (anchor instanceof HTMLElement ? anchor : toValue(options.triggerEl)) ?? null;
        const anchorRect = anchor instanceof DOMRect
            ? anchor
            : (trigger?.getBoundingClientRect() ?? null);
        return { trigger, anchorRect };
    };

    const openEmojiPicker = (anchor?: DOMRect | HTMLElement | null) => {
        const { trigger, anchorRect } = resolveAnchor(anchor);
        emojiPicker.open({
            anchorRect,
            triggerEl: trigger,
            id: options.id,
            onSelect: options.onSelect,
            onClose: options.onClose,
        });
    };

    const toggleEmojiPicker = (anchor?: DOMRect | HTMLElement | null) => {
        const { trigger, anchorRect } = resolveAnchor(anchor);
        emojiPicker.toggle({
            anchorRect,
            triggerEl: trigger,
            id: options.id,
            onSelect: options.onSelect,
            onClose: options.onClose,
        });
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
