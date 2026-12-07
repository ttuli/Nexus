<template>
    <div class="cover-upload-host">
        <input
            ref="fileInput"
            type="file"
            accept="image/*"
            class="hidden-file-input"
            @change="handleFileChange"
        />

        <CusModal
            :visible="previewVisible"
            title="更换背景图"
            width="440px"
            :z-index="1100"
            :close-on-backdrop="false"
            @close="handleModalClose"
        >
            <div class="cover-crop-wrapper">
                <!-- 固定 8:3 矩形裁剪视口，响应式撑满弹窗宽度 -->
                <div
                    ref="stageRef"
                    class="cover-crop-stage"
                    :class="{ 'is-dragging': isDragging }"
                    @mousedown="startDrag"
                    @touchstart.prevent="startDrag"
                    @wheel.prevent="handleWheel"
                >
                    <img
                        v-if="previewUrl"
                        ref="previewImage"
                        :src="previewUrl"
                        alt="背景图裁剪预览"
                        class="crop-image"
                        :style="imageStyle"
                        draggable="false"
                        @load="onImageLoad"
                    />

                    <!-- 九宫格三分参考线 -->
                    <div class="crop-grid" :class="{ 'is-active': isDragging }">
                        <span class="grid-line vertical v1"></span>
                        <span class="grid-line vertical v2"></span>
                        <span class="grid-line horizontal h1"></span>
                        <span class="grid-line horizontal h2"></span>
                    </div>

                    <!-- 左下角头像重叠区域参考提示（与 ProfileWindow 480x180 中 84x84 头像对齐） -->
                    <div class="avatar-overlap-guide" aria-hidden="true">
                        <span class="guide-ring"></span>
                    </div>

                    <div class="stage-border" aria-hidden="true"></div>
                </div>

                <div v-if="processing" class="processing-bar">
                    <div class="bar"></div>
                </div>

                <!-- 操作提示 -->
                <div class="preview-meta">
                    <span class="preview-hint">拖拽调整位置，滚轮缩放（虚线为头像区域）</span>
                </div>
            </div>

            <template #footer>
                <CusButton
                    class="footer-btn"
                    type="normal"
                    :disabled="uploading"
                    :show-icon="false"
                    @click="closePreview"
                >
                    取消
                </CusButton>
                <CusButton
                    class="footer-btn"
                    type="primary"
                    :disabled="uploading || !cropInitialized"
                    :loading="uploading"
                    :show-icon="false"
                    @click="confirmUpload"
                >
                    {{ uploading ? '上传中...' : '确认更换' }}
                </CusButton>
            </template>
        </CusModal>
    </div>
</template>

<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue';
import { ElMessage } from 'element-plus';
import { ApiTypes } from '@shared/types';
import { APP_CONSTANTS } from '@shared/config/constants';
import { fileService } from '@/src/services/fileService';

interface Props {
    maxSize?: number; // MB
}

const props = withDefaults(defineProps<Props>(), {
    maxSize: 10,
});

const emit = defineEmits<{
    (e: 'success', url: string): void;
}>();

const OUTPUT_WIDTH = 960;
const OUTPUT_HEIGHT = 360;
const MAX_SCALE_MULTIPLIER = 4;

const fileInput = ref<HTMLInputElement | null>(null);
const stageRef = ref<HTMLElement | null>(null);
const previewImage = ref<HTMLImageElement | null>(null);

const previewVisible = ref(false);
const uploading = ref(false);
const processing = ref(false);
const selectedFile = ref<File | null>(null);
const previewUrl = ref('');

const stageSize = ref({ width: 0, height: 0 });
const imageReady = ref(false);
const cropInitialized = ref(false);
const scale = ref(1);
const position = ref({ x: 0, y: 0 });

const isDragging = ref(false);
const dragStart = ref({ x: 0, y: 0 });
const initialPosition = ref({ x: 0, y: 0 });

let stageObserver: ResizeObserver | null = null;
let closeCleanupTimer: ReturnType<typeof setTimeout> | null = null;

const imageStyle = computed(() => ({
    transform: `translate(${position.value.x}px, ${position.value.y}px) scale(${scale.value})`,
}));

