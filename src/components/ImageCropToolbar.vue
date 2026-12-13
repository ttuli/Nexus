<template>
    <div class="crop-toolbar">
        <CusTooltip content="向左旋转 90°" placement="top" :disabled="disabled">
            <button
                type="button"
                class="crop-tool-btn"
                :disabled="disabled"
                aria-label="向左旋转 90°"
                @click="$emit('rotateLeft')"
            >
                <RotateLeft class="app-icon app-icon--sm" />
            </button>
        </CusTooltip>

        <CusTooltip content="向右旋转 90°" placement="top" :disabled="disabled">
            <button
                type="button"
                class="crop-tool-btn"
                :disabled="disabled"
                aria-label="向右旋转 90°"
                @click="$emit('rotateRight')"
            >
                <RotateRight class="app-icon app-icon--sm" />
            </button>
        </CusTooltip>

        <span class="crop-tool-divider" aria-hidden="true"></span>

        <CusTooltip content="重置位置、缩放与旋转" placement="top" :disabled="disabled || !canReset">
            <button
                type="button"
                class="crop-tool-btn crop-tool-btn--reset"
                :disabled="disabled || !canReset"
                aria-label="重置"
                @click="$emit('reset')"
            >
                <Refresh class="app-icon app-icon--sm" />
                <span>重置</span>
            </button>
        </CusTooltip>
    </div>
</template>

<script setup lang="ts">
import { Refresh, RotateLeft, RotateRight } from 'reicon-vue';

withDefaults(
    defineProps<{
        disabled?: boolean;
        canReset?: boolean;
    }>(),
    {
        disabled: false,
        canReset: false,
    },
);

defineEmits<{
    (e: 'rotateLeft'): void;
    (e: 'rotateRight'): void;
    (e: 'reset'): void;
}>();
</script>

<style scoped lang="scss">
.crop-toolbar {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    gap: 4px;
    padding: 3px 6px;
    border-radius: 8px;
    background: var(--bg-hover, #f1f5f9);
    border: 1px solid $color-border;
    margin: 0 auto;

    [data-color-scheme='dark'] & {
        background: rgba(255, 255, 255, 0.06);
    }
}

.crop-tool-divider {
    width: 1px;
    height: 16px;
    margin: 0 2px;
    background: var(--border-divider, rgba(128, 128, 128, 0.24));
}

.crop-tool-btn {
    -webkit-app-region: no-drag;
    display: inline-flex;
    align-items: center;
    justify-content: center;
    gap: 4px;
    height: 28px;
    min-width: 28px;
    padding: 0 7px;
    border: none;
    border-radius: 6px;
    background: transparent;
    color: $color-text-secondary;
    font-family: inherit;
    font-size: 12px;
    font-weight: $font-weight-medium;
    cursor: pointer;
    transition: background-color 0.16s ease, color 0.16s ease, transform 0.12s ease;

    &:hover:not(:disabled) {
        background: var(--surface-default, #ffffff);
        color: $color-primary;
        box-shadow: 0 1px 3px rgba(0, 0, 0, 0.08);

        [data-color-scheme='dark'] & {
            background: rgba(255, 255, 255, 0.1);
            box-shadow: none;
        }
    }

    &:active:not(:disabled) {
        transform: scale(0.95);
    }

    &:disabled {
        opacity: 0.42;
        cursor: not-allowed;
    }

    &--reset {
        padding: 0 9px;
    }
}
</style>
