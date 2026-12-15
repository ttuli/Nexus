<template>
    <div class="tab-pane">
        <header class="pane-header">
            <h2 class="section-title">通用设置</h2>
            <p class="section-subtitle">管理客户端外观主题与本地资源文件的存储位置</p>
        </header>

        <!-- 外观与显示 -->
        <section class="setting-section">
            <div class="section-group-label">外观与显示</div>
            <div class="setting-card">
                <div class="card-row">
                    <div class="card-left">
                        <div class="icon-wrapper theme-icon">
                            <Palette class="card-icon" />
                        </div>
                        <div class="setting-text">
                            <div class="label-row">
                                <span class="label">外观模式</span>
                                <span class="mode-pill">
                                    <Moon v-if="isDark" class="mode-icon" />
                                    <Sun v-else class="mode-icon" />
                                    <span>{{ currentThemeMeta.label }}</span>
                                </span>
                            </div>
                            <span class="description">切换浅色、深色或四季主题外观，即时生效</span>
                        </div>
                    </div>
                    <div class="card-right">
                        <CusDropdown
                            class="theme-dropdown"
                            :model-value="theme"
                            :options="themeOptions"
                            align="right"
                            @change="handleThemeChange"
                        />
                    </div>
                </div>
            </div>
        </section>

        <!-- 数据与存储 -->
        <section class="setting-section">
            <div class="section-group-label">数据与存储</div>
            <div class="setting-card storage-card">
                <div class="card-row">
                    <div class="card-left">
                        <div class="icon-wrapper storage-icon">
                            <HardDrive class="card-icon" />
                        </div>
                        <div class="setting-text">
                            <span class="label">资源存储位置</span>
                            <span class="description">
                                接收的文件、图片缓存与本地加密数据库均保存在此目录下
                            </span>
                        </div>
                    </div>

                    <div class="usage-meta">
                        <span class="usage-pill">
                            {{ statsLoading ? '统计中…' : `${formatFileSize(storageInfo.totalBytes)} · ${storageInfo.fileCount} 个文件` }}
                        </span>
                        <CusTooltip content="刷新目录占用统计" placement="top">
                            <button
                                type="button"
                                class="icon-btn"
                                :class="{ spinning: statsLoading }"
                                :disabled="statsLoading"
                                aria-label="刷新目录占用统计"
                                @click="fetchStorageInfo"
                            >
                                <Refresh class="small-icon" />
                            </button>
                        </CusTooltip>
                    </div>
                </div>

                <!-- 路径展示条 -->
                <div class="path-box" @click="copyPath(displayStoragePath)">
                    <Folder class="path-folder-icon" />
                    <span class="path-value" :title="displayStoragePath">{{ displayStoragePath }}</span>
                    <CusTooltip :content="pathCopied ? '已复制' : '复制路径'" placement="top">
                        <button
                            type="button"
                            class="copy-btn"
                            :class="{ copied: pathCopied }"
                            aria-label="复制存储路径"
                            @click.stop="copyPath(displayStoragePath)"
                        >
                            <Check v-if="pathCopied" class="small-icon" />
                            <Copy v-else class="small-icon" />
                            <span>{{ pathCopied ? '已复制' : '复制' }}</span>
                        </button>
                    </CusTooltip>
                </div>

                <!-- 已迁移待重启提示条 -->
                <div v-if="storageInfo.pendingRestart" class="pending-banner">
                    <AlertTriangle class="banner-icon" />
                    <div class="banner-body">
                        <span class="banner-title">已迁移至新存储路径，等待重启生效</span>
                        <span class="banner-path" :title="storageInfo.configuredPath">
                            目标位置：{{ storageInfo.configuredPath }}（旧目录文件将在重启后自动清理）
                        </span>
                    </div>
                    <button
                        type="button"
                        class="banner-action-btn"
                        :disabled="restarting"
                        @click="handleRestartNow"
                    >
                        <Rocket class="small-icon" />
                        <span>{{ restarting ? '正在重启…' : '立即重启' }}</span>
                    </button>
                </div>

                <!-- 底部操作栏 -->
                <div class="storage-footer">
                    <span class="storage-hint">更改位置时将自动拷贝已有数据，不会丢失消息与缓存</span>
                    <div class="storage-actions">
                        <button
                            type="button"
                            class="action-btn secondary"
                            :disabled="!canOperatePath"
                            @click="handleOpenStorageFolder"
                        >
                            <FolderOpen class="btn-icon" />
                            <span>打开文件夹</span>
                        </button>
                        <button
                            type="button"
                            class="action-btn primary"
                            :disabled="isChangingStorage"
                            @click="handleChangeStoragePath"
                        >
                            <Folder class="btn-icon" />
                            <span>{{ isChangingStorage ? '迁移中…' : '更改位置' }}</span>
                        </button>
                    </div>
                </div>
            </div>
        </section>

        <!-- 存储位置迁移进度与重启确认弹窗 -->
        <StorageMigrationModal
            :visible="migrationModalVisible"
            :mode="migrationModalMode"
            :progress="migrationProgress"
            :result="migrationResult"
            :error-message="migrationError"
            :restarting="restarting"
            @restart-now="handleRestartNow"
            @restart-later="handleRestartLater"
            @close="migrationModalVisible = false"
        />
    </div>
