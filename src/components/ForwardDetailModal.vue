<template>
    <CusModal :visible="visible" :title="modalTitle" width="var(--modal-forward-detail-width)" @close="emit('close')">
        <div class="forward-detail-list">
            <div v-if="!items.length" class="empty-detail">暂无聊天记录</div>

            <div v-for="(item, index) in items" :key="index" class="detail-row">
                <Avatar
                    class="row-avatar"
                    :uid="item.senderId"
                    type="user"
                    width="var(--modal-avatar-size)"
                    height="var(--modal-avatar-size)"
                    :override-src="resolveOverrideAvatar(item)"
                    :disable-click="true"
                />
                <div class="row-main">
                    <div class="row-meta">
                        <span class="sender-name">{{ resolveSenderName(item) }}</span>
                        <span class="send-time">{{ formatTime(item.sendTime) }}</span>
                    </div>

                    <StickerRenderer v-if="stickers[index]" :sticker="stickers[index]" />
                    <!-- 图片 -->
                    <div
                        v-else-if="isImageType(item.msgType) && item.mediaUrl"
                        class="media-box"
                        :style="getMediaStyle(item)"
                        @click="openImage(item)"
                    >
                        <img
                            :src="getThumbUrl(item, CacheOptionType.IMAGE_THUMB)"
                            alt="图片"
                            decoding="async"
                            draggable="false"
                        />
                    </div>

                    <!-- 视频 -->
                    <div
                        v-else-if="isVideoType(item.msgType) && item.mediaUrl"
                        class="media-box video"
                        :style="getMediaStyle(item)"
                        @click="openVideo(item, index)"
                    >
                        <img
                            :src="getThumbUrl(item, CacheOptionType.VIDEO_THUMB)"
                            alt="视频"
                            decoding="async"
                            draggable="false"
                        />
                        <span class="play-badge">
                            <Play v-if="loadingIndex !== index" class="app-icon app-icon--md" />
                            <span v-else class="loading-text">…</span>
                        </span>
                        <span v-if="getVideoDuration(item)" class="duration-badge">{{ getVideoDuration(item) }}</span>
                    </div>

                    <!-- 文件 -->
                    <div
                        v-else-if="isFileType(item.msgType)"
                        class="file-card"
                        :class="{ 'is-loading': loadingIndex === index }"
                        @click="openFile(item, index)"
                    >
                        <span class="file-icon" :style="{ background: getFileIconColor(item) }">
                            {{ getFileExt(item) }}
                        </span>
                        <div class="file-info">
                            <span class="file-name">{{ getFileName(item) }}</span>
                            <span class="file-sub">
                                {{ getFileSizeText(item) }}
                                <template v-if="loadingIndex === index"> · 下载中...</template>
                                <template v-else-if="downloadedMap.has(index)"> · 点击打开</template>
                                <template v-else-if="item.mediaUrl"> · 点击下载</template>
                            </span>
                        </div>
                    </div>

                    <!-- 文本（含折叠后的 "[聊天记录]" 纯文本展示） -->
                    <div v-else class="text-content">{{ item.content || '[消息]' }}</div>
                </div>
            </div>
        </div>
    </CusModal>
</template>

<script setup lang="ts">
import { computed, reactive, ref, watch } from 'vue';
import { ElMessage } from 'element-plus';
import { Play } from 'reicon-vue';
import StickerRenderer from './StickerRenderer.vue';
import { resolveSticker } from '@/src/services/stickerService';
import { forwardedSticker } from '@/src/utils/messageSticker';
import { CacheOptionType, ImTypes } from '@shared/types';
import type { ForwardSnapshotItem, ILocalForwardMessage } from '@shared/types/chatMessage';
import { useUserStore } from '@/src/store/user';
import { fileService } from '@/src/services/fileService';
import { settingService } from '@/src/services/settingService';
import { toResourceUrl } from '@/src/utils/resourceUrl';
import { formatCallDuration } from '@/src/utils/messageConverter';
import { formatFileSize, getFileExtension, getFileGradient } from '@/src/utils/fileFormat';
import { openPhotoViewer, openVideoViewer } from '@/src/utils/window';

const props = defineProps<{
    visible: boolean;
    message: ILocalForwardMessage | null;
}>();

const emit = defineEmits<{
    (e: 'close'): void;
}>();

const MessageType = ImTypes.MessageType;
const userStore = useUserStore();
const loadingIndex = ref<number | null>(null);
const downloadedMap = reactive(new Map<number, string>());

const modalTitle = computed(() => props.message?.title || '聊天记录');
const items = computed(() => props.message?.items || []);
const stickers = computed(() => items.value.map(item => resolveSticker(forwardedSticker(item))));

watch(() => [props.visible, props.message?.msgId, props.message?.clientId], () => {
    loadingIndex.value = null;
    downloadedMap.clear();
});

