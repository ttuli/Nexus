<template>
    <div 
        class="rich-editor-container" 
        :class="{ 'is-dragging': isDragging && !externalDrop }"
        @dragover="handleDragOver"
        @dragleave="handleDragLeave"
        @drop="handleDrop"
        @click="handleClick"
        @dblclick="handleDblClick"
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
            @paste="handlePaste"
            @keyup="saveSelection"
            @mouseup="saveSelection"
            @focus="saveSelection"
            @compositionstart="isComposing = true"
            @compositionend="isComposing = false"
        ></div>
    </div>
</template>

<script setup lang="ts">
import { ref, onBeforeUnmount, nextTick } from 'vue';
import { ALLOWED_IMAGE_EXTS, formatFileSize as formatSize } from '@/src/utils/fileFormat';
import { CacheOptionType } from '@shared/types';
import { toResourceUrl } from '@/src/utils/resourceUrl';
import { openPhotoViewer } from '@/src/utils/window';
import { settingService } from '@/src/services/settingService';
import type { SessionDraft } from '@/src/store/session';

type MessageSegment =
    | { type: 'text'; content: string }
    | { type: 'image'; file: File; url: string; fileId: string }
    | { type: 'file'; file: File; fileId: string };

const props = withDefaults(defineProps<{
    placeholder?: string;
    externalDrop?: boolean;
}>(), {
    placeholder: '发送消息...',
    externalDrop: false,
});

const emit = defineEmits<{
    (e: 'sendText', text: string): void;
    (e: 'sendImage', file: File): void;
    (e: 'sendFile', file: File): void;
}>();

const editorRef = ref<HTMLDivElement | null>(null);
const isDragging = ref(false);
const isComposing = ref(false);
const imageFileMap = new Map<string, { file: File; url: string; previewPath?: string }>();
const fileMap = new Map<string, { file: File }>();
let lastRange: Range | null = null;
let openingPreview = false;

const escapeHtml = (str: string): string => {
    const div = document.createElement('div');
    div.textContent = str;
    return div.innerHTML;
};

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

// 2. 内容插入方法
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

const insertImage = (file: File) => {
    if (!editorRef.value) return;
    const sel = window.getSelection();
    if (!sel) return;

    const url = URL.createObjectURL(file);
    const fileId = `img_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
    imageFileMap.set(fileId, { file, url });

    const img = document.createElement('img');
    img.src = url;
    img.className = 'rich-editor-image';
    img.contentEditable = 'false';
    img.dataset.fileId = fileId;
    img.alt = file.name || '图片';
    img.title = '双击查看大图';

    const range = getEffectiveRange();
    range.deleteContents();
    range.insertNode(img);

    range.setStartAfter(img);
    range.setEndAfter(img);
    sel.removeAllRanges();
    sel.addRange(range);
    saveSelection();
};

const insertFile = (file: File) => {
    if (!editorRef.value) return;
    const sel = window.getSelection();
    if (!sel) return;

    const fileId = `file_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
    fileMap.set(fileId, { file });

    const fileCard = document.createElement('span');
    fileCard.className = 'rich-editor-file';
    fileCard.contentEditable = 'false';
    fileCard.dataset.fileId = fileId;
    fileCard.title = `${file.name} (${formatSize(file.size)})`;

    fileCard.innerHTML = `
        <span class="file-icon">
            <svg viewBox="0 0 24 24" width="16" height="16" fill="currentColor">
                <path d="M14 2H6c-1.1 0-1.99.9-1.99 2L4 20c0 1.1.89 2 1.99 2H18c1.1 0 2-.9 2-2V8l-6-6zm2 16H8v-2h8v2zm0-4H8v-2h8v2zm-3-5V3.5L18.5 9H13z"/>
            </svg>
        </span>
        <span class="file-info">
            <span class="file-name">${escapeHtml(file.name)}</span>
            <span class="file-size">${formatSize(file.size)}</span>
        </span>
        <span class="file-remove" title="删除">&times;</span>
    `;

    const range = getEffectiveRange();
    range.deleteContents();
    range.insertNode(fileCard);

    range.setStartAfter(fileCard);
    range.setEndAfter(fileCard);
    sel.removeAllRanges();
    sel.addRange(range);
    saveSelection();
};

