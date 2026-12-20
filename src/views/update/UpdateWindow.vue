<template>
    <div class="update-window">
        <!-- 简约主题背景插画，覆盖整个窗口 -->
        <div class="bg-artwork" :style="{ backgroundImage: `url(${bgImage})` }" aria-hidden="true"></div>

        <!-- 标题栏独占顶行，仅此区域与空白品牌区可拖动窗口，按钮自带 no-drag -->
        <TitleBar class="titlebar" :before-close="handleBeforeClose" />

        <!-- 居中品牌区：Logo + 应用名 + 轻量版本指示 -->
        <div class="brand-stage" :class="{ 'is-compact': isErrorPhase }">
            <div class="brand-lockup">
                <img :src="icon" class="brand-logo" :alt="APP_CONSTANTS.ApplicationName" />
                <h1 class="brand-name">{{ APP_CONSTANTS.ApplicationName }}</h1>
            </div>

            <div v-if="state?.targetVersion || state?.currentVersion" class="brand-meta">
                <template v-if="state?.targetVersion">
                    <span v-if="state.currentVersion" class="ver-old">v{{ state.currentVersion }}</span>
                    <ArrowRight v-if="state.currentVersion" class="ver-arrow" />
                    <span class="ver-new">v{{ state.targetVersion }}</span>
                </template>
                <span v-else-if="state?.currentVersion" class="ver-old">v{{ state.currentVersion }}</span>
            </div>
        </div>

        <!-- 底部状态与操作区（直接置于背景之上） -->
        <div class="footer-dock">
            <!-- 下载与安装准备进度：上方左右分别为状态文案与百分比，下方为进度条 -->
            <div v-if="showProgress" class="download-progress">
                <div class="progress-header">
                    <span class="progress-label">{{ progressLabel }}</span>
                    <span class="progress-percent">{{ displayPercent }}%</span>
                </div>
                <div class="progress-bar-bg">
                    <div
                        class="progress-bar-fill"
                        :class="{ indeterminate: isIndeterminate }"
                        :style="isIndeterminate ? undefined : { width: displayPercent + '%' }"
                    ></div>
                </div>
            </div>

            <!-- 检查中 -->
            <div v-else-if="phase === 'checking'" class="status-inline info">
                <span class="spinner"></span>
                <span>正在检查更新...</span>
            </div>

            <!-- 检查 / 下载 / 安装失败 -->
            <div v-else-if="isErrorPhase" class="error-banner">
                <AlertCircle class="status-icon" />
                <span class="error-inline scroll-bar-thin">{{ state?.error || '连接更新服务器失败，请稍后重试' }}</span>
            </div>

            <!-- 操作按钮 -->
            <div
                v-if="actions.length"
                class="actions"
                :class="{
                    stacked: actions.length >= 3,
                    'is-single-subtle': actions.length === 1 && (phase === 'downloading' || phase === 'checking'),
                }"
            >
                <CusButton
                    v-for="action in actions"
                    :key="action.label"
                    class="action"
                    :class="{ 'is-primary-action': action.primary }"
                    :type="action.primary ? 'primary' : 'normal'"
                    :show-icon="false"
                    @click="action.run"
                >
                    <span class="btn-inner">
                        <component :is="action.icon" v-if="action.icon" class="btn-icon" />
                        <span>{{ action.label }}</span>
                    </span>
                </CusButton>
            </div>
        </div>
    </div>
</template>

<script setup lang="ts">
/**
 * 更新窗口：展示品牌视觉、下载进度与失败兜底操作。
 * 检查、下载、安装全在主进程 updateManager，这里只展示状态、转发用户操作。
 */