const getMinScale = (): number => {
    const img = previewImage.value;
    const { width: stageW, height: stageH } = stageSize.value;
    if (!img || !img.naturalWidth || !img.naturalHeight || !stageW || !stageH) {
        return 1;
    }
    return Math.max(stageW / img.naturalWidth, stageH / img.naturalHeight);
};

const updatePosition = (x: number, y: number) => {
    const img = previewImage.value;
    const { width: stageW, height: stageH } = stageSize.value;
    if (!img || !img.naturalWidth || !img.naturalHeight || !stageW || !stageH) return;

    const minX = stageW - img.naturalWidth * scale.value;
    const minY = stageH - img.naturalHeight * scale.value;

    position.value = {
        x: Math.min(Math.max(x, minX), 0),
        y: Math.min(Math.max(y, minY), 0),
    };
};

const updateScale = (newScale: number, anchorX?: number, anchorY?: number) => {
    const { width: stageW, height: stageH } = stageSize.value;
    if (!stageW || !stageH || !imageReady.value) return;

    const minS = getMinScale();
    const maxS = minS * MAX_SCALE_MULTIPLIER;
    const oldScale = scale.value || minS;
    const clampedScale = Math.min(Math.max(newScale, minS), maxS);

    const cx = anchorX ?? stageW / 2;
    const cy = anchorY ?? stageH / 2;
    const ratio = clampedScale / oldScale;

    const nextX = cx - (cx - position.value.x) * ratio;
    const nextY = cy - (cy - position.value.y) * ratio;

    scale.value = clampedScale;
    updatePosition(nextX, nextY);
};

const initCropState = () => {
    const img = previewImage.value;
    const { width: stageW, height: stageH } = stageSize.value;
    if (!img || !img.naturalWidth || !img.naturalHeight || !stageW || !stageH) return;

    const minS = getMinScale();
    scale.value = minS;
    position.value = {
        x: (stageW - img.naturalWidth * minS) / 2,
        y: (stageH - img.naturalHeight * minS) / 2,
    };
    cropInitialized.value = true;
};

const syncStageSize = () => {
    const el = stageRef.value;
    if (!el) return;
    const rect = el.getBoundingClientRect();
    const nextW = rect.width;
    const nextH = rect.height;
    if (nextW <= 0 || nextH <= 0) return;

    const prevW = stageSize.value.width;
    stageSize.value = { width: nextW, height: nextH };

    if (!cropInitialized.value) {
        if (imageReady.value) {
            initCropState();
        }
        return;
    }

    if (prevW > 0 && Math.abs(nextW - prevW) > 0.5) {
        const ratio = nextW / prevW;
        const minS = getMinScale();
        const maxS = minS * MAX_SCALE_MULTIPLIER;
        scale.value = Math.min(Math.max(scale.value * ratio, minS), maxS);
        updatePosition(position.value.x * ratio, position.value.y * ratio);
    } else {
        updatePosition(position.value.x, position.value.y);
    }
};

const onImageLoad = () => {
    imageReady.value = true;
    syncStageSize();
    if (!cropInitialized.value) {
        initCropState();
    }
};

const openPicker = () => {
    if (uploading.value) return;
    fileInput.value?.click();
};

const resetInput = () => {
    if (fileInput.value) {
        fileInput.value.value = '';
    }
};

const handleFileChange = (event: Event) => {
    const target = event.target as HTMLInputElement;
    const file = target.files?.[0];
    if (!file) return;

    if (!file.type.startsWith('image/')) {
        ElMessage.error('请选择图片文件');
        resetInput();
        return;
    }

    const maxBytes = props.maxSize * 1024 * 1024;
    if (file.size > maxBytes) {
        ElMessage.error(`图片大小不能超过 ${props.maxSize}MB`);
        resetInput();
        return;
    }

    if (closeCleanupTimer !== null) {
        clearTimeout(closeCleanupTimer);
        closeCleanupTimer = null;
    }

    if (previewUrl.value) {
        URL.revokeObjectURL(previewUrl.value);
    }

    imageReady.value = false;
    cropInitialized.value = false;
    scale.value = 1;
    position.value = { x: 0, y: 0 };
    selectedFile.value = file;
    previewUrl.value = URL.createObjectURL(file);
    previewVisible.value = true;
    resetInput();
};

