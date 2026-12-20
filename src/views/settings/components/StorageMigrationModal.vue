<template>
    <CusModal
        :visible="visible"
        :title="modalTitle"
        width="var(--modal-migration-width)"
        :show-close="mode !== 'migrating' && !restarting"
        :close-on-backdrop="mode === 'error'"
        @close="handleClose"
    >
        <!-- 迁移进行中 -->
        <div v-if="mode === 'migrating'" class="migration-state">
            <div class="state-header">
                <div class="icon-circle info spinning-circle">
                    <Refresh class="state-icon" />
                </div>
                <div class="state-heading">
                    <div class="state-title">{{ phaseTitle }}</div>
                    <div class="state-sub">{{ phaseSubtitle }}</div>
                </div>
                <span class="percent-badge">{{ displayPercent }}%</span>
            </div>

            <div class="route-box">
                <div class="route-row">
                    <span class="route-tag">源目录</span>
                    <span class="route-path" :title="progress?.sourcePath">{{ progress?.sourcePath || '-' }}</span>
                </div>
                <div class="route-arrow">
                    <ArrowRight class="arrow-icon" />
                </div>
                <div class="route-row">
                    <span class="route-tag target">目标目录</span>
                    <span class="route-path" :title="progress?.targetPath">{{ progress?.targetPath || '-' }}</span>
                </div>
            </div>

            <div class="progress-section">
                <div class="progress-bar-bg">
                    <div
                        class="progress-bar-fill"
                        :class="{ indeterminate: isIndeterminate }"
                        :style="isIndeterminate ? undefined : { width: `${displayPercent}%` }"
                    ></div>
                </div>
                <div class="progress-stats">
                    <span class="stat-item">
                        文件进度：<strong>{{ progress?.copiedFiles ?? 0 }}</strong> / {{ progress?.totalFiles ?? 0 }}
                    </span>
                    <span class="stat-item">
                        {{ formatFileSize(progress?.copiedBytes ?? 0) }} / {{ formatFileSize(progress?.totalBytes ?? 0) }}
                    </span>
                </div>
            </div>

            <div class="current-file-box">
                <span class="file-label">当前文件</span>
                <span class="file-name" :title="progress?.currentFile">
                    {{ progress?.currentFile || '正在准备文件列表…' }}
                </span>
            </div>

            <div class="hint-note">
                <Clock class="hint-icon" />
                <span>迁移过程中请勿关闭客户端，原目录数据会在确认重启后安全清理。</span>
            </div>
        </div>

        <!-- 迁移完成：选择是否立即重启 -->
        <div v-else-if="mode === 'completed'" class="migration-state">
            <div class="state-header">
                <div class="icon-circle success">
                    <CheckCircle class="state-icon" />
                </div>
                <div class="state-heading">
                    <div class="state-title">资源文件已全部拷贝完成</div>
                    <div class="state-sub">
                        共迁移 {{ result?.copiedFiles ?? 0 }} 个文件（{{ formatFileSize(result?.totalBytes ?? 0) }}）
                    </div>
                </div>
            </div>

            <div class="dest-pill-box">
                <div class="dest-label">
                    <HardDrive class="dest-icon" />
                    <span>新存储位置</span>
                </div>
                <div class="dest-path" :title="result?.targetPath">{{ result?.targetPath }}</div>
            </div>

            <div class="restart-choice-guide">
                <div class="choice-item">
                    <Rocket class="choice-icon primary" />
                    <div class="choice-text">
                        <strong>立即重启</strong>：清理旧目录中的原资源与媒体缓存文件并立即重启客户端，新路径即刻生效。
                    </div>
                </div>
                <div class="choice-item">
                    <Clock class="choice-icon muted" />
                    <div class="choice-text">
                        <strong>稍后重启</strong>：保持当前会话继续使用，待下次启动客户端时自动删除旧目录文件并切换至新路径。
                    </div>
                </div>
            </div>
        </div>

        <!-- 迁移失败 -->
        <div v-else class="migration-state">
            <div class="state-header">
                <div class="icon-circle error">
                    <AlertCircle class="state-icon" />
                </div>
                <div class="state-heading">
                    <div class="state-title">存储位置迁移未完成</div>
                    <div class="state-sub">原存储路径与本地数据均保持完整未改动</div>
                </div>
            </div>

            <div class="error-box scroll-bar-thin">
                {{ errorMessage || '拷贝过程中发生未知错误，请检查目标磁盘空间与权限后重试。' }}
            </div>
        </div>

        <template #footer v-if="mode !== 'migrating'">
            <template v-if="mode === 'completed'">
                <CusButton
                    class="footer-btn"
                    type="normal"
                    :show-icon="false"
                    :disabled="restarting"
                    @click="emit('restart-later')"
                >
                    稍后重启
                </CusButton>
                <CusButton
                    class="footer-btn"
                    type="primary"
                    :show-icon="false"
                    :loading="restarting"
                    @click="emit('restart-now')"
                >
                    <span class="btn-content">
                        <Rocket class="btn-icon" />
                        <span>立即重启</span>
                    </span>
                </CusButton>
            </template>
            <CusButton
                v-else
                class="footer-btn"
                type="primary"
                :show-icon="false"
                @click="emit('close')"
            >
                我知道了
            </CusButton>
        </template>
    </CusModal>
