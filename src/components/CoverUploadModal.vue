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
                    :class="{ 'is-dragging': isDragging, 'is-animated': isAnimated }"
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
                        :class="{ 'is-animated': isAnimated }"
                        :style="isAnimated ? undefined : imageStyle"
                        draggable="false"
                        @load="onImageLoad"
                    />

                    <!-- 九宫格三分参考线 -->
                    <div v-if="!isAnimated" class="crop-grid" :class="{ 'is-active': isDragging }">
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

                <div v-if="!isAnimated" class="crop-toolbar-row">
                    <ImageCropToolbar
                        :disabled="uploading || !cropInitialized"
                        :can-reset="isModified"
                        @rotate-left="rotateLeft"
                        @rotate-right="rotateRight"
                        @reset="resetCrop"
                    />
                </div>

                <div v-if="processing" class="processing-bar">
                    <div class="bar"></div>
                </div>

                <!-- 操作提示 -->
                <div class="preview-meta">
                    <span class="preview-hint">
                        {{
                            isAnimated
                                ? '动图将保留动画直接上传（按居中区域展示，虚线为头像区域）'
                                : '拖拽调整位置，滚轮缩放（虚线为头像区域）'
                        }}
                    </span>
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
                    :disabled="uploading || (!isAnimated && !cropInitialized)"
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
import { onBeforeUnmount, ref } from 'vue';
import { ElMessage } from 'element-plus';
import { ApiTypes } from '@shared/types';
import { APP_CONSTANTS, COVER_CONFIG } from '@shared/config/constants';
import { fileService } from '@/src/services/fileService';
import { isAnimatedImageFile } from '@/src/utils/imageFormat';
import { useImageCrop } from '@/src/composables/useImageCrop';
import ImageCropToolbar from '@/src/components/ImageCropToolbar.vue';

interface Props {
    maxSize?: number; // MB（静态图上限）
    maxAnimatedSize?: number; // MB（动态图直传上限）
}

const props = withDefaults(defineProps<Props>(), {
    maxSize: COVER_CONFIG.maxStaticSizeMB,
    maxAnimatedSize: COVER_CONFIG.maxAnimatedSizeMB,
});

const emit = defineEmits<{
    (e: 'success', url: string): void;
}>();

const MAX_SCALE_MULTIPLIER = 4;

const fileInput = ref<HTMLInputElement | null>(null);
const stageRef = ref<HTMLElement | null>(null);
const previewImage = ref<HTMLImageElement | null>(null);

const previewVisible = ref(false);
const uploading = ref(false);
const processing = ref(false);
const selectedFile = ref<File | null>(null);
const isAnimated = ref(false);
const previewUrl = ref('');

const stageSizeFallback = { width: 400, height: 150 };
const {
    stageSize,
    cropInitialized,
    isDragging,
    isModified,
    imageStyle,
    onImageLoad,
    startDrag,
    stopDrag,
    handleWheel,
    rotateLeft,
    rotateRight,
    resetCrop,
    resetForNewImage,
    drawToCanvas,
} = useImageCrop({
    stageRef,
    imageRef: previewImage,
    maxScaleMultiplier: MAX_SCALE_MULTIPLIER,
    zoomSpeed: 0.08,
    disabled: () => isAnimated.value || uploading.value,
    fallbackStageSize: stageSizeFallback,
});

let closeCleanupTimer: ReturnType<typeof setTimeout> | null = null;
let selectRequestId = 0;

const openPicker = () => {
    if (uploading.value) return;
    fileInput.value?.click();
};

const resetInput = () => {
    if (fileInput.value) {
        fileInput.value.value = '';
    }
};

const handleFileChange = async (event: Event) => {
    const target = event.target as HTMLInputElement;
    const file = target.files?.[0];
    if (!file) return;

    if (!file.type.startsWith('image/')) {
        ElMessage.error('请选择图片文件');
        resetInput();
        return;
    }

    const reqId = ++selectRequestId;
    const animated = await isAnimatedImageFile(file);
    if (reqId !== selectRequestId) return;

    if (animated) {
        const maxAnimatedBytes = props.maxAnimatedSize * 1024 * 1024;
        if (file.size > maxAnimatedBytes) {
            ElMessage.error(`动态背景图大小不能超过 ${props.maxAnimatedSize}MB`);
            resetInput();
            return;
        }
    } else {
        const maxBytes = props.maxSize * 1024 * 1024;
        if (file.size > maxBytes) {
            ElMessage.error(`图片大小不能超过 ${props.maxSize}MB`);
            resetInput();
            return;
        }
    }

    if (closeCleanupTimer !== null) {
        clearTimeout(closeCleanupTimer);
        closeCleanupTimer = null;
    }

    if (previewUrl.value) {
        URL.revokeObjectURL(previewUrl.value);
    }

    isAnimated.value = animated;
    resetForNewImage();
    selectedFile.value = file;
    previewUrl.value = URL.createObjectURL(file);
    previewVisible.value = true;
    resetInput();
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
        isAnimated.value = false;
        resetForNewImage();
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
    if (!img || !file || uploading.value) {
        return;
    }
    const { width: stageW, height: stageH } = stageSize.value;
    if (!isAnimated.value && (!cropInitialized.value || !stageW || !stageH)) {
        return;
    }

    uploading.value = true;
    processing.value = true;

    try {
        let uploadFile: File;

        if (isAnimated.value) {
            // 动态图（GIF / 动态 WebP / APNG）跳过裁剪，原文件直传以完整保留动画
            uploadFile = file;
        } else {
            const outputWidth = COVER_CONFIG.outputWidthPx;
            const outputHeight = COVER_CONFIG.outputHeightPx;
            const canvas = document.createElement('canvas');
            canvas.width = outputWidth;
            canvas.height = outputHeight;
            const ctx = canvas.getContext('2d');
            if (!ctx) {
                throw new Error('Failed to create canvas 2D context');
            }

            ctx.fillStyle = '#0f172a';
            ctx.fillRect(0, 0, outputWidth, outputHeight);

            drawToCanvas(ctx, outputWidth, outputHeight);

            const blob = await new Promise<Blob | null>((resolve) => {
                canvas.toBlob(resolve, 'image/jpeg', APP_CONSTANTS.imageCompressQuality / 100);
            });
            if (!blob) {
                throw new Error('Failed to encode cover image');
            }

            const baseName = file.name.replace(/\.[^.]+$/, '') || 'cover';
            uploadFile = new File([blob], `${baseName}.jpg`, { type: 'image/jpeg' });
        }

        const { promise } = fileService.uploadFile(
            uploadFile,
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

onBeforeUnmount(() => {
    selectRequestId += 1;
    stopDrag();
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

    &.is-animated {
        cursor: default;

        &:active {
            cursor: default;
        }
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

        &.is-animated {
            inset: 0;
            width: 100%;
            height: 100%;
            object-fit: cover;
        }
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

.crop-toolbar-row {
    display: flex;
    justify-content: center;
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