import { computed, onMounted, onUnmounted, ref, type Component } from 'vue'
import {
    AlertCircle,
    ArrowRight,
    FolderOpen,
    Globe,
    Logout,
    Refresh,
} from 'reicon-vue'
import updateBgLight from '@/src/assets/background/update-bg-light.png'
import updateBgDark from '@/src/assets/background/update-bg-dark.png'
import CusDialog, { DialogResult } from '@/src/components/CusDialog'
import { isDarkTheme } from '@/src/composables/useTheme'
import { updateService } from '@/src/services'
import { signalWindowReady } from '@/src/utils/window'
import { publicUrl } from '@/src/utils/resourceUrl'
import { APP_CONSTANTS, APP_ICON } from '@shared/config/constants'
import type { UpdatePhase, UpdateState } from '@shared/types'

interface Action {
    label: string
    primary?: boolean
    icon?: Component
    run: () => void
}

const icon = publicUrl(APP_ICON.normal)
const bgImage = computed(() => (isDarkTheme.value ? updateBgDark : updateBgLight))
const state = ref<UpdateState | null>(null)

// 状态还没拉到时按「检查中」展示
const phase = computed<UpdatePhase>(() => state.value?.phase ?? 'checking')
const isForced = computed(() => state.value?.mode === 'forced')
const isErrorPhase = computed(() => phase.value === 'error' || phase.value === 'install-failed')

const hasTotal = computed(() => (state.value?.progress?.total ?? 0) > 0)
const percent = computed(() => Math.min(100, Math.max(0, Math.floor(state.value?.progress?.percent ?? 0))))
const showProgress = computed(
    () => phase.value === 'downloading' || phase.value === 'downloaded' || phase.value === 'installing',
)
const displayPercent = computed(() =>
    phase.value === 'downloaded' || phase.value === 'installing' ? 100 : percent.value,
)
const isIndeterminate = computed(() => phase.value === 'downloading' && !hasTotal.value)
const progressLabel = computed(() => (phase.value === 'downloading' ? '下载中...' : '正在安装...'))

const openDownloadPage = () => updateService.openDownloadPage()
const close = () => updateService.close()

let confirmingClose = false

const handleBeforeClose = async (): Promise<boolean> => {
    const isInProgress =
        phase.value === 'checking' ||
        phase.value === 'downloading' ||
        phase.value === 'downloaded' ||
        phase.value === 'installing'
    if (!isInProgress) return true
    if (confirmingClose) return false

    confirmingClose = true
    try {
        const result = await CusDialog.open({
            title: '退出更新？',
            content: '更新尚未完成，确定退出吗？',
            status: 'warning',
            showCancel: true,
            confirmText: '退出更新',
            cancelText: '取消',
        })
        return result === DialogResult.Confirm
    } finally {
        confirmingClose = false
    }
}

const confirmAndClose = async () => {
    if (await handleBeforeClose()) {
        close()
    }
}

/**
 * 各阶段可用的操作，主操作排第一。
 * 两种模式进入更新窗口前均已关闭其他窗口，关闭本窗口即退出应用。
 */
const actions = computed<Action[]>(() => {
    const s = state.value
    if (!s) return []
    const exitAction: Action = { label: '退出应用', icon: Logout, run: close }
    const downloadPage: Action[] = s.hasDownloadPage ? [{ label: '前往官网下载', icon: Globe, run: openDownloadPage }] : []

    switch (s.phase) {
        case 'checking':
        case 'downloading':
            // 强制更新没有「取消」：取消等于退出，标题栏关闭即可
            return isForced.value ? [] : [{ label: '取消更新', run: () => void confirmAndClose() }]
        case 'downloaded':
        case 'installing':
            return []
        case 'error':
            return [
                { label: '重试更新', primary: true, icon: Refresh, run: () => updateService.retry() },
                ...downloadPage,
                exitAction,
            ]
        case 'install-failed':
            return [
                ...(s.hasInstaller
                    ? [{ label: '打开安装包位置', primary: true, icon: FolderOpen, run: () => updateService.showInstaller() }]
                    : []),
                { label: '重新安装', primary: !s.hasInstaller, icon: Refresh, run: () => updateService.install() },
                ...downloadPage,
                exitAction,
            ]
    }
    return []
})

let cleanupPreview: (() => void) | null = null
let isUnmounted = false

