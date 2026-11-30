<template>
    <div class="photo-viewer" @wheel="handleWheel" @mousedown="handleMouseDown">
        <!-- Title Bar Region (Hidden visual, but used for drag region via IPC if needed, or rely on custom frame) -->
        <TitleBar class="title-bar" :title="currentTitle" :need-max="true" theme="dark" />

        <!-- Image Container -->
        <div class="image-container" ref="containerRef" @dblclick="toggleFitOrActual">
            <img v-if="currentUrl" ref="imgRef" :src="currentUrl" class="viewer-image" :style="imageStyle"
                draggable="false" @load="handleImageLoad" />
        </div>

        <!-- Toolbar -->
        <div class="toolbar" @mousedown.stop>
            <CusTooltip content="向左旋转" placement="top">
                <div class="tool-btn" @click="rotate(-90)">
                    <RotateLeft class="app-icon app-icon--sm" />
                </div>
            </CusTooltip>
            <CusTooltip content="向右旋转" placement="top">
                <div class="tool-btn right-rotate" @click="rotate(90)">
                    <RotateRight class="app-icon app-icon--sm" />
                </div>
            </CusTooltip>
            <div class="divider"></div>
            <CusTooltip content="缩小 (-)" placement="top">
                <div class="tool-btn" @click="zoom(-0.15)">
                    <SearchZoomOut class="app-icon app-icon--sm" />
                </div>
            </CusTooltip>
            <CusTooltip content="恢复适应窗口 (0)" placement="top">
                <div class="zoom-label" @click="fitToWindow">
                    {{ Math.round(scale * 100) }}%
                </div>
            </CusTooltip>
            <CusTooltip content="放大 (+)" placement="top">
                <div class="tool-btn" @click="zoom(0.15)">
                    <SearchZoomIn class="app-icon app-icon--sm" />
                </div>
            </CusTooltip>
            <div class="divider"></div>
            <CusTooltip content="复制图片" placement="top">
                <div class="tool-btn" @click="copyImage">
                    <Copy class="app-icon app-icon--sm" />
                </div>
            </CusTooltip>
            <CusTooltip content="保存图片" placement="top">
                <div class="tool-btn" @click="downloadImage">
                    <Download class="app-icon app-icon--sm" />
                </div>
            </CusTooltip>
        </div>
    </div>
</template>

<script setup lang="ts">
import { ref, computed, onMounted, onUnmounted } from 'vue';
import { useRoute } from 'vue-router';
import { Copy, RotateLeft, RotateRight, SearchZoomIn, SearchZoomOut, Download } from 'reicon-vue';
import { windowService } from '@/src/services';
import { extractResourceFileName } from '@/src/utils/resourceUrl';
import { signalWindowReady } from '@/src/utils/window';
import { ElMessage } from 'element-plus';

// State
const route = useRoute();
const urls = ref<string[]>([]);
const currentIndex = ref(0);
const scale = ref(1);
let fitScale = 1;
const rotation = ref(0);
const position = ref({ x: 0, y: 0 });
const isDragging = ref(false);
const lastMousePos = ref({ x: 0, y: 0 });

// Refs
const containerRef = ref<HTMLElement | null>(null);
const imgRef = ref<HTMLImageElement | null>(null);

// Computed
const currentUrl = computed(() => urls.value[currentIndex.value] || '');
const currentFileName = computed(() => extractResourceFileName(currentUrl.value) || 'Image');
const currentTitle = computed(() => {
    if (!currentUrl.value) return 'Photo Viewer';
    return `图片查看 - ${currentFileName.value}`;
});

const imageStyle = computed(() => ({
    transform: `translate3d(${position.value.x}px, ${position.value.y}px, 0) scale(${scale.value}) rotate(${rotation.value}deg)`,
    cursor: isDragging.value ? 'grabbing' : (scale.value > 1 ? 'grab' : 'default'),
}));

// Lifecycle
let resizeTimer: ReturnType<typeof setTimeout> | null = null;
const debouncedFitToWindow = () => {
    if (resizeTimer) clearTimeout(resizeTimer);
    resizeTimer = setTimeout(fitToWindow, 100);
};

onMounted(() => {
    const queryUrls = route.query.urls as string;
    const queryIndex = route.query.index as string;

    if (queryUrls) {
        try {
            urls.value = JSON.parse(queryUrls);
        } catch (e) {
            console.error('Failed to parse urls', e);
            urls.value = [queryUrls];
        }
    }

    if (queryIndex) {
        currentIndex.value = parseInt(queryIndex) || 0;
    }

    window.addEventListener('resize', debouncedFitToWindow);
    window.addEventListener('keydown', handleKeydown);
    signalWindowReady();
});

onUnmounted(() => {
    window.removeEventListener('resize', debouncedFitToWindow);
    window.removeEventListener('keydown', handleKeydown);
    window.removeEventListener('mousemove', handleMouseMove);
    window.removeEventListener('mouseup', handleMouseUp);
    if (resizeTimer) clearTimeout(resizeTimer);
});

// Methods

const handleImageLoad = () => {
    fitToWindow();
};

