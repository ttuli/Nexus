<template>
    <Teleport to="body">
        <ModalBackground :visible="visible" :z-index="zIndex" :close-on-backdrop="closeOnBackdrop" @close="handleClose">
            <div class="cus-modal-card" :style="{ width: width }">
                <button
                    v-if="showClose && closeVariant === 'window'"
                    type="button"
                    class="window-close-btn"
                    aria-label="关闭"
                    @click="handleClose"
                >
                    <X class="app-icon app-icon--xs" />
                </button>
                <div class="modal-header" :class="{ 'has-window-close': showClose && closeVariant === 'window' }">
                    <h3>{{ title }}</h3>
                    <CusTooltip v-if="showClose && closeVariant !== 'window'" content="关闭" placement="bottom">
                        <button class="close-btn" @click="handleClose">
                            <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor"
                                stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
                                <path d="M18 6 6 18" />
                                <path d="m6 6 12 12" />
                            </svg>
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
    /** 关闭按钮风格：default 为标题栏圆角图标；window 为贴右上角窗口同款关闭按钮 */
    closeVariant?: 'default' | 'window';
    /** 是否允许点击遮罩空白处关闭（复用场景保持默认 true，防误触弹窗传 false） */
    closeOnBackdrop?: boolean;
}

withDefaults(defineProps<Props>(), {
    title: '',
    width: '400px',
    zIndex: 1000,
    showClose: true,
    closeVariant: 'window',
    closeOnBackdrop: true
});

const emit = defineEmits<{
    (e: 'close'): void;
}>();

const handleClose = () => {
    emit('close');
};
</script>

<style lang="scss" scoped>
@use "@/src/style/_mixins.scss" as *;

.cus-modal-card {
    position: relative;
    background: var(--surface-default, #ffffff);
    border: 1px solid var(--border-color, #e5e7eb);
    border-radius: 14px;
    overflow: hidden;
    box-shadow: 0 12px 36px rgba(0, 0, 0, 0.14), 0 2px 8px rgba(0, 0, 0, 0.06);
    display: flex;
    flex-direction: column;
    max-width: calc(100vw - 32px);
    max-height: 84vh;
    box-sizing: border-box;
    transition: width 0.3s cubic-bezier(0.4, 0, 0.2, 1), height 0.3s cubic-bezier(0.4, 0, 0.2, 1);

    [data-theme='dark'] & {
        background: var(--bg-card, #1e293b);
        border-color: var(--border-color, #334155);
        box-shadow: 0 16px 44px rgba(0, 0, 0, 0.45);
    }
}

.window-close-btn {
    @include window-close-button;
}

.modal-header {
    padding: 16px 20px 14px;
    border-bottom: 1px solid var(--border-divider, rgba(128, 128, 128, 0.14));
    display: flex;
    justify-content: space-between;
    align-items: center;
    box-sizing: border-box;

    &.has-window-close {
        padding-right: 48px;
    }

    h3 {
        margin: 0;
        font-size: 15px;
        font-weight: 600;
        color: var(--text-title, #1d2129);
        letter-spacing: 0.01em;
    }

    .close-btn {
        width: 28px;
        height: 28px;
        background: transparent;
        border: none;
        color: var(--text-secondary, #64748b);
        cursor: pointer;
        padding: 0;
        display: flex;
        align-items: center;
        justify-content: center;
        border-radius: 8px;
        transition: background-color 0.18s ease, color 0.18s ease;

        &:hover {
            background-color: var(--bg-hover, rgba(128, 128, 128, 0.1));
            color: var(--text-primary, #1d2129);
        }

        &:active {
            background-color: var(--bg-active, rgba(128, 128, 128, 0.16));
        }
    }
}

.modal-body {
    padding: 18px 20px;
    flex: 1;
    min-height: 0;
    overflow-y: auto;
    display: flex;
    flex-direction: column;
    box-sizing: border-box;
}

.modal-footer {
    padding: 14px 20px 16px;
    border-top: 1px solid var(--border-divider, rgba(128, 128, 128, 0.14));
    display: flex;
    justify-content: flex-end;
    gap: 10px;
    box-sizing: border-box;
}
</style>