const startDrag = (e: MouseEvent | TouchEvent) => {
    if (!cropInitialized.value || uploading.value) return;
    isDragging.value = true;
    const clientX = e instanceof MouseEvent ? e.clientX : e.touches[0].clientX;
    const clientY = e instanceof MouseEvent ? e.clientY : e.touches[0].clientY;

    dragStart.value = { x: clientX, y: clientY };
    initialPosition.value = { ...position.value };

    window.addEventListener('mousemove', onDrag);
    window.addEventListener('mouseup', stopDrag);
    window.addEventListener('touchmove', onDrag, { passive: false });
    window.addEventListener('touchend', stopDrag);
};

const onDrag = (e: MouseEvent | TouchEvent) => {
    if (!isDragging.value) return;
    e.preventDefault();

    const clientX = e instanceof MouseEvent ? e.clientX : e.touches[0].clientX;
    const clientY = e instanceof MouseEvent ? e.clientY : e.touches[0].clientY;

    updatePosition(
        initialPosition.value.x + (clientX - dragStart.value.x),
        initialPosition.value.y + (clientY - dragStart.value.y),
    );
};

const stopDrag = () => {
    if (!isDragging.value) return;
    isDragging.value = false;
    window.removeEventListener('mousemove', onDrag);
    window.removeEventListener('mouseup', stopDrag);
    window.removeEventListener('touchmove', onDrag);
    window.removeEventListener('touchend', stopDrag);
};

const handleWheel = (e: WheelEvent) => {
    if (!cropInitialized.value || uploading.value) return;
    const rect = stageRef.value?.getBoundingClientRect();
    const anchorX = rect ? e.clientX - rect.left : undefined;
    const anchorY = rect ? e.clientY - rect.top : undefined;
    const ZOOM_SPEED = 0.08;
    const factor = e.deltaY > 0 ? 1 - ZOOM_SPEED : 1 + ZOOM_SPEED;
    updateScale(scale.value * factor, anchorX, anchorY);
};

const handleModalClose = () => {
    if (!uploading.value) {
        closePreview();
    }
};

const closePreview = () => {
    stopDrag();
    previewVisible.value = false;
    if (closeCleanupTimer !== null) {
        clearTimeout(closeCleanupTimer);
    }
    closeCleanupTimer = setTimeout(() => {
        closeCleanupTimer = null;
        selectedFile.value = null;
        imageReady.value = false;
        cropInitialized.value = false;
        if (previewUrl.value) {
            URL.revokeObjectURL(previewUrl.value);
            previewUrl.value = '';
        }
        resetInput();
    }, 300);
};

const confirmUpload = async () => {
    const img = previewImage.value;
    const file = selectedFile.value;
    const { width: stageW, height: stageH } = stageSize.value;
    if (!img || !file || !cropInitialized.value || !stageW || !stageH || uploading.value) {
        return;
    }

    uploading.value = true;
    processing.value = true;

    try {
        const canvas = document.createElement('canvas');
        canvas.width = OUTPUT_WIDTH;
        canvas.height = OUTPUT_HEIGHT;
        const ctx = canvas.getContext('2d');
        if (!ctx) {
            throw new Error('Failed to create canvas 2D context');
        }

        ctx.fillStyle = '#0f172a';
        ctx.fillRect(0, 0, OUTPUT_WIDTH, OUTPUT_HEIGHT);

        ctx.scale(OUTPUT_WIDTH / stageW, OUTPUT_HEIGHT / stageH);
        ctx.translate(position.value.x, position.value.y);
        ctx.scale(scale.value, scale.value);
        ctx.drawImage(img, 0, 0);

        const blob = await new Promise<Blob | null>((resolve) => {
            canvas.toBlob(resolve, 'image/jpeg', APP_CONSTANTS.imageCompressQuality / 100);
        });
        if (!blob) {
            throw new Error('Failed to encode cover image');
        }

        const baseName = file.name.replace(/\.[^.]+$/, '') || 'cover';
        const croppedFile = new File([blob], `${baseName}.jpg`, { type: 'image/jpeg' });

        const { promise } = fileService.uploadFile(
            croppedFile,
            ApiTypes.file.FileType.FileTypeUserBackground,
        );
        const url = await promise;
        emit('success', url);
        closePreview();
    } catch (error) {
        console.error('Failed to upload cover:', error);
        ElMessage.error('背景图上传失败，请重试');
    } finally {
        uploading.value = false;
        processing.value = false;
    }
};

