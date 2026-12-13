<template>
    <div 
        class="rich-editor-container" 
        :class="{ 'is-dragging': isDragging && !externalDrop }"
        @dragover="handleDragOver"
        @dragleave="handleDragLeave"
        @drop="handleDrop"
        @click="handleClick"
        @dblclick="handleImageDblClick"
    >
        <!-- 拖拽提示遮罩（外部容器接管整区拖拽时由外部统一绘制） -->
        <div class="drag-mask" v-if="isDragging && !externalDrop">
            <span class="drag-tip">松开鼠标添加图片 / 文件</span>
        </div>

        <!-- contenteditable 可编辑输入框 -->
        <div 
            ref="editorRef" 
            class="rich-editor-field" 
            contenteditable="true"
            spellcheck="false"
            :data-placeholder="placeholder"
            @keydown="handleKeyDown"
            @input="handleInput"
            @paste="handlePaste"
            @keyup="handleKeyUp"
            @mouseup="handleMouseUp"
            @focus="saveSelection"
            @compositionstart="isComposing = true"
            @compositionend="handleCompositionEnd"
        ></div>

        <!-- 群聊 @ 成员选择弹框 -->
        <MentionPicker
            :visible="showMentionPicker"
            :anchor-rect="mentionAnchorRect"
            :candidates="filteredMentionCandidates"
            :active-index="mentionActiveIndex"
            @select="selectMentionCandidate"
            @hover="mentionActiveIndex = $event"
            @close="closeMentionPicker"
        />
    </div>
</template>

<script setup lang="ts">
import { ref, nextTick } from 'vue';
import { ImTypes } from '@shared/types';
import type { SessionDraft } from '@/src/store/session';
import {
    buildMentionPayloadFromParts,
    type MentionCandidate,
    type MentionEditorPart,
    type TextWithMentionsPayload,
} from '@/src/utils/messageMention';
import MentionPicker from './MentionPicker.vue';
import { useEditorMention } from '../composables/useEditorMention';
import { useEditorAttachments } from '../composables/useEditorAttachments';

type MessageSegment =
    | { type: 'text'; content: string; atList: ImTypes.AtInfo[] }
    | { type: 'image'; file: File; url: string; fileId: string }
    | { type: 'file'; file: File; fileId: string };

const props = withDefaults(defineProps<{
    placeholder?: string;
    externalDrop?: boolean;
    mentionEnabled?: boolean;
    mentionCandidates?: MentionCandidate[];
}>(), {
    placeholder: '发送消息...',
    externalDrop: false,
    mentionEnabled: false,
    mentionCandidates: () => [],
});

const emit = defineEmits<{
    (e: 'sendText', payload: TextWithMentionsPayload): void;
    (e: 'sendImage', file: File): void;
    (e: 'sendFile', file: File): void;
    (e: 'mentionTrigger'): void;
}>();

const editorRef = ref<HTMLDivElement | null>(null);
const isComposing = ref(false);
let lastRange: Range | null = null;

// 1. 光标选区管理
const saveSelection = () => {
    const sel = window.getSelection();
    if (sel && sel.rangeCount > 0 && editorRef.value) {
        const range = sel.getRangeAt(0);
        if (editorRef.value.contains(range.commonAncestorContainer)) {
            lastRange = range.cloneRange();
        }
    }
};

const getEffectiveRange = (): Range => {
    if (lastRange && editorRef.value?.contains(lastRange.commonAncestorContainer)) {
        return lastRange;
    }
    const range = document.createRange();
    if (editorRef.value) {
        range.selectNodeContents(editorRef.value);
        range.collapse(false);
    }
    return range;
};

const focus = () => {
    nextTick(() => {
        if (editorRef.value) {
            editorRef.value.focus();
            saveSelection();
        }
    });
};

const insertText = (text: string) => {
    if (!editorRef.value) return;
    const sel = window.getSelection();
    if (!sel) return;

    const range = getEffectiveRange();
    range.deleteContents();

    const textNode = document.createTextNode(text);
    range.insertNode(textNode);

    range.setStartAfter(textNode);
    range.setEndAfter(textNode);
    sel.removeAllRanges();
    sel.addRange(range);
    saveSelection();
};

