<template>
    <button
        type="button"
        class="file-message-bubble"
        :class="[
            `status-${cardStatus}`,
            {
                'is-self': expandsLeft,
                'is-busy': isBusy,
                'is-transferring': isTransferring,
                'is-confirm-pulse': confirmPulse,
                'is-downloaded-theme': cardStatus === 'downloaded' || cardStatus === 'completed',
            },
        ]"
        :aria-label="ariaLabel"
        @click="handleClick"
        @mouseenter="isHovered = true"
        @mouseleave="isHovered = false"
    >
        <!-- 后层纸张（展示代码骨架纹理与扩展名胶囊） -->
        <div class="back-sheet" aria-hidden="true">
            <div class="mock-lines">
                <div
                    v-for="(line, lineIdx) in currentMockLines"
                    :key="lineIdx"
                    class="mock-line"
                    :style="line.indentPx ? { paddingLeft: `${line.indentPx}px` } : undefined"
                >
                    <span
                        v-for="(seg, segIdx) in line.segments"
                        :key="segIdx"
                        class="mock-seg"
                        :class="{ 'is-accent': seg.accent }"
                        :style="{ width: `${seg.widthPx}px` }"
                    />
                </div>
            </div>

            <div class="ext-badge-wrap">
                <span class="ext-badge">{{ extBadgeText }}</span>
            </div>
        </div>

        <!-- 前层折角文档主卡片 -->
        <div class="front-sheet">
            <svg
                class="sheet-svg"
                viewBox="0 0 136 160"
                fill="none"
                xmlns="http://www.w3.org/2000/svg"
                preserveAspectRatio="none"
            >
                <path
                    class="sheet-body"
                    d="M12 0.5H98L135.5 38V148C135.5 154.351 130.351 159.5 124 159.5H12C5.64873 159.5 0.5 154.351 0.5 148V12C0.5 5.64873 5.64873 0.5 12 0.5Z"
                    stroke-width="1"
                />
                <path
                    class="sheet-fold"
                    d="M98 0.5L135.5 38H106C101.582 38 98 34.4183 98 30V0.5Z"
                    stroke-width="1"
                />
            </svg>

            <div class="front-content">
                <!-- 中央状态图标容器 -->
                <div class="icon-box">
                    <!-- 液位波浪填充层（上传 / 下载中） -->
                    <div
                        v-if="isTransferring"
                        class="liquid-fill"
                        :style="{ height: `${progressPercent}%` }"
                    >
                        <div class="liquid-wave-wrap">
                            <svg
                                viewBox="0 0 96 6"
                                preserveAspectRatio="none"
                                class="liquid-wave-svg"
                            >
                                <path
                                    d="M0 3 Q 12 0, 24 3 T 48 3 T 72 3 T 96 3 V 6 H 0 Z"
                                    fill="currentColor"
                                />
                            </svg>
                        </div>
                    </div>

                    <!-- 完成态：绿色对勾 -->
                    <svg
                        v-if="cardStatus === 'completed'"
                        class="icon-svg is-check"
                        viewBox="0 0 24 24"
                        fill="none"
                        stroke="currentColor"
                        stroke-width="2.6"
                        stroke-linecap="round"
                        stroke-linejoin="round"
                    >
                        <polyline points="20 6 9 17 4 12" />
                    </svg>

                    <!-- 失败态：感叹号圆圈 -->
                    <svg
                        v-else-if="cardStatus === 'failed'"
                        class="icon-svg"
                        viewBox="0 0 24 24"
                        fill="none"
                        stroke="currentColor"
                        stroke-width="2.2"
                        stroke-linecap="round"
                        stroke-linejoin="round"
                    >
                        <circle cx="12" cy="12" r="9" />
                        <line x1="12" y1="8" x2="12" y2="12.5" />
                        <circle cx="12" cy="16" r="0.8" fill="currentColor" stroke="none" />
                    </svg>

                    <!-- 传输中：双层液位反色箭头 + 悬停取消遮罩 -->
                    <template v-else-if="isTransferring">
                        <div
                            class="transfer-icon-stack"
                            :class="cardStatus === 'uploading' ? 'is-uploading' : 'is-downloading'"
                        >
                            <!-- 底层蓝色图标 -->
                            <svg
                                v-if="cardStatus === 'uploading'"
                                class="icon-svg base-icon"
                                viewBox="0 0 24 24"
                                fill="none"
                                stroke="currentColor"
                                stroke-width="2.2"
                                stroke-linecap="round"
                                stroke-linejoin="round"
                            >
                                <path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4" />
                                <polyline points="17 8 12 3 7 8" />
                                <line x1="12" y1="3" x2="12" y2="15" />
                            </svg>
                            <svg
                                v-else
                                class="icon-svg base-icon"
                                viewBox="0 0 24 24"
                                fill="none"
                                stroke="currentColor"
                                stroke-width="2.2"
                                stroke-linecap="round"
                                stroke-linejoin="round"
                            >
                                <path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4" />
                                <polyline points="7 10 12 15 17 10" />
                                <line x1="12" y1="15" x2="12" y2="3" />
                            </svg>

                            <!-- 液位裁切白色图标 -->
                            <div class="icon-clip-mask" :style="{ height: `${progressPercent}%` }">
                                <svg
                                    v-if="cardStatus === 'uploading'"
                                    class="icon-svg overlay-icon"
                                    viewBox="0 0 24 24"
                                    fill="none"
                                    stroke="currentColor"
                                    stroke-width="2.2"
                                    stroke-linecap="round"
                                    stroke-linejoin="round"
                                >
                                    <path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4" />
                                    <polyline points="17 8 12 3 7 8" />
                                    <line x1="12" y1="3" x2="12" y2="15" />
                                </svg>
                                <svg
                                    v-else
                                    class="icon-svg overlay-icon"
                                    viewBox="0 0 24 24"
                                    fill="none"
                                    stroke="currentColor"
                                    stroke-width="2.2"
                                    stroke-linecap="round"
                                    stroke-linejoin="round"
                                >
                                    <path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4" />
                                    <polyline points="7 10 12 15 17 10" />
                                    <line x1="12" y1="15" x2="12" y2="3" />
                                </svg>
                            </div>
                        </div>

                        <!-- 传输中悬停显示取消图标 -->
                        <div class="cancel-hover-overlay">
                            <svg
                                class="icon-svg"
                                viewBox="0 0 24 24"
                                fill="none"
                                stroke="currentColor"
                                stroke-width="2.4"
                                stroke-linecap="round"
                                stroke-linejoin="round"
                            >
                                <line x1="18" y1="6" x2="6" y2="18" />
                                <line x1="6" y1="6" x2="18" y2="18" />
                            </svg>
                        </div>
                    </template>

                    <!-- 已下载：文件图标 -->
                    <svg
                        v-else-if="cardStatus === 'downloaded'"
                        class="icon-svg"
                        viewBox="0 0 24 24"
                        fill="none"
                        stroke="currentColor"
                        stroke-width="2.1"
                        stroke-linecap="round"
                        stroke-linejoin="round"
                    >
                        <path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z" />
                        <polyline points="14 2 14 8 20 8" />
                        <line x1="9" y1="13" x2="15" y2="13" />
                        <line x1="9" y1="17" x2="13" y2="17" />
                    </svg>

                    <!-- 未下载：下载图标 -->
                    <svg
                        v-else
                        class="icon-svg"
                        viewBox="0 0 24 24"
                        fill="none"
                        stroke="currentColor"
                        stroke-width="2.2"
                        stroke-linecap="round"
                        stroke-linejoin="round"
                    >
                        <path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4" />
                        <polyline points="7 10 12 15 17 10" />
                        <line x1="12" y1="15" x2="12" y2="3" />
                    </svg>
                </div>

                <!-- 底部文件名与状态/大小 -->
                <div class="file-meta">
                    <CusTooltip :content="props.message.fileName" placement="top">
                        <div class="file-name">
                            <HighlightText v-if="props.keyword" :text="props.message.fileName" :keyword="props.keyword" />
                            <template v-else>{{ props.message.fileName }}</template>
                        </div>
                    </CusTooltip>
                    <div class="file-sub" :class="{ 'is-cancel-hint': isTransferring && isHovered }">
                        {{ subtitleText }}
                    </div>
                </div>
            </div>
        </div>
    </button>
