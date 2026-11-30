<template>
    <div class="file-message-bubble" :class="{ 'is-self': props.isSelf, 'is-in-progress': showProgress }" @click="handleClick">
        <!-- 主体信息区域 -->
        <div class="file-content-main">
            <!-- 左侧精致矢量折角文档图标 -->
            <div class="file-icon-wrapper">
                <div class="document-icon">
                    <svg class="document-svg" viewBox="0 0 44 54" width="44" height="54" fill="none">
                        <defs>
                            <linearGradient :id="`doc-bg-${docUid}`" x1="0%" y1="0%" x2="100%" y2="100%">
                                <stop offset="0%" :stop-color="fileTheme.color1" />
                                <stop offset="100%" :stop-color="fileTheme.color2" />
                            </linearGradient>
                            
                            <linearGradient :id="`fold-bg-${docUid}`" x1="0%" y1="0%" x2="100%" y2="100%">
                                <stop offset="0%" stop-color="#ffffff" stop-opacity="0.8" />
                                <stop offset="100%" stop-color="#ffffff" stop-opacity="0.4" />
                            </linearGradient>

                            <filter :id="`fold-shadow-${docUid}`" x="-30%" y="-30%" width="160%" height="160%">
                                <feDropShadow dx="-1" dy="1.5" stdDeviation="1.2" flood-color="rgba(0, 0, 0, 0.28)" />
                            </filter>
                        </defs>

                        <!-- 主文件切角多边形 -->
                        <path
                            d="M 6,0 L 30,0 L 44,14 L 44,48 A 6,6 0 0,1 38,54 L 6,54 A 6,6 0 0,1 0,48 L 0,6 A 6,6 0 0,1 6,0 Z"
                            :fill="`url(#doc-bg-${docUid})`"
                        />

                        <!-- 折角下方的自然暗部阴影 -->
                        <path
                            d="M 30,0 L 30,14 L 44,14 Z"
                            fill="rgba(0, 0, 0, 0.12)"
                        />

                        <!-- 折角翻折主体 -->
                        <path
                            d="M 30,0 L 30,11 A 3,3 0 0,0 33,14 L 44,14 Z"
                            :fill="`url(#fold-bg-${docUid})`"
                            :filter="`url(#fold-shadow-${docUid})`"
                        />
                    </svg>
                    <span class="document-ext">{{ fileExtension }}</span>
                </div>
            </div>

            <!-- 右侧详情与状态 -->
            <div class="file-info-area">
                <CusTooltip :content="props.message.fileName" placement="top">
                    <div class="file-name">
                        {{ props.message.fileName }}
                    </div>
                </CusTooltip>

                <div class="file-status-info">
                    <div class="size-and-status-text">
                        <span class="file-size">
                            <template v-if="showProgress">{{ currentSizeStr }} / </template>
                            {{ formatSize(props.message.size) }}
                        </span>
                        
                        <div class="status-indicator" v-if="!props.isSelf || showProgress || (!isDownloaded && !isFailed)">
                            <!-- 进度中 -->
                            <template v-if="showProgress">
                                <span class="status-text">{{ progressText }}</span>
                                <span class="status-percent">{{ progressPercent }}%</span>
                            </template>
                            
                            <!-- 已接收（接收方已下载） -->
                            <template v-else-if="isDownloaded && !props.isSelf">
                                <span class="downloaded-status">
                                    <svg class="check-icon" viewBox="0 0 24 24" width="13" height="13">
                                        <path fill="currentColor"
                                            d="M12 2C6.48 2 2 6.48 2 12s4.48 10 10 10 10-4.48 10-10S17.52 2 12 2zm-2 15l-5-5 1.41-1.41L10 14.17l7.59-7.59L19 8l-9 9z" />
                                    </svg>
                                    已接收
                                </span>
                            </template>

                            <!-- 未下载（接收方未下载，或本地原文件被删除后重置） -->
                            <template v-else-if="!isDownloaded && !isFailed">
                                <span class="undownloaded-status">未下载</span>
                            </template>
                        </div>
                    </div>

                    <!-- 上传/下载进度条 -->
                    <div v-if="showProgress" class="progress-bar-bg">
                        <div class="progress-bar-fill" :style="{ width: progressPercent + '%' }"></div>
                    </div>
                </div>
            </div>

            <!-- 右侧整体垂直居中的错误图标（仅发送失败时显示） -->
            <CusTooltip v-if="props.isSelf && isFailed" content="发送失败" placement="top">
                <div class="failed-icon-wrap">
                    <CloseCircle weight="Filled" :size="20" class="failed-icon" />
                </div>
            </CusTooltip>
        </div>

        <!-- 底部操作按钮区域 -->
        <div class="file-action-bar" v-if="showActionBar">
            <button v-if="showProgress" class="action-btn btn-cancel" @click.stop="handleCancel">
                <span>取消</span>
            </button>
            <template v-else-if="isReady">
                <button class="action-btn" @click.stop="handleOpenFile">
                    <svg class="action-icon" viewBox="0 0 24 24" width="13" height="13">
                        <path fill="currentColor" d="M19 19H5V5h7V3H5c-1.11 0-2 .9-2 2v14c0 1.1.89 2 2 2h14c1.1 0 2-.9 2-2v-7h-2v7zM14 3v2h3.59l-9.83 9.83 1.41 1.41L19 6.41V10h2V3h-7z"/>
                    </svg>
                    <span>打开</span>
                </button>
                <button class="action-btn" @click.stop="handleOpenFolder">
                    <svg class="action-icon" viewBox="0 0 24 24" width="13" height="13">
                        <path fill="currentColor" d="M10 4H4c-1.1 0-2 .9-2 2v12c0 1.1.9 2 2 2h16c1.1 0 2-.9 2-2V8c0-1.1-.9-2-2-2h-8l-2-2z"/>
                    </svg>
                    <span>打开文件夹</span>
                </button>
            </template>
            <button v-else class="action-btn" @click.stop="startDownload">
                <svg class="action-icon" viewBox="0 0 24 24" width="13" height="13">
                    <path fill="currentColor" d="M19 9h-4V3H9v6H5l7 7 7-7zM5 18v2h14v-2H5z" />
                </svg>
                <span>下载</span>
            </button>
        </div>
    </div>
