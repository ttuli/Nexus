import { computed, ref, watch, type Ref } from 'vue';
import { MENTION_CONFIG } from '@shared/config/message';
import {
    filterMentionCandidates,
    type MentionCandidate,
} from '@/src/utils/messageMention';

export interface UseEditorMentionOptions {
    editorRef: Ref<HTMLDivElement | null>;
    isComposing: Ref<boolean>;
    enabled: () => boolean;
    candidates: () => MentionCandidate[];
    getEffectiveRange: () => Range;
    saveSelection: () => void;
    onTrigger?: () => void;
}

const isMentionElement = (node: Node | null | undefined): node is HTMLElement =>
    Boolean(node && node.nodeType === Node.ELEMENT_NODE && (node as HTMLElement).classList.contains('rich-editor-mention'));

const isEmptyTextNode = (node: Node | null | undefined): boolean =>
    Boolean(node && node.nodeType === Node.TEXT_NODE && (node.textContent ?? '') === '');

const createMentionElement = (userId: number, userName: string): HTMLSpanElement => {
    const span = document.createElement('span');
    span.className = 'rich-editor-mention';
    span.contentEditable = 'false';
    span.dataset.mentionUid = String(userId);
    span.dataset.mentionName = userName;
    span.textContent = `@${userName}`;
    return span;
};

/**
 * 富文本编辑器内部的群聊 @ 交互逻辑：
 * 负责 @ 触发词检测、候选人筛选、弹框锚点计算、键盘导航与退格原子删除。
 */
