<template>
    <div class="forward-bubble" :class="{ 'is-self': isSelf }" @click.stop="emit('open')">
        <div class="forward-header">{{ displayTitle }}</div>

        <div class="forward-preview">
            <div v-for="(line, index) in displayLines" :key="index" class="preview-line">
                {{ line }}
            </div>
        </div>

        <div class="forward-footer">
            <span class="footer-tag">聊天记录</span>
            <span v-if="totalCount > 0" class="footer-count">共 {{ totalCount }} 条</span>
        </div>
    </div>
</template>

<script setup lang="ts">
import { computed } from 'vue';
import { MESSAGE_FORWARD_CONFIG } from '@shared/config/message';
import type { ILocalForwardMessage } from '@shared/types';

const props = withDefaults(defineProps<{
    message: ILocalForwardMessage;
    isSelf?: boolean;
}>(), {
    isSelf: false,
});

const emit = defineEmits<{
    (e: 'open'): void;
}>();

const displayTitle = computed(() => props.message.title || '聊天记录');
const displayLines = computed(() =>
    (props.message.previewLines || []).slice(0, MESSAGE_FORWARD_CONFIG.maxMergePreviewLines),
);
const totalCount = computed(() => props.message.totalCount || props.message.items?.length || 0);
</script>

<style scoped lang="scss">
.forward-bubble {
    width: 248px;
    max-width: 100%;
    box-sizing: border-box;
    padding: 11px 13px 9px;
    border-radius: 12px;
    border-top-left-radius: 3px;
    background: var(--surface-default, #ffffff);
    border: 1px solid var(--border-color, #e5e6eb);
    box-shadow: 0 2px 8px rgba(0, 0, 0, 0.05);
    cursor: pointer;
    user-select: none;
    text-align: left;
    transition: border-color 0.16s ease, box-shadow 0.16s ease, transform 0.16s ease;

    &.is-self {
        border-top-left-radius: 12px;
        border-top-right-radius: 3px;
    }

    &:hover {
        border-color: color-mix(in srgb, var(--color-primary) 42%, transparent);
        box-shadow: 0 4px 14px rgba(0, 0, 0, 0.08);
        transform: translateY(-1px);
    }

    .forward-header {
        font-size: 13.5px;
        font-weight: 600;
        color: var(--text-primary, #1d2129);
        line-height: 1.35;
        margin-bottom: 6px;
        @include ellipsis;
    }

    .forward-preview {
        display: flex;
        flex-direction: column;
        gap: 3px;
        margin-bottom: 8px;

        .preview-line {
            font-size: 12px;
            line-height: 1.4;
            color: var(--text-secondary, #86909c);
            @include ellipsis;
        }
    }

    .forward-footer {
        padding-top: 6px;
        border-top: 1px solid var(--border-divider, rgba(128, 128, 128, 0.14));
        display: flex;
        align-items: center;
        justify-content: space-between;
        font-size: 11px;
        color: var(--text-placeholder, #94a3b8);
    }

    [data-color-scheme='dark'] & {
        background: var(--surface-default, #1e293b);
        border-color: var(--border-color, #334155);
        box-shadow: 0 2px 10px rgba(0, 0, 0, 0.25);

        &:hover {
            border-color: var(--color-primary, #40a9ff);
            box-shadow: 0 4px 16px rgba(0, 0, 0, 0.38);
        }
    }
}
</style>