</template>

<script setup lang="ts">
import { computed, ref } from 'vue';
import { ILocalFileMessage } from '@shared/types/chatMessage';
import { fileService } from '@/src/services/fileService';
import { formatFileSize as formatSize, getFileExtension, getFileTheme } from '@/src/utils/fileFormat';
import { ElMessage } from 'element-plus';
import { ImTypes } from '@shared/types';
import { messageService } from '@/src/services';
import { cancelUpload } from '@/src/composables/useChatPage';
import { openLocalFileFolder, openLocalFileMessage } from '@/src/composables/fileMessageActions';
import { APP_CONSTANTS as config } from '@shared/config/constants';
import { CloseCircle } from 'reicon-vue';

interface Props {
    message: ILocalFileMessage;
    isSelf: boolean;
}

const props = defineProps<Props>();

const docUid = computed(() => {
    return (props.message.clientId || props.message.msgId || 'doc').replace(/[^a-zA-Z0-9]/g, '');
});

const isFailed = computed(() => props.message.status === ImTypes.MessageStatus.MESSAGE_STATUS_FAILED);

const isUploading = computed(() => {
    if (isFailed.value) return false;
    return props.isSelf
        && props.message.status === ImTypes.MessageStatus.MESSAGE_STATUS_SENDING
        && props.message.uploadProgress !== 100;
});

// 本地下载状态
const isDownloading = ref(false);
const downloadProgress = ref(0);
const currentDownloadAbort = ref<(() => void) | null>(null);

// 是否已下载 (基于 localPath 字段)
const isDownloaded = computed(() => !!props.message.localPath);

const showProgress = computed(() => {
    return isUploading.value || isDownloading.value;
});

// 当且仅当下载好（本地已有路径、非传输中、非发送失败）时显示「打开」「打开文件夹」
const isReady = computed(() => isDownloaded.value && !showProgress.value && !isFailed.value);

const progressText = computed(() => {
    if (isUploading.value) return '上传中...';
    if (isDownloading.value) return '下载中...';
    return '';
});

const progressPercent = computed(() => {
    if (isUploading.value) return Math.round(props.message.uploadProgress || 0);
    if (isDownloading.value) return Math.round(downloadProgress.value);
    return 0;
});

const currentSizeStr = computed(() => {
    const total = props.message.size || 0;
    if (!showProgress.value) return formatSize(total);
    const current = total * (progressPercent.value / 100);
    return formatSize(current);
});