export function useEditorMention(options: UseEditorMentionOptions) {
    const {
        editorRef,
        isComposing,
        enabled,
        candidates,
        getEffectiveRange,
        saveSelection,
        onTrigger,
    } = options;

    const mentionOpen = ref(false);
    const mentionQuery = ref('');
    const mentionAnchorRect = ref<DOMRect | null>(null);
    const mentionActiveIndex = ref(0);

    let mentionTriggerNode: Text | null = null;
    let mentionStartOffset = -1;
    let mentionEndOffset = -1;

    const filteredMentionCandidates = computed(() =>
        enabled() ? filterMentionCandidates(candidates(), mentionQuery.value) : []
    );

    const showMentionPicker = computed(() =>
        enabled() && mentionOpen.value && filteredMentionCandidates.value.length > 0
    );

    const closeMentionPicker = () => {
        mentionOpen.value = false;
        mentionQuery.value = '';
        mentionAnchorRect.value = null;
        mentionActiveIndex.value = 0;
        mentionTriggerNode = null;
        mentionStartOffset = -1;
        mentionEndOffset = -1;
    };

    watch(filteredMentionCandidates, (list) => {
        if (mentionActiveIndex.value >= list.length) {
            mentionActiveIndex.value = 0;
        }
    });

    watch(enabled, (isEnabled) => {
        if (!isEnabled) closeMentionPicker();
    });

    const placeCaretAfterNode = (node: Node) => {
        const sel = window.getSelection();
        if (!sel) return;
        const range = document.createRange();
        range.setStartAfter(node);
        range.collapse(true);
        sel.removeAllRanges();
        sel.addRange(range);
        saveSelection();
    };

    const insertMention = (userId: number, userName: string) => {
        if (!editorRef.value || !enabled() || !userName) return;
        const sel = window.getSelection();
        if (!sel) return;

        closeMentionPicker();
        const range = getEffectiveRange();
        range.deleteContents();

        const mentionEl = createMentionElement(userId, userName);
        range.insertNode(mentionEl);
        placeCaretAfterNode(mentionEl);
    };

    /**
     * 查找紧邻折叠光标之前或之后的原子 @ 标签（跳过空文本节点，不跨越块级容器边界）
     */
    const findAdjacentMention = (range: Range, direction: 'before' | 'after'): HTMLElement | null => {
        if (!range.collapsed || !editorRef.value) return null;

        const { startContainer, startOffset } = range;
        let candidate: Node | null = null;

        if (startContainer.nodeType === Node.TEXT_NODE) {
            const textNode = startContainer as Text;
            if (direction === 'before') {
                if (startOffset > 0) return null;
                candidate = textNode.previousSibling;
                while (candidate && isEmptyTextNode(candidate)) {
                    candidate = candidate.previousSibling;
                }
            } else {
                if (startOffset < textNode.data.length) return null;
                candidate = textNode.nextSibling;
                while (candidate && isEmptyTextNode(candidate)) {
                    candidate = candidate.nextSibling;
                }
            }
        } else if (startContainer.nodeType === Node.ELEMENT_NODE) {
            const children = startContainer.childNodes;
            if (direction === 'before') {
                let idx = startOffset - 1;
                while (idx >= 0 && isEmptyTextNode(children[idx])) idx--;
                candidate = idx >= 0 ? children[idx] : null;
            } else {
                let idx = startOffset;
                while (idx < children.length && isEmptyTextNode(children[idx])) idx++;
                candidate = idx < children.length ? children[idx] : null;
            }
        }

        return isMentionElement(candidate) ? candidate : null;
    };

    const removeMentionElementAtomically = (mentionEl: HTMLElement) => {
        const parent = mentionEl.parentNode;
        if (!parent) return;
        const idx = Array.from(parent.childNodes).indexOf(mentionEl);
        mentionEl.remove();

        const sel = window.getSelection();
        if (sel) {
            const range = document.createRange();
            const safeOffset = Math.min(Math.max(0, idx), parent.childNodes.length);
            range.setStart(parent, safeOffset);
            range.collapse(true);
            sel.removeAllRanges();
            sel.addRange(range);
        }
        saveSelection();
    };

    const updateMentionTrigger = () => {
        if (!enabled() || !editorRef.value || isComposing.value) {
            if (mentionOpen.value) closeMentionPicker();
            return;
        }

        const sel = window.getSelection();
        if (!sel || sel.rangeCount === 0 || !sel.isCollapsed) {
            if (mentionOpen.value) closeMentionPicker();
            return;
        }

        const range = sel.getRangeAt(0);
        if (!editorRef.value.contains(range.startContainer)) {
            if (mentionOpen.value) closeMentionPicker();
            return;
        }

        if (range.startContainer.nodeType !== Node.TEXT_NODE) {
            if (mentionOpen.value) closeMentionPicker();
            return;
        }

        const textNode = range.startContainer as Text;
        if (textNode.parentElement?.closest('.rich-editor-mention')) {
            if (mentionOpen.value) closeMentionPicker();
            return;
        }

        const caretOffset = range.startOffset;
        const textBeforeCaret = textNode.data.slice(0, caretOffset);
        const atIndex = textBeforeCaret.lastIndexOf('@');
        if (atIndex === -1) {
            if (mentionOpen.value) closeMentionPicker();
            return;
        }

        const query = textBeforeCaret.slice(atIndex + 1);
        // 遇到空白、换行或超出最大筛选长度时关闭弹框
        if (/\s/.test(query) || query.length > MENTION_CONFIG.maxQueryLength) {
            if (mentionOpen.value) closeMentionPicker();
            return;
        }

        const anchorRange = document.createRange();
        anchorRange.setStart(textNode, atIndex);
        anchorRange.setEnd(textNode, Math.min(atIndex + 1, textNode.data.length));
        const rect = anchorRange.getBoundingClientRect();
        const fallbackRect = editorRef.value.getBoundingClientRect();
        const validRect = rect.width > 0 || rect.height > 0 ? rect : fallbackRect;

        const wasOpen = mentionOpen.value;
        mentionTriggerNode = textNode;
        mentionStartOffset = atIndex;
        mentionEndOffset = caretOffset;
        mentionQuery.value = query;
        mentionAnchorRect.value = validRect;
        mentionOpen.value = true;

        if (!wasOpen) {
            mentionActiveIndex.value = 0;
            onTrigger?.();
        }
    };

    const selectMentionCandidate = (candidate: MentionCandidate) => {
        if (!editorRef.value) return;

        const sel = window.getSelection();
        if (!sel) {
            closeMentionPicker();
            return;
        }

        let range: Range;
        if (
            mentionTriggerNode
            && editorRef.value.contains(mentionTriggerNode)
            && mentionStartOffset >= 0
            && mentionEndOffset >= mentionStartOffset
            && mentionEndOffset <= mentionTriggerNode.data.length
        ) {
            range = document.createRange();
            range.setStart(mentionTriggerNode, mentionStartOffset);
            range.setEnd(mentionTriggerNode, mentionEndOffset);
            range.deleteContents();
        } else {
            range = getEffectiveRange();
            range.deleteContents();
        }

        const mentionEl = createMentionElement(candidate.userId, candidate.name);
        range.insertNode(mentionEl);
        closeMentionPicker();
        editorRef.value.focus();
        placeCaretAfterNode(mentionEl);
    };

    /**
     * 处理点击 @ 标签本身：将光标放到标签后，方便紧接着退格删除或继续输入
     */
    const handleMentionClick = (target: HTMLElement | null): boolean => {
        const mentionEl = target?.closest('.rich-editor-mention') as HTMLElement | null;
        if (!mentionEl) return false;
        editorRef.value?.focus();
        placeCaretAfterNode(mentionEl);
        if (mentionOpen.value) closeMentionPicker();
        return true;
    };

    /**
     * 处理 @ 弹框快捷键导航及原子标签 Backspace / Delete 删除，命中时返回 true
     */
    const handleMentionKeyDown = (e: KeyboardEvent): boolean => {
        if (showMentionPicker.value) {
            const total = filteredMentionCandidates.value.length;
            if (e.key === 'ArrowDown') {
                e.preventDefault();
                mentionActiveIndex.value = (mentionActiveIndex.value + 1) % total;
                return true;
            }
            if (e.key === 'ArrowUp') {
                e.preventDefault();
                mentionActiveIndex.value = (mentionActiveIndex.value - 1 + total) % total;
                return true;
            }
            if (e.key === 'Enter' || e.key === 'Tab') {
                e.preventDefault();
                e.stopPropagation();
                const picked = filteredMentionCandidates.value[mentionActiveIndex.value];
                if (picked) selectMentionCandidate(picked);
                return true;
            }
            if (e.key === 'Escape') {
                e.preventDefault();
                e.stopPropagation();
                closeMentionPicker();
                return true;
            }
        }

        if ((e.key === 'Backspace' || e.key === 'Delete') && !e.ctrlKey && !e.metaKey && !e.altKey) {
            const sel = window.getSelection();
            if (sel && sel.rangeCount > 0 && sel.isCollapsed) {
                const mentionEl = findAdjacentMention(
                    sel.getRangeAt(0),
                    e.key === 'Backspace' ? 'before' : 'after',
                );
                if (mentionEl) {
                    e.preventDefault();
                    removeMentionElementAtomically(mentionEl);
                    if (mentionOpen.value) closeMentionPicker();
                    return true;
                }
            }
        }

        return false;
    };

    return {
        mentionOpen,
        mentionAnchorRect,
        mentionActiveIndex,
        filteredMentionCandidates,
        showMentionPicker,
        closeMentionPicker,
        insertMention,
        selectMentionCandidate,
        updateMentionTrigger,
        handleMentionClick,
        handleMentionKeyDown,
    };
}
