<template>
    <ModalBackground :visible="visible" :z-index="10000" :close-on-backdrop="false">
        <div
            class="update-prompt-card"
            role="dialog"
            aria-modal="true"
            :aria-label="headline"
        >
            <div class="ambient-glow" :class="mode === 'whats-new' ? 'is-whats-new' : 'is-prompt'"></div>

            <button
                type="button"
                class="window-close-btn"
                aria-label="关闭"
                @click="handleDismiss"
            >
                <X class="app-icon app-icon--xs" />
            </button>

            <div class="prompt-hero">
                <div class="icon-badge-wrap">
                    <img :src="appIcon" class="brand-icon" alt="" />
                    <span class="phase-badge" :class="mode === 'whats-new' ? 'success' : 'primary'">
                        <Check v-if="mode === 'whats-new'" class="phase-badge-icon" />
                        <Rocket v-else class="phase-badge-icon" />
                    </span>
                </div>

                <div class="hero-text">
                    <h3 class="headline">{{ headline }}</h3>
                    <div class="version-transition">
                        <template v-if="fromVersion">
                            <span class="ver-old">v{{ fromVersion }}</span>
                            <ArrowRight class="ver-arrow" />
                        </template>
                        <span class="ver-new" :class="{ success: mode === 'whats-new' }">v{{ version }}</span>
                        <span class="app-sep">·</span>
                        <span class="app-name">{{ APP_CONSTANTS.ApplicationName }}</span>
                    </div>
                </div>
            </div>

            <div class="prompt-body">
                <div class="notes-card">
                    <div class="card-header">
                        <span class="card-title">
                            <Sparkles class="card-icon" :class="{ success: mode === 'whats-new' }" />
                            <span>{{ mode === 'prompt' ? '更新内容' : '本次更新内容' }}</span>
                        </span>
                        <span class="card-ver">v{{ version }}</span>
                    </div>
                    <ReleaseNotes
                        class="release"
                        :version="version"
                        :notes="releaseNotes"
                        :hide-version-header="true"
                        :embedded="true"
                        :max-height="mode === 'whats-new' ? '260px' : '220px'"
                    />
                </div>
            </div>

            <div class="prompt-footer">
                <template v-if="mode === 'prompt'">
                    <button type="button" class="skip-btn" @click="handleSkip">
                        跳过此版本
                    </button>
                    <div class="footer-actions">
                        <button type="button" class="action-btn secondary" @click="handleDismiss">
                            稍后
                        </button>
                        <button type="button" class="action-btn primary" @click="handleUpdate">
                            <Download class="btn-icon" />
                            <span>立即更新</span>
                        </button>
                    </div>
                </template>
                <template v-else>
                    <span class="footer-hint">已升级至最新版本</span>
                    <div class="footer-actions">
                        <button type="button" class="action-btn primary" @click="handleDismiss">
                            <Check class="btn-icon" />
                            <span>我知道了</span>
                        </button>
                    </div>
                </template>
            </div>
        </div>
    </ModalBackground>
</template>

<script setup lang="ts">
import { computed, onBeforeUnmount, ref } from 'vue'
import { ArrowRight, Check, Download, Rocket, Sparkles, X } from 'reicon-vue'
import ModalBackground from '@/src/components/ModalBackground/ModalBackground.vue'
import ReleaseNotes from '@/src/components/ReleaseNotes.vue'
import { APP_CONSTANTS, APP_ICON } from '@shared/config/constants'
import { publicUrl } from '@/src/utils/resourceUrl'
import type { UpdatePromptDialogResult, UpdatePromptMode } from './types'

const props = withDefaults(defineProps<{
    mode: UpdatePromptMode
    version: string
    currentVersion?: string
    previousVersion?: string
    releaseNotes?: string
}>(), {
    currentVersion: '',
    previousVersion: '',
    releaseNotes: '',
})

const appIcon = publicUrl(APP_ICON.normal)
const visible = ref(false)
let settled = true
let resolvePromise: ((value: UpdatePromptDialogResult) => void) | null = null

const headline = computed(() => (props.mode === 'whats-new' ? '更新完成' : '发现新版本'))
const fromVersion = computed(() => (props.mode === 'whats-new' ? props.previousVersion : props.currentVersion))

const onKeyDown = (e: KeyboardEvent) => {
    if (e.key === 'Escape' && visible.value) {
        e.preventDefault()
        handleDismiss()
    }
}

const cleanupListener = () => {
    window.removeEventListener('keydown', onKeyDown)
}

const settle = (result: UpdatePromptDialogResult) => {
    if (settled) return
    settled = true
    visible.value = false
    cleanupListener()
    const resolve = resolvePromise
    resolvePromise = null
    resolve?.(result)
}

const open = (): Promise<UpdatePromptDialogResult> => {
    settled = false
    visible.value = true
    window.addEventListener('keydown', onKeyDown)
    return new Promise<UpdatePromptDialogResult>((resolve) => {
        resolvePromise = resolve
    })
}

const handleUpdate = () => settle('update')
const handleSkip = () => settle('skip')
const handleDismiss = () => settle('later')

onBeforeUnmount(() => {
    settle('later')
})

defineExpose({ open })
</script>

