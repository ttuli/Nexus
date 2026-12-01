<template>
    <div class="update-window">
        <!-- 顶部随状态变化的柔和环境光 -->
        <div class="ambient-glow" :class="glowClass"></div>

        <!-- 标题栏独占顶行，仅此区域拖动窗口，按钮自带 no-drag -->
        <TitleBar class="titlebar" />

        <div class="main-content">
            <!-- Hero 品牌与版本跃迁 -->
            <div class="hero">
                <div class="icon-badge-wrap">
                    <img :src="icon" class="brand-icon" alt="" />
                    <span class="phase-badge" :class="[badgeClass, { spinning: isCheckingOrInstalling }]">
                        <component :is="phaseIcon" class="phase-badge-icon" />
                    </span>
                </div>

                <div class="hero-text">
                    <div class="headline-row">
                        <h2 class="headline">{{ headline }}</h2>
                        <span v-if="isForced" class="forced-pill">
                            <ShieldAlert class="pill-icon" />
                            <span>强制更新</span>
                        </span>
                    </div>

                    <div v-if="state?.targetVersion" class="version-transition">
                        <span class="ver-old" v-if="state.currentVersion">v{{ state.currentVersion }}</span>
                        <ArrowRight v-if="state.currentVersion" class="ver-arrow" />
                        <span class="ver-new">v{{ state.targetVersion }}</span>
                        <span class="app-sep">·</span>
                        <span class="app-name">{{ APP_CONSTANTS.ApplicationName }}</span>
                    </div>
                    <p v-else class="subline">
                        {{ APP_CONSTANTS.ApplicationName }}<template v-if="state?.currentVersion"> · 当前版本 v{{ state.currentVersion }}</template>
                    </p>
                </div>
            </div>

            <!-- 3 步阶段指示条 -->
            <div class="stepper" role="list" aria-label="更新进度阶段">
                <template v-for="(step, idx) in steps" :key="step.label">
                    <div v-if="idx > 0" class="step-connector" :class="{ done: step.connectorDone }"></div>
                    <div class="step-item" :class="step.status" role="listitem">
                        <span class="step-dot">
                            <Check v-if="step.status === 'done'" class="step-icon" />
                            <AlertCircle v-else-if="step.status === 'error'" class="step-icon" />
                            <span v-else class="step-num">{{ idx + 1 }}</span>
                        </span>
                        <span class="step-label">{{ step.label }}</span>
                    </div>
                </template>
            </div>

            <!-- 强制更新提示条 -->
            <div v-if="isForced" class="forced-banner">
                <ShieldAlert class="banner-icon" />
                <span class="banner-text">{{ state?.serverMessage || '当前版本已停止支持，更新后才能继续使用' }}</span>
            </div>

            <!-- 中间主内容区：有新版本展示日志 / 检查中展示骨架 / 无目标版本报错展示恢复引导 -->
            <div class="body-card">
                <template v-if="state?.targetVersion">
                    <div class="card-header">
                        <span class="card-title">
                            <Sparkles class="card-icon" />
                            <span>更新内容</span>
                        </span>
                        <span class="card-ver">v{{ state.targetVersion }}</span>
                    </div>
                    <ReleaseNotes
                        class="release"
                        :version="state.targetVersion"
                        :notes="state.releaseNotes"
                        :hide-version-header="true"
                        :embedded="true"
                        max-height="100%"
                    />
                </template>

                <div v-else-if="isErrorPhase" class="center-state error-state">
                    <div class="state-circle error">
                        <AlertCircle class="state-circle-icon" />
                    </div>
                    <div class="state-title">无法完成更新检查</div>
                    <div class="error-detail scroll-bar-thin">{{ state?.error || '连接更新服务器失败，请稍后重试' }}</div>
                    <div class="guide-text">请检查网络连接后点击重试，或前往官网手动下载最新安装包</div>
                </div>

                <div v-else class="center-state checking-state">
                    <div class="checking-hint">
                        <span class="spinner"></span>
                        <span>正在连接更新服务器，获取最新版本信息…</span>
                    </div>
                    <div class="skeleton-list" aria-hidden="true">
                        <div class="skeleton-tag"></div>
                        <div class="skeleton-line w-85"></div>
                        <div class="skeleton-line w-95"></div>
                        <div class="skeleton-line w-70"></div>
                    </div>
                </div>
            </div>
        </div>

        <!-- 底部状态与操作底座 -->
        <div class="footer-dock">
            <!-- 下载进度 -->
            <div v-if="phase === 'downloading'" class="status-block">
                <div class="progress-meta">
                    <div class="progress-left">
                        <span class="progress-size">{{ progressSizeText }}</span>
                        <span v-if="speedText" class="speed-pill">{{ speedText }}</span>
                    </div>
                    <span class="percent">{{ hasTotal ? `${percent}%` : '连接中' }}</span>
                </div>
                <div class="progress-bar-bg">
                    <div
                        class="progress-bar-fill"
                        :class="{ indeterminate: !hasTotal }"
                        :style="hasTotal ? { width: percent + '%' } : undefined"
                    ></div>
                </div>
            </div>

            <!-- 检查中 / 安装中 -->
            <div v-else-if="phase === 'checking' || phase === 'installing'" class="status-pill-bar info">
                <span class="spinner"></span>
                <span>{{ phase === 'checking' ? '正在核验版本信息与更新包…' : '即将退出并静默安装，完成后会自动重新打开' }}</span>
            </div>

            <!-- 下载完成（可选更新） -->
            <div v-else-if="phase === 'downloaded'" class="status-pill-bar success">
                <CheckCircle class="status-icon" />
                <span>下载完成，立即重启应用即可完成安装</span>
            </div>

            <!-- 已有目标版本后的失败（如下载失败 / 自动安装多次失败） -->
            <div v-else-if="isErrorPhase && state?.targetVersion" class="status-pill-bar error">
                <AlertCircle class="status-icon" />
                <span class="error-inline scroll-bar-thin">{{ state?.error }}</span>
            </div>

            <!-- 操作按钮 -->
            <div v-if="actions.length" class="actions" :class="{ stacked: actions.length >= 3 }">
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

            <!-- 强制更新进行中无操作按钮时的安抚提示 -->
            <div v-else-if="isForced" class="forced-footnote">
                更新完成后将自动安装并重启，期间请勿关闭窗口
            </div>
        </div>
    </div>
