<template>
    <div class="image-message-bubble">
        <div
            class="image-wrapper"
            :class="{
                'is-loaded': imageLoaded,
                'is-loading': showLoadingPlaceholder,
                'is-error': isError,
                'is-clickable': isClickable,
            }"
            :style="wrapperStyle"
            @click="handleClick"
        >
            <!-- 图片主体 -->
            <img
                v-if="displayUrl && !isError"
                :src="displayUrl"
                class="image-content"
                :class="{ 'is-visible': imageLoaded }"
                decoding="async"
                alt="图片消息"
                @load="handleImageLoad"
                @error="handleImageError"
            />

            <!-- 图片加载中（单一居中占位 + 轻骨架扫光，不再与进度蒙层叠加双转圈） -->
            <div v-if="showLoadingPlaceholder" class="image-loading" aria-label="图片加载中">
                <svg class="loading-circular" viewBox="0 0 32 32" aria-hidden="true">
                    <circle class="track" cx="16" cy="16" r="12" fill="none" />
                    <circle class="arc" cx="16" cy="16" r="12" fill="none" />
                </svg>
            </div>

            <!-- 图片加载失败占位（点击可手动重试） -->
            <div v-else-if="isError" class="image-error" title="点击重新加载图片">
                <svg class="error-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
                    <rect x="3" y="4" width="18" height="16" rx="2.5" />
                    <circle cx="8.5" cy="9.5" r="1.4" fill="currentColor" stroke="none" />
                    <path d="M21 15l-4.5-4.5L9 18" />
                    <path d="M4 20L20 4" />
                </svg>
                <span class="error-text">加载失败，点击重试</span>
            </div>

            <!-- 自己发送图片时的上传进度（水位上涨样式） -->
            <MediaProgressMask
                variant="water"
                :finished="!isUploading"
                :progress="props.message.uploadProgress || 0"
            />
        </div>
    </div>
</template>

<script setup lang="ts">
import { ref, computed, watch, onBeforeUnmount } from 'vue';
import MediaProgressMask from './MediaProgressMask.vue';
import { ILocalImageMessage } from '@shared/types/chatMessage';
import { MESSAGE_UI_CONFIG } from '@shared/config/message';
import { toResourceUrl } from '@/src/utils/resourceUrl';
import { calcMediaWrapperStyle } from '@/src/utils/mediaUtils';
import { CacheOptionType, ImTypes } from '@shared/types';
import { openPhotoViewer } from '@/src/utils/window';
import { collectMemoryImages } from '@/src/utils/sessionImages';
import { ElMessage } from 'element-plus';
import { useUserStore } from '@/src/store/user';
import { useMessageStore } from '@/src/store/message';
import { messageService } from '@/src/services/messageService';

interface Props {
    message: ILocalImageMessage;
}

const props = defineProps<Props>();

const userStore = useUserStore();
const messageStore = useMessageStore();
const isSelf = computed(() => props.message.fromUserId === userStore.userID);
const messageKey = computed(() => props.message.clientId || props.message.msgId || '');

const isError = ref(false);
const errorRetryCount = ref(0);
const imageLoaded = ref(false);

// 不带 retry 查询参数的规范缩略图地址（加载成功后用于回写持久化）
const canonicalUrl = ref('');
// 实际绑定到 <img :src> 的渲染地址（重试时附带 &retry=N 绕过浏览器失败缓存）
const displayUrl = ref('');

let retryNonce = 0;
let retryTimer: ReturnType<typeof setTimeout> | null = null;

const clearRetryTimer = () => {
    if (retryTimer !== null) {
        clearTimeout(retryTimer);
        retryTimer = null;
    }
};

const buildNetworkThumbUrl = (msg: ILocalImageMessage): string => {
    if (!msg.url) return '';
    return toResourceUrl(msg.url, {
        cacheType: CacheOptionType.IMAGE_THUMB,
        width: msg.thumbnailWidth,
        height: msg.thumbnailHeight,
    });
};

const buildLocalThumbUrl = (msg: ILocalImageMessage): string => {
    if (!msg.localPath) return '';
    return toResourceUrl(msg.localPath, {
        cacheType: CacheOptionType.IMAGE_THUMB,
        width: msg.thumbnailWidth,
        height: msg.thumbnailHeight,
    });
};