// 3. 事件处理（粘贴、拖拽、回车、点击）
const handleClick = (e: MouseEvent) => {
    const target = e.target as HTMLElement;
    if (target && target.closest('.file-remove')) {
        e.stopPropagation();
        e.preventDefault();
        const fileCard = target.closest('.rich-editor-file') as HTMLElement;
        if (fileCard) {
            const fileId = fileCard.dataset.fileId;
            if (fileId) {
                fileMap.delete(fileId);
            }
            fileCard.remove();
        }
        return;
    }
    focus();
};

const handleDblClick = async (e: MouseEvent) => {
    const imgEl = (e.target as HTMLElement | null)?.closest('.rich-editor-image') as HTMLImageElement | null;
    if (!imgEl?.dataset.fileId) return;

    e.preventDefault();
    e.stopPropagation();

    if (openingPreview) return;
    const imgInfo = imageFileMap.get(imgEl.dataset.fileId);
    if (!imgInfo) return;

    openingPreview = true;
    try {
        // PhotoViewer 是独立窗口，生产环境下 file:// 的 blob: URL 无法跨窗口访问，
        // 统一转为 localcache:// 路径；剪贴板粘贴的截图无磁盘路径时先落盘到私有缓存并复用。
        let localPath = imgInfo.previewPath || window.webUtils.getPathForFile(imgInfo.file);
        if (!localPath) {
            const buffer = new Uint8Array(await imgInfo.file.arrayBuffer());
            localPath = await settingService.saveImageBuffer(buffer, imgInfo.file.name);
        }
        imgInfo.previewPath = localPath;

        const resourceUrl = toResourceUrl(localPath, { cacheType: CacheOptionType.IMAGE });
        const initialSize = imgEl.naturalWidth > 0 && imgEl.naturalHeight > 0
            ? { width: imgEl.naturalWidth, height: imgEl.naturalHeight }
            : undefined;
        await openPhotoViewer([resourceUrl], 0, initialSize);
    } catch (err) {
        console.error('[RichEditor] Failed to open photo viewer:', err);
    } finally {
        openingPreview = false;
    }
};

const handlePaste = (e: ClipboardEvent) => {
    const items = e.clipboardData?.items;
    if (!items || items.length === 0) return;

    let hasFiles = false;
    for (let i = 0; i < items.length; i++) {
        const item = items[i];
        if (item.kind === 'file') {
            const file = item.getAsFile();
            if (file) {
                const ext = file.name.slice(file.name.lastIndexOf('.')).toLowerCase();
                if (file.type.startsWith('image/') || ALLOWED_IMAGE_EXTS.includes(ext)) {
                    insertImage(file);
                } else {
                    insertFile(file);
                }
                hasFiles = true;
            }
        }
    }

    if (hasFiles) {
        e.preventDefault();
        return;
    }

    e.preventDefault();
    const text = e.clipboardData?.getData('text/plain') || '';
    if (text) document.execCommand('insertText', false, text);
};

const insertFiles = (files: FileList | File[]) => {
    const list = Array.from(files);
    if (list.length === 0) return;

    for (const file of list) {
        const dotIdx = file.name.lastIndexOf('.');
        const ext = dotIdx >= 0 ? file.name.slice(dotIdx).toLowerCase() : '';
        if (file.type.startsWith('image/') || ALLOWED_IMAGE_EXTS.includes(ext)) {
            insertImage(file);
        } else {
            insertFile(file);
        }
    }
    focus();
};

const handleDragOver = (e: DragEvent) => {
    if (props.externalDrop) return;
    e.preventDefault();
    e.stopPropagation();
    isDragging.value = true;
};

const handleDragLeave = (e: DragEvent) => {
    if (props.externalDrop) return;
    e.preventDefault();
    e.stopPropagation();
    isDragging.value = false;
};

const handleDrop = (e: DragEvent) => {
    if (props.externalDrop) return;
    e.preventDefault();
    e.stopPropagation();
    isDragging.value = false;

    const files = e.dataTransfer?.files;
    if (!files || files.length === 0) return;
    insertFiles(files);
};

