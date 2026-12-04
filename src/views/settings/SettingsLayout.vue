<template>
    <div class="settings-layout">
        <div class="ambient-glow"></div>

        <!-- 标题栏独占顶行 -->
        <TitleBar class="titlebar" :needMin="true" :needMax="true" :title="'设置'" />

        <div class="settings-container">
            <!-- 左侧导航栏 -->
            <aside class="settings-sidebar">
                <div class="sidebar-group-title">偏好设置</div>
                <nav class="nav-list">
                    <button
                        type="button"
                        class="nav-item"
                        :class="{ active: activeTab === 'general' }"
                        @click="activeTab = 'general'"
                    >
                        <Settings class="nav-icon" />
                        <span class="nav-label">通用设置</span>
                    </button>
                    <button
                        type="button"
                        class="nav-item"
                        :class="{ active: activeTab === 'about' }"
                        @click="activeTab = 'about'"
                    >
                        <InfoCircle class="nav-icon" />
                        <span class="nav-label">关于 {{ APP_CONSTANTS.ApplicationName }}</span>
                    </button>
                </nav>

                <div v-if="currentVersion" class="sidebar-footer">
                    <span class="version-dot"></span>
                    <span class="version-text">{{ APP_CONSTANTS.ApplicationName }} v{{ currentVersion }}</span>
                </div>
            </aside>

            <!-- 右侧主内容区 -->
            <main class="settings-content scroll-bar-thin">
                <!-- 通用设置 -->
                <div v-if="activeTab === 'general'" class="tab-pane">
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
                                            <span class="mode-pill" :class="{ dark: isDark }">
                                                <Moon v-if="isDark" class="mode-icon" />
                                                <Sun v-else class="mode-icon" />
                                                <span>{{ isDark ? '深色模式' : '浅色模式' }}</span>
                                            </span>
                                        </div>
                                        <span class="description">切换浅色或深色界面主题，即时生效</span>
                                    </div>
                                </div>
                                <div class="card-right">
                                    <SkyToggle :model-value="isDark" @change="handleThemeChange" size="13px" />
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
                </div>

                <!-- 关于 Nexus -->
                <div v-else class="tab-pane about-pane">
                    <div class="about-hero-card">
                        <div class="app-logo">
                            <img :src="icon" :alt="APP_CONSTANTS.ApplicationName" @error="handleLogoError" />
                        </div>
                        <div class="about-brand">
                            <div class="brand-row">
                                <h1 class="app-name">{{ APP_CONSTANTS.ApplicationName }}</h1>
                                <span v-if="currentVersion" class="ver-pill">v{{ currentVersion }}</span>
                            </div>
                            <p class="brand-tagline">安全、高效的即时通讯桌面客户端</p>
                        </div>
                    </div>

                    <!-- 版本检查卡片 -->
                    <div class="setting-card update-card">
                        <div class="card-row">
                            <div class="card-left">
                                <div class="icon-wrapper" :class="newVersion ? 'sparkle-icon' : 'storage-icon'">
                                    <Sparkles v-if="newVersion" class="card-icon" />
                                    <ShieldCheck v-else class="card-icon" />
                                </div>
                                <div class="setting-text">
                                    <span class="label">
                                        {{ newVersion ? `发现新版本 v${newVersion}` : '客户端版本检查' }}
                                    </span>
                                    <span class="description">
                                        {{
                                            newVersion
                                                ? '点击立即更新将下载安装最新客户端，保持最佳体验'
                                                : `当前运行版本 v${currentVersion || '...'}`
                                        }}
                                    </span>
                                </div>
                            </div>
                            <div class="card-right">
                                <button v-if="newVersion" type="button" class="action-btn primary" @click="startUpdate">
                                    <Rocket class="btn-icon" />
                                    <span>立即更新</span>
                                </button>
                                <button
                                    v-else
                                    type="button"
                                    class="action-btn secondary"
                                    :disabled="checking"
                                    @click="checkUpdate"
                                >
                                    <Refresh class="btn-icon" :class="{ spinning: checking }" />
                                    <span>{{ checking ? '正在检查…' : '检查更新' }}</span>
                                </button>
                            </div>
                        </div>
                    </div>

                    <!-- 应用详情列表 -->
                    <div class="about-details">
                        <div class="info-row">
                            <span class="info-label">技术架构</span>
                            <span class="info-value">Electron + Vue 3 + TypeScript</span>
                        </div>
                        <div class="info-row">
                            <span class="info-label">核心支持</span>
                            <span class="info-value">{{ APP_CONSTANTS.ApplicationName }} Team</span>
                        </div>
                        <div class="info-row">
                            <span class="info-label">官方版权</span>
                            <span class="info-value">© 2026 {{ APP_CONSTANTS.ApplicationName }}. All rights reserved.</span>
                        </div>
                        <div class="info-row clickable" @click="viewLicense">
                            <span class="info-label">服务条款</span>
                            <span class="info-link">
                                <FileText class="small-icon" />
                                <span>查看协议说明</span>
                            </span>
                        </div>
                    </div>
                </div>
            </main>
        </div>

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
    FileText,
    Folder,
    FolderOpen,
    HardDrive,
    InfoCircle,
    Moon,
    Palette,
    Refresh,
    Rocket,
    Settings,
    ShieldCheck,
    Sparkles,
    Sun,
} from 'reicon-vue';
import SkyToggle from './components/SkyToggle.vue';
import StorageMigrationModal from './components/StorageMigrationModal.vue';
import { theme, setTheme } from '@/src/composables/useTheme';
import { useUpdateCheck } from '@/src/composables/useUpdateCheck';
import { settingService } from '@/src/services';
import { formatFileSize } from '@/src/utils/fileFormat';
import { publicUrl } from '@/src/utils/resourceUrl';
import { signalWindowReady } from '@/src/utils/window';
import { APP_CONSTANTS, APP_ICON } from '@shared/config/constants';
import type {
    StorageInfo,
    StorageMigrationProgress,
    StorageMigrationResult,
} from '@shared/types/settings';

