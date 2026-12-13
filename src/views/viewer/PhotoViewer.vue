<template>
    <div class="photo-viewer" @wheel="handleWheel" @mousedown="handleMouseDown">
        <!-- 轻量独立标题栏：不引入 TitleBar / src/services / useTheme -->
        <div class="viewer-title-bar">
            <div class="title-center">
                <span class="title-text">{{ currentTitle }}</span>
            </div>
            <button class="win-btn" type="button" title="最小化" @click="minimizeWindow">
                <Minus class="viewer-icon viewer-icon--xs" />
            </button>
            <button class="win-btn" type="button" :title="isMaximized ? '还原' : '最大化'" @click="toggleMaximizeWindow">
                <ExitFullscreenSquare v-if="isMaximized" class="viewer-icon viewer-icon--xs" />
                <AspectRatioSquare v-else class="viewer-icon viewer-icon--xs" />
            </button>
            <button class="win-btn close-btn" type="button" title="关闭 (Esc)" @click="closeWindow">
                <X class="viewer-icon viewer-icon--xs" />
            </button>
        </div>

        <!-- 图片画布区域 -->
        <div class="image-container" ref="containerRef" @dblclick="toggleFitOrActual">
            <img
                v-if="currentUrl && !isLoadError"
                :key="imageRenderKey"
                ref="imgRef"
                :src="currentUrl"
                class="viewer-image"
                :class="{ 'is-ready': !isImageLoading }"
                :style="imageStyle"
                draggable="false"
                @load="handleImageLoad"
                @error="handleImageError"
            />

            <div v-if="isImageLoading && !isLoadError" class="viewer-status">
                <span class="viewer-spinner"></span>
            </div>
            <div v-else-if="isLoadError" class="viewer-status viewer-status--error">
                图片加载失败
            </div>
        </div>

        <!-- 左右切换按钮（仅当前会话/列表有多张图片时显示） -->
        <template v-if="hasMultiple">
            <button
                type="button"
                class="nav-btn nav-btn--prev"
                :class="{ 'is-disabled': !canPrev }"
                :disabled="!canPrev"
                :title="canPrev ? '上一张 (←)' : '已是第一张'"
                @mousedown.stop
                @dblclick.stop
                @click="goPrev"
            >
                <ChevronLeft class="viewer-icon viewer-icon--lg" />
            </button>
            <button
                type="button"
                class="nav-btn nav-btn--next"
                :class="{ 'is-disabled': !canNext }"
                :disabled="!canNext"
                :title="canNext ? '下一张 (→)' : '已是最后一张'"
                @mousedown.stop
                @dblclick.stop
                @click="goNext"
            >
                <ChevronRight class="viewer-icon viewer-icon--lg" />
            </button>
        </template>

        <!-- 轻量 Toast 提示（替代 Element Plus ElMessage） -->
        <Transition name="toast-fade">
            <div v-if="toastText" class="viewer-toast" :class="`viewer-toast--${toastType}`">
                {{ toastText }}
            </div>
        </Transition>

        <!-- 底部操作工具栏 -->
        <div class="toolbar" @mousedown.stop @dblclick.stop>
            <div class="tool-btn" data-tooltip="向左旋转" @click="rotate(-90)">
                <RotateLeft class="viewer-icon viewer-icon--sm" />
            </div>
            <div class="tool-btn right-rotate" data-tooltip="向右旋转" @click="rotate(90)">
                <RotateRight class="viewer-icon viewer-icon--sm" />
            </div>
            <div class="divider"></div>
            <div class="tool-btn" data-tooltip="缩小 (-)" @click="zoom(-0.15)">
                <SearchZoomOut class="viewer-icon viewer-icon--sm" />
            </div>
            <div class="zoom-label" data-tooltip="恢复适应窗口 (0)" @click="fitToWindow">
                {{ Math.round(scale * 100) }}%
            </div>
            <div class="tool-btn" data-tooltip="放大 (+)" @click="zoom(0.15)">
                <SearchZoomIn class="viewer-icon viewer-icon--sm" />
            </div>
            <div class="divider"></div>
            <div class="tool-btn" data-tooltip="复制图片" @click="copyImage">
                <Copy class="viewer-icon viewer-icon--sm" />
            </div>
            <div class="tool-btn" data-tooltip="保存图片" @click="downloadImage">
                <Download class="viewer-icon viewer-icon--sm" />
            </div>
        </div>
    </div>