</template>

<script setup lang="ts">
import { computed, ref } from 'vue';
import { ElMessage } from 'element-plus';
import { ImTypes } from '@shared/types';
import type { ILocalFileMessage } from '@shared/types/chatMessage';
import { formatFileSize, getFileExtension } from '@/src/utils/fileFormat';
import { cancelUpload } from '@/src/composables/useChatPage';
import {
    cancelFileMessageDownload,
    getFileDownloadState,
    getFileLocalPath,
    isFileMessageUploading,
    openLocalFileMessage,
    startFileMessageDownload,
} from '@/src/composables/fileMessageActions';

interface Props {
    message: ILocalFileMessage;
    isSelf: boolean;
    /** 搜索高亮关键词（历史消息窗口按文件名检索时传入） */
    keyword?: string;
    /** 后层纸张展翼方向：默认 auto（自己向左、他人向右）；左对齐列表（如历史消息）可固定为 right 避免遮挡左侧头像 */
    expandDirection?: 'auto' | 'left' | 'right';
}

type CardStatus =
    | 'failed'
    | 'uploading'
    | 'pressing'
    | 'downloading'
    | 'completed'
    | 'downloaded'
    | 'undownloaded';

interface MockSegment {
    widthPx: number;
    accent?: boolean;
}

interface MockLine {
    indentPx?: number;
    segments: MockSegment[];
}

