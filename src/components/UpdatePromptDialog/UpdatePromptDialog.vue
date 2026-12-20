<template>
    <CusModal
        :visible="visible"
        :title="headline"
        width="var(--update-prompt-width)"
        :z-index="10000"
        :close-on-backdrop="false"
        @close="handleDismiss"
        @closed="emit('closed')"
    >
        <template #header>
            <div class="update-header">
                <img :src="appIcon" class="brand-icon" :alt="APP_CONSTANTS.ApplicationName" />
                <div class="version-info">
                    <h3>{{ headline }}</h3>
                    <div class="version-transition">
                        <template v-if="fromVersion">
                            <span>v{{ fromVersion }}</span>
                            <ArrowRight class="app-icon app-icon--xs" aria-hidden="true" />
                        </template>
                        <span class="version-tag" :class="{ success: mode === 'whats-new' }">
                            v{{ version }}
                        </span>
                    </div>
                </div>
            </div>
        </template>

        <div class="notes-heading">
            <Sparkles class="app-icon app-icon--xs" aria-hidden="true" />
            {{ mode === 'prompt' ? '更新内容' : '本次更新内容' }}
        </div>
        <ReleaseNotes
            :version="version"
            :notes="releaseNotes"
            hide-version-header
            embedded
            :max-height="mode === 'whats-new' ? 'var(--whats-new-notes-height)' : 'var(--update-notes-height)'"
        />

        <template #footer>
            <template v-if="mode === 'prompt'">
                <button type="button" class="skip-btn" @click="handleSkip">跳过此版本</button>
                <div class="footer-actions">
                    <CusButton type="normal" :show-icon="false" @click="handleDismiss">稍后</CusButton>
                    <CusButton type="primary" :show-icon="false" @click="handleUpdate">
                        <Download class="app-icon app-icon--xs" aria-hidden="true" />
                        立即更新
                    </CusButton>
                </div>
            </template>
            <template v-else>
                <span class="footer-hint">已升级至最新版本</span>
                <CusButton type="primary" :show-icon="false" @click="handleDismiss">
                    <Check class="app-icon app-icon--xs" aria-hidden="true" />
                    我知道了
                </CusButton>
            </template>
        </template>
    </CusModal>
</template>

<script setup lang="ts">
import { computed, onBeforeUnmount, ref } from 'vue'
import { ArrowRight, Check, Download, Sparkles } from 'reicon-vue'
import CusModal from '@/src/components/CusModal.vue'
import CusButton from '@/src/components/CusButton.vue'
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

const emit = defineEmits<{ closed: [] }>()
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
.update-header {
    display: flex;
    align-items: center;
    gap: $spacing-base;
    min-width: 0;
}

.brand-icon {
    width: var(--update-icon-size);
    height: var(--update-icon-size);
    border-radius: var(--radius-md);
    flex: none;
}

.version-info {
    min-width: 0;
    h3 {
        margin: 0 0 $spacing-xs;
        font-size: var(--dialog-title-size);
        font-weight: $font-weight-semibold;
        line-height: $line-height-normal;
        color: $color-text-title;
    }
}

.version-transition {
    display: flex;
    align-items: center;
    flex-wrap: wrap;
    gap: $spacing-tight;
    font-size: $font-size-compact;
    font-variant-numeric: tabular-nums;
    color: $color-text-secondary;
    overflow-wrap: anywhere;
}

.version-tag {
    padding: $spacing-xxs $spacing-sm;
    border-radius: var(--radius-full);
    font-weight: $font-weight-semibold;
    background: $color-primary-bg;
    color: var(--update-version-text);

    &.success {
        background: var(--modal-success-bg);
        color: var(--update-success-text);
    }
}

.notes-heading {
    display: flex;
    align-items: center;
    gap: $spacing-tight;
    margin-bottom: $spacing-sm;
    color: $color-text-title;
    font-size: $font-size-base;
    font-weight: $font-weight-semibold;
    .app-icon { color: $color-primary; }
}

.skip-btn, .footer-hint {
    margin-right: auto;
    color: $color-text-secondary;
    font-size: $font-size-compact;
}

.skip-btn {
    padding: $spacing-sm 0;
    background: transparent;
    border: none;
    cursor: pointer;
    &:hover { color: $color-text-title; text-decoration: underline; }
}

.footer-actions {
    display: flex;
    gap: var(--dialog-button-gap);
    flex-wrap: wrap;
    justify-content: flex-end;
}
</style>