</template>

<script setup lang="ts">
import { ref, computed, onMounted, onBeforeUnmount } from 'vue';
import {
    AspectRatioSquare,
    ChevronLeft,
    ChevronRight,
    Copy,
    Download,
    ExitFullscreenSquare,
    Minus,
    RotateLeft,
    RotateRight,
    SearchZoomIn,
    SearchZoomOut,
    X,
} from 'reicon-vue';
import { IpcChannels } from '@shared/types/ipc';
import type { PhotoViewerWindowData } from '@shared/types/window';
import { extractResourceFileName } from '@/src/utils/resourceUrl';

const MIN_SCALE = 0.1;
const MAX_SCALE = 5;
const TOAST_DURATION_MS = 1800;

// ─── 图片列表与视图状态 ─────────────────────────────────────────────────────────

const urls = ref<string[]>([]);
const currentIndex = ref(0);
/** 每次重新打开/更新数据时自增，配合 currentIndex 作为 img key，确保切图或重开时彻底重建节点避免残影与同 URL 不触发 onload */
const dataVersion = ref(0);

const scale = ref(1);
let fitScale = 1;
const rotation = ref(0);
const position = ref({ x: 0, y: 0 });
const isDragging = ref(false);
const lastMousePos = ref({ x: 0, y: 0 });
const isImageLoading = ref(false);
const isLoadError = ref(false);
const isMaximized = ref(false);

// Refs
const containerRef = ref<HTMLElement | null>(null);
const imgRef = ref<HTMLImageElement | null>(null);

// 轻量 Toast
const toastText = ref('');
const toastType = ref<'info' | 'success' | 'error'>('info');
let toastTimer: ReturnType<typeof setTimeout> | null = null;

const showToast = (message: string, type: 'info' | 'success' | 'error' = 'info') => {
    toastText.value = message;
    toastType.value = type;
    if (toastTimer) clearTimeout(toastTimer);
    toastTimer = setTimeout(() => {
        toastText.value = '';
        toastTimer = null;
    }, TOAST_DURATION_MS);
};

// Computed
const currentUrl = computed(() => urls.value[currentIndex.value] || '');
const hasMultiple = computed(() => urls.value.length > 1);
const canPrev = computed(() => currentIndex.value > 0);
const canNext = computed(() => currentIndex.value < urls.value.length - 1);
const imageRenderKey = computed(() => `${dataVersion.value}:${currentIndex.value}`);

const currentFileName = computed(() => extractResourceFileName(currentUrl.value) || 'Image');
const currentTitle = computed(() => {
    if (!currentUrl.value) return '图片查看';
    const counter = hasMultiple.value ? ` (${currentIndex.value + 1}/${urls.value.length})` : '';
    return `图片查看${counter} - ${currentFileName.value}`;
});

const imageStyle = computed(() => ({
    transform: `translate3d(${position.value.x}px, ${position.value.y}px, 0) scale(${scale.value}) rotate(${rotation.value}deg)`,
    cursor: isDragging.value ? 'grabbing' : (scale.value > fitScale + 0.01 || scale.value > 1 ? 'grab' : 'default'),
}));

// ─── 窗口控制（直接走 preload 暴露的 ipcRenderer，零重依赖） ─────────────────────────

const minimizeWindow = () => window.ipcRenderer.send(IpcChannels.WINDOW_MINIMIZE);
const toggleMaximizeWindow = () => window.ipcRenderer.send(IpcChannels.WINDOW_MAXIMIZE);
const closeWindow = () => window.ipcRenderer.send(IpcChannels.WINDOW_CLOSE);