const isDark = computed(() => theme.value === 'dark');
const activeTab = ref<'general' | 'about'>('general');
const { currentVersion, checking, newVersion, checkUpdate, startUpdate } = useUpdateCheck();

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

const icon = ref(publicUrl(APP_ICON.normal));

const displayStoragePath = computed(() => storageInfo.value.activePath || '加载中...');
const canOperatePath = computed(() => {
    const p = displayStoragePath.value;
    return !!p && p !== '加载中...' && p !== '获取失败';
});

const handleLogoError = () => {
    icon.value = 'data:image/svg+xml;utf8,<svg xmlns="http://www.w3.org/2000/svg" width="64" height="64" viewBox="0 0 24 24" fill="none" stroke="%231890ff" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z"/></svg>';
};

const handleThemeChange = (val: boolean) => {
    setTheme(val ? 'dark' : 'light');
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

const viewLicense = () => {
    ElMessage.info(`服务条款：请遵守 ${APP_CONSTANTS.ApplicationName} 开源协议与当地法律法规`);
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
    signalWindowReady();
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
.settings-layout {
    position: relative;
    height: 100vh;
    width: 100vw;
    display: flex;
    flex-direction: column;
    background-color: $bg-body;
    color: $color-text-primary;
    box-sizing: border-box;
    overflow: hidden;
    user-select: none;
}

.titlebar {
    flex-shrink: 0;
    z-index: 10;
}

.ambient-glow {
    position: absolute;
    top: 0;
    left: 0;
    right: 0;
    height: 200px;
    pointer-events: none;
    z-index: 0;
    background: radial-gradient(90% 80% at 70% 0%, rgba(24, 144, 255, 0.08) 0%, transparent 75%);

    [data-theme='dark'] & {
        opacity: 0.7;
    }
}

.settings-container {
    position: relative;
    z-index: 1;
    flex: 1;
    min-height: 0;
    display: flex;
    flex-direction: row;
    overflow: hidden;
    -webkit-app-region: no-drag;
}

// 左侧导航栏
.settings-sidebar {
    width: 196px;
    flex-shrink: 0;
    background-color: var(--bg-sidebar, $bg-body);
    backdrop-filter: var(--sidebar-blur);
    -webkit-backdrop-filter: var(--sidebar-blur);
    border-right: 1px solid $color-border;
    padding: 16px 12px;
    display: flex;
    flex-direction: column;
    box-sizing: border-box;

    .sidebar-group-title {
        font-size: 11px;
        font-weight: 600;
        color: $color-text-placeholder;
        padding: 0 10px 10px;
        letter-spacing: 0.04em;
    }

    .nav-list {
        display: flex;
        flex-direction: column;
        gap: 4px;
    }

    .nav-item {
        position: relative;
        width: 100%;
        border: none;
        background: transparent;
        display: flex;
        align-items: center;
        gap: 10px;
        padding: 10px 12px;
        border-radius: 10px;
        color: $color-text-secondary;
        cursor: pointer;
        font-weight: 500;
        font-size: 13.5px;
        text-align: left;
        transition: background-color 0.2s ease, color 0.2s ease;

        .nav-icon {
            width: 16px;
            height: 16px;
            flex-shrink: 0;
            transition: transform 0.2s ease;
        }

        .nav-label {
            @include ellipsis;
        }

        &:hover {
            background-color: $bg-hover;
            color: $color-text-primary;

            .nav-icon {
                transform: scale(1.06);
            }
        }

        &.active {
            background-color: $color-primary-bg;
            color: $color-primary;
            font-weight: 600;

            &::before {
                content: '';
                position: absolute;
                left: 0;
                top: 8px;
                bottom: 8px;
                width: 3px;
                border-radius: 0 3px 3px 0;
                background: $color-primary;
            }
        }
    }

    .sidebar-footer {
        margin-top: auto;
        padding: 10px 10px 2px;
        display: flex;
        align-items: center;
        gap: 7px;
        font-size: 11.5px;
        color: $color-text-placeholder;
        font-variant-numeric: tabular-nums;

        .version-dot {
            width: 6px;
            height: 6px;
            border-radius: 50%;
            background: $color-primary;
            opacity: 0.75;
        }
    }
}

// 右侧内容区
.settings-content {
    flex: 1;
    min-width: 0;
    padding: 24px 28px 32px;
    overflow-y: auto;
    box-sizing: border-box;

    .tab-pane {
        max-width: 640px;
        margin: 0 auto;
        display: flex;
        flex-direction: column;
        gap: 20px;
    }
}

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

.setting-card {
    background-color: $bg-card;
    border: 1px solid $color-border;
    border-radius: 14px;
    padding: 16px 18px;
    box-shadow: var(--shadow-sm);
    transition: border-color 0.2s ease, box-shadow 0.2s ease;
    display: flex;
    flex-direction: column;
    gap: 14px;

    &:hover {
        border-color: var(--color-primary-light);
        box-shadow: var(--shadow-md);
    }

    .card-row {
        display: flex;
        justify-content: space-between;
        align-items: center;
        gap: 14px;
    }

    .card-left {
        display: flex;
        align-items: center;
        gap: 14px;
        flex: 1;
        min-width: 0;
    }

    .icon-wrapper {
        width: 40px;
        height: 40px;
        border-radius: 11px;
        display: flex;
        align-items: center;
        justify-content: center;
        flex-shrink: 0;

        .card-icon {
            width: 20px;
            height: 20px;
        }

        &.theme-icon {
            background: linear-gradient(135deg, rgba(137, 104, 255, 0.14), rgba(137, 104, 255, 0.24));
            color: #8968ff;
        }

        &.storage-icon {
            background: linear-gradient(135deg, rgba(24, 144, 255, 0.12), rgba(24, 144, 255, 0.24));
            color: $color-primary;
        }

        &.sparkle-icon {
            background: linear-gradient(135deg, rgba(82, 196, 26, 0.14), rgba(24, 144, 255, 0.2));
            color: $color-success;
        }
    }

    .setting-text {
        display: flex;
        flex-direction: column;
        gap: 3px;
        flex: 1;
        min-width: 0;

        .label-row {
            display: flex;
            align-items: center;
            gap: 8px;
            flex-wrap: wrap;
        }

        .label {
            font-size: 14px;
            font-weight: 600;
            color: $color-text-primary;
        }

        .description {
            font-size: 12px;
            color: $color-text-secondary;
            line-height: 1.45;
        }
    }

    .card-right {
        flex-shrink: 0;
        display: flex;
        align-items: center;
        gap: 8px;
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
    background: rgba(245, 158, 11, 0.12);
    color: #d97706;

    &.dark {
        background: rgba(137, 104, 255, 0.16);
        color: #a78bfa;
    }

    .mode-icon {
        width: 11px;
        height: 11px;
    }
}

// 存储卡片细节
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
            animation: spin 1s linear infinite;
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

    [data-theme='dark'] & {
        color: #fcd34d;
        background: rgba(245, 158, 11, 0.12);
        border-color: rgba(245, 158, 11, 0.32);
    }

    .banner-icon {
        width: 16px;
        height: 16px;
        flex-shrink: 0;
        color: #d97706;

        [data-theme='dark'] & {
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

.small-icon {
    width: 13px;
    height: 13px;
    flex-shrink: 0;
}

.action-btn {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    gap: 6px;
    padding: 7px 14px;
    font-size: 12.5px;
    font-weight: 600;
    border-radius: 8px;
    cursor: pointer;
    transition: all 0.2s ease;
    outline: none;
    white-space: nowrap;

    .btn-icon {
        width: 14px;
        height: 14px;

        &.spinning {
            animation: spin 1s linear infinite;
        }
    }

    &:active:not(:disabled) {
        transform: scale(0.97);
    }

    &:disabled {
        opacity: 0.55;
        cursor: not-allowed;
    }

    &.primary {
        background: $color-primary-bg;
        color: $color-primary;
        border: 1px solid var(--color-primary-light);

        &:hover:not(:disabled) {
            background: $color-primary;
            color: #ffffff;
            border-color: $color-primary;
            box-shadow: var(--shadow-primary);
        }
    }

    &.secondary {
        background: var(--surface-subtle, #f8fafc);
        color: $color-text-primary;
        border: 1px solid $color-border;

        &:hover:not(:disabled) {
            background: $bg-hover;
            color: $color-primary;
            border-color: var(--color-primary-light);
        }
    }
}

// 关于页面
.about-pane {
    gap: 16px;
}

.about-hero-card {
    display: flex;
    align-items: center;
    gap: 18px;
    padding: 20px 22px;
    border-radius: 16px;
    background: $bg-card;
    border: 1px solid $color-border;
    box-shadow: var(--shadow-sm);

    .app-logo {
        width: 64px;
        height: 64px;
        border-radius: 16px;
        display: flex;
        align-items: center;
        justify-content: center;
        background: var(--surface-subtle, #f8fafc);
        border: 1px solid $color-border;
        box-shadow: var(--shadow-md);
        padding: 10px;
        box-sizing: border-box;
        flex-shrink: 0;
        transition: transform 0.35s ease;

        img {
            width: 100%;
            height: 100%;
            object-fit: contain;
        }

        &:hover {
            transform: rotate(6deg) scale(1.05);
        }
    }

    .about-brand {
        display: flex;
        flex-direction: column;
        gap: 6px;
        min-width: 0;

        .brand-row {
            display: flex;
            align-items: center;
            gap: 10px;
            flex-wrap: wrap;
        }

        .app-name {
            margin: 0;
            font-size: 22px;
            font-weight: 700;
            background: linear-gradient(90deg, #2ba3fe 0%, #3252fc 100%);
            -webkit-background-clip: text;
            -webkit-text-fill-color: transparent;
            background-clip: text;
        }

        .ver-pill {
            padding: 2px 9px;
            border-radius: 999px;
            font-size: 12px;
            font-weight: 600;
            font-variant-numeric: tabular-nums;
            color: $color-primary;
            background: $color-primary-bg;
            border: 1px solid rgba(24, 144, 255, 0.22);
        }

        .brand-tagline {
            margin: 0;
            font-size: 12.5px;
            color: $color-text-secondary;
        }
    }
}

.about-details {
    width: 100%;
    background-color: $bg-card;
    border: 1px solid $color-border;
    border-radius: 14px;
    overflow: hidden;
    box-shadow: var(--shadow-sm);

    .info-row {
        display: flex;
        justify-content: space-between;
        align-items: center;
        padding: 13px 18px;
        font-size: 13px;
        border-bottom: 1px solid $color-border;
        transition: background-color 0.2s ease;

        &:last-child {
            border-bottom: none;
        }

        &.clickable {
            cursor: pointer;

            &:hover {
                background-color: $bg-hover;
            }
        }

        .info-label {
            color: $color-text-secondary;
            font-weight: 500;
        }

        .info-value {
            color: $color-text-primary;
            font-weight: 600;
        }

        .info-link {
            display: inline-flex;
            align-items: center;
            gap: 5px;
            color: $color-primary;
            font-weight: 600;
        }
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
</style>