<style lang="scss" scoped>
.update-prompt-card {
    position: relative;
    width: 448px;
    max-width: calc(100vw - 32px);
    max-height: min(560px, 84vh);
    border-radius: 14px;
    overflow: hidden;
    display: flex;
    flex-direction: column;
    box-sizing: border-box;
    user-select: none;
    background: var(--surface-default, #ffffff);
    border: 1px solid var(--border-color, #e2e8f0);
    box-shadow: 0 16px 40px rgba(15, 23, 42, 0.14), 0 4px 12px rgba(15, 23, 42, 0.06);

    [data-color-scheme='dark'] & {
        background: var(--bg-card, #1e293b);
        border-color: var(--border-color, #334155);
        box-shadow: 0 20px 48px rgba(0, 0, 0, 0.48);
    }
}

.ambient-glow {
    position: absolute;
    top: 0;
    left: 0;
    right: 0;
    height: 148px;
    pointer-events: none;
    z-index: 0;

    &.is-prompt {
        background: radial-gradient(120% 90% at 15% 0%, rgba(var(--color-primary-rgb), 0.15) 0%, rgba(var(--color-primary-rgb), 0.03) 55%, transparent 100%);
    }

    &.is-whats-new {
        background: radial-gradient(120% 90% at 15% 0%, rgba(82, 196, 26, 0.15) 0%, rgba(82, 196, 26, 0.03) 55%, transparent 100%);
    }

    [data-color-scheme='dark'] & {
        opacity: 0.72;
    }
}

.window-close-btn {
    @include window-close-button(38px, 36px, 3);
}

.prompt-hero {
    position: relative;
    z-index: 1;
    padding: 22px 46px 14px 22px;
    display: flex;
    align-items: center;
    gap: 14px;

    .icon-badge-wrap {
        position: relative;
        width: 52px;
        height: 52px;
        flex-shrink: 0;
        border-radius: 14px;
        background: var(--bg-card, #ffffff);
        border: 1px solid var(--border-color, #e2e8f0);
        box-shadow: 0 6px 16px rgba(15, 23, 42, 0.08);
        display: flex;
        align-items: center;
        justify-content: center;

        [data-color-scheme='dark'] & {
            box-shadow: 0 6px 16px rgba(0, 0, 0, 0.32);
        }

        .brand-icon {
            width: 34px;
            height: 34px;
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

            [data-color-scheme='dark'] & {
                border-color: var(--bg-card, #1e293b);
            }

            &.primary {
                background: $color-primary;
            }

            &.success {
                background: $color-success;
            }

            .phase-badge-icon {
                width: 11px;
                height: 11px;
            }
        }
    }

    .hero-text {
        flex: 1;
        min-width: 0;
        display: flex;
        flex-direction: column;
        gap: 5px;

        .headline {
            margin: 0;
            font-size: 18px;
            font-weight: 700;
            line-height: 1.25;
            color: $color-text-title;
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

                &.success {
                    color: $color-success;
                    background: rgba(82, 196, 26, 0.14);
                }
            }

            .app-sep,
            .app-name {
                color: $color-text-placeholder;
                font-size: 12px;
            }
        }
    }
}

.prompt-body {
    position: relative;
    z-index: 1;
    padding: 0 22px 18px;
    flex: 1;
    min-height: 0;
    display: flex;
    flex-direction: column;

    .notes-card {
        flex: 1;
        min-height: 0;
        display: flex;
        flex-direction: column;
        border-radius: var(--radius-lg, 12px);
        border: 1px solid var(--border-divider, #e5e7eb);
        background: var(--bg-body, #f4f6f8);
        overflow: hidden;

        [data-color-scheme='dark'] & {
            border-color: var(--border-color, #334155);
        }

        .card-header {
            display: flex;
            align-items: center;
            justify-content: space-between;
            padding: 9px 14px;
            border-bottom: 1px solid var(--border-divider, #e5e7eb);
            background: var(--surface-subtle, #f8fafc);
            flex-shrink: 0;

            [data-color-scheme='dark'] & {
                border-bottom-color: var(--border-color, #334155);
            }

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

                    &.success {
                        color: $color-success;
                    }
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
}

.prompt-footer {
    position: relative;
    z-index: 1;
    padding: 12px 22px 16px;
    border-top: 1px solid var(--border-divider, #e5e7eb);
    background: var(--surface-subtle, #f8fafc);
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 12px;
    flex-shrink: 0;

    [data-color-scheme='dark'] & {
        border-top-color: var(--border-color, #334155);
    }

    .skip-btn {
        padding: 4px 8px;
        margin-left: -8px;
        border: none;
        border-radius: 6px;
        background: transparent;
        font-size: 13px;
        font-weight: 400;
        color: $color-text-secondary;
        cursor: pointer;
        transition: background-color 0.2s ease, color 0.2s ease;

        &:hover {
            background: var(--bg-hover, #f1f5f9);
            color: $color-text-title;
        }
    }

    .footer-hint {
        font-size: 12px;
        color: $color-text-placeholder;
    }

    .footer-actions {
        display: flex;
        align-items: center;
        gap: 10px;
    }

    .action-btn {
        height: 34px;
        padding: 0 16px;
        border-radius: 8px;
        font-size: 13px;
        font-weight: 500;
        cursor: pointer;
        display: inline-flex;
        align-items: center;
        justify-content: center;
        gap: 6px;
        outline: none;
        transition: all 0.2s ease;

        .btn-icon {
            width: 14px;
            height: 14px;
            flex-shrink: 0;
        }

        &.secondary {
            background: var(--surface-default, #ffffff);
            color: $color-text-primary;
            border: 1px solid var(--border-color, #e2e8f0);

            &:hover {
                background: var(--bg-hover, #f1f5f9);
                color: $color-text-title;
            }
        }

        &.primary {
            @include primary-button;
            height: 34px;
            padding: 0 16px;
            border-radius: 8px;
            font-size: 13px;
            gap: 6px;
        }
    }
}
</style>