const MOCK_LINE_PRESETS: MockLine[][] = [
    [
        { segments: [{ widthPx: 20, accent: true }, { widthPx: 8 }] },
        { indentPx: 8, segments: [{ widthPx: 14 }, { widthPx: 14, accent: true }] },
        { indentPx: 8, segments: [{ widthPx: 16 }, { widthPx: 12 }] },
        { indentPx: 8, segments: [{ widthPx: 12, accent: true }, { widthPx: 14 }] },
        { segments: [{ widthPx: 10 }] },
    ],
    [
        { segments: [{ widthPx: 24, accent: true }, { widthPx: 16 }] },
        { indentPx: 6, segments: [{ widthPx: 18 }, { widthPx: 20, accent: true }] },
        { indentPx: 12, segments: [{ widthPx: 22 }, { widthPx: 12, accent: true }] },
        { indentPx: 6, segments: [{ widthPx: 20, accent: true }, { widthPx: 16 }] },
        { segments: [{ widthPx: 22 }] },
    ],
    [
        { segments: [{ widthPx: 14, accent: true }] },
        { indentPx: 8, segments: [{ widthPx: 24 }, { widthPx: 14, accent: true }] },
        { indentPx: 8, segments: [{ widthPx: 12, accent: true }] },
        { indentPx: 8, segments: [{ widthPx: 16 }, { widthPx: 22 }] },
        { segments: [{ widthPx: 8 }] },
    ],
];

const props = withDefaults(defineProps<Props>(), {
    expandDirection: 'auto',
});
const isHovered = ref(false);

const expandsLeft = computed(() => {
    if (props.expandDirection === 'left') return true;
    if (props.expandDirection === 'right') return false;
    return props.isSelf;
});

const isFailed = computed(() => props.message.status === ImTypes.MessageStatus.MESSAGE_STATUS_FAILED);
const isUploading = computed(() => props.isSelf && isFileMessageUploading(props.message));
const downloadState = computed(() => getFileDownloadState(props.message));

const cardStatus = computed<CardStatus>(() => {
    if (isFailed.value) return 'failed';
    if (isUploading.value) return 'uploading';
    const dlPhase = downloadState.value?.phase;
    if (dlPhase === 'pressing' || dlPhase === 'downloading' || dlPhase === 'completed') {
        return dlPhase;
    }
    if (getFileLocalPath(props.message)) return 'downloaded';
    return 'undownloaded';
});

