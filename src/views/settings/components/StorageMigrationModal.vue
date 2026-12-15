<template>
    <CusModal
        :visible="visible"
        :title="modalTitle"
        width="468px"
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
                        <strong>立即重启</strong>：安全关闭数据库连接、删除旧目录中的原文件并立即重启客户端，新路径即刻生效。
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
                class="footer-btn single-btn"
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
            return '正在同步本地数据库并写入配置…';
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
            return '确保加密数据库事务完整写入';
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
    gap: 14px;
    -webkit-app-region: no-drag;
}

.state-header {
    display: flex;
    align-items: center;
    gap: 12px;

    .icon-circle {
        width: 40px;
        height: 40px;
        border-radius: 12px;
        display: flex;
        align-items: center;
        justify-content: center;
        flex-shrink: 0;

        .state-icon {
            width: 20px;
            height: 20px;
        }

        &.info {
            background: $color-primary-bg;
            color: $color-primary;
        }

        &.success {
            background: rgba(82, 196, 26, 0.14);
            color: $color-success;
        }

        &.error {
            background: rgba(255, 77, 79, 0.14);
            color: $color-error;
        }

        &.spinning-circle .state-icon {
            animation: spin 1.2s linear infinite;
        }
    }

    .state-heading {
        flex: 1;
        min-width: 0;

        .state-title {
            font-size: 14px;
            font-weight: 600;
            color: $color-text-title;
            line-height: 1.35;
        }

        .state-sub {
            margin-top: 2px;
            font-size: 12px;
            color: $color-text-secondary;
        }
    }

    .percent-badge {
        font-size: 15px;
        font-weight: 700;
        font-variant-numeric: tabular-nums;
        color: $color-primary;
        background: $color-primary-bg;
        padding: 4px 10px;
        border-radius: 999px;
        flex-shrink: 0;
    }
}

.route-box {
    display: flex;
    flex-direction: column;
    gap: 6px;
    padding: 10px 12px;
    border-radius: 10px;
    background: var(--surface-subtle, #f8fafc);
    border: 1px solid $color-border;

    .route-row {
        display: flex;
        align-items: center;
        gap: 8px;
        min-width: 0;
    }

    .route-tag {
        flex-shrink: 0;
        font-size: 11px;
        font-weight: 600;
        padding: 1px 6px;
        border-radius: 4px;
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
        font-size: 11.5px;
        color: $color-text-primary;
        @include ellipsis;
    }

    .route-arrow {
        padding-left: 14px;
        color: $color-text-placeholder;
        display: flex;

        .arrow-icon {
            width: 12px;
            height: 12px;
            transform: rotate(90deg);
        }
    }
}

.progress-section {
    display: flex;
    flex-direction: column;
    gap: 8px;

    .progress-bar-bg {
        width: 100%;
        height: 8px;
        border-radius: 999px;
        background: $bg-hover;
        overflow: hidden;
    }

    .progress-bar-fill {
        height: 100%;
        border-radius: 999px;
        background: linear-gradient(90deg, #38bdf8 0%, #1890ff 55%, #3252fc 100%);
        transition: width 0.16s ease-out;

        &.indeterminate {
            width: 38%;
            animation: indeterminate-slide 1.3s ease-in-out infinite;
        }
    }

    .progress-stats {
        display: flex;
        justify-content: space-between;
        align-items: center;
        font-size: 12px;
        font-variant-numeric: tabular-nums;
        color: $color-text-secondary;

        strong {
            color: $color-text-primary;
            font-weight: 600;
        }
    }
}

.current-file-box {
    display: flex;
    align-items: center;
    gap: 8px;
    padding: 8px 10px;
    border-radius: 8px;
    background: $bg-hover;
    font-size: 11.5px;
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
    gap: 6px;
    font-size: 11.5px;
    color: $color-text-secondary;

    .hint-icon {
        width: 13px;
        height: 13px;
        flex-shrink: 0;
        color: $color-text-placeholder;
    }
}

.dest-pill-box {
    padding: 10px 12px;
    border-radius: 10px;
    background: var(--surface-subtle, #f8fafc);
    border: 1px solid $color-border;
    display: flex;
    flex-direction: column;
    gap: 5px;

    .dest-label {
        display: flex;
        align-items: center;
        gap: 5px;
        font-size: 11.5px;
        font-weight: 600;
        color: $color-text-secondary;

        .dest-icon {
            width: 13px;
            height: 13px;
            color: $color-primary;
        }
    }

    .dest-path {
        font-family: ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace;
        font-size: 12px;
        color: $color-text-primary;
        word-break: break-all;
        line-height: 1.45;
    }
}

.restart-choice-guide {
    display: flex;
    flex-direction: column;
    gap: 10px;
    padding: 12px;
    border-radius: 10px;
    background: rgba(var(--color-primary-rgb), 0.05);
    border: 1px solid rgba(var(--color-primary-rgb), 0.16);

    [data-color-scheme='dark'] & {
        background: rgba(var(--color-primary-rgb), 0.12);
        border-color: rgba(var(--color-primary-rgb), 0.26);
    }

    .choice-item {
        display: flex;
        align-items: flex-start;
        gap: 8px;
        font-size: 12px;
        line-height: 1.5;
        color: $color-text-secondary;

        strong {
            color: $color-text-primary;
            font-weight: 600;
        }

        .choice-icon {
            width: 14px;
            height: 14px;
            margin-top: 2px;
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
    max-height: 140px;
    overflow-y: auto;
    padding: 10px 12px;
    border-radius: 8px;
    background: rgba(255, 77, 79, 0.08);
    border: 1px solid rgba(255, 77, 79, 0.24);
    color: $color-error;
    font-size: 12.5px;
    line-height: 1.5;
    word-break: break-word;
}

.footer-btn {
    width: auto;
    min-width: 112px;
    height: 36px;

    &.single-btn {
        min-width: 96px;
    }

    .btn-content {
        display: inline-flex;
        align-items: center;
        justify-content: center;
        gap: 6px;
    }

    .btn-icon {
        width: 14px;
        height: 14px;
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
