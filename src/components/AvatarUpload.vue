<template>
  <div class="avatar-upload" :class="{ 'is-preview-open': previewVisible }" @click.capture.stop="onContainerClick">
    <CusTooltip :content="title" :disabled="previewVisible" placement="top">
      <div class="avatar-trigger">
        <Avatar :uid="uid" :type="type" :override-src="previewSrc" :width="'100%'" :height="'100%'" :radius="'50%'" />
        <div class="avatar-overlay">
          <svg viewBox="0 0 24 24" class="camera-icon">
            <path
              d="M12 15.5c1.93 0 3.5-1.57 3.5-3.5s-1.57-3.5-3.5-3.5-3.5 1.57-3.5 3.5 1.57 3.5 3.5 3.5zM17.5 9c.28 0 .5-.22.5-.5s-.22-.5-.5-.5-.5.22-.5.5.22.5.5.5zM20 4h-3.17l-1.24-1.35c-.37-.41-.91-.65-1.47-.65H9.88c-.56 0-1.1.24-1.47.65L7.17 4H4c-1.1 0-2 .9-2 2v12c0 1.1.9 2 2 2h16c1.1 0 2-.9 2-2V6c0-1.1-.9-2-2-2zm-8 13c-2.76 0-5-2.24-5-5s2.24-5 5-5 5 2.24 5 5-2.24 5-5 5z" />
          </svg>
        </div>
      </div>
    </CusTooltip>
    <input ref="avatarInput" type="file" accept="image/*" @change="handleAvatarChange" style="display: none" />

    <!-- 头像预览弹窗 -->
    <CusModal :visible="previewVisible" title="修改头像" width="360px" :z-index="1100" :close-on-backdrop="closeOnBackdrop" @close="handleOverlayClick">
      <div ref="stageRef" class="avatar-crop-container" :class="{ 'is-animated': isAnimated }" @mousedown="startDrag"
        @touchstart.prevent="startDrag" @wheel.prevent="handleWheel">
        <div class="crop-mask"></div>
        <img v-if="previewUrl" ref="previewImage" :src="previewUrl" alt="头像预览" class="crop-image"
          :class="{ 'is-animated': isAnimated }" :style="isAnimated ? undefined : imageStyle" draggable="false"
          @load="onImageLoad" />
      </div>
      <div v-if="!isAnimated" class="crop-toolbar-row">
        <ImageCropToolbar :disabled="uploading || !cropInitialized" :can-reset="isModified" @rotate-left="rotateLeft"
          @rotate-right="rotateRight" @reset="resetCrop" />
      </div>
      <div v-if="processing" class="processing-bar">
        <div class="bar"></div>
      </div>
      <div class="preview-info">
        <p class="preview-label">{{ isAnimated ? '动图将保留动画直接上传（按居中区域展示）' : '拖拽调整位置，滚轮缩放' }}</p>
        <p class="file-info">{{ selectedFile?.name }}</p>
        <p class="file-size" v-if="selectedFile">{{ formatSize(selectedFile.size) }}</p>
      </div>
      <template #footer>
        <CusButton class="footer-btn" type="normal" @click="closePreview" :disabled="uploading" :show-icon="false">
          取消
        </CusButton>
        <CusButton class="footer-btn" type="primary" :disabled="uploading || (!isAnimated && !cropInitialized)"
          :loading="uploading" @click="confirmUpload" :show-icon="false">
          {{ uploading ? (deferUpload ? '处理中...' : '上传中...') : (deferUpload ? '确认' : '确认更换') }}
        </CusButton>
      </template>
    </CusModal>
  </div>
</template>

<script setup lang="ts">
import { ref, onUnmounted } from 'vue'
import { fileService } from '@/src/services/fileService'
import { formatFileSize as formatSize } from '@/src/utils/fileFormat'
import { ElMessage } from 'element-plus'
import { ApiTypes } from '@shared/types'
import { APP_CONSTANTS, AVATAR_CONFIG } from '@shared/config/constants'
import { hasCanvasTransparency, isAnimatedImageFile } from '@/src/utils/imageFormat'
import { useImageCrop } from '@/src/composables/useImageCrop'
import ImageCropToolbar from '@/src/components/ImageCropToolbar.vue'

interface Props {
  uid: number
  title?: string
  maxSize?: number // MB（静态图上限）
  maxAnimatedSize?: number // MB（动态图直传上限）
  type?: 'user' | 'group'
  /** 是否允许点击遮罩空白处关闭头像裁剪弹窗（默认 true 保持原有复用行为） */
  closeOnBackdrop?: boolean
  /** 延迟上传模式：确认裁剪后不立即上传 OSS，改为 emit('select', { file, previewUrl }) */
  deferUpload?: boolean
  /** 外部覆盖预览图 URL（如延迟上传模式下父组件持有的本地裁剪 blob: URL） */
  previewSrc?: string
}

interface Emits {
  (e: 'success', url: string): void
  (e: 'select', payload: { file: File; previewUrl: string }): void
}