const resolveInitialThumbUrl = (msg: ILocalImageMessage): string => {
    if (msg.thumbnailUrl) return msg.thumbnailUrl;
    // 自己发出的图片优先读本机原图生成缩略图；对方发来的图片直接走网络 URL 通道
    if (isSelf.value) {
        return buildLocalThumbUrl(msg) || buildNetworkThumbUrl(msg);
    }
    return buildNetworkThumbUrl(msg) || buildLocalThumbUrl(msg);
};

const appendRetryParam = (url: string, nonce: number): string => {
    if (!url || nonce <= 0) return url;
    return `${url}${url.includes('?') ? '&' : '?'}retry=${nonce}`;
};

// 自己发出的图片正在上传（0% ~ 99%）
const isUploading = computed(() => (
    isSelf.value
    && props.message.status === ImTypes.MessageStatus.MESSAGE_STATUS_SENDING
    && (props.message.uploadProgress ?? 0) < 100
));

const showLoadingPlaceholder = computed(() => (
    !imageLoaded.value && !isError.value && !isUploading.value
));

const isClickable = computed(() => !isUploading.value && (imageLoaded.value || isError.value));

watch(
    [
        messageKey,
        () => props.message.thumbnailUrl,
        () => props.message.localPath,
        () => props.message.url,
    ],
    ([key], [prevKey]) => {
        const nextUrl = resolveInitialThumbUrl(props.message);

        // 虚拟列表复用组件切换到另一条消息时重置内部状态
        if (prevKey !== undefined && key !== prevKey) {
            clearRetryTimer();
            const sameSource = Boolean(nextUrl) && nextUrl === canonicalUrl.value && !isError.value;
            canonicalUrl.value = nextUrl;
            if (!sameSource) {
                imageLoaded.value = false;
                isError.value = false;
                errorRetryCount.value = 0;
                displayUrl.value = nextUrl;
            }
            return;
        }

        // 同一条消息：若此前尚未拿到地址（或尚未开始加载），补齐首帧地址
        if (!canonicalUrl.value && nextUrl) {
            canonicalUrl.value = nextUrl;
            displayUrl.value = nextUrl;
        }
    },
    { immediate: true },
);

onBeforeUnmount(() => {
    clearRetryTimer();
});

const wrapperStyle = computed(() => calcMediaWrapperStyle(props.message, 120));

const handleImageLoad = () => {
    clearRetryTimer();
    imageLoaded.value = true;
    isError.value = false;
    errorRetryCount.value = 0;

    // 仅在真正加载成功后落盘规范的缩略图地址（不含 &retry= 参数），同时自动修复失效的旧 thumbnailUrl
    if (canonicalUrl.value && props.message.thumbnailUrl !== canonicalUrl.value) {
        props.message.thumbnailUrl = canonicalUrl.value;
        messageService.saveMessage(props.message);
    }
};

const handleImageError = () => {
    clearRetryTimer();
    if (!displayUrl.value) {
        isError.value = true;
        return;
    }

    const networkThumbUrl = buildNetworkThumbUrl(props.message);
    const activeKey = messageKey.value;

    // 1. 当前失败的是本地路径缩略图（如原图已被删除或路径失效），且存在远端 URL：立即降级到网络 URL
    if (networkThumbUrl && canonicalUrl.value !== networkThumbUrl) {
        canonicalUrl.value = networkThumbUrl;
        errorRetryCount.value = 0;
        displayUrl.value = appendRetryParam(networkThumbUrl, ++retryNonce);
        return;
    }

    // 2. 网络 URL 缩略图加载失败：带退避自动重试（规避短时网络抖动或服务端 503）
    if (networkThumbUrl && errorRetryCount.value < MESSAGE_UI_CONFIG.imageLoadMaxRetries) {
        errorRetryCount.value++;
        const delay = MESSAGE_UI_CONFIG.imageLoadRetryDelayMs * errorRetryCount.value;
        retryTimer = setTimeout(() => {
            retryTimer = null;
            if (messageKey.value !== activeKey) return;
            displayUrl.value = appendRetryParam(networkThumbUrl, ++retryNonce);
        }, delay);
        return;
    }

    // 3. 重试耗尽，展示失败占位（支持点击手动重试）
    isError.value = true;
};

const retryLoad = () => {
    clearRetryTimer();
    const targetUrl = buildNetworkThumbUrl(props.message) || resolveInitialThumbUrl(props.message);
    if (!targetUrl) {
        ElMessage.error('图片地址无效');
        return;
    }
    isError.value = false;
    imageLoaded.value = false;
    errorRetryCount.value = 0;
    canonicalUrl.value = targetUrl;
    displayUrl.value = appendRetryParam(targetUrl, ++retryNonce);
};

let openingViewer = false;

