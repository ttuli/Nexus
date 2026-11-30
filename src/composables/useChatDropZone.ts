import { ref, toValue, type MaybeRefOrGetter } from 'vue';

export interface UseChatDropZoneOptions {
    disabled: MaybeRefOrGetter<boolean>;
    onDropFiles: (files: FileList) => void;
}

/**
 * 聊天区文件拖拽状态与事件处理（使用 dragDepth 计数防止子元素进出抖动）
 */
export function useChatDropZone(options: UseChatDropZoneOptions) {
    const isDragging = ref(false);
    let dragDepth = 0;

    const hasDraggedFiles = (e: DragEvent) =>
        Array.from(e.dataTransfer?.types || []).includes('Files');

    const handleDragEnter = (e: DragEvent) => {
        if (toValue(options.disabled) || !hasDraggedFiles(e)) return;
        e.preventDefault();
        dragDepth++;
        isDragging.value = true;
    };

    const handleDragOver = (e: DragEvent) => {
        if (toValue(options.disabled) || !hasDraggedFiles(e)) return;
        e.preventDefault();
        isDragging.value = true;
    };

    const handleDragLeave = (e: DragEvent) => {
        if (!isDragging.value) return;
        e.preventDefault();
        dragDepth = Math.max(0, dragDepth - 1);
        if (dragDepth === 0) {
            isDragging.value = false;
        }
    };

    const handleDrop = (e: DragEvent) => {
        dragDepth = 0;
        const isDisabled = toValue(options.disabled);
        if (!isDragging.value && isDisabled) return;
        isDragging.value = false;
        if (isDisabled) return;

        const files = e.dataTransfer?.files;
        if (!files || files.length === 0) return;
        e.preventDefault();
        options.onDropFiles(files);
    };

    return {
        isDragging,
        handleDragEnter,
        handleDragOver,
        handleDragLeave,
        handleDrop,
    };
}