onMounted(async () => {
    // 先挂监听再补拉：主进程可能在窗口加载期间就推过状态
    updateService.onState((s) => {
        state.value = s
    })
    const current = await updateService.getState()
    if (current) state.value = current

    if (import.meta.env.DEV) {
        void import('./updatePreview').then(({ registerUpdateWindowPreview }) => {
            if (isUnmounted) return
            cleanupPreview = registerUpdateWindowPreview(
                (next) => {
                    state.value = next
                },
                () => updateService.getState(),
            )
        })
    }

    signalWindowReady()
})

onUnmounted(() => {
    isUnmounted = true
    cleanupPreview?.()
    cleanupPreview = null
    updateService.offState()
})
</script>

<style scoped lang="scss">
.titlebar {
    position: relative;
    flex-shrink: 0;
    z-index: 10;
}

.update-window {
    position: relative;
    display: flex;
    flex-direction: column;
    width: 100%;
    height: 100%;
    overflow: hidden;
    box-sizing: border-box;
    background: #f5faff;
    color: $color-text-primary;
    user-select: none;

    [data-color-scheme='dark'] & {
        background: #0b1120;
    }
}

.bg-artwork {
    position: absolute;
    inset: 0;
    z-index: 0;
    background-size: cover;
    background-position: center top;
    background-repeat: no-repeat;
    pointer-events: none;
    transition: opacity 0.3s ease;
}

.brand-stage {
    position: relative;
    z-index: 1;
    flex: 1;
    min-height: 0;
    display: flex;
    flex-direction: column;
    align-items: center;
    justify-content: center;
    gap: 10px;
    padding: 0 28px 8px;
    text-align: center;

    .brand-lockup {
        display: flex;
        flex-direction: column;
        align-items: center;
        gap: 10px;
    }

    .brand-logo {
        width: 56px;
        height: 56px;
        border-radius: 14px;
        object-fit: cover;
        box-shadow: 0 10px 24px rgba(var(--color-primary-rgb), 0.24);
        transition: width 0.2s ease, height 0.2s ease;

        [data-color-scheme='dark'] & {
            box-shadow: 0 10px 26px rgba(0, 0, 0, 0.45);
        }
    }

    .brand-name {
        margin: 0;
        font-size: 22px;
        font-weight: 700;
        letter-spacing: 0.02em;
        line-height: 1.2;
        color: $color-text-title;
        transition: font-size 0.2s ease;
    }

    .brand-meta {
        display: inline-flex;
        align-items: center;
        justify-content: center;
        gap: 6px;
        flex-wrap: wrap;
        font-size: 12px;
        font-variant-numeric: tabular-nums;

        .ver-old {
            color: $color-text-secondary;
        }

        .ver-arrow {
            width: 12px;
            height: 12px;
            color: $color-text-placeholder;
        }

        .ver-new {
            padding: 1px 8px;
            border-radius: 999px;
            font-weight: 600;
            color: $color-primary;
            background: rgba(var(--color-primary-rgb), 0.12);

            [data-color-scheme='dark'] & {
                background: rgba(var(--color-primary-rgb), 0.2);
            }
        }
    }

    &.is-compact {
        gap: 6px;
        padding: 0 28px 6px;

        .brand-lockup {
            gap: 6px;
        }

        .brand-logo {
            width: 40px;
            height: 40px;
            border-radius: 10px;
        }

        .brand-name {
            font-size: 18px;
        }
    }
}

