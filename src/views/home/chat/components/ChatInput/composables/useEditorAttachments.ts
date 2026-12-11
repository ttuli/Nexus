import { onBeforeUnmount, ref, type Ref } from 'vue';
import { ALLOWED_IMAGE_EXTS, formatFileSize as formatSize } from '@/src/utils/fileFormat';
import { CacheOptionType } from '@shared/types';
import { toResourceUrl } from '@/src/utils/resourceUrl';
import { openPhotoViewer } from '@/src/utils/window';
import { settingService } from '@/src/services/settingService';
import type { SessionDraft } from '@/src/store/session';

export interface EditorImageInfo {
    file: File;
    url: string;
    previewPath?: string;
}

export interface EditorFileInfo {
    file: File;
}

export interface UseEditorAttachmentsOptions {
    editorRef: Ref<HTMLDivElement | null>;
    externalDrop: () => boolean;
    getEffectiveRange: () => Range;
    saveSelection: () => void;
    focus: () => void;
}

const escapeHtml = (str: string): string => {
    const div = document.createElement('div');
    div.textContent = str;
    return div.innerHTML;
};

const isImageFile = (file: File): boolean => {
    const dotIdx = file.name.lastIndexOf('.');
    const ext = dotIdx >= 0 ? file.name.slice(dotIdx).toLowerCase() : '';
    return file.type.startsWith('image/') || ALLOWED_IMAGE_EXTS.includes(ext);
};

/**
 * 富文本编辑器内部的图片 / 文件附件管理：
 * 负责附件插入、删除按钮、双击图片看大图、剪贴板粘贴、拖拽上传及 blob URL 生命周期回收。
 */
export function useEditorAttachments(options: UseEditorAttachmentsOptions) {
    const {
        editorRef,
        externalDrop,
        getEffectiveRange,
        saveSelection,
        focus,
    } = options;

    const isDragging = ref(false);
    const imageFileMap = new Map<string, EditorImageInfo>();
    const fileMap = new Map<string, EditorFileInfo>();
    let openingPreview = false;

    const getImageInfo = (fileId: string) => imageFileMap.get(fileId);
    const getFileInfo = (fileId: string) => fileMap.get(fileId);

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

    const insertFiles = (files: FileList | File[]) => {
        const list = Array.from(files);
        if (list.length === 0) return;

        for (const file of list) {
            if (isImageFile(file)) {
                insertImage(file);
            } else {
                insertFile(file);
            }
        }
        focus();
    };

    const handleFileRemoveClick = (e: MouseEvent, target: HTMLElement | null): boolean => {
        if (!target?.closest('.file-remove')) return false;
        e.stopPropagation();
        e.preventDefault();
        const fileCard = target.closest('.rich-editor-file') as HTMLElement | null;
        if (fileCard) {
            const fileId = fileCard.dataset.fileId;
            if (fileId) fileMap.delete(fileId);
            fileCard.remove();
        }
        return true;
    };

    const handleImageDblClick = async (e: MouseEvent) => {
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
                    if (isImageFile(file)) {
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

    const handleDragOver = (e: DragEvent) => {
        if (externalDrop()) return;
        e.preventDefault();
        e.stopPropagation();
        isDragging.value = true;
    };

    const handleDragLeave = (e: DragEvent) => {
        if (externalDrop()) return;
        e.preventDefault();
        e.stopPropagation();
        isDragging.value = false;
    };

    const handleDrop = (e: DragEvent) => {
        if (externalDrop()) return;
        e.preventDefault();
        e.stopPropagation();
        isDragging.value = false;

        const files = e.dataTransfer?.files;
        if (!files || files.length === 0) return;
        insertFiles(files);
    };

    /**
     * 导出仍活跃的附件并移交 blob URL 所有权；已从编辑器删除的残留图片立即释放 URL
     */
    const takeAttachmentsForDraft = (
        activeImageIds: Set<string>,
        activeFileIds: Set<string>,
    ): Pick<SessionDraft, 'images' | 'files'> => {
        const images: SessionDraft['images'] = [];
        for (const [fileId, info] of imageFileMap.entries()) {
            if (activeImageIds.has(fileId)) {
                images.push({ fileId, file: info.file, url: info.url, previewPath: info.previewPath });
            } else {
                URL.revokeObjectURL(info.url);
            }
        }

        const files: SessionDraft['files'] = [];
        for (const [fileId, info] of fileMap.entries()) {
            if (activeFileIds.has(fileId)) {
                files.push({ fileId, file: info.file });
            }
        }

        imageFileMap.clear();
        fileMap.clear();
        return { images, files };
    };

    const restoreAttachmentsFromDraft = (draft: Pick<SessionDraft, 'images' | 'files'>) => {
        for (const img of draft.images) {
            imageFileMap.set(img.fileId, { file: img.file, url: img.url, previewPath: img.previewPath });
        }
        for (const file of draft.files) {
            fileMap.set(file.fileId, { file: file.file });
        }
    };

    const clearAttachments = () => {
        imageFileMap.forEach(({ url }) => URL.revokeObjectURL(url));
        imageFileMap.clear();
        fileMap.clear();
    };

    onBeforeUnmount(() => {
        clearAttachments();
    });

    return {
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
    };
}