// ─── 接收初始数据与重开更新数据 ───────────────────────────────────────────────────

const resetViewForNextImage = () => {
    rotation.value = 0;
    position.value = { x: 0, y: 0 };
    scale.value = 1;
    fitScale = 1;
    isLoadError.value = false;
    isImageLoading.value = Boolean(currentUrl.value);
};

const applyViewerData = (payload: Partial<PhotoViewerWindowData> | null | undefined) => {
    if (!payload) return;
    const rawList = Array.isArray(payload.urls) ? payload.urls : [];
    const normalized = rawList.filter((item): item is string => typeof item === 'string' && item.length > 0);
    if (normalized.length === 0) return;

    const rawIndex = typeof payload.index === 'number' && Number.isFinite(payload.index) ? payload.index : 0;
    const clampedIndex = Math.max(0, Math.min(normalized.length - 1, Math.trunc(rawIndex)));

    urls.value = normalized;
    currentIndex.value = clampedIndex;
    dataVersion.value++;
    resetViewForNextImage();
};

// ─── 左右切换 ────────────────────────────────────────────────────────────────────

const switchToIndex = (nextIndex: number) => {
    if (nextIndex < 0 || nextIndex >= urls.value.length || nextIndex === currentIndex.value) return;
    currentIndex.value = nextIndex;
    resetViewForNextImage();
};

const goPrev = () => {
    if (!canPrev.value) {
        if (hasMultiple.value) showToast('已是第一张', 'info');
        return;
    }
    switchToIndex(currentIndex.value - 1);
};

const goNext = () => {
    if (!canNext.value) {
        if (hasMultiple.value) showToast('已是最后一张', 'info');
        return;
    }
    switchToIndex(currentIndex.value + 1);
};

// ─── 生命周期与事件清理 ──────────────────────────────────────────────────────────

let resizeTimer: ReturnType<typeof setTimeout> | null = null;
let rafId: number | null = null;
let readySent = false;

const sendWindowReady = () => {
    if (readySent) return;
    readySent = true;
    window.ipcRenderer.send(IpcChannels.WINDOW_READY);
};

const debouncedFitToWindow = () => {
    if (resizeTimer) clearTimeout(resizeTimer);
    resizeTimer = setTimeout(fitToWindow, 100);
};

const handleWindowState = (_event: unknown, state: string) => {
    if (state === 'maximized') {
        isMaximized.value = true;
    } else if (state === 'unmaximize' || state === 'restored' || state === 'normal') {
        isMaximized.value = false;
    }
};

let receivedPushData = false;
const handleWindowData = (_event: unknown, data: Partial<PhotoViewerWindowData>) => {
    receivedPushData = true;
    applyViewerData(data);
};

onMounted(async () => {
    window.ipcRenderer.on(IpcChannels.WINDOW_STATE, handleWindowState);
    window.ipcRenderer.on(IpcChannels.WINDOW_DATA, handleWindowData);
    window.addEventListener('resize', debouncedFitToWindow);
    window.addEventListener('keydown', handleKeydown);

    try {
        const initialData = await window.ipcRenderer.invoke(IpcChannels.WINDOW_GET_DATA) as Partial<PhotoViewerWindowData> | null;
        if (!receivedPushData && initialData) {
            applyViewerData(initialData);
        }
    } catch (e) {
        console.error('[PhotoViewer] Failed to load initial data:', e);
    }

    sendWindowReady();
});

onBeforeUnmount(() => {
    window.removeEventListener('resize', debouncedFitToWindow);
    window.removeEventListener('keydown', handleKeydown);
    window.removeEventListener('mousemove', handleMouseMove);
    window.removeEventListener('mouseup', handleMouseUp);
    window.ipcRenderer.removeAllListeners(IpcChannels.WINDOW_STATE);
    window.ipcRenderer.removeAllListeners(IpcChannels.WINDOW_DATA);
    if (resizeTimer) clearTimeout(resizeTimer);
    if (toastTimer) clearTimeout(toastTimer);
    if (rafId !== null) cancelAnimationFrame(rafId);
    // 卸载前主动清空 img src 与列表引用，协助释放解码位图内存
    if (imgRef.value) {
        imgRef.value.src = '';
    }
    urls.value = [];
});