const handleClick = async () => {
    if (isUploading.value) return;

    if (isError.value) {
        retryLoad();
        return;
    }

    if (!imageLoaded.value || openingViewer) return;

    const initialSize = props.message.width && props.message.height
        ? { width: props.message.width, height: props.message.height }
        : undefined;

    openingViewer = true;
    try {
        const { urls, index } = await collectMemoryImages(messageStore.messages, props.message);
        if (urls.length === 0) {
            ElMessage.error('图片已过期或被清理');
            return;
        }
        await openPhotoViewer(urls, index, initialSize);
    } catch (e) {
        ElMessage.error('图片已过期或被清理');
        console.error('[ImageBubble] Failed to open photo viewer:', e);
    } finally {
        openingViewer = false;
    }
};
</script>

<style scoped lang="scss">
.image-message-bubble {
    width: 100%;
    height: 100%;

    .image-wrapper {
        position: relative;
        border-radius: 8px;
        overflow: hidden;
        cursor: default;
        background-color: $bg-card; // 占位底色
        border: 1px solid rgba(15, 23, 42, 0.06);
        box-shadow: 0 2px 8px rgba(0, 0, 0, 0.05);
        box-sizing: border-box;
        display: flex;
        align-items: center;
        justify-content: center;

        [data-color-scheme='dark'] & {
            border-color: rgba(255, 255, 255, 0.06);
        }

        &.is-clickable {
            cursor: pointer;
        }

        // 鼠标悬浮时的轻压暗（仅图片加载完成后生效）
        &::after {
            content: '';
            position: absolute;
            inset: 0;
            background-color: rgba(0, 0, 0, 0.14);
            opacity: 0;
            transition: opacity 0.2s ease;
            pointer-events: none;
        }

        &.is-loaded:hover::after {
            opacity: 1;
        }

        .image-content {
            display: block;
            width: 100%;
            height: 100%;
            object-fit: cover;
            opacity: 0;
            transition: opacity 0.25s ease;

            &.is-visible {
                opacity: 1;
            }
        }

        .image-loading {
            position: absolute;
            inset: 0;
            display: flex;
            align-items: center;
            justify-content: center;
            z-index: 5;
            pointer-events: none;
            overflow: hidden;

            // 轻柔骨架扫光，配合居中单转圈避免生硬黑块
            &::before {
                content: '';
                position: absolute;
                inset: 0;
                background: linear-gradient(
                    110deg,
                    transparent 25%,
                    rgba(15, 23, 42, 0.045) 50%,
                    transparent 75%
                );
                background-size: 200% 100%;
                animation: image-skeleton-shimmer 1.6s ease-in-out infinite;

                [data-color-scheme='dark'] & {
                    background: linear-gradient(
                        110deg,
                        transparent 25%,
                        rgba(255, 255, 255, 0.055) 50%,
                        transparent 75%
                    );
                    background-size: 200% 100%;
                }
            }

            .loading-circular {
                position: relative;
                z-index: 1;
                width: 26px;
                height: 26px;

                .track {
                    stroke: rgba(148, 163, 184, 0.22);
                    stroke-width: 2.6;
                }

                .arc {
                    stroke: $color-primary;
                    stroke-width: 2.6;
                    stroke-linecap: round;
                    stroke-dasharray: 24 76;
                    transform-origin: center;
                    animation: image-loading-rotate 0.9s linear infinite;
                }
            }
        }

        .image-error {
            position: absolute;
            inset: 0;
            padding: 10px 12px;
            display: flex;
            flex-direction: column;
            align-items: center;
            justify-content: center;
            gap: 6px;
            color: $color-text-secondary;
            user-select: none;
            transition: background-color 0.2s ease, color 0.2s ease;

            &:hover {
                color: $color-text-primary;
                background-color: rgba(15, 23, 42, 0.04);

                [data-color-scheme='dark'] & {
                    background-color: rgba(255, 255, 255, 0.04);
                }
            }

            .error-icon {
                width: 24px;
                height: 24px;
                opacity: 0.85;
                flex-shrink: 0;
            }

            .error-text {
                font-size: 12px;
                line-height: 1.35;
                text-align: center;
                word-break: break-word;
            }
        }
    }
}

@keyframes image-loading-rotate {
    from {
        transform: rotate(0deg);
    }

    to {
        transform: rotate(360deg);
    }
}

@keyframes image-skeleton-shimmer {
    0% {
        background-position: 200% 0;
    }

    100% {
        background-position: -200% 0;
    }
}
</style>