// 2. 群聊 @ 交互与图片/文件附件管理
const {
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
} = useEditorMention({
    editorRef,
    isComposing,
    enabled: () => props.mentionEnabled,
    candidates: () => props.mentionCandidates,
    getEffectiveRange,
    saveSelection,
    onTrigger: () => emit('mentionTrigger'),
});

const {
    isDragging,
    getImageInfo,
    getFileInfo,
    insertImage,
    insertFile,
    insertFiles,
    handleFileRemoveClick,
    handleImageDblClick,
    handlePaste,
    handleDragOver,
    handleDragLeave,
    handleDrop,
    takeAttachmentsForDraft,
    restoreAttachmentsFromDraft,
    clearAttachments,
} = useEditorAttachments({
    editorRef,
    externalDrop: () => props.externalDrop,
    getEffectiveRange,
    saveSelection,
    focus,
});

// 3. 输入事件编排
const handleClick = (e: MouseEvent) => {
    const target = e.target as HTMLElement | null;
    if (handleFileRemoveClick(e, target)) return;
    if (handleMentionClick(target)) return;
    focus();
};

const handleInput = (e: Event) => {
    saveSelection();
    const inputType = (e as InputEvent).inputType || '';
    if (inputType === 'insertFromPaste') {
        if (mentionOpen.value) closeMentionPicker();
        return;
    }
    updateMentionTrigger();
};

const handleCompositionEnd = () => {
    isComposing.value = false;
    saveSelection();
    updateMentionTrigger();
};

const handleKeyUp = (e: KeyboardEvent) => {
    saveSelection();
    if (
        mentionOpen.value
        && (e.key === 'ArrowLeft' || e.key === 'ArrowRight' || e.key === 'Home' || e.key === 'End')
    ) {
        updateMentionTrigger();
    }
};

const handleMouseUp = () => {
    saveSelection();
    if (mentionOpen.value) {
        updateMentionTrigger();
    }
};

const handleKeyDown = (e: KeyboardEvent) => {
    if (isComposing.value || e.isComposing) return;
    if (handleMentionKeyDown(e)) return;

    if (e.key === 'Enter') {
        if (e.ctrlKey) {
            e.preventDefault();
            insertText('\n');
        } else if (!e.shiftKey) {
            e.preventDefault();
            submit();
        }
    }
};

// 4. DOM 解析、提交与草稿导入导出
const parseContent = (): MessageSegment[] => {
    if (!editorRef.value) return [];

    type RawItem =
        | MentionEditorPart
        | { type: 'image'; file: File; url: string; fileId: string }
        | { type: 'file'; file: File; fileId: string };

    const rawItems: RawItem[] = [];

    const walk = (nodes: NodeListOf<ChildNode> | ChildNode[]) => {
        for (const node of Array.from(nodes)) {
            if (node.nodeType === Node.TEXT_NODE) {
                const text = node.textContent;
                if (text) rawItems.push({ type: 'text', text });
                continue;
            }
            if (node.nodeType !== Node.ELEMENT_NODE) continue;

            const el = node as HTMLElement;
            if (el.tagName === 'IMG' && el.dataset.fileId) {
                const imgInfo = getImageInfo(el.dataset.fileId);
                if (imgInfo) {
                    rawItems.push({
                        type: 'image',
                        file: imgInfo.file,
                        url: imgInfo.url,
                        fileId: el.dataset.fileId,
                    });
                }
            } else if (el.dataset.fileId && getFileInfo(el.dataset.fileId)) {
                const fileInfo = getFileInfo(el.dataset.fileId);
                if (fileInfo) {
                    rawItems.push({
                        type: 'file',
                        file: fileInfo.file,
                        fileId: el.dataset.fileId,
                    });
                }
            } else if (el.classList.contains('rich-editor-mention')) {
                const userId = Number(el.dataset.mentionUid) || 0;
                const userName = el.dataset.mentionName || (el.textContent || '').replace(/^@/, '');
                if (userName) {
                    rawItems.push({ type: 'mention', userId, userName });
                }
            } else if (el.tagName === 'BR') {
                rawItems.push({ type: 'text', text: '\n' });
            } else if (el.tagName === 'DIV' || el.tagName === 'P') {
                const prev = rawItems[rawItems.length - 1];
                if (prev && !(prev.type === 'text' && prev.text.endsWith('\n'))) {
                    rawItems.push({ type: 'text', text: '\n' });
                }
                walk(el.childNodes);
            } else if (el.childNodes.length > 0) {
                walk(el.childNodes);
            } else if (el.innerText) {
                rawItems.push({ type: 'text', text: el.innerText });
            }
        }
    };

    walk(editorRef.value.childNodes);

    const segments: MessageSegment[] = [];
    let pendingParts: MentionEditorPart[] = [];

    const flushPendingParts = () => {
        if (pendingParts.length === 0) return;
        const payload = buildMentionPayloadFromParts(pendingParts);
        pendingParts = [];
        if (payload.content) {
            segments.push({
                type: 'text',
                content: payload.content,
                atList: props.mentionEnabled ? payload.atList : [],
            });
        }
    };

    for (const item of rawItems) {
        if (item.type === 'text' || item.type === 'mention') {
            pendingParts.push(item);
        } else {
            flushPendingParts();
            segments.push(item);
        }
    }
    flushPendingParts();

    return segments;
};

