<template>
    <CusModal :visible="visible" :title="modalTitle" width="480px" @close="emit('close')">
        <div class="forward-detail-list">
            <div v-if="!items.length" class="empty-detail">暂无聊天记录</div>

            <div v-for="(item, index) in items" :key="index" class="detail-row">
                <Avatar
                    class="row-avatar"
                    :uid="item.senderId"
                    type="user"
                    width="34px"
                    height="34px"
                    :override-src="resolveOverrideAvatar(item)"
                    :disable-click="true"
                />
                <div class="row-main">
                    <div class="row-meta">
                        <span class="sender-name">{{ resolveSenderName(item) }}</span>
                        <span class="send-time">{{ formatTime(item.sendTime) }}</span>
                    </div>

                    <!-- 图片 -->
                    <div
                        v-if="isImageType(item.msgType) && item.mediaUrl"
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
    if (width <= 0 || height <= 0) return { width: '140px', height: '140px' };
    const ratio = Math.min(200 / width, 160 / height, 1);
    return { width: `${Math.round(width * ratio)}px`, height: `${Math.round(height * ratio)}px` };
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
    gap: 14px;

    .empty-detail {
        padding: 40px 0;
        text-align: center;
        font-size: 13px;
        color: var(--text-placeholder, #86909c);
    }

    .detail-row {
        display: flex;
        align-items: flex-start;
        gap: 10px;
        padding-bottom: 12px;
        border-bottom: 1px solid var(--border-divider, rgba(128, 128, 128, 0.12));

        &:last-child {
            border-bottom: none;
            padding-bottom: 0;
        }

        .row-avatar {
            flex-shrink: 0;
            margin-top: 2px;
        }

        .row-main {
            flex: 1;
            min-width: 0;
            display: flex;
            flex-direction: column;
            gap: 5px;

            .row-meta {
                display: flex;
                align-items: baseline;
                justify-content: space-between;
                gap: 8px;

                .sender-name {
                    font-size: 12.5px;
                    font-weight: 500;
                    color: var(--text-secondary, #64748b);
                    @include ellipsis;
                }

                .send-time {
                    font-size: 11px;
                    color: var(--text-placeholder, #94a3b8);
                    flex-shrink: 0;
                }
            }

            .text-content {
                font-size: 13.5px;
                line-height: 1.5;
                color: var(--text-primary, #1d2129);
                white-space: pre-wrap;
                word-break: break-word;
                user-select: text;
            }

            .media-box {
                position: relative;
                border-radius: 8px;
                overflow: hidden;
                background-color: var(--bg-body, #f5f7fa);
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
                    width: 36px;
                    height: 36px;
                    border-radius: 50%;
                    background-color: rgba(0, 0, 0, 0.48);
                    color: #ffffff;
                    display: flex;
                    align-items: center;
                    justify-content: center;

                    .loading-text {
                        font-size: 14px;
                    }
                }

                .duration-badge {
                    position: absolute;
                    right: 6px;
                    bottom: 6px;
                    padding: 1px 6px;
                    border-radius: 4px;
                    background-color: rgba(0, 0, 0, 0.55);
                    color: #ffffff;
                    font-size: 11px;
                }
            }

            .file-card {
                display: flex;
                align-items: center;
                gap: 10px;
                width: 260px;
                max-width: 100%;
                padding: 9px 11px;
                box-sizing: border-box;
                border-radius: 8px;
                border: 1px solid var(--border-color, #e5e6eb);
                background-color: var(--bg-body, #f8fafc);
                cursor: pointer;
                transition: border-color 0.15s ease;

                &:hover:not(.is-loading) {
                    border-color: var(--color-primary, #3370ff);
                }

                .file-icon {
                    flex-shrink: 0;
                    width: 32px;
                    height: 38px;
                    border-radius: 4px 10px 4px 4px;
                    display: flex;
                    align-items: flex-end;
                    justify-content: center;
                    padding-bottom: 4px;
                    box-sizing: border-box;
                    font-size: 9px;
                    font-weight: 600;
                    color: #ffffff;
                }

                .file-info {
                    min-width: 0;
                    display: flex;
                    flex-direction: column;
                    gap: 2px;

                    .file-name {
                        font-size: 13px;
                        color: var(--text-primary, #1d2129);
                        @include ellipsis;
                    }

                    .file-sub {
                        font-size: 11.5px;
                        color: var(--text-secondary, #86909c);
                    }
                }
            }
        }
    }
}
</style>
