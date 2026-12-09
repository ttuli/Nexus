import { ref, shallowRef } from 'vue';
import { emojiPicker } from '@/src/components/EmojiPicker';
import type {
    ContextMenuAlign,
    ContextMenuAnchor,
    ContextMenuOpenConfig,
    MenuOption,
} from './types';

export type {
    ContextMenuAlign,
    ContextMenuAnchor,
    ContextMenuOpenConfig,
    MenuOption,
} from './types';

export const contextMenuState = {
    visible: ref(false),
    x: ref(0),
    y: ref(0),
    align: ref<ContextMenuAlign>('left'),
    options: shallowRef<MenuOption[]>([]),
    id: ref<string | null>(null),
    triggerEl: shallowRef<HTMLElement | null>(null),
    openSeq: ref(0),
    onSelect: shallowRef<((option: MenuOption) => void | Promise<void>) | undefined>(undefined),
    onClose: shallowRef<(() => void) | undefined>(undefined),
};

function resolveAnchor(anchor: MouseEvent | ContextMenuAnchor): {
    x: number;
    y: number;
    align?: ContextMenuAlign;
} {
    if ('clientX' in anchor) {
        return { x: anchor.clientX, y: anchor.clientY };
    }
    return { x: anchor.x, y: anchor.y, align: anchor.align };
}

export function selectContextMenuOption(option: MenuOption): void {
    if (option.disabled) return;
    const onSelect = contextMenuState.onSelect.value;
    contextMenu.close();
    void option.onClick?.();
    void onSelect?.(option);
}

export const contextMenu = {
    open(
        anchor: MouseEvent | ContextMenuAnchor,
        options: MenuOption[],
        config?: ContextMenuOpenConfig,
    ): void {
        if (options.length === 0) {
            contextMenu.close();
            return;
        }

        emojiPicker.close();

        if (contextMenuState.visible.value && contextMenuState.onClose.value) {
            const prevClose = contextMenuState.onClose.value;
            contextMenuState.onClose.value = undefined;
            prevClose();
        }

        const resolved = resolveAnchor(anchor);
        contextMenuState.x.value = resolved.x;
        contextMenuState.y.value = resolved.y;
        contextMenuState.align.value = config?.align ?? resolved.align ?? 'left';
        contextMenuState.options.value = options;
        contextMenuState.id.value = config?.id ?? null;
        contextMenuState.triggerEl.value = config?.triggerEl ?? null;
        contextMenuState.onSelect.value = config?.onSelect;
        contextMenuState.onClose.value = config?.onClose;
        contextMenuState.openSeq.value += 1;
        contextMenuState.visible.value = true;
    },

    toggle(
        id: string,
        anchor: MouseEvent | ContextMenuAnchor,
        options: MenuOption[],
        config?: ContextMenuOpenConfig,
    ): void {
        if (contextMenu.isOpen(id)) {
            contextMenu.close(id);
            return;
        }
        contextMenu.open(anchor, options, { ...config, id });
    },

    close(id?: string): void {
        if (!contextMenuState.visible.value) return;
        if (id !== undefined && contextMenuState.id.value !== id) return;

        const prevClose = contextMenuState.onClose.value;
        contextMenuState.visible.value = false;
        contextMenuState.id.value = null;
        contextMenuState.triggerEl.value = null;
        contextMenuState.options.value = [];
        contextMenuState.onSelect.value = undefined;
        contextMenuState.onClose.value = undefined;
        prevClose?.();
    },

    isOpen(id?: string): boolean {
        return contextMenuState.visible.value && (id === undefined || contextMenuState.id.value === id);
    },
};

export default contextMenu;