const attachObserver = (el: HTMLElement | null) => {
    stageObserver?.disconnect();
    stageObserver = null;
    if (!el || typeof ResizeObserver === 'undefined') return;
    stageObserver = new ResizeObserver(() => {
        syncStageSize();
    });
    stageObserver.observe(el);
    syncStageSize();
};

watch(stageRef, (el) => {
    attachObserver(el);
});

onMounted(() => {
    attachObserver(stageRef.value);
});

onBeforeUnmount(() => {
    stopDrag();
    stageObserver?.disconnect();
    stageObserver = null;
    if (closeCleanupTimer !== null) {
        clearTimeout(closeCleanupTimer);
        closeCleanupTimer = null;
    }
    if (previewUrl.value) {
        URL.revokeObjectURL(previewUrl.value);
        previewUrl.value = '';
    }
});

defineExpose({
    openPicker,
});
</script>

<style scoped lang="scss">
.cover-upload-host {
    display: contents;
}

.hidden-file-input {
    display: none;
}

.cover-crop-wrapper {
    display: flex;
    flex-direction: column;
    gap: 12px;
    user-select: none;
}

.cover-crop-stage {
    width: 100%;
    aspect-ratio: 8 / 3;
    position: relative;
    overflow: hidden;
    border-radius: 10px;
    background: #0f172a;
    cursor: grab;
    touch-action: none;

    &.is-dragging,
    &:active {
        cursor: grabbing;
    }

    .crop-image {
        position: absolute;
        top: 0;
        left: 0;
        transform-origin: 0 0;
        max-width: none;
        max-height: none;
        pointer-events: none;
        will-change: transform;
    }

    .crop-grid {
        position: absolute;
        inset: 0;
        pointer-events: none;
        z-index: 2;
        opacity: 0.45;
        transition: opacity 0.18s ease;

        &.is-active {
            opacity: 0.85;
        }

        .grid-line {
            position: absolute;
            background: rgba(255, 255, 255, 0.35);
            box-shadow: 0 0 1px rgba(0, 0, 0, 0.35);

            &.vertical {
                top: 0;
                bottom: 0;
                width: 1px;
            }

            &.v1 {
                left: 33.333%;
            }

            &.v2 {
                left: 66.666%;
            }

            &.horizontal {
                left: 0;
                right: 0;
                height: 1px;
            }

            &.h1 {
                top: 33.333%;
            }

            &.h2 {
                top: 66.666%;
            }
        }
    }

    .avatar-overlap-guide {
        position: absolute;
        left: 5%;
        width: 17.5%;
        aspect-ratio: 1;
        bottom: -23.333%;
        pointer-events: none;
        z-index: 3;

        .guide-ring {
            display: block;
            width: 100%;
            height: 100%;
            border-radius: 50%;
            border: 1.5px dashed rgba(255, 255, 255, 0.72);
            background: rgba(15, 23, 42, 0.25);
            box-shadow: 0 0 0 1px rgba(0, 0, 0, 0.2);
            box-sizing: border-box;
        }
    }

    .stage-border {
        position: absolute;
        inset: 0;
        border-radius: inherit;
        border: 1px solid rgba(255, 255, 255, 0.16);
        pointer-events: none;
        z-index: 4;
    }
}

.processing-bar {
    width: 100%;
    height: 4px;
    background: $bg-disabled;
    border-radius: 2px;
    overflow: hidden;

    .bar {
        width: 100%;
        height: 100%;
        background: $color-primary;
        transform-origin: left;
        animation: cover-loading 1s infinite linear;
    }
}

.preview-meta {
    text-align: center;

    .preview-hint {
        font-size: 12px;
        color: $color-text-secondary;
    }
}

.footer-btn {
    min-width: 80px;
    width: auto;
    height: 36px !important;
    border-radius: 8px !important;
    font-size: 13.5px !important;
}

@keyframes cover-loading {
    0% {
        transform: translateX(-100%);
    }

    50% {
        transform: translateX(0);
    }

    100% {
        transform: translateX(100%);
    }
}
</style>