</template>

<script setup lang="ts">
/**
 * 更新窗口：展示下载进度，承接失败后的兜底操作。
 * 检查、下载、安装全在主进程 updateManager，这里只展示状态、转发用户操作。
 */
import { computed, onMounted, onUnmounted, ref, type Component } from 'vue'
import {
    AlertCircle,
    ArrowRight,
    Check,
    CheckCircle,
    Download,
    FolderOpen,
    Globe,
    Logout,
    Refresh,
    Rocket,
    ShieldAlert,
    Sparkles,
} from 'reicon-vue'
import { updateService } from '@/src/services'
import { signalWindowReady } from '@/src/utils/window'
import { publicUrl } from '@/src/utils/resourceUrl'
import { formatFileSize } from '@/src/utils/fileFormat'
import { APP_CONSTANTS, APP_ICON } from '@shared/config/constants'
import type { UpdatePhase, UpdateState } from '@shared/types'

interface Action {
    label: string
    primary?: boolean
    icon?: Component
    run: () => void
}

type StepStatus = 'pending' | 'active' | 'done' | 'error'

const icon = publicUrl(APP_ICON.normal)
const state = ref<UpdateState | null>(null)

// 状态还没拉到时按「检查中」展示
const phase = computed<UpdatePhase>(() => state.value?.phase ?? 'checking')
const isForced = computed(() => state.value?.mode === 'forced')
const isErrorPhase = computed(() => phase.value === 'error' || phase.value === 'install-failed')
const isCheckingOrInstalling = computed(() => phase.value === 'checking' || phase.value === 'installing')

const headline = computed(() => {
    switch (phase.value) {
        case 'checking':
            return isForced.value ? '需要更新版本' : '正在检查更新'
        case 'downloading':
            return isForced.value ? '正在下载必需更新' : '正在下载新版本'
        case 'downloaded':
            return '新版本已就绪'
        case 'installing':
            return '即将完成更新'
        case 'error':
            return '更新未完成'
        case 'install-failed':
            return '需要手动安装'
    }
})

const glowClass = computed(() => {
    if (isErrorPhase.value) return 'is-error'
    if (phase.value === 'downloaded' || phase.value === 'installing') return 'is-ready'
    if (isForced.value) return 'is-forced'
    return 'is-default'
})

const phaseIcon = computed<Component>(() => {
    if (isErrorPhase.value) return AlertCircle
    switch (phase.value) {
        case 'downloading':
            return Download
        case 'downloaded':
            return CheckCircle
        case 'installing':
            return Rocket
        default:
            return Refresh
    }
})