// ─── 图片加载与缩放 / 拖拽 / 旋转 ───────────────────────────────────────────────

const handleImageLoad = () => {
    isImageLoading.value = false;
    isLoadError.value = false;
    fitToWindow();
};

const handleImageError = () => {
    isImageLoading.value = false;
    isLoadError.value = true;
};

const fitToWindow = () => {
    if (!imgRef.value || !containerRef.value) return;

    const containerW = containerRef.value.clientWidth;
    const containerH = containerRef.value.clientHeight;
    const imgW = imgRef.value.naturalWidth;
    const imgH = imgRef.value.naturalHeight;
    if (!imgW || !imgH) return;

    rotation.value = 0;
    position.value = { x: 0, y: 0 };

    const scaleW = containerW / imgW;
    const scaleH = containerH / imgH;
    fitScale = Math.min(scaleW, scaleH, 1) * 0.9;
    scale.value = fitScale;
};

/** 双击在「适应窗口」与「1:1 原图 / 2x」之间切换 */
const toggleFitOrActual = () => {
    if (!imgRef.value || isLoadError.value) return;
    if (Math.abs(scale.value - fitScale) < 0.05) {
        scale.value = fitScale < 0.98 ? 1 : 2;
        position.value = { x: 0, y: 0 };
        checkBoundary();
    } else {
        fitToWindow();
    }
};

const handleKeydown = (e: KeyboardEvent) => {
    if (e.key === 'Escape') {
        closeWindow();
    } else if (e.key === 'ArrowLeft') {
        e.preventDefault();
        goPrev();
    } else if (e.key === 'ArrowRight') {
        e.preventDefault();
        goNext();
    } else if (e.key === '0') {
        fitToWindow();
    } else if (e.key === '=' || e.key === '+') {
        zoom(0.15);
    } else if (e.key === '-' || e.key === '_') {
        zoom(-0.15);
    }
};

const rotate = (deg: number) => {
    if (isLoadError.value) return;
    rotation.value = (rotation.value + deg) % 360;
    checkBoundary();
};

const zoom = (delta: number) => {
    if (isLoadError.value) return;
    scale.value = Math.max(MIN_SCALE, Math.min(MAX_SCALE, scale.value + delta));
    checkBoundary();
};

// requestAnimationFrame throttle for wheel zoom（围绕鼠标指针位置缩放）
let pendingDelta = 0;
let lastWheelClient = { x: 0, y: 0 };

const handleWheel = (e: WheelEvent) => {
    e.preventDefault();
    if (isLoadError.value) return;
    pendingDelta += e.deltaY;
    lastWheelClient = { x: e.clientX, y: e.clientY };
    if (rafId !== null) return;

    rafId = requestAnimationFrame(() => {
        rafId = null;
        const prevScale = scale.value;
        const zoomFactor = -0.001 * pendingDelta;
        const newScale = Math.max(MIN_SCALE, Math.min(MAX_SCALE, prevScale * (1 + zoomFactor)));
        if (containerRef.value && prevScale > 0 && newScale !== prevScale) {
            const rect = containerRef.value.getBoundingClientRect();
            const mx = lastWheelClient.x - (rect.left + rect.width / 2);
            const my = lastWheelClient.y - (rect.top + rect.height / 2);
            const ratio = newScale / prevScale;
            position.value.x = mx - (mx - position.value.x) * ratio;
            position.value.y = my - (my - position.value.y) * ratio;
        }
        scale.value = newScale;
        pendingDelta = 0;
        checkBoundary();
    });
};

