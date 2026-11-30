import { ref, onBeforeUnmount } from 'vue';

export interface UseResizableHeightOptions {
    initial?: number;
    min?: number;
    max?: number;
}

/**
 * 向上拖拽调整面板高度，并在卸载或重复启动时自动清理 document 监听
 */
export function useResizableHeight(options: UseResizableHeightOptions = {}) {
    const { initial = 200, min = 160, max = 450 } = options;
    const height = ref(initial);

    let activeMouseMove: ((e: MouseEvent) => void) | null = null;
    let activeMouseUp: (() => void) | null = null;

    const stopResize = () => {
        if (activeMouseMove) {
            document.removeEventListener('mousemove', activeMouseMove);
            activeMouseMove = null;
        }
        if (activeMouseUp) {
            document.removeEventListener('mouseup', activeMouseUp);
            activeMouseUp = null;
        }
    };

    const startResize = (e: MouseEvent) => {
        e.preventDefault();
        stopResize();

        const startY = e.clientY;
        const startHeight = height.value;

        activeMouseMove = (moveEvent: MouseEvent) => {
            const delta = startY - moveEvent.clientY;
            height.value = Math.max(min, Math.min(max, startHeight + delta));
        };

        activeMouseUp = () => {
            stopResize();
        };

        document.addEventListener('mousemove', activeMouseMove);
        document.addEventListener('mouseup', activeMouseUp);
    };

    onBeforeUnmount(stopResize);

    return {
        height,
        startResize,
    };
}