// 操作栏显示逻辑：传输中显示「取消」，已下载好显示「打开」「打开文件夹」，未下载（非失败态）显示「下载」
const showActionBar = computed(() => {
    if (showProgress.value) return true;
    if (isReady.value) return true;
    if (!isDownloaded.value && !isFailed.value) return true;
    return false;
});

// --- 文件类型解析与配色系统 ---
const fileExtension = computed(() => getFileExtension(props.message.fileName));
const fileTheme = computed(() => getFileTheme(fileExtension.value));

// --- 事件处理 ---
const handleClick = async () => {
    // 进度中或发送失败时点击文件气泡主体不触发打开/下载
    if (showProgress.value || isFailed.value) return;

    if (!isDownloaded.value) {
        startDownload();
    } else {
        await handleOpenFile();
    }
};

const handleCancel = () => {
    if (isUploading.value) {
        if (props.message.clientId) {
            cancelUpload(props.message.clientId);
            ElMessage.success('已取消上传');
        }
    } else if (isDownloading.value) {
        currentDownloadAbort.value?.();
        isDownloading.value = false;
        downloadProgress.value = 0;
        currentDownloadAbort.value = null;
        ElMessage.success('已取消下载');
    }
};

const handleOpenFile = async () => {
    await openLocalFileMessage(props.message);
};

const handleOpenFolder = async () => {
    await openLocalFileFolder(props.message);
};

const startDownload = async () => {
    if (!props.message.url) {
        ElMessage.error('文件地址无效');
        return;
    }
    isDownloading.value = true;
    downloadProgress.value = 0;

    try {
        const { promise, abort } = await fileService.downloadFile(
            props.message.url,
            props.message.fileName,
            (percent) => { downloadProgress.value = percent; }
        );
        currentDownloadAbort.value = abort;
        
        const localPath = await promise;
        props.message.localPath = localPath;
        messageService.saveMessage(props.message);

        isDownloading.value = false;
        currentDownloadAbort.value = null;
    } catch (e: any) {
        isDownloading.value = false;
        downloadProgress.value = 0;
        currentDownloadAbort.value = null;
        console.error('[FileBubble] Download failed:', e);
        if (e?.message !== config.ERR_DOWNLOAD_CANCELLED) {
            ElMessage.error('下载失败：' + (e?.message || ''));
        }
    }
};
</script>