</template>

<script setup lang="ts">
import { computed, onMounted, onUnmounted, ref } from 'vue';
import { ElMessage } from 'element-plus';
import {
    AlertTriangle,
    Check,
    Copy,
    Folder,
    FolderOpen,
    HardDrive,
    Moon,
    Palette,
    Refresh,
    Rocket,
    Sun,
} from 'reicon-vue';
import CusDropdown, { type DropdownOption } from '@/src/components/CusDropdown.vue';
import StorageMigrationModal from './StorageMigrationModal.vue';
import {
    THEME_LIST,
    currentThemeMeta,
    isDarkTheme,
    isValidTheme,
    setTheme,
    theme,
    type Theme,
} from '@/src/composables/useTheme';
import { settingService } from '@/src/services';
import { formatFileSize } from '@/src/utils/fileFormat';
import type {
    StorageInfo,
    StorageMigrationProgress,
    StorageMigrationResult,
} from '@shared/types/settings';

const isDark = isDarkTheme;

const themeOptions: DropdownOption[] = THEME_LIST.map((item) => ({
    value: item.id,
    label: item.label,
    description: item.description,
    swatch: item.swatch,
    swatchSecondary: item.swatchSecondary,
}));

const storageInfo = ref<StorageInfo>({
    activePath: '加载中...',
    configuredPath: '加载中...',
    pendingRestart: false,
    totalBytes: 0,
    fileCount: 0,
});
const statsLoading = ref(false);
const pathCopied = ref(false);
let copyFeedbackTimer: ReturnType<typeof setTimeout> | null = null;

// 迁移状态与弹窗控制
const isChangingStorage = ref(false);
const migrationModalVisible = ref(false);
const migrationModalMode = ref<'migrating' | 'completed' | 'error'>('migrating');
const migrationProgress = ref<StorageMigrationProgress | null>(null);
const migrationResult = ref<StorageMigrationResult | null>(null);
const migrationError = ref('');
const restarting = ref(false);

const displayStoragePath = computed(() => storageInfo.value.activePath || '加载中...');
const canOperatePath = computed(() => {
    const p = displayStoragePath.value;
    return !!p && p !== '加载中...' && p !== '获取失败';
});

const handleThemeChange = (val: Theme) => {
    if (isValidTheme(val)) {
        setTheme(val);
    }
};

const fetchStorageInfo = async () => {
    statsLoading.value = true;
    try {
        storageInfo.value = await settingService.getStorageInfo();
    } catch {
        try {
            const activePath = await settingService.getStoragePath();
            storageInfo.value = {
                activePath,
                configuredPath: activePath,
                pendingRestart: false,
                totalBytes: 0,
                fileCount: 0,
            };
        } catch {
            storageInfo.value.activePath = '获取失败';
        }
    } finally {
        statsLoading.value = false;
    }
};

const handleOpenStorageFolder = async () => {
    if (!canOperatePath.value) return;
    const res = await settingService.openFile(displayStoragePath.value);
    if (!res.success) {
        ElMessage.error(res.error || '无法打开文件夹');
    }
};