const badgeClass = computed(() => {
    if (isErrorPhase.value) return 'error'
    if (phase.value === 'downloaded') return 'success'
    if (isForced.value && phase.value === 'checking') return 'warning'
    return 'primary'
})

const steps = computed(() => {
    const p = phase.value
    const hasTarget = !!state.value?.targetVersion
    let s1: StepStatus = 'active'
    let s2: StepStatus = 'pending'
    let s3: StepStatus = 'pending'

    if (p === 'downloading') {
        s1 = 'done'
        s2 = 'active'
    } else if (p === 'downloaded' || p === 'installing') {
        s1 = 'done'
        s2 = 'done'
        s3 = 'active'
    } else if (p === 'install-failed') {
        s1 = 'done'
        s2 = 'done'
        s3 = 'error'
    } else if (p === 'error') {
        if (hasTarget) {
            s1 = 'done'
            s2 = 'error'
        } else {
            s1 = 'error'
        }
    }

    return [
        { label: '检查版本', status: s1, connectorDone: false },
        { label: '下载更新', status: s2, connectorDone: s1 === 'done' },
        { label: '安装重启', status: s3, connectorDone: s2 === 'done' },
    ]
})

const hasTotal = computed(() => (state.value?.progress?.total ?? 0) > 0)
const percent = computed(() => Math.min(100, Math.max(0, Math.floor(state.value?.progress?.percent ?? 0))))

const progressSizeText = computed(() => {
    const p = state.value?.progress
    if (!p || !p.total) return '正在连接更新服务器…'
    return `${formatFileSize(p.transferred)} / ${formatFileSize(p.total)}`
})

const speedText = computed(() => {
    const speed = state.value?.progress?.bytesPerSecond ?? 0
    if (!hasTotal.value || speed <= 0) return ''
    return `${formatFileSize(speed)}/s`
})

const openDownloadPage = () => updateService.openDownloadPage()
const close = () => updateService.close()

/**
 * 各阶段可用的操作，主操作排第一。
 * 强制更新下「退出应用」即退出应用，可选更新下「关闭」只关本窗口。
 */