const checkBoundary = () => {
    if (!imgRef.value || !containerRef.value) return;

    const containerW = containerRef.value.clientWidth;
    const containerH = containerRef.value.clientHeight;
    const isQuarterTurn = Math.abs(rotation.value % 180) === 90;
    const rawW = isQuarterTurn ? imgRef.value.naturalHeight : imgRef.value.naturalWidth;
    const rawH = isQuarterTurn ? imgRef.value.naturalWidth : imgRef.value.naturalHeight;
    const currentW = rawW * scale.value;
    const currentH = rawH * scale.value;

    if (currentW <= containerW && currentH <= containerH) {
        position.value.x = 0;
        position.value.y = 0;
        return;
    }

    if (currentW <= containerW) {
        position.value.x = 0;
    } else {
        const maxOffset = (currentW - containerW) / 2;
        position.value.x = Math.max(-maxOffset, Math.min(maxOffset, position.value.x));
    }

    if (currentH <= containerH) {
        position.value.y = 0;
    } else {
        const maxOffset = (currentH - containerH) / 2;
        position.value.y = Math.max(-maxOffset, Math.min(maxOffset, position.value.y));
    }
};

const handleMouseDown = (e: MouseEvent) => {
    if (e.button !== 0 || isLoadError.value) return;

    isDragging.value = true;
    lastMousePos.value = { x: e.clientX, y: e.clientY };

    window.addEventListener('mousemove', handleMouseMove);
    window.addEventListener('mouseup', handleMouseUp);
};

const handleMouseMove = (e: MouseEvent) => {
    if (!isDragging.value) return;

    const dx = e.clientX - lastMousePos.value.x;
    const dy = e.clientY - lastMousePos.value.y;

    lastMousePos.value = { x: e.clientX, y: e.clientY };

    position.value.x += dx;
    position.value.y += dy;

    checkBoundary();
};

const handleMouseUp = () => {
    isDragging.value = false;
    window.removeEventListener('mousemove', handleMouseMove);
    window.removeEventListener('mouseup', handleMouseUp);
};

// ─── 复制与保存 ──────────────────────────────────────────────────────────────────

const copyImage = async () => {
    if (!currentUrl.value || isLoadError.value) return;
    let canvas: HTMLCanvasElement | null = null;
    try {
        const resp = await fetch(currentUrl.value);
        const rawBlob = await resp.blob();
        // ClipboardItem 仅广泛支持 image/png，统一通过离屏 canvas 转为 PNG
        const bitmap = await createImageBitmap(rawBlob);
        canvas = document.createElement('canvas');
        canvas.width = bitmap.width;
        canvas.height = bitmap.height;
        const ctx = canvas.getContext('2d');
        if (!ctx) {
            bitmap.close();
            throw new Error('canvas context unavailable');
        }
        ctx.drawImage(bitmap, 0, 0);
        bitmap.close();
        const pngBlob = await new Promise<Blob>((resolve, reject) => {
            canvas!.toBlob((b) => (b ? resolve(b) : reject(new Error('toBlob failed'))), 'image/png');
        });
        await navigator.clipboard.write([new ClipboardItem({ 'image/png': pngBlob })]);
        showToast('图片已复制到剪贴板', 'success');
    } catch (e) {
        console.error('[PhotoViewer] copyImage failed:', e);
        showToast('复制图片失败', 'error');
    } finally {
        // 主动归零离屏 canvas 尺寸，及时释放大图像素缓冲区
        if (canvas) {
            canvas.width = 0;
            canvas.height = 0;
        }
    }
};

const downloadImage = () => {
    if (!currentUrl.value || isLoadError.value) return;
    const rawName = extractResourceFileName(currentUrl.value);
    const hasExt = /\.[a-zA-Z0-9]{1,8}$/.test(rawName);
    const fileName = rawName ? (hasExt ? rawName : `${rawName}.png`) : `image-${Date.now()}.png`;
    const link = document.createElement('a');
    link.href = currentUrl.value;
    link.download = fileName;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    showToast('保存成功', 'success');
};
</script>

