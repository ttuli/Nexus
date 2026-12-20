<template>
    <Teleport to="body">
        <ModalBackground :visible="visible" :z-index="zIndex" :close-on-backdrop="closeOnBackdrop"
            @close="handleClose" @closed="emit('closed')">
            <div class="cus-modal-card" role="dialog" aria-modal="true" :aria-label="title" :style="{ width: width }">
                <button
                    v-if="showClose && closeVariant === 'window'"
                    type="button"
                    class="window-close-btn"
                    aria-label="关闭"
                    @click="handleClose"
                >
                    <X class="app-icon app-icon--sm" />
                </button>
                <div class="modal-header" :class="{ 'has-window-close': showClose && closeVariant === 'window' }">
                    <slot name="header">
                        <h3>{{ title }}</h3>
                    </slot>
                    <CusTooltip v-if="showClose && closeVariant !== 'window'" content="关闭" placement="bottom">
                        <button type="button" class="close-btn" aria-label="关闭" @click="handleClose">
                            <X class="app-icon app-icon--sm" />
                        </button>
                    </CusTooltip>
                </div>
                <div class="modal-body scroll-bar-thin">
                    <slot></slot>
                </div>
                <div v-if="$slots.footer" class="modal-footer">
                    <slot name="footer"></slot>
                </div>
            </div>
        </ModalBackground>
    </Teleport>
</template>

<script setup lang="ts">
import { X } from 'reicon-vue';

interface Props {
    visible: boolean;
    title?: string;
    width?: string;
    zIndex?: number;
    showClose?: boolean;
    /** default 在标题栏内显示提示，window 固定在卡片右上角 */
    closeVariant?: 'default' | 'window';
    /** 是否允许点击遮罩空白处关闭（复用场景保持默认 true，防误触弹窗传 false） */
    closeOnBackdrop?: boolean;
}

withDefaults(defineProps<Props>(), {
    title: '',
    width: 'var(--dialog-width)',
    zIndex: 1000,
    showClose: true,
    closeVariant: 'window',
    closeOnBackdrop: true
});

const emit = defineEmits<{
    (e: 'close'): void;
    (e: 'closed'): void;
}>();

const handleClose = () => {
    emit('close');
};
</script>

<style lang="scss" scoped>
.cus-modal-card {
    position: relative;
    background: var(--surface-default);
    border: 1px solid $color-border;
    border-radius: var(--radius-md);
    overflow: hidden;
    box-shadow: var(--shadow-card);
    display: flex;
    flex-direction: column;
    max-width: calc(100vw - $spacing-xl);
    max-height: var(--modal-max-height);
    box-sizing: border-box;
    transition: width var(--dialog-transition), height var(--dialog-transition);
}

.window-close-btn, .close-btn {
    display: grid;
    place-items: center;
    flex: none;
    width: var(--dialog-close-size);
    height: var(--dialog-close-size);
    border: none;
    background: transparent;
    color: $color-text-secondary;
    cursor: pointer;
    padding: 0;
    border-radius: var(--radius-md);
    transition: background-color var(--dialog-transition), color var(--dialog-transition);

    &:hover {
        background: $bg-hover;
        color: $color-text-title;
    }
    &:active { background: $bg-active; }
}

.window-close-btn {
    position: absolute;
    top: $spacing-sm;
    right: $spacing-sm;
}

.modal-header, .modal-footer {
    display: flex;
    align-items: center;
    justify-content: space-between;
    padding: $spacing-base $spacing-roomy;
    gap: var(--dialog-button-gap);
    box-sizing: border-box;
}

.modal-header {
    border-bottom: 1px solid $color-border-divider;
    &.has-window-close { padding-right: calc(var(--dialog-close-size) + $spacing-md); }

    h3 {
        margin: 0;
        font-size: var(--dialog-title-size);
        font-weight: $font-weight-semibold;
        line-height: $line-height-normal;
        color: $color-text-title;
        @include ellipsis;
    }
}

.modal-body {
    padding: $spacing-md $spacing-roomy;
    min-height: 0;
    overflow-y: auto;
    display: flex;
    flex-direction: column;
    box-sizing: border-box;
}

.modal-footer {
    border-top: 1px solid $color-border-divider;
    justify-content: flex-end;
    flex-wrap: wrap;

    // 只覆盖弹窗底栏中的 CusButton，保留登录、注册页的渐变按钮。
    :deep(button.custom-button) {
        width: auto;
        min-width: var(--modal-action-min-width);
        height: var(--dialog-button-height);
        padding: 0 $spacing-base;
        border-radius: var(--radius-md);
        font-size: $font-size-base;
        font-weight: $font-weight-medium;
        transition: background-color var(--dialog-transition), filter var(--dialog-transition);

        &:focus-visible { outline: 2px solid $color-primary; outline-offset: 2px; }
        &:hover:not(:disabled) { opacity: 1; }
        &:active:not(:disabled) { transform: none; }

        &.primary {
            background: var(--button-primary-bg);
            color: var(--button-solid-text);
            box-shadow: none;
            &:hover:not(:disabled) { filter: var(--button-hover-filter); box-shadow: none; }
            &:active:not(:disabled) { filter: var(--button-active-filter); }
            &:disabled:not(.loading) { background: $bg-disabled; color: $color-text-secondary; }
        }

        &.normal {
            background: transparent;
            border-color: $color-border;
            color: $color-text-title;
            &:hover:not(:disabled) {
                background: $bg-hover;
                border-color: $color-border;
                color: $color-text-title;
            }
        }
    }
}
</style>