const actions = computed<Action[]>(() => {
    const s = state.value
    if (!s) return []
    const exitAction: Action = { label: isForced.value ? '退出应用' : '关闭', icon: isForced.value ? Logout : undefined, run: close }
    const downloadPage: Action[] = s.hasDownloadPage ? [{ label: '前往官网下载', icon: Globe, run: openDownloadPage }] : []

    switch (s.phase) {
        case 'checking':
        case 'downloading':
            // 强制更新没有「取消」：取消等于退出，标题栏关闭即可
            return isForced.value ? [] : [{ label: '取消下载', run: close }]
        case 'downloaded':
            return [
                { label: '立即重启安装', primary: true, icon: Rocket, run: () => updateService.install() },
                // 关窗后由 autoInstallOnAppQuit 在下次退出应用时静默安装
                { label: '稍后安装', run: close },
            ]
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
    background: var(--surface-default, #ffffff);
    color: $color-text-primary;
    user-select: none;
}

.ambient-glow {
    position: absolute;
    top: 0;
    left: 0;
    right: 0;
    z-index: 0;
    height: 190px;
    pointer-events: none;
    transition: background 0.4s ease;

    &.is-default {
        background: radial-gradient(120% 90% at 15% 0%, rgba(24, 144, 255, 0.14) 0%, rgba(24, 144, 255, 0.03) 55%, transparent 100%);
    }

    &.is-forced {
        background:
            radial-gradient(90% 80% at 12% 0%, rgba(24, 144, 255, 0.14) 0%, transparent 70%),
            radial-gradient(80% 80% at 88% 0%, rgba(250, 173, 20, 0.14) 0%, transparent 72%);
    }

    &.is-ready {
        background: radial-gradient(120% 90% at 20% 0%, rgba(82, 196, 26, 0.14) 0%, transparent 100%);
    }

    &.is-error {
        background: radial-gradient(120% 90% at 20% 0%, rgba(255, 77, 79, 0.13) 0%, transparent 100%);
    }

    [data-theme='dark'] & {
        opacity: 0.72;
    }
}

.main-content {
    position: relative;
    z-index: 1;
    flex: 1;
    min-height: 0;
    display: flex;
    flex-direction: column;
    gap: 12px;
    padding: 8px 24px 14px;
    -webkit-app-region: no-drag;
}

.hero {
    display: flex;
    align-items: center;
    gap: 14px;

    .icon-badge-wrap {
        position: relative;
        width: 54px;
        height: 54px;
        flex-shrink: 0;
        border-radius: 14px;
        background: var(--bg-card, #ffffff);
        border: 1px solid var(--border-color, #e2e8f0);
        box-shadow: 0 6px 16px rgba(15, 23, 42, 0.08);
        display: flex;
        align-items: center;
        justify-content: center;

        [data-theme='dark'] & {
            box-shadow: 0 6px 16px rgba(0, 0, 0, 0.32);
        }

        .brand-icon {
            width: 36px;
            height: 36px;
            border-radius: 8px;
        }

        .phase-badge {
            position: absolute;
            right: -5px;
            bottom: -5px;
            width: 21px;
            height: 21px;
            border-radius: 50%;
            display: flex;
            align-items: center;
            justify-content: center;
            color: #ffffff;
            border: 2px solid var(--surface-default, #ffffff);
            box-shadow: 0 2px 6px rgba(0, 0, 0, 0.16);

            &.primary {
                background: $color-primary;
            }
            &.warning {
                background: $color-warning;
            }
            &.success {
                background: $color-success;
            }
            &.error {
                background: $color-error;
            }

            .phase-badge-icon {
                width: 11px;
                height: 11px;
            }

            &.spinning .phase-badge-icon {
                animation: spin 1.3s linear infinite;
            }
        }
    }

    .hero-text {
        flex: 1;
        min-width: 0;
        display: flex;
        flex-direction: column;
        gap: 5px;
    }

    .headline-row {
        display: flex;
        align-items: center;
        gap: 8px;
        flex-wrap: wrap;

        .headline {
            margin: 0;
            font-size: 19px;
            font-weight: 700;
            line-height: 1.25;
            color: $color-text-title;
        }

        .forced-pill {
            display: inline-flex;
            align-items: center;
            gap: 4px;
            padding: 2px 8px;
            border-radius: 999px;
            font-size: 11px;
            font-weight: 600;
            color: #b45309;
            background: rgba(245, 158, 11, 0.14);
            border: 1px solid rgba(245, 158, 11, 0.3);

            [data-theme='dark'] & {
                color: #fbbf24;
                background: rgba(245, 158, 11, 0.16);
                border-color: rgba(245, 158, 11, 0.32);
            }

            .pill-icon {
                width: 12px;
                height: 12px;
            }
        }
    }

    .version-transition {
        display: flex;
        align-items: center;
        gap: 6px;
        flex-wrap: wrap;
        font-size: 12.5px;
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
            background: $color-primary-bg;
        }

        .app-sep,
        .app-name {
            color: $color-text-placeholder;
            font-size: 12px;
        }
    }

    .subline {
        margin: 0;
        font-size: 12.5px;
        font-variant-numeric: tabular-nums;
        color: $color-text-secondary;
    }
}

.stepper {
    display: flex;
    align-items: center;
    padding: 8px 12px;
    border-radius: var(--radius-md, 8px);
    background: var(--surface-subtle, #f8fafc);
    border: 1px solid var(--border-divider, #e5e7eb);

    .step-item {
        display: flex;
        align-items: center;
        gap: 6px;
        flex-shrink: 0;

        .step-dot {
            width: 18px;
            height: 18px;
            border-radius: 50%;
            display: flex;
            align-items: center;
            justify-content: center;
            font-size: 11px;
            font-weight: 600;
            font-variant-numeric: tabular-nums;
            transition: all 0.25s ease;
        }

        .step-icon {
            width: 11px;
            height: 11px;
        }

        .step-label {
            font-size: 12px;
            font-weight: 500;
            transition: color 0.25s ease;
        }

        &.pending {
            .step-dot {
                border: 1.5px solid var(--border-color, #cbd5e1);
                color: $color-text-placeholder;
                background: transparent;
            }
            .step-label {
                color: $color-text-placeholder;
            }
        }

        &.active {
            .step-dot {
                background: $color-primary;
                color: #ffffff;
                box-shadow: 0 0 0 3px rgba(24, 144, 255, 0.18);
            }
            .step-label {
                color: $color-text-title;
                font-weight: 600;
            }
        }

        &.done {
            .step-dot {
                background: rgba(82, 196, 26, 0.15);
                color: $color-success;
                border: 1px solid rgba(82, 196, 26, 0.35);
            }
            .step-label {
                color: $color-text-secondary;
            }
        }

        &.error {
            .step-dot {
                background: rgba(255, 77, 79, 0.14);
                color: $color-error;
                border: 1px solid rgba(255, 77, 79, 0.36);
            }
            .step-label {
                color: $color-error;
                font-weight: 600;
            }
        }
    }

    .step-connector {
        flex: 1;
        height: 1.5px;
        margin: 0 8px;
        background: var(--border-divider, #e5e7eb);
        border-radius: 1px;
        transition: background-color 0.25s ease;

        &.done {
            background: rgba(82, 196, 26, 0.45);
        }
    }
}

.forced-banner {
    display: flex;
    align-items: flex-start;
    gap: 8px;
    padding: 9px 12px;
    border-radius: var(--radius-md, 8px);
    border: 1px solid rgba(245, 158, 11, 0.28);
    background: rgba(250, 173, 20, 0.1);
    color: #92400e;
    font-size: 12.5px;
    line-height: 1.5;

    [data-theme='dark'] & {
        color: #fcd34d;
        background: rgba(245, 158, 11, 0.12);
        border-color: rgba(245, 158, 11, 0.28);
    }

    .banner-icon {
        width: 15px;
        height: 15px;
        flex-shrink: 0;
        margin-top: 2px;
        color: #d97706;

        [data-theme='dark'] & {
            color: #fbbf24;
        }
    }

    .banner-text {
        flex: 1;
        min-width: 0;
        word-break: break-word;
    }
}

.body-card {
    flex: 1;
    min-height: 0;
    display: flex;
    flex-direction: column;
    border-radius: var(--radius-lg, 12px);
    border: 1px solid var(--border-divider, #e5e7eb);
    background: var(--bg-body, #f4f6f8);
    overflow: hidden;

    .card-header {
        display: flex;
        align-items: center;
        justify-content: space-between;
        padding: 9px 14px;
        border-bottom: 1px solid var(--border-divider, #e5e7eb);
        background: var(--surface-subtle, #f8fafc);
        flex-shrink: 0;

        .card-title {
            display: inline-flex;
            align-items: center;
            gap: 6px;
            font-size: 12.5px;
            font-weight: 600;
            color: $color-text-title;

            .card-icon {
                width: 14px;
                height: 14px;
                color: $color-primary;
            }
        }

        .card-ver {
            font-size: 11.5px;
            font-weight: 600;
            font-variant-numeric: tabular-nums;
            color: $color-text-secondary;
        }
    }

    .release {
        flex: 1;
        min-height: 0;
    }
}

.center-state {
    flex: 1;
    display: flex;
    flex-direction: column;
    justify-content: center;
    padding: 18px 20px;
    gap: 12px;

    &.checking-state {
        .checking-hint {
            display: flex;
            align-items: center;
            gap: 8px;
            font-size: 13px;
            color: $color-text-secondary;
        }

        .skeleton-list {
            display: flex;
            flex-direction: column;
            gap: 9px;
            padding: 12px 14px;
            border-radius: var(--radius-md, 8px);
            background: var(--surface-default, #ffffff);
            border: 1px solid var(--border-divider, #e5e7eb);

            .skeleton-tag,
            .skeleton-line {
                border-radius: 6px;
                background: linear-gradient(
                    90deg,
                    var(--border-divider, #e5e7eb) 25%,
                    var(--bg-hover, #f1f5f9) 50%,
                    var(--border-divider, #e5e7eb) 75%
                );
                background-size: 200% 100%;
                animation: shimmer 1.6s infinite linear;
            }

            .skeleton-tag {
                width: 72px;
                height: 14px;
                margin-bottom: 2px;
            }

            .skeleton-line {
                height: 11px;

                &.w-85 { width: 85%; }
                &.w-95 { width: 95%; }
                &.w-70 { width: 68%; }
            }
        }
    }

    &.error-state {
        align-items: center;
        text-align: center;
        gap: 10px;

        .state-circle {
            width: 44px;
            height: 44px;
            border-radius: 50%;
            display: flex;
            align-items: center;
            justify-content: center;

            &.error {
                background: rgba(255, 77, 79, 0.12);
                color: $color-error;
            }

            .state-circle-icon {
                width: 22px;
                height: 22px;
            }
        }

        .state-title {
            font-size: 14.5px;
            font-weight: 600;
            color: $color-text-title;
        }

        .error-detail {
            max-width: 100%;
            max-height: 76px;
            overflow-y: auto;
            padding: 7px 12px;
            border-radius: var(--radius-md, 8px);
            background: rgba(255, 77, 79, 0.08);
            border: 1px solid rgba(255, 77, 79, 0.22);
            color: $color-error;
            font-size: 12px;
            line-height: 1.5;
            word-break: break-word;
            user-select: text;
            -webkit-app-region: no-drag;
        }

        .guide-text {
            font-size: 12px;
            color: $color-text-secondary;
            line-height: 1.5;
        }
    }
}

.footer-dock {
    position: relative;
    z-index: 1;
    padding: 12px 24px 20px;
    border-top: 1px solid var(--border-divider, #e5e7eb);
    background: var(--surface-subtle, #f8fafc);
    display: flex;
    flex-direction: column;
    gap: 12px;
    -webkit-app-region: no-drag;

    .status-block {
        display: flex;
        flex-direction: column;
        gap: 8px;

        .progress-meta {
            display: flex;
            align-items: center;
            justify-content: space-between;
            gap: 8px;
            font-size: 12.5px;
            font-variant-numeric: tabular-nums;

            .progress-left {
                display: flex;
                align-items: center;
                gap: 8px;
                min-width: 0;

                .progress-size {
                    color: $color-text-secondary;
                    white-space: nowrap;
                }

                .speed-pill {
                    padding: 1px 7px;
                    border-radius: 999px;
                    font-size: 11px;
                    font-weight: 500;
                    color: $color-primary;
                    background: $color-primary-bg;
                    white-space: nowrap;
                }
            }

            .percent {
                font-weight: 700;
                color: $color-primary;
                flex-shrink: 0;
            }
        }

        .progress-bar-bg {
            height: 8px;
            background-color: var(--border-divider, #e2e8f0);
            border-radius: 999px;
            overflow: hidden;

            [data-theme='dark'] & {
                background-color: rgba(255, 255, 255, 0.12);
            }

            .progress-bar-fill {
                position: relative;
                height: 100%;
                background: linear-gradient(90deg, var(--color-primary, #1890ff), var(--color-primary-light, #60a5fa));
                border-radius: 999px;
                transition: width 0.25s ease-out;
                overflow: hidden;

                &::after {
                    content: '';
                    position: absolute;
                    inset: 0;
                    background: linear-gradient(90deg, transparent, rgba(255, 255, 255, 0.32), transparent);
                    transform: translateX(-100%);
                    animation: progress-shine 1.8s infinite ease-in-out;
                }

                &.indeterminate {
                    width: 42%;
                    animation: indeterminate-slide 1.4s infinite ease-in-out;
                }
            }
        }
    }

    .status-pill-bar {
        display: flex;
        align-items: center;
        gap: 8px;
        padding: 8px 12px;
        border-radius: var(--radius-md, 8px);
        font-size: 12.5px;
        line-height: 1.45;

        &.info {
            background: var(--color-primary-bg, #f0f7ff);
            color: $color-text-primary;
            border: 1px solid rgba(24, 144, 255, 0.18);
        }

        &.success {
            background: rgba(82, 196, 26, 0.1);
            color: $color-success;
            border: 1px solid rgba(82, 196, 26, 0.24);
        }

        &.error {
            align-items: flex-start;
            background: rgba(255, 77, 79, 0.09);
            color: $color-error;
            border: 1px solid rgba(255, 77, 79, 0.24);

            .status-icon {
                margin-top: 2px;
            }
        }

        .status-icon {
            width: 15px;
            height: 15px;
            flex-shrink: 0;
        }

        .error-inline {
            flex: 1;
            min-width: 0;
            max-height: 54px;
            overflow-y: auto;
            word-break: break-word;
            user-select: text;
            -webkit-app-region: no-drag;
        }
    }

    .actions {
        display: flex;
        flex-direction: row-reverse;
        gap: 10px;

        .action {
            flex: 1 1 0;
            width: auto;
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

    .forced-footnote {
        text-align: center;
        font-size: 11.5px;
        color: $color-text-placeholder;
        line-height: 1.4;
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

@keyframes shimmer {
    0% {
        background-position: 200% 0;
    }
    100% {
        background-position: -200% 0;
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
    .phase-badge.spinning .phase-badge-icon,
    .spinner,
    .skeleton-tag,
    .skeleton-line,
    .progress-bar-fill::after,
    .progress-bar-fill.indeterminate {
        animation: none !important;
    }
}
</style>
