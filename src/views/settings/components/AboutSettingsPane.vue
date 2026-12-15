<template>
    <div class="tab-pane about-pane">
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
                    <button v-if="newVersion" type="button" class="action-btn primary" @click="emit('startUpdate')">
                        <Rocket class="btn-icon" />
                        <span>立即更新</span>
                    </button>
                    <button
                        v-else
                        type="button"
                        class="action-btn secondary"
                        :disabled="checking"
                        @click="emit('checkUpdate')"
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
</template>

<script setup lang="ts">
import { ref } from 'vue';
import { ElMessage } from 'element-plus';
import { FileText, Refresh, Rocket, ShieldCheck, Sparkles } from 'reicon-vue';
import { publicUrl } from '@/src/utils/resourceUrl';
import { APP_CONSTANTS, APP_ICON } from '@shared/config/constants';

defineProps<{
    currentVersion: string;
    checking: boolean;
    newVersion: string;
}>();

const emit = defineEmits<{
    (e: 'checkUpdate'): void;
    (e: 'startUpdate'): void;
}>();

const icon = ref(publicUrl(APP_ICON.normal));

const handleLogoError = () => {
    icon.value = 'data:image/svg+xml;utf8,<svg xmlns="http://www.w3.org/2000/svg" width="64" height="64" viewBox="0 0 24 24" fill="none" stroke="%231890ff" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z"/></svg>';
};

const viewLicense = () => {
    ElMessage.info(`服务条款：请遵守 ${APP_CONSTANTS.ApplicationName} 开源协议与当地法律法规`);
};
</script>

<style scoped lang="scss">
@use './_settingsShared.scss';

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
            border: 1px solid rgba(var(--color-primary-rgb), 0.22);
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
</style>