const isTransferring = computed(() =>
    cardStatus.value === 'uploading'
    || cardStatus.value === 'pressing'
    || cardStatus.value === 'downloading'
);

const isBusy = computed(() => isTransferring.value || cardStatus.value === 'completed');
const confirmPulse = computed(() => !!downloadState.value?.confirmPulse);

const progressPercent = computed(() => {
    if (cardStatus.value === 'uploading') {
        return Math.max(0, Math.min(100, Math.round(props.message.uploadProgress || 0)));
    }
    if (cardStatus.value === 'pressing' || cardStatus.value === 'downloading') {
        return downloadState.value?.progress ?? 0;
    }
    if (cardStatus.value === 'completed') return 100;
    return 0;
});

const fileExtension = computed(() => getFileExtension(props.message.fileName));

const extBadgeText = computed(() => {
    const name = props.message.fileName?.trim() || '';
    const lastDot = name.lastIndexOf('.');
    if (lastDot !== -1 && lastDot < name.length - 1) {
        return `.${name.slice(lastDot + 1, lastDot + 6).toLowerCase()}`;
    }
    return 'file';
});

const currentMockLines = computed(() => {
    const key = fileExtension.value || 'FILE';
    let hash = 0;
    for (let i = 0; i < key.length; i++) {
        hash += key.charCodeAt(i);
    }
    return MOCK_LINE_PRESETS[hash % MOCK_LINE_PRESETS.length];
});

const subtitleText = computed(() => {
    switch (cardStatus.value) {
        case 'completed':
            return '已下载';
        case 'uploading':
            return isHovered.value ? '点击取消' : `上传 ${progressPercent.value}%`;
        case 'pressing':
        case 'downloading':
            return isHovered.value ? '点击取消' : `${progressPercent.value}%`;
        case 'failed':
            return '发送失败';
        default:
            return formatFileSize(props.message.size);
    }
});

const ariaLabel = computed(() => {
    const name = props.message.fileName || '文件';
    const size = formatFileSize(props.message.size);
    if (cardStatus.value === 'downloaded') return `打开文件 ${name} (${size})`;
    if (cardStatus.value === 'undownloaded') return `下载文件 ${name} (${size})`;
    return `${name} (${size})`;
});

const handleClick = async () => {
    switch (cardStatus.value) {
        case 'failed':
        case 'completed':
            return;
        case 'uploading':
            if (props.message.clientId) {
                cancelUpload(props.message.clientId);
                ElMessage.success('已取消上传');
            }
            return;
        case 'pressing':
        case 'downloading':
            cancelFileMessageDownload(props.message);
            return;
        case 'undownloaded':
            await startFileMessageDownload(props.message);
            return;
        case 'downloaded':
            await openLocalFileMessage(props.message);
            return;
    }
};
</script>

