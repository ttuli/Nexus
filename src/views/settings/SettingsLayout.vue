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

            <!-- 右侧主内容区（v-show 保持通用设置挂载，避免切换 Tab 重复统计或中断存储迁移监听） -->
            <main class="settings-content scroll-bar-thin">
                <GeneralSettingsPane v-show="activeTab === 'general'" />
                <AboutSettingsPane
                    v-show="activeTab === 'about'"
                    :current-version="currentVersion"
                    :checking="checking"
                    :new-version="newVersion"
                    @check-update="checkUpdate"
                    @start-update="startUpdate"
                />
            </main>
        </div>
    </div>
</template>

<script setup lang="ts">
import { onMounted, ref } from 'vue';
import { InfoCircle, Settings } from 'reicon-vue';
import GeneralSettingsPane from './components/GeneralSettingsPane.vue';
import AboutSettingsPane from './components/AboutSettingsPane.vue';
import { useUpdateCheck } from '@/src/composables/useUpdateCheck';
import { signalWindowReady } from '@/src/utils/window';
import { APP_CONSTANTS } from '@shared/config/constants';

const activeTab = ref<'general' | 'about'>('general');
const { currentVersion, checking, newVersion, checkUpdate, startUpdate } = useUpdateCheck();

onMounted(() => {
    signalWindowReady();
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
    background: radial-gradient(90% 80% at 70% 0%, rgba(var(--color-primary-rgb), 0.08) 0%, transparent 75%);

    [data-color-scheme='dark'] & {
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

.settings-content {
    flex: 1;
    min-width: 0;
    padding: 24px 28px 32px;
    overflow-y: auto;
    box-sizing: border-box;
}
</style>