const props = withDefaults(defineProps<Props>(), {
  title: '点击修改头像',
  maxSize: AVATAR_CONFIG.maxStaticSizeMB,
  maxAnimatedSize: AVATAR_CONFIG.maxAnimatedSizeMB,
  closeOnBackdrop: true,
  deferUpload: false,
  previewSrc: ''
})

const emit = defineEmits<Emits>()

// 响应式变量
const avatarInput = ref<HTMLInputElement>()
const previewVisible = ref(false)
const uploading = ref(false)
const selectedFile = ref<File | null>(null)
const isAnimated = ref(false)
const previewUrl = ref('')
const processing = ref(false)
let closeCleanupTimer: ReturnType<typeof setTimeout> | null = null
let selectRequestId = 0

// Crop state
const stageRef = ref<HTMLElement>()
const previewImage = ref<HTMLImageElement>()
const CONTAINER_SIZE = 280
const MAX_SCALE_MULTIPLIER = 5 // Max zoom relative to minScale

const {
  cropInitialized,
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
  zoomSpeed: 0.05,
  disabled: () => isAnimated.value || uploading.value,
  fallbackStageSize: { width: CONTAINER_SIZE, height: CONTAINER_SIZE },
})

// 打开文件选择器
const openAvatarUpload = () => {
  if (uploading.value) return
  avatarInput.value?.click()
}

// 容器点击
const onContainerClick = () => {
  if (previewVisible.value) return
  openAvatarUpload()
}

// 处理文件选择
const handleAvatarChange = async (event: Event) => {
  const target = event.target as HTMLInputElement
  const file = target.files?.[0]

  if (!file) return

  if (closeCleanupTimer) {
    clearTimeout(closeCleanupTimer)
    closeCleanupTimer = null
  }

  // 验证文件类型
  if (!file.type.startsWith('image/')) {
    ElMessage.error('请选择图片文件')
    resetInput()
    return
  }

  const reqId = ++selectRequestId
  const animated = await isAnimatedImageFile(file)
  if (reqId !== selectRequestId) return

  // 验证文件大小（动图原图直传，采用独立的体积上限）
  if (animated) {
    const maxAnimatedBytes = props.maxAnimatedSize * 1024 * 1024
    if (file.size > maxAnimatedBytes) {
      ElMessage.error(`动态头像大小不能超过 ${props.maxAnimatedSize}MB`)
      resetInput()
      return
    }
  } else {
    const maxSizeBytes = props.maxSize * 1024 * 1024
    if (file.size > maxSizeBytes) {
      ElMessage.error(`图片大小不能超过 ${props.maxSize}MB`)
      resetInput()
      return
    }
  }

  // 清理旧的 URL
  if (previewUrl.value) {
    URL.revokeObjectURL(previewUrl.value)
  }

  isAnimated.value = animated
  selectedFile.value = file
  resetForNewImage()
  previewUrl.value = URL.createObjectURL(file)
  previewVisible.value = true
}

const resetInput = () => {
  if (avatarInput.value) {
    avatarInput.value.value = ''
  }
}

// 点击遮罩层关闭
const handleOverlayClick = () => {
  if (!uploading.value) {
    closePreview()
  }
}

// 关闭预览
const closePreview = () => {
  stopDrag()
  previewVisible.value = false
  if (closeCleanupTimer) {
    clearTimeout(closeCleanupTimer)
  }
  closeCleanupTimer = setTimeout(() => {
    // Wait for transition
    selectedFile.value = null
    isAnimated.value = false
    resetForNewImage()
    if (previewUrl.value) {
      URL.revokeObjectURL(previewUrl.value)
      previewUrl.value = ''
    }
    resetInput()
    closeCleanupTimer = null
  }, 300)
}

// 确认上传
const confirmUpload = async () => {
  if (!selectedFile.value || !previewImage.value) return

  uploading.value = true
  processing.value = true

  try {
    let uploadFile: File
    let deferredPreviewBlob: Blob

    if (isAnimated.value) {
      // 动态图（GIF / 动态 WebP / APNG）跳过裁剪，原文件直传以完整保留动画与透明通道
      uploadFile = selectedFile.value
      deferredPreviewBlob = selectedFile.value
    } else {
      // 静态图按配置尺寸裁剪；透明图导出 PNG 保留透明通道，不透明图导出 JPEG 压缩体积
      const canvas = document.createElement('canvas')
      const ctx = canvas.getContext('2d')
      if (!ctx) throw new Error('Failed to get canvas context')

      const outputSize = AVATAR_CONFIG.outputSizePx
      canvas.width = outputSize
      canvas.height = outputSize

      drawToCanvas(ctx, outputSize, outputSize)

      const hasTransparency = hasCanvasTransparency(ctx, outputSize, outputSize)
      const outputMime = hasTransparency ? 'image/png' : 'image/jpeg'
      const outputQuality = hasTransparency ? undefined : APP_CONSTANTS.imageCompressQuality / 100

      const blob = await new Promise<Blob | null>(resolve => canvas.toBlob(resolve, outputMime, outputQuality))
      if (!blob) throw new Error('Failed to create blob')

      uploadFile = new File([blob], selectedFile.value.name, { type: outputMime })
      deferredPreviewBlob = blob
    }

    if (props.deferUpload) {
      const deferredPreviewUrl = URL.createObjectURL(deferredPreviewBlob)
      emit('select', { file: uploadFile, previewUrl: deferredPreviewUrl })
      closePreview()
      return
    }

    const fileType = props.type === 'group'
      ? ApiTypes.file.FileType.FileTypeGroupAvatar
      : ApiTypes.file.FileType.FileTypeAvatar
    const { promise } = fileService.uploadFile(uploadFile, fileType)
    const url = await promise

    emit('success', url)
    closePreview()
  } catch (error) {
    ElMessage.error(props.deferUpload ? '头像处理失败，请重试' : '头像上传失败，请重试')
  } finally {
    uploading.value = false
    processing.value = false
  }
}