const submit = () => {
    closeMentionPicker();
    const segments = parseContent();
    if (segments.length === 0) return;

    for (const seg of segments) {
        if (seg.type === 'text') {
            if (seg.content) {
                emit('sendText', { content: seg.content, atList: seg.atList });
            }
        } else if (seg.type === 'image') {
            emit('sendImage', seg.file);
        } else if (seg.type === 'file') {
            emit('sendFile', seg.file);
        }
    }
    clear();
};

const clear = () => {
    closeMentionPicker();
    if (editorRef.value) editorRef.value.innerHTML = '';
    clearAttachments();
    lastRange = null;
};

/**
 * 导出当前未发送的草稿并移交附件资源所有权（不 revoke blob URL），空内容返回 null
 */
const exportDraft = (): SessionDraft | null => {
    const el = editorRef.value;
    if (!el) return null;

    const segments = parseContent();
    const previewParts: string[] = [];
    const activeImageIds = new Set<string>();
    const activeFileIds = new Set<string>();

    for (const seg of segments) {
        if (seg.type === 'text') {
            const cleaned = seg.content.replace(/\s+/g, ' ').trim();
            if (cleaned) previewParts.push(cleaned);
        } else if (seg.type === 'image') {
            activeImageIds.add(seg.fileId);
            previewParts.push('[图片]');
        } else if (seg.type === 'file') {
            activeFileIds.add(seg.fileId);
            previewParts.push(`[文件] ${seg.file.name}`);
        }
    }

    const previewText = previewParts.join(' ').trim();
    const { images, files } = takeAttachmentsForDraft(activeImageIds, activeFileIds);
    const html = previewText || images.length > 0 || files.length > 0 ? el.innerHTML : '';

    closeMentionPicker();
    el.innerHTML = '';
    lastRange = null;

    if (!previewText && images.length === 0 && files.length === 0) {
        return null;
    }
    return { html, previewText: previewText || '[草稿]', images, files };
};

/**
 * 恢复会话草稿到编辑器（先释放当前编辑器内未导出的临时资源）
 */
const restoreDraft = (draft: SessionDraft | null) => {
    clear();
    if (!draft || !editorRef.value) return;

    editorRef.value.innerHTML = draft.html;
    restoreAttachmentsFromDraft(draft);
    lastRange = null;
};

defineExpose({
    insertText,
    insertMention,
    insertImage,
    insertFile,
    insertFiles,
    exportDraft,
    restoreDraft,
    closeMentionPicker,
    clear,
    focus,
    submit,
});
</script>