</template>

<script setup lang="ts">
import { computed } from 'vue';
import {
    AlertCircle,
    ArrowRight,
    CheckCircle,
    Clock,
    HardDrive,
    Refresh,
    Rocket,
} from 'reicon-vue';
import { formatFileSize } from '@/src/utils/fileFormat';
import type { StorageMigrationProgress, StorageMigrationResult } from '@shared/types/settings';

interface Props {
    visible: boolean;
    mode: 'migrating' | 'completed' | 'error';
    progress: StorageMigrationProgress | null;
    result: StorageMigrationResult | null;
    errorMessage?: string;
    restarting?: boolean;
}

const props = withDefaults(defineProps<Props>(), {
    errorMessage: '',
    restarting: false,
});

const emit = defineEmits<{
    (e: 'restart-now'): void;
    (e: 'restart-later'): void;
    (e: 'close'): void;
}>();

const modalTitle = computed(() => {
    if (props.mode === 'migrating') return '正在迁移资源存储位置';
    if (props.mode === 'completed') return '存储位置迁移完成';
    return '存储位置迁移失败';
});

const isIndeterminate = computed(() => {
    const phase = props.progress?.phase ?? 'scanning';
    return phase === 'scanning';
});

const displayPercent = computed(() => {
    const p = props.progress?.percent ?? 0;
    return Math.min(100, Math.max(0, Math.floor(p)));
});

const phaseTitle = computed(() => {
    switch (props.progress?.phase) {
        case 'scanning':
            return '正在扫描源目录文件…';
        case 'finalizing':
            return '正在校验文件并写入存储配置…';
        case 'done':
            return '拷贝完成';
        default:
            return '正在拷贝资源文件…';
    }
});

const phaseSubtitle = computed(() => {
    switch (props.progress?.phase) {
        case 'scanning':
            return '统计文件数量与所需磁盘空间';
        case 'finalizing':
            return '确保新资源存储路径配置完整写入';
        default:
            return '按目录结构完整复制缓存与下载文件';
    }
});

const handleClose = () => {
    if (props.mode === 'migrating' || props.restarting) return;
    if (props.mode === 'completed') {
        emit('restart-later');
    } else {
        emit('close');
    }
};
</script>

<style scoped lang="scss">
.migration-state {
    display: flex;
    flex-direction: column;
    gap: $spacing-md;
    -webkit-app-region: no-drag;
}

.state-header {
    display: flex;
    align-items: center;
    gap: $spacing-base;

    .icon-circle {
        width: $modal-status-icon-size;
        height: $modal-status-icon-size;
        border-radius: var(--radius-md);
        display: flex;
        align-items: center;
        justify-content: center;
        flex-shrink: 0;

        .state-icon {
            width: $icon-size-md;
            height: $icon-size-md;
        }

        &.info {
            background: $color-primary-bg;
            color: $color-primary;
        }

        &.success {
            background: var(--modal-success-bg);
            color: $color-success;
        }

        &.error {
            background: var(--modal-error-bg);
            color: $color-error;
        }

        &.spinning-circle .state-icon {
            animation: spin $loading-cycle linear infinite;
        }
    }

    .state-heading {
        flex: 1;
        min-width: 0;

        .state-title {
            font-size: $font-size-base;
            font-weight: $font-weight-semibold;
            color: $color-text-title;
            line-height: $line-height-normal;
        }

        .state-sub {
            margin-top: $spacing-xxs;
            font-size: $font-size-sm;
            color: $color-text-secondary;
        }
    }

    .percent-badge {
        font-size: $font-size-lg;
        font-weight: $font-weight-bold;
        font-variant-numeric: tabular-nums;
        color: $color-primary;
        background: $color-primary-bg;
        padding: $spacing-xs $spacing-compact;
        border-radius: var(--radius-full);
        flex-shrink: 0;
    }
}