<style scoped lang="scss">
.file-message-bubble {
    display: flex;
    flex-direction: column;
    width: 275px;
    background: var(--surface-default, #ffffff);
    border-radius: 12px;
    cursor: pointer;
    box-sizing: border-box;
    overflow: hidden;
    border: 1px solid var(--border-divider, #e8ecef);
    box-shadow: 0 2px 10px rgba(0, 0, 0, 0.04);
    transition: all 0.2s cubic-bezier(0.4, 0, 0.2, 1);
    user-select: none;

    &.is-in-progress {
        cursor: default;
    }

    &:hover {
        border-color: rgba(var(--color-primary-rgb, 64, 158, 255), 0.35);
        box-shadow: 0 4px 16px rgba(0, 0, 0, 0.08);
        transform: translateY(-1px);
    }

    [data-theme='dark'] & {
        background: var(--surface-default, #1e293b);
        border-color: var(--border-color, #334155);
        box-shadow: 0 4px 12px rgba(0, 0, 0, 0.25);

        &:hover {
            border-color: var(--color-primary, #409eff);
            box-shadow: 0 6px 20px rgba(0, 0, 0, 0.35);
        }
    }

    .file-content-main {
        display: flex;
        padding: 12px 14px;
        gap: 12px;
        align-items: center;
    }

    .file-icon-wrapper {
        flex-shrink: 0;
        display: flex;
        align-items: center;
        justify-content: center;

        .document-icon {
            position: relative;
            width: 44px;
            height: 54px;
            flex-shrink: 0;
            filter: drop-shadow(0 2px 5px rgba(0, 0, 0, 0.12));
            transition: transform 0.2s ease;

            .document-svg {
                display: block;
                width: 44px;
                height: 54px;
            }

            .document-ext {
                position: absolute;
                bottom: 8px;
                left: 0;
                right: 0;
                text-align: center;
                color: #ffffff;
                font-size: 11px;
                font-weight: 800;
                letter-spacing: 0.5px;
                text-transform: uppercase;
                padding: 0 4px;
                overflow: hidden;
                text-overflow: ellipsis;
                white-space: nowrap;
                text-shadow: 0 1px 2px rgba(0, 0, 0, 0.3);
                pointer-events: none;
            }
        }
    }

    .file-info-area {
        flex: 1;
        min-width: 0;
        display: flex;
        flex-direction: column;
        justify-content: center;

        .file-name {
            font-size: 13.5px;
            font-weight: 500;
            color: var(--text-primary, #1e293b);
            line-height: 1.35;
            display: -webkit-box;
            -webkit-line-clamp: 2;
            -webkit-box-orient: vertical;
            overflow: hidden;
            word-break: break-all;
            margin-bottom: 6px;

            [data-theme='dark'] & {
                color: var(--text-primary, #f1f5f9);
            }
        }

        .file-status-info {
            display: flex;
            flex-direction: column;
            gap: 4px;

            .size-and-status-text {
                display: flex;
                align-items: center;
                justify-content: space-between;
                font-size: 11.5px;
                line-height: 1.2;

                .file-size {
                    color: var(--text-secondary, #64748b);
                    font-variant-numeric: tabular-nums;
                }

                .status-indicator {
                    display: flex;
                    align-items: center;
                    gap: 3px;

                    .status-text {
                        color: var(--text-secondary, #64748b);
                    }

                    .status-percent {
                        color: $color-primary;
                        font-weight: 600;
                        font-variant-numeric: tabular-nums;
                    }

                    .downloaded-status {
                        display: flex;
                        align-items: center;
                        gap: 3px;
                        color: #10b981;
                        font-weight: 500;
                        background: rgba(16, 185, 129, 0.08);
                        padding: 1.5px 6px;
                        border-radius: 4px;
                        line-height: 1.2;

                        .check-icon {
                            display: block;
                        }

                        [data-theme='dark'] & {
                            background: rgba(16, 185, 129, 0.18);
                            color: #6ee7b7;
                        }
                    }

                    .undownloaded-status {
                        color: var(--text-placeholder, #94a3b8);
                    }
                }
            }

            .progress-bar-bg {
                height: 4px;
                background-color: var(--border-divider, #e2e8f0);
                border-radius: 999px;
                overflow: hidden;
                width: 100%;
                margin-top: 2px;

                [data-theme='dark'] & {
                    background-color: rgba(255, 255, 255, 0.12);
                }

                .progress-bar-fill {
                    height: 100%;
                    background: linear-gradient(90deg, #3b82f6, #60a5fa);
                    border-radius: 999px;
                    transition: width 0.25s ease-out;
                }
            }
        }
    }

    .failed-icon-wrap {
        flex-shrink: 0;
        display: flex;
        align-items: center;
        justify-content: center;
        margin-left: 6px;

        .failed-icon {
            width: 22px;
            height: 22px;
            color: #ff3b30; // 明亮鲜红
            display: block;
            transition: transform 0.15s ease;

            [data-theme='dark'] & {
                color: #ff453a;
            }
        }
    }

    .file-action-bar {
        border-top: 1px solid var(--border-divider, #f1f5f9);
        padding: 5px 12px;
        display: flex;
        justify-content: flex-end;
        align-items: center;
        gap: 6px;
        background: rgba(0, 0, 0, 0.015);

        [data-theme='dark'] & {
            border-top-color: rgba(255, 255, 255, 0.06);
            background: rgba(255, 255, 255, 0.02);
        }

        .action-btn {
            border: none;
            background: transparent;
            display: inline-flex;
            align-items: center;
            justify-content: center;
            gap: 4px;
            padding: 4px 10px;
            border-radius: 6px;
            font-size: 12px;
            font-weight: 500;
            color: $color-primary;
            transition: all 0.15s ease;
            cursor: pointer;

            .action-icon {
                display: block;
            }

            &:hover {
                background: rgba(var(--color-primary-rgb, 64, 158, 255), 0.1);
                color: $color-primary;
            }

            &:active {
                transform: scale(0.96);
            }

            &.btn-cancel {
                background: rgba(0, 0, 0, 0.04);
                color: var(--text-secondary, #64748b);

                [data-theme='dark'] & {
                    background: rgba(255, 255, 255, 0.08);
                    color: var(--text-secondary, #94a3b8);
                }

                &:hover {
                    background: rgba(239, 68, 68, 0.12);
                    color: #ef4444;
                }
            }
        }
    }
}
</style>