<style scoped lang="scss">
.rich-editor-container {
    width: 100%;
    height: 100%;
    position: relative;
    display: flex;
    overflow-y: auto;
    cursor: text;

    &.is-dragging {
        background-color: rgba(var(--color-primary-rgb, 64, 158, 255), 0.04);
    }

    .drag-mask {
        position: absolute;
        inset: 2px;
        z-index: 20;
        background: rgba(var(--color-primary-rgb, 64, 158, 255), 0.08);
        border: 2px dashed $color-primary;
        border-radius: 6px;
        display: flex;
        align-items: center;
        justify-content: center;
        pointer-events: none;
        backdrop-filter: blur(1px);

        .drag-tip {
            color: $color-primary;
            font-size: 13px;
            font-weight: 500;
        }
    }

    .rich-editor-field {
        width: 100%;
        min-height: 100%;
        border: none;
        outline: none;
        font-size: 14px;
        font-family: inherit;
        color: $color-text-primary;
        background: transparent;
        line-height: 1.5;
        white-space: pre-wrap;
        word-break: break-word;

        &:empty::before {
            content: attr(data-placeholder);
            color: $color-text-placeholder;
            pointer-events: none;
        }

        :deep(.rich-editor-mention) {
            display: inline-flex;
            align-items: center;
            padding: 0 5px;
            margin: 0 3px 0 1px;
            border-radius: 4px;
            background: rgba(24, 144, 255, 0.12);
            color: $color-primary;
            font-weight: $font-weight-medium;
            line-height: 1.45;
            vertical-align: baseline;
            user-select: none;
            cursor: default;

            [data-color-scheme='dark'] & {
                background: rgba(60, 154, 232, 0.24);
                color: $color-primary-light;
            }
        }

        :deep(.rich-editor-image) {
            max-width: 120px;
            max-height: 120px;
            border-radius: 6px;
            margin: 2px 4px;
            vertical-align: bottom;
            display: inline-block;
            box-shadow: 0 1px 4px rgba(0, 0, 0, 0.12);
            border: 1px solid rgba(0, 0, 0, 0.08);
            user-select: none;
            cursor: pointer;
        }

        :deep(.rich-editor-file) {
            display: inline-flex;
            align-items: center;
            gap: 8px;
            padding: 4px 8px;
            margin: 2px 4px;
            background: var(--bg-hover, rgba(0, 0, 0, 0.04));
            border: 1px solid var(--border-color, rgba(0, 0, 0, 0.08));
            border-radius: 6px;
            vertical-align: middle;
            user-select: none;
            max-width: 260px;
            cursor: default;
            transition: background-color 0.2s ease, border-color 0.2s ease;

            &:hover {
                background: var(--bg-active, rgba(0, 0, 0, 0.06));
                border-color: rgba(var(--color-primary-rgb, 64, 158, 255), 0.3);

                .file-remove {
                    opacity: 1;
                }
            }

            .file-icon {
                display: flex;
                align-items: center;
                justify-content: center;
                width: 26px;
                height: 26px;
                border-radius: 4px;
                background: rgba(var(--color-primary-rgb, 64, 158, 255), 0.12);
                color: $color-primary;
                flex-shrink: 0;

                svg {
                    width: 15px;
                    height: 15px;
                }
            }

            .file-info {
                display: flex;
                flex-direction: column;
                min-width: 0;
                flex: 1;

                .file-name {
                    font-size: 12px;
                    font-weight: 500;
                    color: $color-text-primary;
                    white-space: nowrap;
                    overflow: hidden;
                    text-overflow: ellipsis;
                    line-height: 1.3;
                }

                .file-size {
                    font-size: 11px;
                    color: $color-text-secondary;
                    line-height: 1.2;
                }
            }

            .file-remove {
                display: flex;
                align-items: center;
                justify-content: center;
                width: 16px;
                height: 16px;
                border-radius: 50%;
                color: $color-text-secondary;
                font-size: 14px;
                cursor: pointer;
                opacity: 0.5;
                transition: opacity 0.2s ease, background-color 0.2s ease, color 0.2s ease;
                flex-shrink: 0;

                &:hover {
                    opacity: 1;
                    background: rgba(0, 0, 0, 0.1);
                    color: $color-text-primary;
                }
            }
        }
    }
}
</style>