.route-box {
    display: flex;
    flex-direction: column;
    gap: $spacing-tight;
    padding: $spacing-compact $spacing-base;
    border-radius: var(--radius-md);
    background: var(--surface-subtle);
    border: 1px solid $color-border;

    .route-row {
        display: flex;
        align-items: center;
        gap: $spacing-sm;
        min-width: 0;
    }

    .route-tag {
        flex-shrink: 0;
        font-size: $font-size-xs;
        font-weight: $font-weight-semibold;
        padding: 1px $spacing-tight;
        border-radius: var(--radius-sm);
        color: $color-text-secondary;
        background: $bg-hover;

        &.target {
            color: $color-primary;
            background: $color-primary-bg;
        }
    }

    .route-path {
        flex: 1;
        min-width: 0;
        font-family: ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace;
        font-size: $font-size-sm;
        color: $color-text-primary;
        @include ellipsis;
    }

    .route-arrow {
        padding-left: $spacing-md;
        color: $color-text-placeholder;
        display: flex;

        .arrow-icon {
            width: $icon-size-xxs;
            height: $icon-size-xxs;
            transform: rotate(90deg);
        }
    }
}

.progress-section {
    display: flex;
    flex-direction: column;
    gap: $spacing-sm;

    .progress-bar-bg {
        width: 100%;
        height: $spacing-sm;
        border-radius: var(--radius-full);
        background: $bg-hover;
        overflow: hidden;
    }

    .progress-bar-fill {
        height: 100%;
        border-radius: var(--radius-full);
        background: var(--modal-progress-fill);
        transition: width var(--dialog-transition);

        &.indeterminate {
            width: 38%;
            animation: indeterminate-slide $loading-cycle ease-in-out infinite;
        }
    }

    .progress-stats {
        display: flex;
        justify-content: space-between;
        align-items: center;
        font-size: $font-size-sm;
        font-variant-numeric: tabular-nums;
        color: $color-text-secondary;

        strong {
            color: $color-text-primary;
            font-weight: $font-weight-semibold;
        }
    }
}

.current-file-box {
    display: flex;
    align-items: center;
    gap: $spacing-sm;
    padding: $spacing-sm $spacing-compact;
    border-radius: var(--radius-md);
    background: $bg-hover;
    font-size: $font-size-sm;
    min-width: 0;

    .file-label {
        color: $color-text-secondary;
        flex-shrink: 0;
    }

    .file-name {
        flex: 1;
        min-width: 0;
        font-family: ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace;
        color: $color-text-primary;
        @include ellipsis;
    }
}

.hint-note {
    display: flex;
    align-items: center;
    gap: $spacing-tight;
    font-size: $font-size-sm;
    color: $color-text-secondary;

    .hint-icon {
        width: $icon-size-xs;
        height: $icon-size-xs;
        flex-shrink: 0;
        color: $color-text-placeholder;
    }
}

.dest-pill-box {
    padding: $spacing-compact $spacing-base;
    border-radius: var(--radius-md);
    background: var(--surface-subtle);
    border: 1px solid $color-border;
    display: flex;
    flex-direction: column;
    gap: $spacing-xs;

    .dest-label {
        display: flex;
        align-items: center;
        gap: $spacing-xs;
        font-size: $font-size-sm;
        font-weight: $font-weight-semibold;
        color: $color-text-secondary;

        .dest-icon {
            width: $icon-size-xs;
            height: $icon-size-xs;
            color: $color-primary;
        }
    }

    .dest-path {
        font-family: ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace;
        font-size: $font-size-sm;
        color: $color-text-primary;
        word-break: break-all;
        line-height: $line-height-normal;
    }
}

.restart-choice-guide {
    display: flex;
    flex-direction: column;
    gap: $spacing-compact;
    padding: $spacing-base;
    border-radius: var(--radius-md);
    background: var(--modal-selection-bg);
    border: 1px solid var(--modal-selection-border);

    .choice-item {
        display: flex;
        align-items: flex-start;
        gap: $spacing-sm;
        font-size: $font-size-sm;
        line-height: $line-height-normal;
        color: $color-text-secondary;

        strong {
            color: $color-text-primary;
            font-weight: $font-weight-semibold;
        }

        .choice-icon {
            width: $icon-size-xs;
            height: $icon-size-xs;
            margin-top: $spacing-xxs;
            flex-shrink: 0;

            &.primary {
                color: $color-primary;
            }

            &.muted {
                color: $color-text-placeholder;
            }
        }
    }
}

.error-box {
    max-height: var(--modal-error-max-height);
    overflow-y: auto;
    padding: $spacing-compact $spacing-base;
    border-radius: var(--radius-md);
    background: var(--modal-error-bg);
    border: 1px solid var(--modal-error-border);
    color: var(--button-danger-text);
    font-size: $font-size-sm;
    line-height: $line-height-normal;
    word-break: break-word;
}

.footer-btn {
    .btn-content {
        display: inline-flex;
        align-items: center;
        justify-content: center;
        gap: $spacing-tight;
    }

    .btn-icon {
        width: $icon-size-xs;
        height: $icon-size-xs;
    }
}

@keyframes spin {
    from {
        transform: rotate(0deg);
    }
    to {
        transform: rotate(360deg);
    }
}

@keyframes indeterminate-slide {
    0% {
        transform: translateX(-100%);
    }
    100% {
        transform: translateX(300%);
    }
}
</style>
