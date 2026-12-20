<template>
    <ModalBackground :visible="visible" :z-index="10000" :close-on-backdrop="false" @closed="emit('closed')">
        <div class="dialog-card" role="dialog" :aria-label="title" aria-modal="true" tabindex="-1"
            ref="card" @keydown.esc.stop="onEscape">
            <button v-if="showClose" type="button" class="close" aria-label="关闭" @click="finish(DialogResult.Close)">
                <X class="app-icon app-icon--sm" />
            </button>
            <div class="dialog-main">
                <span v-if="status" class="status" :class="status" aria-hidden="true">
                    <component :is="deleteIcon ? Trash : icons[status]" class="app-icon app-icon--md" />
                </span>
                <div class="copy">
                    <h3>{{ title }}</h3>
                    <slot />
                </div>
            </div>
            <div class="actions">
                <button v-if="extraText" type="button" class="extra" :class="{ danger: extraDanger }"
                    @click="finish(DialogResult.Extra)">{{ extraText }}</button>
                <div class="buttons">
                    <button v-if="showCancel" type="button" class="cancel"
                        @click="finish(DialogResult.Cancel)">{{ cancelText }}</button>
                    <button type="button" class="primary" :class="status" @click="confirm">{{ confirmText }}</button>
                </div>
            </div>
        </div>
    </ModalBackground>
</template>

<script setup lang="ts">
import { ref, nextTick } from 'vue';
import { AlertCircle, AlertTriangle, Check, InfoCircle, Trash, X } from 'reicon-vue';
import ModalBackground from '../ModalBackground/ModalBackground.vue';
import { DialogResult, type DialogOptions } from './types';

const props = withDefaults(defineProps<Omit<DialogOptions, 'content'> & {
    beforeConfirm?: () => boolean;
}>(), {
    title: '提示',
    showCancel: true,
    showClose: true,
    confirmText: '确定',
    cancelText: '取消',
});
const emit = defineEmits<{ closed: [] }>();
const icons = { info: InfoCircle, accent: InfoCircle, success: Check, warning: AlertCircle, danger: AlertTriangle };
const visible = ref(false);
const card = ref<HTMLDivElement>();
let resolvePromise: (value: DialogResult) => void;
let previousFocus: HTMLElement | null;

function open() {
    previousFocus = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    visible.value = true;
    nextTick(() => card.value?.focus());
    return new Promise<DialogResult>(resolve => {
        resolvePromise = resolve;
    });
}

function finish(result: DialogResult) {
    if (!visible.value) return;
    visible.value = false;
    previousFocus?.focus({ preventScroll: true });
    resolvePromise(result);
}

function confirm() {
    if (visible.value && props.beforeConfirm?.() !== false) finish(DialogResult.Confirm);
}

function onEscape() {
    if (props.showClose) finish(DialogResult.Close);
    else if (props.showCancel) finish(DialogResult.Cancel);
}

defineExpose({ open, confirm });
</script>

<style lang="scss" scoped>
.dialog-card {
    position: relative;
    box-sizing: border-box;
    width: min(var(--dialog-width), 92vw);
    max-height: 92vh;
    overflow: auto;
    padding: min($spacing-lg, 5vw);
    border: 1px solid $color-border;
    border-radius: var(--radius-md);
    background: var(--surface-default);
    box-shadow: var(--shadow-card);
    outline: none;
    user-select: none;
}

.dialog-main {
    display: flex;
    gap: $spacing-md;
}

.status {
    display: grid;
    place-items: center;
    flex: none;
    width: var(--dialog-status-size);
    height: var(--dialog-status-size);
    border-radius: var(--radius-full);
    color: $color-primary;
    background: color-mix(in srgb, currentColor var(--dialog-status-tint), transparent);

    &.success { color: $color-success; }
    &.warning { color: $color-warning; }
    &.danger { color: var(--button-danger-text); }
}

.copy {
    flex: 1;
    min-width: 0;
    font-size: $font-size-base;
    line-height: var(--dialog-line-height);
    color: $color-text-secondary;
    overflow-wrap: anywhere;

    h3 {
        margin: 0 var(--dialog-close-size) $spacing-sm 0;
        font-size: var(--dialog-title-size);
        font-weight: $font-weight-semibold;
        line-height: $line-height-normal;
        color: $color-text-title;
    }

    :slotted(.content) {
        margin: 0;
        white-space: pre-wrap;
    }
}

.actions, .buttons {
    display: flex;
    flex-wrap: wrap;
    justify-content: flex-end;
    align-items: center;
    gap: var(--dialog-button-gap);
}

.actions { margin-top: $spacing-lg; }

button {
    height: var(--dialog-button-height);
    padding: 0 min($spacing-md, 3.5vw);
    border: 1px solid $color-border;
    border-radius: var(--radius-md);
    background: transparent;
    color: $color-text-title;
    font: inherit;
    font-size: $font-size-base;
    font-weight: $font-weight-medium;
    white-space: nowrap;
    cursor: pointer;
    transition: background-color var(--dialog-transition), filter var(--dialog-transition);

    &:focus-visible { outline: 2px solid $color-primary; outline-offset: 2px; }
}

.close {
    position: absolute;
    top: $spacing-sm;
    right: $spacing-sm;
    display: grid;
    place-items: center;
    width: var(--dialog-close-size);
    height: var(--dialog-close-size);
    padding: 0;
    border: none;
    color: $color-text-secondary;
}

.close, .cancel {
    &:hover { background: $bg-hover; }
    &:active { background: $bg-active; }
}

.extra {
    margin-right: auto;
    padding: 0 $spacing-xs;
    border: none;
    color: $color-text-secondary;

    &.danger { color: var(--button-danger-text); }
    &:hover { text-decoration: underline; }
}

.primary {
    border-color: transparent;
    background: var(--button-primary-bg);
    color: var(--button-solid-text);

    &.danger { background: var(--button-danger-bg); }
    &:hover { filter: var(--button-hover-filter); }
    &:active { filter: var(--button-active-filter); }
}
</style>
