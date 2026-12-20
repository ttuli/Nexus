<template>
    <CusDialog ref="dialog" :title="title" :show-close="showClose" :confirm-text="confirmText"
        :cancel-text="cancelText" :before-confirm="validate" @closed="emit('closed')">
        <div class="input-wrap">
            <input ref="inputRef" v-model="inputValue" type="text" :aria-label="title"
                :placeholder="placeholder" :maxlength="maxLength" @keydown.enter.stop="onEnter" />
            <span v-if="maxLength" class="char-count">{{ inputValue.length }}/{{ maxLength }}</span>
        </div>
    </CusDialog>
</template>

<script setup lang="ts">
import { ref, nextTick } from 'vue';
import { ElMessage } from 'element-plus';
import CusDialog from '../CusDialog/CusDialog.vue';
import { DialogResult } from '../CusDialog/types';
import type { InputDialogOptions } from './types';

const props = withDefaults(defineProps<InputDialogOptions>(), {
    title: '输入',
    showClose: true,
    initialValue: '',
    placeholder: '请输入内容',
});
const emit = defineEmits<{ closed: [] }>();
const dialog = ref<InstanceType<typeof CusDialog>>();
const inputRef = ref<HTMLInputElement>();
const inputValue = ref(props.initialValue);

function validate() {
    if (props.allowEmpty || inputValue.value.trim()) return true;
    ElMessage.error('内容不能为空');
    inputRef.value?.focus();
    return false;
}

function onEnter(event: KeyboardEvent) {
    if (!event.isComposing) dialog.value?.confirm();
}

async function open() {
    inputValue.value = props.initialValue;
    const result = dialog.value!.open();
    nextTick(() => inputRef.value?.focus());
    return await result === DialogResult.Confirm ? inputValue.value.trim() : undefined;
}

defineExpose({ open });
</script>

<style lang="scss" scoped>
.input-wrap {
    display: flex;
    align-items: center;
    gap: $spacing-sm;
    padding: 0 $spacing-sm;
    border: 1px solid $color-border;
    border-radius: var(--radius-md);
    background: $bg-body;
    transition: border-color var(--dialog-transition), box-shadow var(--dialog-transition);

    &:focus-within {
        background: $bg-card;
        border-color: $color-primary;
        box-shadow: var(--focus-ring);
    }
}

input {
    flex: 1;
    min-width: 0;
    height: var(--dialog-button-height);
    background: transparent;
    border: none;
    outline: none;
    font: inherit;
    color: $color-text-primary;

    &::placeholder { color: $color-text-placeholder; }
}

.char-count {
    font-size: $font-size-sm;
    font-variant-numeric: tabular-nums;
    color: $color-text-secondary;
}
</style>
