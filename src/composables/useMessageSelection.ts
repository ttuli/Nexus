import { computed, reactive, ref, watch, type Ref } from 'vue';
import type { IChatMessage } from '@shared/types/chatMessage';
import {
    canForwardMessage,
    canSelectMessage,
    getMessageSelectionKey,
} from '@/src/utils/messageForward';

/**
 * 聊天消息多选状态与交互控制（支持单选、Shift 区间连选与撤回/删除自动清理）
 */
export function useMessageSelection(messages: Ref<IChatMessage[]>) {
    const isSelecting = ref(false);
    const selectedKeys = reactive(new Set<string>());
    const lastAnchorIndex = ref<number | null>(null);

    const enterSelection = (initialMessage?: IChatMessage) => {
        selectedKeys.clear();
        lastAnchorIndex.value = null;
        isSelecting.value = true;

        if (initialMessage && canSelectMessage(initialMessage)) {
            const key = getMessageSelectionKey(initialMessage);
            if (key) {
                selectedKeys.add(key);
                const idx = messages.value.findIndex(m => getMessageSelectionKey(m) === key);
                lastAnchorIndex.value = idx !== -1 ? idx : null;
            }
        }
    };

    const exitSelection = () => {
        isSelecting.value = false;
        selectedKeys.clear();
        lastAnchorIndex.value = null;
    };

    const toggleSelect = (msg: IChatMessage, shiftKey = false) => {
        if (!isSelecting.value || !canSelectMessage(msg)) return;
        const key = getMessageSelectionKey(msg);
        if (!key) return;

        const list = messages.value;
        const currentIndex = list.findIndex(m => getMessageSelectionKey(m) === key);
        if (currentIndex === -1) return;

        if (shiftKey && lastAnchorIndex.value !== null && lastAnchorIndex.value >= 0 && lastAnchorIndex.value < list.length) {
            const start = Math.min(lastAnchorIndex.value, currentIndex);
            const end = Math.max(lastAnchorIndex.value, currentIndex);
            for (let i = start; i <= end; i++) {
                const item = list[i];
                if (!canSelectMessage(item)) continue;
                const itemKey = getMessageSelectionKey(item);
                if (itemKey) selectedKeys.add(itemKey);
            }
            lastAnchorIndex.value = currentIndex;
            return;
        }

        if (selectedKeys.has(key)) {
            selectedKeys.delete(key);
        } else {
            selectedKeys.add(key);
        }
        lastAnchorIndex.value = currentIndex;
    };

    const validSelectableKeys = computed(() => {
        const set = new Set<string>();
        for (const msg of messages.value) {
            if (!canSelectMessage(msg)) continue;
            const key = getMessageSelectionKey(msg);
            if (key) set.add(key);
        }
        return set;
    });

    // 消息被撤回或删除后自动从选区中剔除，避免出现幽灵计数
    watch(validSelectableKeys, (validSet) => {
        if (selectedKeys.size === 0) return;
        for (const key of Array.from(selectedKeys)) {
            if (!validSet.has(key)) {
                selectedKeys.delete(key);
            }
        }
    });

    const selectedMessages = computed(() =>
        messages.value.filter(msg => {
            if (!canSelectMessage(msg)) return false;
            const key = getMessageSelectionKey(msg);
            return Boolean(key && selectedKeys.has(key));
        }),
    );

    const selectedCount = computed(() => selectedMessages.value.length);

    const forwardableMessages = computed(() =>
        selectedMessages.value.filter(canForwardMessage),
    );

    const unforwardableCount = computed(() =>
        selectedMessages.value.length - forwardableMessages.value.length,
    );

    return {
        isSelecting,
        selectedKeys,
        selectedMessages,
        selectedCount,
        forwardableMessages,
        unforwardableCount,
        enterSelection,
        exitSelection,
        toggleSelect,
    };
}