const handleChangeStoragePath = async () => {
    if (isChangingStorage.value) return;
    isChangingStorage.value = true;
    migrationProgress.value = null;
    migrationResult.value = null;
    migrationError.value = '';

    try {
        const res = await settingService.selectStoragePath();
        if (res?.success && res.data) {
            const data = res.data;
            if (data.status === 'canceled') {
                return;
            }
            if (data.status === 'same') {
                ElMessage.success('所选位置与当前存储路径一致，无需迁移');
                return;
            }
            if (data.status === 'reverted') {
                await fetchStorageInfo();
                ElMessage.success('已恢复使用当前存储路径');
                return;
            }
            if (data.status === 'migrated') {
                migrationResult.value = data;
                migrationModalMode.value = 'completed';
                migrationModalVisible.value = true;
                await fetchStorageInfo();
                return;
            }
        }

        const errorText = res?.error || '更改存储路径失败';
        if (migrationModalVisible.value) {
            migrationError.value = errorText;
            migrationModalMode.value = 'error';
        } else {
            ElMessage.error(errorText);
        }
    } catch (e: any) {
        const errorText = e?.message || '无法更改存储路径';
        if (migrationModalVisible.value) {
            migrationError.value = errorText;
            migrationModalMode.value = 'error';
        } else {
            ElMessage.error(errorText);
        }
    } finally {
        isChangingStorage.value = false;
    }
};

const handleRestartNow = async () => {
    if (restarting.value) return;
    restarting.value = true;
    const res = await settingService.restartApp();
    if (!res.success) {
        restarting.value = false;
        ElMessage.error(res.error || '重启失败，请手动重启客户端');
    }
};

const handleRestartLater = async () => {
    migrationModalVisible.value = false;
    await fetchStorageInfo();
    ElMessage.info('旧位置文件将在下次启动客户端时自动清理');
};

const copyPath = (targetPath: string) => {
    if (!canOperatePath.value || !targetPath) return;
    navigator.clipboard.writeText(targetPath)
        .then(() => {
            pathCopied.value = true;
            if (copyFeedbackTimer) clearTimeout(copyFeedbackTimer);
            copyFeedbackTimer = setTimeout(() => {
                pathCopied.value = false;
            }, 1800);
            ElMessage.success('路径已复制到剪贴板');
        })
        .catch(() => {
            ElMessage.error('复制失败');
        });
};

onMounted(() => {
    settingService.onStorageMigrateProgress((progress) => {
        migrationProgress.value = progress;
        if (progress.phase === 'scanning' || progress.phase === 'copying' || progress.phase === 'finalizing') {
            migrationModalMode.value = 'migrating';
            migrationModalVisible.value = true;
        }
    });
    void fetchStorageInfo();
});

onUnmounted(() => {
    settingService.offStorageMigrateProgress();
    if (copyFeedbackTimer) {
        clearTimeout(copyFeedbackTimer);
        copyFeedbackTimer = null;
    }
});
</script>

<style scoped lang="scss">
@use './_settingsShared.scss';

.pane-header {
    display: flex;
    flex-direction: column;
    gap: 4px;

    .section-title {
        font-size: 19px;
        font-weight: 700;
        margin: 0;
        color: $color-text-title;
    }

    .section-subtitle {
        margin: 0;
        font-size: 12.5px;
        color: $color-text-secondary;
    }
}

.setting-section {
    display: flex;
    flex-direction: column;
    gap: 8px;

    .section-group-label {
        font-size: 12px;
        font-weight: 600;
        color: $color-text-secondary;
        padding-left: 2px;
    }
}

.mode-pill {
    display: inline-flex;
    align-items: center;
    gap: 4px;
    padding: 2px 8px;
    border-radius: 999px;
    font-size: 11px;
    font-weight: 600;
    background: rgba(var(--color-primary-rgb), 0.12);
    color: $color-primary;

    .mode-icon {
        width: 11px;
        height: 11px;
    }
}

.theme-dropdown {
    width: 156px;

    :deep(.cus-dropdown__menu) {
        min-width: 224px;
    }
}