<style scoped lang="scss">
.file-message-bubble {
    position: relative;
    display: inline-flex;
    align-items: center;
    justify-content: center;
    width: 156px;
    height: 178px;
    padding: 0;
    border: none;
    background: transparent;
    cursor: pointer;
    user-select: none;
    outline: none;
    overflow: visible;
    font-family: inherit;
    text-align: center;
    transition: margin 0.3s ease-out;

    &.status-failed {
        cursor: default;
    }

    &.is-self.is-busy {
        margin-left: 48px;
    }

    /* ── 后层纸张 ────────────────────────────────────────────────────────── */
    .back-sheet {
        position: absolute;
        width: 144px;
        height: 168px;
        border-radius: 12px;
        background: #f8fafc;
        border: 1px solid #e2e8f0;
        box-shadow: 0 4px 12px rgba(15, 23, 42, 0.06);
        overflow: hidden;
        transform: translate(0, -4px) rotate(0deg);
        transition: transform 0.3s cubic-bezier(0.22, 1, 0.36, 1), background-color 0.2s ease, border-color 0.2s ease;
        pointer-events: none;

        [data-color-scheme='dark'] & {
            background: #0f172a;
            border-color: #334155;
            box-shadow: 0 4px 14px rgba(0, 0, 0, 0.35);
        }

        .mock-lines {
            position: absolute;
            top: 20px;
            right: 10px;
            width: 52px;
            display: flex;
            flex-direction: column;
            gap: 8px;
        }

        .mock-line {
            display: flex;
            align-items: center;
            gap: 4px;
        }

        .mock-seg {
            height: 4px;
            border-radius: 999px;
            background-color: #cbd5e1;

            [data-color-scheme='dark'] & {
                background-color: #475569;
            }

            &.is-accent {
                background-color: #93c5fd;

                [data-color-scheme='dark'] & {
                    background-color: #3b82f6;
                }
            }
        }

        .ext-badge-wrap {
            position: absolute;
            bottom: 10px;
            right: 10px;
        }

        .ext-badge {
            display: inline-flex;
            align-items: center;
            padding: 3px 7px;
            border-radius: 6px;
            background: #eff6ff;
            border: 1px solid #dbeafe;
            font-family: ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace;
            font-size: 10.5px;
            font-weight: 600;
            line-height: 1;
            color: #2563eb;

            [data-color-scheme='dark'] & {
                background: rgba(37, 99, 235, 0.16);
                border-color: rgba(59, 130, 246, 0.35);
                color: #93c5fd;
            }
        }
    }

    &.is-self .back-sheet {
        .mock-lines {
            right: auto;
            left: 10px;
        }

        .ext-badge-wrap {
            right: auto;
            left: 10px;
        }
    }

    &.is-downloaded-theme .back-sheet {
        .mock-seg.is-accent {
            background-color: #6ee7b7;

            [data-color-scheme='dark'] & {
                background-color: rgba(16, 185, 129, 0.7);
            }
        }

        .ext-badge {
            background: #ecfdf5;
            border-color: #a7f3d0;
            color: #059669;

            [data-color-scheme='dark'] & {
                background: rgba(16, 185, 129, 0.16);
                border-color: rgba(16, 185, 129, 0.35);
                color: #6ee7b7;
            }
        }
    }

    /* 后层纸张展翼动画：接收方向右展开，发送方向左展开 */
    &:not(.is-self):not(.status-failed):hover .back-sheet,
    &:not(.is-self).is-busy .back-sheet {
        transform: translate(48px, -2px) rotate(8deg);
    }

    &:not(.is-self).is-confirm-pulse .back-sheet {
        transform: translate(56px, -4px) rotate(13deg);
    }

    &.is-self:not(.status-failed):hover .back-sheet,
    &.is-self.is-busy .back-sheet {
        transform: translate(-48px, -2px) rotate(-8deg);
    }

    &.is-self.is-confirm-pulse .back-sheet {
        transform: translate(-56px, -4px) rotate(-13deg);
    }

    /* ── 前层折角文档主卡片 ─────────────────────────────────────────────── */
    .front-sheet {
        position: relative;
        z-index: 2;
        width: 144px;
        height: 168px;
        filter: drop-shadow(0 4px 12px rgba(15, 23, 42, 0.07));
        transform: translate(0, 0) rotate(0deg);
        transition: transform 0.3s cubic-bezier(0.22, 1, 0.36, 1), filter 0.3s ease;

        [data-color-scheme='dark'] & {
            filter: drop-shadow(0 6px 14px rgba(0, 0, 0, 0.38));
        }

        .sheet-svg {
            display: block;
            width: 100%;
            height: 100%;

            .sheet-body {
                fill: #ffffff;
                stroke: #e2e8f0;
                transition: stroke 0.3s ease, fill 0.2s ease;

                [data-color-scheme='dark'] & {
                    fill: #1e293b;
                    stroke: #334155;
                }
            }

            .sheet-fold {
                fill: #f8fafc;
                stroke: #e2e8f0;
                transition: stroke 0.3s ease, fill 0.2s ease;

                [data-color-scheme='dark'] & {
                    fill: #273449;
                    stroke: #334155;
                }
            }
        }
    }

    &:not(.is-self):not(.status-failed):hover .front-sheet,
    &:not(.is-self).is-busy .front-sheet {
        transform: translate(-6px, 2px) rotate(-3.5deg);
    }

    &.is-self:not(.status-failed):hover .front-sheet,
    &.is-self.is-busy .front-sheet {
        transform: translate(6px, 2px) rotate(3.5deg);
    }

    &.status-completed .front-sheet .sheet-svg {
        .sheet-body,
        .sheet-fold {
            stroke: #10b981;
        }
    }

    &.status-failed .front-sheet .sheet-svg {
        .sheet-body,
        .sheet-fold {
            stroke: #ef4444;
        }
    }

    /* ── 卡片内部布局 ─────────────────────────────────────────────────────── */
    .front-content {
        position: absolute;
        inset: 0;
        display: flex;
        flex-direction: column;
        align-items: center;
        justify-content: center;
        padding: 20px 12px 12px;
        box-sizing: border-box;
    }

    .icon-box {
        position: relative;
        overflow: hidden;
        display: flex;
        align-items: center;
        justify-content: center;
        width: 48px;
        height: 48px;
        border-radius: 12px;
        flex-shrink: 0;
        background: #eff6ff;
        color: #2563eb;
        transition:
            transform 0.15s ease-out,
            background-color 0.28s ease-out,
            color 0.28s ease-out,
            box-shadow 0.28s ease-out;

        [data-color-scheme='dark'] & {
            background: rgba(37, 99, 235, 0.18);
            color: #60a5fa;
        }

        .icon-svg {
            position: relative;
            z-index: 2;
            width: 20px;
            height: 20px;
            display: block;
        }
    }

    /* 未下载态悬停高亮 */
    &.status-undownloaded:hover .icon-box {
        background: #2563eb;
        color: #ffffff;
        box-shadow: 0 4px 10px rgba(37, 99, 235, 0.25);

        [data-color-scheme='dark'] & {
            background: #2563eb;
            color: #ffffff;
        }
    }

    /* 已下载态：常驻文件图标 + 祖母绿主题 */
    &.status-downloaded .icon-box {
        background: #ecfdf5;
        color: #10b981;

        [data-color-scheme='dark'] & {
            background: rgba(16, 185, 129, 0.16);
            color: #34d399;
        }
    }

    &.status-downloaded:hover .icon-box {
        background: #10b981;
        color: #ffffff;
        box-shadow: 0 4px 10px rgba(16, 185, 129, 0.25);

        [data-color-scheme='dark'] & {
            background: #10b981;
            color: #ffffff;
        }
    }

    /* 按压态回弹 */
    &.status-pressing .icon-box {
        transform: scale(0.92);
    }

    /* 完成态弹跳动画 */
    &.status-completed .icon-box {
        background: #10b981;
        color: #ffffff;
        animation: liquid-pop 0.4s cubic-bezier(0.34, 1.56, 0.64, 1) forwards;
    }

    /* 失败态 */
    &.status-failed .icon-box {
        background: #fef2f2;
        color: #ef4444;

        [data-color-scheme='dark'] & {
            background: rgba(239, 68, 68, 0.16);
            color: #f87171;
        }
    }

    /* ── 液位波浪与双层反色箭头 ───────────────────────────────────────────── */
    .liquid-fill {
        position: absolute;
        left: 0;
        right: 0;
        bottom: 0;
        background: #2563eb;
        color: #2563eb;
        pointer-events: none;
        transition: height 0.12s linear;

        .liquid-wave-wrap {
            position: absolute;
            top: -5px;
            left: 0;
            width: 96px;
            height: 6px;
            overflow: hidden;
            pointer-events: none;
        }

        .liquid-wave-svg {
            width: 100%;
            height: 100%;
            display: block;
            animation: liquid-wave 0.75s linear infinite;
        }
    }

    .transfer-icon-stack {
        position: relative;
        z-index: 2;
        width: 20px;
        height: 20px;
        transition: opacity 0.15s ease;

        &.is-downloading {
            animation: arrow-bounce 0.55s ease-in-out infinite;
        }

        &.is-uploading {
            animation: arrow-bounce-up 0.55s ease-in-out infinite;
        }

        .base-icon {
            color: #2563eb;

            [data-color-scheme='dark'] & {
                color: #93c5fd;
            }
        }

        .icon-clip-mask {
            position: absolute;
            left: 0;
            right: 0;
            bottom: 0;
            overflow: hidden;
            transition: height 0.12s linear;

            .overlay-icon {
                position: absolute;
                bottom: 0;
                left: 0;
                color: #ffffff;
            }
        }
    }

    .cancel-hover-overlay {
        position: absolute;
        inset: 0;
        z-index: 4;
        display: flex;
        align-items: center;
        justify-content: center;
        background: rgba(239, 68, 68, 0.92);
        color: #ffffff;
        opacity: 0;
        transition: opacity 0.16s ease;
    }

    &.is-transferring:hover {
        .transfer-icon-stack {
            opacity: 0;
        }

        .cancel-hover-overlay {
            opacity: 1;
        }
    }

    /* ── 文件名与副标题 ───────────────────────────────────────────────────── */
    .file-meta {
        width: 100%;
        margin-top: 10px;
        display: flex;
        flex-direction: column;
        align-items: center;
        text-align: center;
        min-width: 0;

        .file-name {
            width: 100%;
            font-size: 12.5px;
            font-weight: 600;
            line-height: 1.3;
            letter-spacing: -0.01em;
            color: var(--text-title, #0f172a);
            display: -webkit-box;
            -webkit-line-clamp: 2;
            -webkit-box-orient: vertical;
            overflow: hidden;
            word-break: break-all;
            transition: color 0.25s ease-out;

            [data-color-scheme='dark'] & {
                color: var(--text-title, #f8fafc);
            }
        }

        .file-sub {
            margin-top: 4px;
            font-size: 11.5px;
            line-height: 1.2;
            font-variant-numeric: tabular-nums;
            color: var(--text-secondary, #64748b);
            transition: color 0.2s ease;

            [data-color-scheme='dark'] & {
                color: var(--text-secondary, #94a3b8);
            }

            &.is-cancel-hint {
                color: #ef4444 !important;
                font-weight: 600;
            }
        }
    }

    &.status-undownloaded:hover .file-meta .file-name {
        color: #2563eb;

        [data-color-scheme='dark'] & {
            color: #60a5fa;
        }
    }

    &.status-downloaded:hover .file-meta .file-name {
        color: #059669;

        [data-color-scheme='dark'] & {
            color: #34d399;
        }
    }

    &.is-transferring .file-meta {
        .file-name {
            color: #2563eb;

            [data-color-scheme='dark'] & {
                color: #60a5fa;
            }
        }

        .file-sub {
            color: #2563eb;
            font-weight: 600;

            [data-color-scheme='dark'] & {
                color: #60a5fa;
            }
        }
    }

    &.status-completed .file-meta {
        .file-name,
        .file-sub {
            color: #10b981;
            font-weight: 600;
        }
    }

    &.status-failed .file-meta {
        .file-sub {
            color: #ef4444;
            font-weight: 500;
        }
    }
}

@keyframes liquid-wave {
    0% {
        transform: translateX(0);
    }

    100% {
        transform: translateX(-48px);
    }
}

@keyframes arrow-bounce {
    0%,
    100% {
        transform: translateY(-1px);
    }

    50% {
        transform: translateY(2px);
    }
}

@keyframes arrow-bounce-up {
    0%,
    100% {
        transform: translateY(1px);
    }

    50% {
        transform: translateY(-2px);
    }
}

@keyframes liquid-pop {
    0% {
        transform: scale(0.95);
    }

    55% {
        transform: scale(1.08);
    }

    100% {
        transform: scale(1);
    }
}
</style>
