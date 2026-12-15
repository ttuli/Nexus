<template>
  <div
    class="chat-input-wrapper"
    :class="{
      'size-sm': size === 'sm',
      'is-readonly': readonly,
      'is-disabled': disabled,
    }"
  >
    <div v-if="$slots['left-area'] || size !== 'sm'" class="chat-input-actions">
      <slot name="left-area"></slot>
    </div>

    <input
      :id="id"
      ref="inputRef"
      class="chat-input-field"
      :type="actualType"
      :value="modelValue"
      :placeholder="placeholder"
      :maxlength="maxlength"
      :readonly="readonly"
      :disabled="disabled"
      @input="handleInput"
      @keydown.enter="handleEnter"
      @focus="emit('focus')"
      @blur="emit('blur')"
    />

    <div v-if="$slots['right-area'] || size !== 'sm'" class="chat-input-actions">
      <slot name="right-area"></slot>
    </div>
  </div>
</template>

<script setup lang="ts">
import { ref, computed } from 'vue';

// 定义 Props
interface Props {
  modelValue: string;
  placeholder?: string;
  type?: 'text' | 'password';
  visible?: boolean;
  id?: string;
  maxlength?: number;
  readonly?: boolean;
  disabled?: boolean;
  size?: 'default' | 'sm';
}

const props = withDefaults(defineProps<Props>(), {
  placeholder: '请输入消息...',
  type: 'text',
  visible: true,
  modelValue: '',
  readonly: false,
  disabled: false,
  size: 'default',
});

// 定义 Emits
const emit = defineEmits<{
  (e: 'update:modelValue', value: string): void;
  (e: 'submit', value: string): void;
  (e: 'focus'): void;
  (e: 'blur'): void;
}>();

const inputRef = ref<HTMLInputElement | null>(null);

// 处理输入
const handleInput = (event: Event) => {
  if (props.readonly || props.disabled) return;
  const target = event.target as HTMLInputElement;
  emit('update:modelValue', target.value);
};

// 处理回车发送
const handleEnter = () => {
  if (props.readonly || props.disabled) return;
  if (props.modelValue.trim()) {
    emit('submit', props.modelValue);
  }
};

// 实际类型（用于支持密码可见性切换）
const actualType = computed(() => {
  if (props.type === 'password') {
    return props.visible ? 'text' : 'password';
  }
  return 'text';
});

// 暴露 focus 方法
const focus = () => {
  inputRef.value?.focus();
};

defineExpose({
  focus
});
</script>

<style lang="scss" scoped>
.chat-input-wrapper {
  position: relative;
  -webkit-app-region: no-drag;
  display: flex;
  align-items: stretch;
  gap: 8px;
  user-select: none;

  // 聊天软件风格外观
  width: 100%;
  height: 48px;
  border-radius: var(--radius-md, 8px);
  padding: 0 0 0 8px; // 调小左侧外内边距（原为 16px），让左侧图标往左靠拢
  box-sizing: border-box;
  overflow: hidden;
  transition: border-color 0.2s, box-shadow 0.2s, background-color 0.2s;
  background-color: var(--surface-default, #ffffff);
  border: 1px solid $color-border-divider;

  &:focus-within:not(.is-readonly):not(.is-disabled) {
    border-color: $color-primary;
    background-color: var(--surface-default, #ffffff);
  }

  .chat-input-field {
    flex: 1;
    min-width: 0; // 允许在 flex 容器中收缩至 0，为右侧内容让出空间
    border: none;
    outline: none;
    background: transparent;
    font-size: 15px;
    color: $color-text-title;
    line-height: 1.5;
    padding: 12px 0;
    align-self: center;

    &::placeholder {
      color: $color-text-placeholder;
    }
  }

  .chat-input-actions {
    width: fit-content;
    height: 100%;
    display: flex;
    align-items: center;
  }

  &.size-sm {
    height: 38px;
    padding: 0 12px;
    border-radius: var(--radius-md, 8px);
    border: 1px solid $color-border;
    background-color: var(--surface-default, #ffffff);
    box-shadow: 0 1px 2px rgba(0, 0, 0, 0.03);

    &:focus-within:not(.is-readonly):not(.is-disabled) {
      border-color: $color-primary;
      box-shadow: 0 0 0 3px rgba(var(--color-primary-rgb), 0.12);
    }

    .chat-input-actions:empty {
      display: none;
    }

    .chat-input-field {
      font-size: 13.5px;
      padding: 0;
    }

    [data-color-scheme='dark'] & {
      background-color: $bg-card;
      border-color: $color-border;

      &:focus-within:not(.is-readonly):not(.is-disabled) {
        background-color: $bg-card;
        border-color: $color-primary;
      }
    }
  }

  &.is-readonly {
    background-color: $bg-body;
    border-color: $color-border;

    .chat-input-field {
      color: $color-text-secondary;
      cursor: default;
    }

    [data-color-scheme='dark'] & {
      background-color: var(--surface-subtle, #0f172a);
    }
  }

  &.is-disabled {
    background-color: var(--bg-disabled);
    opacity: 0.7;
    cursor: not-allowed;

    .chat-input-field {
      color: $color-text-disabled;
      cursor: not-allowed;
    }
  }
}
</style>