const fitToWindow = () => {
    if (!imgRef.value || !containerRef.value) return;

    const containerW = containerRef.value.clientWidth;
    const containerH = containerRef.value.clientHeight;
    const imgW = imgRef.value.naturalWidth;
    const imgH = imgRef.value.naturalHeight;
    if (!imgW || !imgH) return;

    // Reset state
    rotation.value = 0;
    position.value = { x: 0, y: 0 };

    // Calc fit scale
    const scaleW = containerW / imgW;
    const scaleH = containerH / imgH;
    fitScale = Math.min(scaleW, scaleH, 1) * 0.9; // 90% fit
    scale.value = fitScale;
};

/** 双击在「适应窗口」与「1:1 原图 / 2x」之间切换 */
const toggleFitOrActual = () => {
    if (!imgRef.value) return;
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
        windowService.close();
    } else if (e.key === '0') {
        fitToWindow();
    } else if (e.key === '=' || e.key === '+') {
        zoom(0.15);
    } else if (e.key === '-' || e.key === '_') {
        zoom(-0.15);
    }
};

const rotate = (deg: number) => {
    rotation.value = (rotation.value + deg) % 360;
};

const zoom = (delta: number) => {
    const newScale = Math.max(0.1, Math.min(5, scale.value + delta));
    scale.value = newScale;
    checkBoundary();
};

// requestAnimationFrame throttle for wheel zoom（围绕鼠标指针位置缩放）
let rafPending = false;
let pendingDelta = 0;
let lastWheelClient = { x: 0, y: 0 };

const handleWheel = (e: WheelEvent) => {
    e.preventDefault();
    pendingDelta += e.deltaY;
    lastWheelClient = { x: e.clientX, y: e.clientY };
    if (rafPending) return;
    rafPending = true;

    requestAnimationFrame(() => {
        const prevScale = scale.value;
        const zoomFactor = -0.001 * pendingDelta;
        const newScale = Math.max(0.1, Math.min(5, prevScale * (1 + zoomFactor)));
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
        rafPending = false;
        checkBoundary();
    });
};

const checkBoundary = () => {
    if (!imgRef.value || !containerRef.value) return;

    const containerW = containerRef.value.clientWidth;
    const containerH = containerRef.value.clientHeight;
    const currentW = imgRef.value.naturalWidth * scale.value;
    const currentH = imgRef.value.naturalHeight * scale.value;

    // Early exit when image fits inside container
    if (currentW <= containerW && currentH <= containerH) {
        position.value.x = 0;
        position.value.y = 0;
        return;
    }

    // X Axis
    if (currentW <= containerW) {
        position.value.x = 0;
    } else {
        const maxOffset = (currentW - containerW) / 2;
        position.value.x = Math.max(-maxOffset, Math.min(maxOffset, position.value.x));
    }

    // Y Axis
    if (currentH <= containerH) {
        position.value.y = 0;
    } else {
        const maxOffset = (currentH - containerH) / 2;
        position.value.y = Math.max(-maxOffset, Math.min(maxOffset, position.value.y));
    }
};

const handleMouseDown = (e: MouseEvent) => {
    if (e.button !== 0) return;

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

const copyImage = async () => {
    if (!currentUrl.value) return;
    try {
        const resp = await fetch(currentUrl.value);
        const rawBlob = await resp.blob();
        // ClipboardItem 仅广泛支持 image/png，统一通过离屏 canvas 转为 PNG
        const bitmap = await createImageBitmap(rawBlob);
        const canvas = document.createElement('canvas');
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
            canvas.toBlob((b) => (b ? resolve(b) : reject(new Error('toBlob failed'))), 'image/png');
        });
        await navigator.clipboard.write([new ClipboardItem({ 'image/png': pngBlob })]);
        ElMessage.success('图片已复制到剪贴板');
    } catch (e) {
        console.error('[PhotoViewer] copyImage failed:', e);
        ElMessage.error('复制图片失败');
    }
};

const downloadImage = () => {
    if (!currentUrl.value) return;
    const rawName = extractResourceFileName(currentUrl.value);
    const hasExt = /\.[a-zA-Z0-9]{1,8}$/.test(rawName);
    const fileName = rawName ? (hasExt ? rawName : `${rawName}.png`) : `image-${Date.now()}.png`;
    const link = document.createElement('a');
    link.href = currentUrl.value;
    link.download = fileName;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    ElMessage.success('保存成功');
};

</script>

<style scoped lang="scss">
.photo-viewer {
    width: 100%;
    height: 100vh;
    background-color: #121212;
    display: flex;
    flex-direction: column;
    overflow: hidden;
    position: relative;
    user-select: none;

    .title-bar {
        z-index: 100;
        width: 100%;
        background-color: #1E1E1E;
    }

    .image-container {
        -webkit-app-region: no-drag;
        width: 100%;
        height: 100%;
        display: flex;
        align-items: center;
        justify-content: center;
        overflow: hidden;

        .viewer-image {
            max-width: none; // Allow scaling beyond container
            max-height: none;
            will-change: transform;
            pointer-events: auto;
        }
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

        .tool-btn {
            width: 30px;
            height: 30px;
            display: flex;
            align-items: center;
            justify-content: center;
            cursor: pointer;
            border-radius: 50%;
            transition: all 0.2s;

            &.right-rotate {
                transform: rotate(270deg);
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
            transition: background 0.2s;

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
</style>