const isImageType = (t: ImTypes.MessageType) =>
    t === MessageType.CHAT_IMAGE || t === MessageType.GROUP_IMAGE;

const isVideoType = (t: ImTypes.MessageType) =>
    t === MessageType.CHAT_VIDEO || t === MessageType.GROUP_VIDEO;

const isFileType = (t: ImTypes.MessageType) =>
    t === MessageType.CHAT_FILE || t === MessageType.GROUP_FILE;

const resolveSenderName = (item: ForwardSnapshotItem) =>
    (item.senderId ? userStore.getDisplayName(item.senderId) : '')
    || item.senderName
    || (item.senderId ? `用户${item.senderId}` : '未知用户');

const resolveOverrideAvatar = (item: ForwardSnapshotItem) => {
    if (item.senderId && userStore.getUser(item.senderId)?.avatar) return '';
    if (!item.senderAvatar) return '';
    return toResourceUrl(item.senderAvatar, { cacheType: CacheOptionType.AVATAR });
};

const formatTime = (ms: number) => {
    if (!ms) return '';
    const d = new Date(ms);
    const pad = (n: number) => String(n).padStart(2, '0');
    return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}`;
};

const getMediaDimensions = (item: ForwardSnapshotItem) => {
    const width = Number(item.meta?.width) || 0;
    const height = Number(item.meta?.height) || 0;
    return { width, height };
};

const getMediaStyle = (item: ForwardSnapshotItem) => {
    const { width, height } = getMediaDimensions(item);
    if (width <= 0 || height <= 0) return {};
    return {
        width: `min(100%, ${width}px, var(--forward-media-width), calc(var(--forward-media-height) * ${width / height}))`,
        aspectRatio: `${width} / ${height}`,
    };
};

const getThumbUrl = (item: ForwardSnapshotItem, cacheType: CacheOptionType) => {
    if (!item.mediaUrl) return '';
    const { width, height } = getMediaDimensions(item);
    return toResourceUrl(item.mediaUrl, {
        cacheType,
        width: width > 0 ? Math.min(width, 200) : undefined,
        height: height > 0 ? Math.min(height, 160) : undefined,
    });
};

const getVideoDuration = (item: ForwardSnapshotItem) => {
    const sec = Number(item.meta?.duration) || 0;
    return sec > 0 ? formatCallDuration(sec) : '';
};

const getFileName = (item: ForwardSnapshotItem) =>
    item.meta?.fileName || item.content || '未命名文件';

const getFileExt = (item: ForwardSnapshotItem) => getFileExtension(getFileName(item));
const getFileIconColor = (item: ForwardSnapshotItem) => getFileGradient(getFileExt(item));

const getFileSizeText = (item: ForwardSnapshotItem) => {
    const size = Number(item.meta?.size) || 0;
    return size > 0 ? formatFileSize(size) : '未知大小';
};

const openImage = async (item: ForwardSnapshotItem) => {
    if (!item.mediaUrl) return;
    const { width, height } = getMediaDimensions(item);
    const urls: string[] = [];
    let targetIndex = 0;
    for (const entry of items.value) {
        if (!isImageType(entry.msgType) || !entry.mediaUrl) continue;
        if (entry === item) targetIndex = urls.length;
        urls.push(toResourceUrl(entry.mediaUrl, { cacheType: CacheOptionType.IMAGE }));
    }
    if (urls.length === 0) {
        urls.push(toResourceUrl(item.mediaUrl, { cacheType: CacheOptionType.IMAGE }));
    }
    try {
        await openPhotoViewer(
            urls,
            targetIndex,
            width > 0 && height > 0 ? { width, height } : undefined,
        );
    } catch (e) {
        console.error('[ForwardDetailModal] openImage failed:', e);
        ElMessage.error('打开图片失败');
    }
};

const ensureDownloaded = async (item: ForwardSnapshotItem, index: number, fallbackName: string): Promise<string> => {
    const existing = downloadedMap.get(index);
    if (existing && (await fileService.checkLocalFileExists(existing))) {
        return existing;
    }
    if (!item.mediaUrl) return '';
    loadingIndex.value = index;
    try {
        const { promise } = await fileService.downloadFile(item.mediaUrl, fallbackName);
        const localPath = await promise;
        downloadedMap.set(index, localPath);
        return localPath;
    } finally {
        if (loadingIndex.value === index) loadingIndex.value = null;
    }
};

const openVideo = async (item: ForwardSnapshotItem, index: number) => {
    if (!item.mediaUrl || loadingIndex.value !== null) return;
    try {
        const fileName = item.meta?.fileName || `video_${index}.mp4`;
        const localPath = await ensureDownloaded(item, index, fileName);
        if (!localPath) return;
        const { width, height } = getMediaDimensions(item);
        openVideoViewer(
            toResourceUrl(localPath, { cacheType: CacheOptionType.VIDEO }),
            width > 0 ? width : undefined,
            height > 0 ? height : undefined,
        );
    } catch (e) {
        console.error('[ForwardDetailModal] openVideo failed:', e);
        ElMessage.error('视频加载失败');
    }
};

const openFile = async (item: ForwardSnapshotItem, index: number) => {
    if (!item.mediaUrl || loadingIndex.value !== null) return;
    try {
        const fileName = getFileName(item);
        const localPath = await ensureDownloaded(item, index, fileName);
        if (!localPath) return;
        const res = await settingService.openFile(localPath);
        if (!res.success) {
            ElMessage.error(res.error ? `打开文件失败：${res.error}` : '无法打开文件');
        }
    } catch (e) {
        console.error('[ForwardDetailModal] openFile failed:', e);
        ElMessage.error('文件下载失败');
    }
};
</script>

<style scoped lang="scss">
.forward-detail-list {
    display: flex;
    flex-direction: column;
    gap: $spacing-md;

    .empty-detail {
        padding: $modal-empty-inset 0;
        text-align: center;
        font-size: $font-size-compact;
        color: var(--text-placeholder);
    }

    .detail-row {
        display: flex;
        align-items: flex-start;
        gap: $spacing-compact;
        padding-bottom: $spacing-base;
        border-bottom: 1px solid var(--border-divider);

        &:last-child {
            border-bottom: none;
            padding-bottom: 0;
        }

        .row-avatar {
            flex-shrink: 0;
            margin-top: $spacing-xxs;
        }

        .row-main {
            flex: 1;
            min-width: 0;
            display: flex;
            flex-direction: column;
            gap: $spacing-xs;

            .row-meta {
                flex-wrap: wrap;
                display: flex;
                align-items: baseline;
                justify-content: space-between;
                gap: $spacing-sm;

                .sender-name {
                    font-size: $font-size-sm;
                    font-weight: $font-weight-medium;
                    color: var(--text-secondary);
                    @include ellipsis;
                }

                .send-time {
                    font-size: $font-size-xs;
                    color: var(--text-placeholder);
                    flex-shrink: 0;
                }
            }

            .text-content {
                font-size: $font-size-base;
                line-height: $line-height-normal;
                color: var(--text-primary);
                white-space: pre-wrap;
                word-break: break-word;
                user-select: text;
            }

            .media-box {
                width: min(100%, var(--forward-media-fallback));
                aspect-ratio: 1;
                align-self: flex-start;
                position: relative;
                border-radius: var(--radius-md);
                overflow: hidden;
                background-color: var(--bg-body);
                cursor: pointer;

                img {
                    width: 100%;
                    height: 100%;
                    object-fit: cover;
                    display: block;
                }

                .play-badge {
                    position: absolute;
                    inset: 0;
                    margin: auto;
                    width: $modal-media-button-size;
                    height: $modal-media-button-size;
                    border-radius: var(--radius-full);
                    background-color: var(--media-overlay-bg);
                    color: var(--media-overlay-text);
                    display: flex;
                    align-items: center;
                    justify-content: center;

                    .loading-text {
                        font-size: $font-size-base;
                    }
                }

                .duration-badge {
                    position: absolute;
                    right: $spacing-tight;
                    bottom: $spacing-tight;
                    padding: 1px $spacing-tight;
                    border-radius: var(--radius-sm);
                    background-color: var(--media-overlay-bg);
                    color: var(--media-overlay-text);
                    font-size: $font-size-xs;
                }
            }

            .file-card {
                display: flex;
                align-items: center;
                gap: $spacing-compact;
                width: var(--forward-file-width);
                max-width: 100%;
                padding: $spacing-compact $spacing-base;
                box-sizing: border-box;
                border-radius: var(--radius-md);
                border: 1px solid var(--border-color);
                background-color: var(--bg-body);
                cursor: pointer;
                transition: border-color var(--dialog-transition);

                &:hover:not(.is-loading) {
                    border-color: var(--color-primary);
                }

                .file-icon {
                    flex-shrink: 0;
                    width: $modal-file-icon-width;
                    height: $modal-file-icon-height;
                    border-radius: var(--radius-sm) var(--radius-md) var(--radius-sm) var(--radius-sm);
                    display: flex;
                    align-items: flex-end;
                    justify-content: center;
                    padding-bottom: $spacing-xs;
                    box-sizing: border-box;
                    font-size: $modal-file-label-size;
                    font-weight: $font-weight-semibold;
                    color: var(--media-overlay-text);
                }

                .file-info {
                    min-width: 0;
                    display: flex;
                    flex-direction: column;
                    gap: $spacing-xxs;

                    .file-name {
                        font-size: $font-size-compact;
                        color: var(--text-primary);
                        @include ellipsis;
                    }

                    .file-sub {
                        font-size: $font-size-sm;
                        color: var(--text-secondary);
                    }
                }
            }
        }
    }
}
</style>