.usage-meta {
    display: flex;
    align-items: center;
    gap: 6px;
    flex-shrink: 0;

    .usage-pill {
        padding: 4px 10px;
        border-radius: 999px;
        font-size: 11.5px;
        font-weight: 500;
        font-variant-numeric: tabular-nums;
        color: $color-text-secondary;
        background: var(--surface-subtle, #f8fafc);
        border: 1px solid $color-border;
    }

    .icon-btn {
        width: 28px;
        height: 28px;
        border-radius: 8px;
        border: 1px solid $color-border;
        background: var(--surface-subtle, #f8fafc);
        color: $color-text-secondary;
        display: flex;
        align-items: center;
        justify-content: center;
        cursor: pointer;
        transition: all 0.2s ease;

        &:hover:not(:disabled) {
            color: $color-primary;
            border-color: var(--color-primary-light);
            background: $color-primary-bg;
        }

        &:disabled {
            opacity: 0.6;
            cursor: default;
        }

        &.spinning .small-icon {
            animation: settingsSpin 1s linear infinite;
        }
    }
}

.path-box {
    display: flex;
    align-items: center;
    gap: 8px;
    padding: 8px 10px 8px 12px;
    border-radius: 10px;
    background: var(--surface-subtle, #f8fafc);
    border: 1px solid $color-border;
    cursor: pointer;
    transition: border-color 0.2s ease, background-color 0.2s ease;

    &:hover {
        border-color: var(--color-primary-light);
        background: $bg-hover;
    }

    .path-folder-icon {
        width: 15px;
        height: 15px;
        color: $color-primary;
        flex-shrink: 0;
    }

    .path-value {
        flex: 1;
        min-width: 0;
        font-family: ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace;
        font-size: 12px;
        color: $color-text-primary;
        user-select: text;
        @include ellipsis;
    }

    .copy-btn {
        display: inline-flex;
        align-items: center;
        gap: 4px;
        padding: 4px 9px;
        border-radius: 6px;
        border: 1px solid $color-border;
        background: $bg-card;
        color: $color-text-secondary;
        font-size: 11.5px;
        font-weight: 500;
        cursor: pointer;
        flex-shrink: 0;
        transition: all 0.2s ease;

        &:hover {
            color: $color-primary;
            border-color: var(--color-primary-light);
        }

        &.copied {
            color: $color-success;
            border-color: rgba(82, 196, 26, 0.4);
            background: rgba(82, 196, 26, 0.1);
        }
    }
}

.pending-banner {
    display: flex;
    align-items: center;
    gap: 10px;
    padding: 10px 12px;
    border-radius: 10px;
    border: 1px solid rgba(245, 158, 11, 0.3);
    background: rgba(250, 173, 20, 0.1);
    color: #92400e;

    [data-color-scheme='dark'] & {
        color: #fcd34d;
        background: rgba(245, 158, 11, 0.12);
        border-color: rgba(245, 158, 11, 0.32);
    }

    .banner-icon {
        width: 16px;
        height: 16px;
        flex-shrink: 0;
        color: #d97706;

        [data-color-scheme='dark'] & {
            color: #fbbf24;
        }
    }

    .banner-body {
        flex: 1;
        min-width: 0;
        display: flex;
        flex-direction: column;
        gap: 2px;

        .banner-title {
            font-size: 12px;
            font-weight: 600;
        }

        .banner-path {
            font-size: 11.5px;
            opacity: 0.9;
            @include ellipsis;
        }
    }

    .banner-action-btn {
        display: inline-flex;
        align-items: center;
        gap: 5px;
        padding: 5px 11px;
        border-radius: 7px;
        border: none;
        background: #d97706;
        color: #ffffff;
        font-size: 12px;
        font-weight: 600;
        cursor: pointer;
        flex-shrink: 0;
        transition: opacity 0.2s ease;

        &:hover:not(:disabled) {
            opacity: 0.9;
        }

        &:disabled {
            opacity: 0.6;
            cursor: default;
        }
    }
}

.storage-footer {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 12px;
    flex-wrap: wrap;
    padding-top: 2px;

    .storage-hint {
        font-size: 11.5px;
        color: $color-text-placeholder;
    }

    .storage-actions {
        display: flex;
        align-items: center;
        gap: 8px;
        margin-left: auto;
    }
}
</style>