<style lang="scss">
html,
body,
#app {
    margin: 0;
    padding: 0;
    width: 100%;
    height: 100%;
    background-color: #121212;
    overflow: hidden;
    font-family: $font-family-base;
}
</style>

<style scoped lang="scss">
.viewer-icon {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    flex-shrink: 0;
    color: currentColor;

    &--xs {
        width: $icon-size-xs;
        height: $icon-size-xs;
    }

    &--sm {
        width: $icon-size-sm;
        height: $icon-size-sm;
    }

    &--lg {
        width: $icon-size-lg;
        height: $icon-size-lg;
    }
}

.photo-viewer {
    width: 100%;
    height: 100vh;
    background-color: #121212;
    display: flex;
    flex-direction: column;
    overflow: hidden;
    position: relative;
    user-select: none;

    .viewer-title-bar {
        position: relative;
        z-index: 100;
        flex-shrink: 0;
        width: 100%;
        height: 35px;
        display: flex;
        align-items: center;
        justify-content: flex-end;
        background-color: #1e1e1e;
        -webkit-app-region: drag;

        .title-center {
            position: absolute;
            top: 50%;
            left: 50%;
            transform: translate(-50%, -50%);
            max-width: calc(100% - 220px);
            pointer-events: none;
            display: flex;
            align-items: center;
            justify-content: center;

            .title-text {
                font-size: 13px;
                color: #e2e8f0;
                white-space: nowrap;
                overflow: hidden;
                text-overflow: ellipsis;
            }
        }

        .win-btn {
            width: 35px;
            height: 35px;
            padding: 0;
            border: none;
            background: transparent;
            color: #e2e8f0;
            cursor: pointer;
            display: flex;
            align-items: center;
            justify-content: center;
            transition: background-color 0.2s ease, color 0.2s ease;
            -webkit-app-region: no-drag;

            &:hover {
                background-color: rgba(255, 255, 255, 0.1);
            }

            &:active {
                background-color: rgba(255, 255, 255, 0.2);
            }

            &.close-btn {
                &:hover {
                    background-color: #e53935;
                    color: #ffffff;
                }

                &:active {
                    background-color: #c62828;
                    color: #ffffff;
                }
            }
        }
    }

    .image-container {
        -webkit-app-region: no-drag;
        position: relative;
        flex: 1;
        width: 100%;
        min-height: 0;
        display: flex;
        align-items: center;
        justify-content: center;
        overflow: hidden;

        .viewer-image {
            max-width: none;
            max-height: none;
            will-change: transform;
            pointer-events: auto;
            opacity: 0;
            transition: opacity 0.12s ease;

            &.is-ready {
                opacity: 1;
            }
        }

        .viewer-status {
            position: absolute;
            inset: 0;
            display: flex;
            align-items: center;
            justify-content: center;
            pointer-events: none;
            color: rgba(255, 255, 255, 0.72);
            font-size: 13px;

            &--error {
                color: rgba(255, 255, 255, 0.65);
            }
        }

        .viewer-spinner {
            width: 26px;
            height: 26px;
            border: 2.5px solid rgba(255, 255, 255, 0.2);
            border-top-color: rgba(255, 255, 255, 0.85);
            border-radius: 50%;
            animation: viewer-spin 0.8s linear infinite;
        }
    }

    .nav-btn {
        -webkit-app-region: no-drag;
        position: absolute;
        top: calc(50% + 17px);
        transform: translateY(-50%);
        width: 42px;
        height: 42px;
        padding: 0;
        border-radius: 50%;
        border: 1px solid rgba(255, 255, 255, 0.14);
        background: rgba(30, 30, 30, 0.58);
        backdrop-filter: blur(8px);
        color: #ffffff;
        display: flex;
        align-items: center;
        justify-content: center;
        cursor: pointer;
        z-index: 90;
        transition: background-color 0.2s ease, transform 0.2s ease, opacity 0.2s ease;

        &--prev {
            left: 18px;
        }

        &--next {
            right: 18px;
        }

        &:hover:not(.is-disabled) {
            background: rgba(255, 255, 255, 0.22);
            transform: translateY(-50%) scale(1.06);
        }

        &:active:not(.is-disabled) {
            transform: translateY(-50%) scale(0.98);
        }

        &.is-disabled {
            opacity: 0.28;
            cursor: not-allowed;
        }
    }

    .viewer-toast {
        position: absolute;
        bottom: 84px;
        left: 50%;
        transform: translateX(-50%);
        padding: 7px 14px;
        border-radius: 999px;
        background: rgba(30, 30, 30, 0.88);
        border: 1px solid rgba(255, 255, 255, 0.14);
        box-shadow: 0 4px 14px rgba(0, 0, 0, 0.35);
        color: #f8fafc;
        font-size: 12.5px;
        line-height: 1;
        white-space: nowrap;
        pointer-events: none;
        z-index: 120;

        &--success {
            border-color: rgba(82, 196, 26, 0.45);
            color: #b7eb8f;
        }

        &--error {
            border-color: rgba(255, 77, 79, 0.45);
            color: #ffa39e;
        }
    }

    .toast-fade-enter-active,
    .toast-fade-leave-active {
        transition: opacity 0.18s ease, transform 0.18s ease;
    }

    .toast-fade-enter-from,
    .toast-fade-leave-to {
        opacity: 0;
        transform: translate(-50%, 6px);
    }

    .toolbar {
        -webkit-app-region: no-drag;
        position: absolute;
        bottom: 20px;
        left: 50%;
        transform: translateX(-50%);
        height: 50px;
        background: rgba(255, 255, 255, 0.1);
        backdrop-filter: blur(10px);
        border-radius: 25px;
        display: flex;
        align-items: center;
        padding: 0 20px;
        gap: 15px;
        box-shadow: 0 4px 15px rgba(0, 0, 0, 0.3);
        z-index: 100;
        border: 1px solid rgba(255, 255, 255, 0.1);
        color: #ffffff;

        .tool-btn,
        .zoom-label {
            position: relative;

            &[data-tooltip]::after {
                content: attr(data-tooltip);
                position: absolute;
                bottom: calc(100% + 10px);
                left: 50%;
                transform: translateX(-50%) translateY(4px);
                padding: 4px 8px;
                border-radius: 6px;
                background: rgba(20, 20, 20, 0.92);
                border: 1px solid rgba(255, 255, 255, 0.12);
                color: #f1f5f9;
                font-size: 11.5px;
                line-height: 1.2;
                white-space: nowrap;
                pointer-events: none;
                opacity: 0;
                transition: opacity 0.15s ease 0.25s, transform 0.15s ease 0.25s;
            }

            &:hover[data-tooltip]::after {
                opacity: 1;
                transform: translateX(-50%) translateY(0);
            }
        }

        .tool-btn {
            width: 30px;
            height: 30px;
            display: flex;
            align-items: center;
            justify-content: center;
            cursor: pointer;
            border-radius: 50%;
            transition: background-color 0.2s ease, transform 0.2s ease;

            &.right-rotate {
                .viewer-icon {
                    transform: rotate(270deg);
                }
            }

            &:hover {
                background: rgba(255, 255, 255, 0.2);
                transform: scale(1.1);
            }
        }

        .zoom-label {
            min-width: 42px;
            text-align: center;
            font-size: 12px;
            font-variant-numeric: tabular-nums;
            color: rgba(255, 255, 255, 0.9);
            cursor: pointer;
            padding: 3px 6px;
            border-radius: 6px;
            transition: background-color 0.2s ease;

            &:hover {
                background: rgba(255, 255, 255, 0.16);
            }
        }

        .divider {
            width: 1px;
            height: 20px;
            background: rgba(255, 255, 255, 0.2);
        }
    }
}

@keyframes viewer-spin {
    to {
        transform: rotate(360deg);
    }
}
</style>