// Cleanup
onUnmounted(() => {
  stopDrag()
  if (closeCleanupTimer) {
    clearTimeout(closeCleanupTimer)
    closeCleanupTimer = null
  }
  if (previewUrl.value) {
    URL.revokeObjectURL(previewUrl.value)
  }
})
</script>

<style scoped lang="scss">
.avatar-upload {
  position: relative;
  display: flex;
  align-items: center;
  justify-content: center;
  width: 90px;
  height: 90px;
  cursor: pointer;
  border-radius: 50%;
  overflow: hidden;
  transition: transform 0.2s ease;
  user-select: none;
  -webkit-user-drag: none;

  &.is-preview-open {
    cursor: default;
  }

  .avatar-trigger {
    width: 100%;
    height: 100%;
    position: relative;
    display: flex;
    align-items: center;
    justify-content: center;
  }

  &:hover {
    .avatar-overlay {
      opacity: 1;
    }
  }
}

.avatar-overlay {
  position: absolute;
  top: 0;
  left: 0;
  right: 0;
  bottom: 0;
  background: rgba(0, 0, 0, 0.4);
  backdrop-filter: blur(2px);
  display: flex;
  align-items: center;
  justify-content: center;
  opacity: 0;
  transition: opacity 0.3s ease;
  border-radius: 50%;
  pointer-events: none;

  .camera-icon {
    width: 24px;
    height: 24px;
    fill: #fff;
    filter: drop-shadow(0 2px 4px rgba(0, 0, 0, 0.2));
  }
}

/* Modal Styles */
.avatar-crop-container {
  width: 280px;
  height: 280px;
  position: relative;
  overflow: hidden;
  background-color: #1f2328;
  background-image:
    linear-gradient(45deg, #2b3036 25%, transparent 25%),
    linear-gradient(-45deg, #2b3036 25%, transparent 25%),
    linear-gradient(45deg, transparent 75%, #2b3036 75%),
    linear-gradient(-45deg, transparent 75%, #2b3036 75%);
  background-size: 16px 16px;
  background-position: 0 0, 0 8px, 8px -8px, -8px 0;
  cursor: grab;
  border-radius: 8px;
  user-select: none;
  margin: 0 auto; // Center horizontally

  &:active {
    cursor: grabbing;
  }

  &.is-animated {
    cursor: default;

    &:active {
      cursor: default;
    }
  }

  .crop-mask {
    position: absolute;
    top: 0;
    left: 0;
    width: 100%;
    height: 100%;
    pointer-events: none;
    z-index: 10;
    // Inscribed circle mask: transparent in center, dark outside
    background: radial-gradient(circle closest-side, transparent 99%, rgba(0, 0, 0, 0.6) 100%);
  }

  .crop-image {
    position: absolute;
    transform-origin: 0 0; // Transform from top-left to make calculation easier
    max-width: none;
    max-height: none;
    pointer-events: none;

    &.is-animated {
      inset: 0;
      width: 100%;
      height: 100%;
      object-fit: cover;
    }
  }
}

.crop-toolbar-row {
  display: flex;
  justify-content: center;
  margin-top: $spacing-md;
}

.processing-bar {
  width: 100%;
  height: 4px;
  background: $bg-disabled;
  border-radius: 2px;
  overflow: hidden;
  margin-top: $spacing-md;

  .bar {
    width: 100%;
    height: 100%;
    background: $color-primary;
    transform-origin: left;
    animation: loading 1s infinite linear;
  }
}

.preview-info {
  text-align: center;
  margin-top: $spacing-md;

  .preview-label {
    font-size: $font-size-base;
    color: $color-text-primary;
    font-weight: $font-weight-medium;
    margin: 0 0 $spacing-xs;
  }

  .file-info {
    font-size: $font-size-sm;
    color: $color-text-secondary;
    margin: 0;
    max-width: 200px;
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
    margin: 0 auto;
  }

  .file-size {
    font-size: 10px;
    color: $color-text-placeholder;
    margin-top: 2px;
  }
}

.footer-btn {
  min-width: 80px;
  width: auto;
  height: 36px !important;
  border-radius: 8px !important;
  font-size: 14px !important;
}

// Animations
@keyframes loading {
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