const handleKeyDown = (e: KeyboardEvent) => {
    if (isComposing.value || e.isComposing) return;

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

// 4. 解析与提交
const parseContent = (): MessageSegment[] => {
    if (!editorRef.value) return [];
    const segments: MessageSegment[] = [];
    const childNodes = Array.from(editorRef.value.childNodes);

    for (const node of childNodes) {
        if (node.nodeType === Node.TEXT_NODE) {
            const text = node.textContent;
            if (text) segments.push({ type: 'text', content: text });
        } else if (node.nodeType === Node.ELEMENT_NODE) {
            const el = node as HTMLElement;
            if (el.tagName === 'IMG' && el.dataset.fileId) {
                const imgInfo = imageFileMap.get(el.dataset.fileId);
                if (imgInfo) {
                    segments.push({
                        type: 'image',
                        file: imgInfo.file,
                        url: imgInfo.url,
                        fileId: el.dataset.fileId
                    });
                }
            } else if (el.dataset.fileId && fileMap.has(el.dataset.fileId)) {
                const fileInfo = fileMap.get(el.dataset.fileId);
                if (fileInfo) {
                    segments.push({
                        type: 'file',
                        file: fileInfo.file,
                        fileId: el.dataset.fileId
                    });
                }
            } else if (el.tagName === 'BR') {
                segments.push({ type: 'text', content: '\n' });
            } else if (el.innerText) {
                segments.push({ type: 'text', content: el.innerText });
            }
        }
    }

    const merged: MessageSegment[] = [];
    for (const seg of segments) {
        const prev = merged[merged.length - 1];
        if (seg.type === 'text' && prev && prev.type === 'text') {
            prev.content += seg.content;
        } else {
            merged.push({ ...seg });
        }
    }

    return merged;
};

const submit = () => {
    const segments = parseContent();
    if (segments.length === 0) return;

    for (const seg of segments) {
        if (seg.type === 'text') {
            const trimmed = seg.content.trim();
            if (trimmed) emit('sendText', trimmed);
        } else if (seg.type === 'image') {
            emit('sendImage', seg.file);
        } else if (seg.type === 'file') {
            emit('sendFile', seg.file);
        }
    }
    clear();
};

const clear = () => {
    if (editorRef.value) editorRef.value.innerHTML = '';
    imageFileMap.forEach(({ url }) => URL.revokeObjectURL(url));
    imageFileMap.clear();
    fileMap.clear();
    lastRange = null;
};

const focus = () => {
    nextTick(() => {
        if (editorRef.value) {
            editorRef.value.focus();
            saveSelection();
        }
    });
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
    const images: SessionDraft['images'] = [];
    for (const [fileId, info] of imageFileMap.entries()) {
        if (activeImageIds.has(fileId)) {
            images.push({ fileId, file: info.file, url: info.url, previewPath: info.previewPath });
        } else {
            // 已被用户用 Backspace 从编辑器删掉的残留图片立即释放 URL
            URL.revokeObjectURL(info.url);
        }
    }

    const files: SessionDraft['files'] = [];
    for (const [fileId, info] of fileMap.entries()) {
        if (activeFileIds.has(fileId)) {
            files.push({ fileId, file: info.file });
        }
    }

    const html = previewText || images.length > 0 || files.length > 0 ? el.innerHTML : '';
    el.innerHTML = '';
    imageFileMap.clear();
    fileMap.clear();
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
    for (const img of draft.images) {
        imageFileMap.set(img.fileId, { file: img.file, url: img.url, previewPath: img.previewPath });
    }
    for (const file of draft.files) {
        fileMap.set(file.fileId, { file: file.file });
    }
    lastRange = null;
};

onBeforeUnmount(() => {
    imageFileMap.forEach(({ url }) => URL.revokeObjectURL(url));
    imageFileMap.clear();
    fileMap.clear();
});

defineExpose({
    insertText,
    insertImage,
    insertFile,
    insertFiles,
    exportDraft,
    restoreDraft,
    clear,
    focus,
    submit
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
