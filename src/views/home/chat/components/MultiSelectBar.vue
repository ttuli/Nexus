<template>
    <div class="multi-select-bar" @click.stop>
        <div class="selection-summary">
            <span class="count-text">已选择 {{ selectedCount }} 条消息</span>
            <span v-if="unforwardableCount > 0" class="hint-text">含 {{ unforwardableCount }} 条不可转发</span>
        </div>

        <div class="action-group">
            <button
                type="button"
                class="circle-action-btn"
                :disabled="forwardableCount === 0"
                @click="emit('forward')"
            >
                <span class="circle-icon-wrap">
                    <Forward class="app-icon app-icon--md" />
                </span>
                <span class="action-label">逐条转发</span>
            </button>

            <button
                type="button"
                class="circle-action-btn"
                :disabled="forwardableCount === 0"
                @click="emit('merge-forward')"
            >
                <span class="circle-icon-wrap">
                    <DocumentForward class="app-icon app-icon--md" />
                </span>
                <span class="action-label">合并转发</span>
            </button>

            <button
                type="button"
                class="circle-action-btn is-danger"
                :disabled="selectedCount === 0"
                @click="emit('delete')"
            >
                <span class="circle-icon-wrap">
                    <Trash class="app-icon app-icon--md" />
                </span>
                <span class="action-label">删除</span>
            </button>

            <button
                type="button"
                class="circle-action-btn is-cancel"
                title="退出多选 (Esc)"
                @click="emit('cancel')"
            >
                <span class="circle-icon-wrap">
                    <Xmark class="app-icon app-icon--md" />
                </span>
                <span class="action-label">取消</span>
            </button>
        </div>
    </div>
</template>

<script setup lang="ts">
import { DocumentForward, Forward, Trash, Xmark } from 'reicon-vue';

defineProps<{
    selectedCount: number;
    forwardableCount: number;
    unforwardableCount: number;
}>();

const emit = defineEmits<{
    (e: 'forward'): void;
    (e: 'merge-forward'): void;
    (e: 'delete'): void;
    (e: 'cancel'): void;
}>();
</script>

<style scoped lang="scss">
@keyframes summary-fade-in {
    from {
        opacity: 0;
        transform: translateY(6px);
    }
    to {
        opacity: 1;
        transform: translateY(0);
    }
}

@keyframes circle-btn-pop-up {
    0% {
        opacity: 0;
        transform: translateY(38px) scale(0.72);
    }
    70% {
        opacity: 1;
        transform: translateY(-4px) scale(1.04);
    }
    100% {
        opacity: 1;
        transform: translateY(0) scale(1);
    }
}

.multi-select-bar {
    position: absolute;
    inset: 0;
    z-index: 20;
    overflow: hidden;
    display: flex;
    flex-direction: column;
    align-items: center;
    justify-content: center;
    gap: 14px;
    padding: 12px 24px;
    box-sizing: border-box;
    background-color: var(--surface-default, #ffffff);
    user-select: none;

    .selection-summary {
        display: flex;
        align-items: baseline;
        gap: 8px;
        animation: summary-fade-in 0.2s ease-out both;

        .count-text {
            font-size: 13px;
            font-weight: 500;
            color: var(--text-primary, #1d2129);
        }

        .hint-text {
            font-size: 12px;
            color: var(--text-secondary, #86909c);
        }
    }

    .action-group {
        display: flex;
        align-items: flex-start;
        justify-content: center;
        gap: 36px;
    }

    .circle-action-btn {
        display: flex;
        flex-direction: column;
        align-items: center;
        gap: 7px;
        padding: 0;
        border: none;
        background: transparent;
        cursor: pointer;
        color: var(--text-primary, #1d2129);
        transition: color 0.16s ease, opacity 0.16s ease;
        animation: circle-btn-pop-up 0.34s cubic-bezier(0.22, 1, 0.36, 1) both;

        &:nth-child(1) {
            animation-delay: 40ms;
        }

        &:nth-child(2) {
            animation-delay: 100ms;
        }

        &:nth-child(3) {
            animation-delay: 160ms;
        }

        &:nth-child(4) {
            animation-delay: 220ms;
        }

        .circle-icon-wrap {
            width: 48px;
            height: 48px;
            border-radius: 50%;
            background-color: var(--bg-body, #f5f7fa);
            border: 1px solid var(--border-color, #e5e6eb);
            display: flex;
            align-items: center;
            justify-content: center;
            color: var(--text-primary, #1d2129);
            box-shadow: 0 2px 8px rgba(0, 0, 0, 0.05);
            transition: background-color 0.16s ease, border-color 0.16s ease, color 0.16s ease, transform 0.16s ease, box-shadow 0.16s ease;
        }

        .action-label {
            font-size: 12px;
            line-height: 1.2;
        }

        &:hover:not(:disabled) {
            color: $color-primary;

            .circle-icon-wrap {
                background-color: color-mix(in srgb, var(--color-primary) 10%, transparent);
                border-color: color-mix(in srgb, var(--color-primary) 42%, transparent);
                color: $color-primary;
                transform: translateY(-2px);
                box-shadow: 0 6px 14px color-mix(in srgb, var(--color-primary) 18%, transparent);
            }
        }

        &:active:not(:disabled) .circle-icon-wrap {
            transform: translateY(0) scale(0.95);
        }

        &.is-danger:hover:not(:disabled) {
            color: var(--color-error, #ff4d4f);

            .circle-icon-wrap {
                background-color: rgba(255, 77, 79, 0.1);
                border-color: rgba(255, 77, 79, 0.38);
                color: var(--color-error, #ff4d4f);
                box-shadow: 0 6px 14px rgba(255, 77, 79, 0.16);
            }
        }

        &.is-cancel {
            color: var(--text-secondary, #64748b);

            .circle-icon-wrap {
                color: var(--text-secondary, #64748b);
            }

            &:hover:not(:disabled) {
                color: var(--text-primary, #1d2129);

                .circle-icon-wrap {
                    background-color: var(--bg-hover, #ebedf0);
                    border-color: var(--border-color, #d0d5dd);
                    color: var(--text-primary, #1d2129);
                    box-shadow: 0 4px 12px rgba(0, 0, 0, 0.08);
                }
            }
        }

        &:disabled {
            opacity: 0.4;
            cursor: not-allowed;
        }
    }
}
</style>
