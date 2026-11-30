<template>
    <ModalBackground :visible="visible" :zIndex="10000" :close-on-backdrop="false">
        <div class="cus-input-dialog-card">
            <div class="dialog-header">
                <h3 class="title">{{ title }}</h3>
                <button v-if="showClose" class="close-btn" @click="handleCancel">×</button>
            </div>
            <div class="dialog-body">
                <div class="input-wrap">
                    <input
                        ref="inputRef"
                        v-model="inputValue"
                        type="text"
                        class="input-field"
                        :class="{ 'has-counter': !!maxLength }"
                        :placeholder="placeholder"
                        :maxlength="maxLength"
                        @keydown.enter="handleConfirm"
                        @keydown.esc.stop="handleCancel"
                    />
                    <span v-if="maxLength" class="char-count">{{ inputValue.length }}/{{ maxLength }}</span>
                </div>
            </div>
            <div class="dialog-footer">
                <div class="button-group">
                    <button class="btn secondary" @click="handleCancel">
                        {{ cancelText }}
                    </button>
                    <button class="btn primary" @click="handleConfirm">
                        {{ confirmText }}
                    </button>
                </div>
            </div>
        </div>
    </ModalBackground>
</template>

<script setup lang="ts">
import { ref, nextTick, onBeforeUnmount } from 'vue';
import { ElMessage } from 'element-plus';

interface Props {
    title?: string;
    placeholder?: string;
    confirmText?: string;
    cancelText?: string;
    initialValue?: string;
    maxLength?: number;
    showClose?: boolean;
    allowEmpty?: boolean;
}

const props = withDefaults(defineProps<Props>(), {
    title: '输入',
    placeholder: '请输入内容',
    confirmText: '确定',
    cancelText: '取消',
    initialValue: '',
    showClose: true,
    allowEmpty: false,
});

const visible = ref(false);
const inputValue = ref(props.initialValue);
const inputRef = ref<HTMLInputElement | null>(null);

let resolvePromise: (value: string | undefined) => void;

const handleWindowKeydown = (e: KeyboardEvent) => {
    if (e.key === 'Escape' && visible.value) {
        e.stopPropagation();
        handleCancel();
    }
};

const detachEscListener = () => {
    window.removeEventListener('keydown', handleWindowKeydown);
};

const open = () => {
    visible.value = true;
    inputValue.value = props.initialValue;
    window.addEventListener('keydown', handleWindowKeydown);
    nextTick(() => {
        inputRef.value?.focus();
    });
    return new Promise<string | undefined>((resolve) => {
        resolvePromise = resolve;
    });
};

const handleConfirm = () => {
    if (!visible.value) return;
    const trimmed = inputValue.value.trim();
    if (!props.allowEmpty && !trimmed) {
        ElMessage.error('内容不能为空');
        return;
    }
    visible.value = false;
    detachEscListener();
    resolvePromise(trimmed);
};

const handleCancel = () => {
    if (!visible.value) return;
    visible.value = false;
    detachEscListener();
    resolvePromise(undefined);
};

onBeforeUnmount(detachEscListener);

defineExpose({ open });
</script>

<style lang="scss" scoped>
.cus-input-dialog-card {
    background: $bg-card;
    border: 1px solid $color-border;
    width: 400px;
    max-width: 90vw;
    border-radius: 12px;
    box-shadow: 0 4px 12px rgba(0, 0, 0, 0.15);
    display: flex;
    flex-direction: column;
    overflow: hidden;
    animation: dialog-in 0.3s cubic-bezier(0.25, 0.8, 0.25, 1);
    user-select: none;

    [data-theme='dark'] & {
        box-shadow: 0 16px 44px rgba(0, 0, 0, 0.45);
    }
}

@keyframes dialog-in {
    from {
        transform: scale(0.9);
        opacity: 0;
    }

    to {
        transform: scale(1);
        opacity: 1;
    }
}

.dialog-header {
    padding: 20px 24px 12px;
    display: flex;
    align-items: center;
    justify-content: space-between;

    .title {
        margin: 0;
        font-size: 18px;
        font-weight: 600;
        color: $color-text-primary;
    }

    .close-btn {
        background: none;
        border: none;
        font-size: 20px;
        color: $color-text-secondary;
        cursor: pointer;
        width: 24px;
        height: 24px;
        display: flex;
        align-items: center;
        justify-content: center;
        border-radius: 50%;
        transition: background-color 0.2s;

        &:hover {
            background-color: $bg-hover;
            color: $color-text-primary;
        }
    }
}

.dialog-body {
    padding: 0 24px 24px;

    .input-wrap {
        position: relative;

        .char-count {
            position: absolute;
            right: 10px;
            top: 50%;
            transform: translateY(-50%);
            font-size: 11px;
            font-variant-numeric: tabular-nums;
            color: $color-text-placeholder;
            pointer-events: none;
        }
    }

    .input-field {
        width: 100%;
        padding: 10px 12px;
        background: $bg-body;
        border: 1px solid $color-border;
        border-radius: 8px;
        font-family: inherit;
        font-size: 14px;
        color: $color-text-primary;
        outline: none;
        transition: border-color 0.2s, box-shadow 0.2s, background-color 0.2s;
        box-sizing: border-box;

        &.has-counter {
            padding-right: 52px;
        }

        &:focus {
            background: $bg-card;
            border-color: $color-primary;
            box-shadow: 0 0 0 3px rgba(24, 144, 255, 0.12);
        }

        &::placeholder {
            color: $color-text-placeholder;
        }
    }
}

.dialog-footer {
    padding: 12px 24px 20px;
    display: flex;
    justify-content: flex-end;

    .button-group {
        display: flex;
        gap: 12px;
    }
}

.btn {
    padding: 8px 20px;
    border-radius: 8px;
    font-size: 14px;
    cursor: pointer;
    border: none;
    outline: none;
    transition: all 0.2s;

    &.primary {
        background: $color-primary;
        color: #ffffff;

        &:hover {
            background: $color-primary-dark;
        }
    }

    &.secondary {
        background: $bg-body;
        color: $color-text-secondary;
        border: 1px solid $color-border;

        &:hover {
            background: $bg-hover;
            color: $color-text-primary;
        }
    }
}
</style>