.footer-dock {
    position: relative;
    z-index: 2;
    flex-shrink: 0;
    padding: 0 36px 26px;
    display: flex;
    flex-direction: column;
    gap: 10px;
    background: transparent;
    border-top: none;
    -webkit-app-region: no-drag;

    .download-progress {
        display: flex;
        flex-direction: column;
        gap: 8px;
        width: 100%;

        .progress-header {
            display: flex;
            align-items: center;
            justify-content: space-between;
            width: 100%;

            .progress-label {
                font-size: 12.5px;
                font-weight: 500;
                color: $color-text-secondary;
                white-space: nowrap;
            }

            .progress-percent {
                font-size: 12.5px;
                font-weight: 600;
                font-variant-numeric: tabular-nums;
                color: $color-primary;
                white-space: nowrap;
            }
        }

        .progress-bar-bg {
            width: 100%;
            height: 6px;
            border-radius: 999px;
            overflow: hidden;
            background: rgba(var(--color-primary-rgb), 0.14);

            [data-color-scheme='dark'] & {
                background: rgba(255, 255, 255, 0.16);
            }

            .progress-bar-fill {
                position: relative;
                height: 100%;
                border-radius: 999px;
                background: linear-gradient(90deg, var(--color-primary, #1890ff), var(--color-primary-light, #40a9ff));
                transition: width 0.25s ease-out;
                overflow: hidden;

                &::after {
                    content: '';
                    position: absolute;
                    inset: 0;
                    background: linear-gradient(90deg, transparent, rgba(255, 255, 255, 0.34), transparent);
                    transform: translateX(-100%);
                    animation: progress-shine 1.8s infinite ease-in-out;
                }

                &.indeterminate {
                    width: 38%;
                    animation: indeterminate-slide 1.4s infinite ease-in-out;
                }
            }
        }
    }

    .status-inline {
        display: flex;
        align-items: center;
        justify-content: center;
        gap: 8px;
        font-size: 12.5px;
        line-height: 1.45;

        &.info {
            color: $color-text-secondary;
        }
    }

    .error-banner {
        display: flex;
        align-items: flex-start;
        gap: 8px;
        padding: 8px 12px;
        border-radius: var(--radius-md, 8px);
        background: rgba(255, 77, 79, 0.09);
        border: 1px solid rgba(255, 77, 79, 0.24);
        color: $color-error;
        font-size: 12px;
        line-height: 1.45;

        .status-icon {
            width: 14px;
            height: 14px;
            flex-shrink: 0;
            margin-top: 2px;
        }

        .error-inline {
            flex: 1;
            min-width: 0;
            max-height: 40px;
            overflow-y: auto;
            word-break: break-word;
            user-select: text;
            -webkit-app-region: no-drag;
        }
    }

    .actions {
        display: flex;
        flex-direction: row-reverse;
        gap: 8px;

        .action {
            flex: 1 1 0;
            width: auto;
            height: 34px;
            font-size: 13px;
        }

        &.is-single-subtle {
            justify-content: center;

            .action {
                flex: 0 0 auto;
                width: auto;
                min-width: 112px;
                height: 30px;
                padding: 0 18px;
                font-size: 12.5px;
            }
        }

        // 3 个及以上按钮：主操作占满第一行，其余次按钮在第二行等宽排列
        &.stacked {
            flex-direction: row;
            flex-wrap: wrap;

            .action {
                flex: 1 1 0;
                min-width: 0;
            }

            .action.is-primary-action {
                flex: 1 0 100%;
                order: -1;
            }
        }
    }

    .btn-inner {
        display: inline-flex;
        align-items: center;
        justify-content: center;
        gap: 6px;

        .btn-icon {
            width: 14px;
            height: 14px;
            flex-shrink: 0;
        }
    }
}

.spinner {
    width: 14px;
    height: 14px;
    flex-shrink: 0;
    border: 2px solid $color-primary;
    border-top-color: transparent;
    border-radius: 50%;
    animation: spin 0.9s linear infinite;
}

@keyframes spin {
    to {
        transform: rotate(360deg);
    }
}

@keyframes progress-shine {
    0% {
        transform: translateX(-100%);
    }
    100% {
        transform: translateX(200%);
    }
}

@keyframes indeterminate-slide {
    0% {
        transform: translateX(-100%);
    }
    100% {
        transform: translateX(260%);
    }
}

@media (prefers-reduced-motion: reduce) {
    .spinner,
    .progress-bar-fill::after,
    .progress-bar-fill.indeterminate {
        animation: none !important;
    }
}
</style>
