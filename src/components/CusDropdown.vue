<template>
  <div class="cus-dropdown" ref="dropdownRef">
    <!-- Trigger Button -->
    <button
      type="button"
      @click="toggleDropdown"
      class="cus-dropdown__trigger"
      :class="{ 'is-open': isOpen }"
      :aria-expanded="isOpen"
      aria-haspopup="listbox"
    >
      <span
        v-if="selectedOption?.swatch"
        class="cus-dropdown__swatch"
        :style="getSwatchStyle(selectedOption)"
        aria-hidden="true"
      />
      <span v-else-if="selectedOption?.icon" class="cus-dropdown__icon">{{ selectedOption.icon }}</span>
      <span class="cus-dropdown__label">{{ selectedOption?.label || placeholder }}</span>
      <span class="cus-dropdown__chevron">
        <svg xmlns="http://www.w3.org/2000/svg" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" :class="{ 'is-open': isOpen }"><polyline points="6 9 12 15 18 9"/></svg>
      </span>
    </button>

    <!-- Dropdown Menu -->
    <transition name="fade-slide">
      <div
        v-if="isOpen"
        class="cus-dropdown__menu"
        :class="[`align-${align}`]"
        role="listbox"
      >
        <button
          v-for="opt in options"
          :key="String(opt.value)"
          type="button"
          role="option"
          :aria-selected="opt.value === modelValue"
          @click="selectOption(opt)"
          class="cus-dropdown__item"
          :class="{ 'is-active': opt.value === modelValue, 'has-desc': Boolean(opt.description) }"
        >
          <span
            v-if="opt.swatch"
            class="cus-dropdown__swatch"
            :style="getSwatchStyle(opt)"
            aria-hidden="true"
          />
          <span v-else-if="opt.icon" class="cus-dropdown__item-icon">{{ opt.icon }}</span>
          <span class="cus-dropdown__item-text">
            <span class="cus-dropdown__item-label">{{ opt.label }}</span>
            <span v-if="opt.description" class="cus-dropdown__item-desc">{{ opt.description }}</span>
          </span>
          <span v-if="opt.value === modelValue" class="cus-dropdown__check">
            <svg xmlns="http://www.w3.org/2000/svg" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"><polyline points="20 6 9 17 4 12"/></svg>
          </span>
        </button>
      </div>
    </transition>
  </div>
</template>

<script setup lang="ts">
import { ref, computed, onMounted, onUnmounted } from 'vue';

export interface DropdownOption {
  value: any;
  label: string;
  description?: string;
  icon?: string;
  swatch?: string;
  swatchSecondary?: string;
}

const props = withDefaults(
  defineProps<{
    modelValue: any;
    options: DropdownOption[];
    placeholder?: string;
    align?: 'left' | 'right';
  }>(),
  {
    placeholder: '请选择',
    align: 'left',
  }
);

const emit = defineEmits<{
  (e: 'update:modelValue', value: any): void;
  (e: 'change', value: any): void;
}>();

const isOpen = ref(false);
const dropdownRef = ref<HTMLElement | null>(null);

const selectedOption = computed(() => {
  return props.options.find(opt => opt.value === props.modelValue) || null;
});

const getSwatchStyle = (opt: DropdownOption) => {
  if (!opt.swatch) return undefined;
  if (opt.swatchSecondary) {
    return {
      background: `linear-gradient(135deg, ${opt.swatch} 50%, ${opt.swatchSecondary} 50%)`,
    };
  }
  return { background: opt.swatch };
};

const toggleDropdown = () => {
  isOpen.value = !isOpen.value;
};

const selectOption = (opt: DropdownOption) => {
  emit('update:modelValue', opt.value);
  emit('change', opt.value);
  isOpen.value = false;
};

const handleClickOutside = (e: MouseEvent) => {
  if (dropdownRef.value && !dropdownRef.value.contains(e.target as Node)) {
    isOpen.value = false;
  }
};

const handleKeydown = (e: KeyboardEvent) => {
  if (isOpen.value && e.key === 'Escape') {
    isOpen.value = false;
  }
};

onMounted(() => {
  document.addEventListener('mousedown', handleClickOutside);
  document.addEventListener('keydown', handleKeydown);
});

onUnmounted(() => {
  document.removeEventListener('mousedown', handleClickOutside);
  document.removeEventListener('keydown', handleKeydown);
});
</script>

<style scoped lang="scss">
.cus-dropdown {
  position: relative;
  display: inline-block;
  width: 100%;

  &__trigger {
    display: flex;
    align-items: center;
    gap: 8px;
    width: 100%;
    height: 36px;
    padding: 0 12px;
    border-radius: var(--radius-md, 8px);
    border: 1px solid var(--border-color);
    background-color: var(--surface-subtle, var(--bg-card));
    color: var(--text-primary);
    font-size: 13px;
    font-weight: 500;
    cursor: pointer;
    transition: all 0.2s ease;
    box-sizing: border-box;
    text-align: left;
    outline: none;

    &:hover {
      background-color: var(--bg-hover);
      border-color: var(--border-hover);
    }

    &:focus,
    &.is-open {
      border-color: var(--color-primary);
      box-shadow: 0 0 0 2px rgba(var(--color-primary-rgb), 0.12);
    }
  }

  &__swatch {
    width: 14px;
    height: 14px;
    border-radius: 50%;
    flex-shrink: 0;
    box-shadow: inset 0 0 0 1px rgba(128, 128, 128, 0.25);
  }

  &__icon {
    font-size: 15px;
    flex-shrink: 0;
  }

  &__label {
    flex: 1;
    min-width: 0;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  &__chevron {
    display: flex;
    align-items: center;
    justify-content: center;
    color: var(--text-secondary);
    transition: transform 0.25s ease;
    flex-shrink: 0;

    svg {
      transition: transform 0.25s ease;

      &.is-open {
        transform: rotate(180deg);
      }
    }
  }

  &__menu {
    position: absolute;
    top: calc(100% + 6px);
    left: 0;
    min-width: 100%;
    width: max-content;
    max-width: 280px;
    max-height: 320px;
    overflow-y: auto;
    background-color: var(--bg-card);
    border: 1px solid var(--border-color);
    border-radius: var(--radius-lg, 10px);
    box-shadow: var(--shadow-md, 0 8px 24px rgba(0, 0, 0, 0.12));
    z-index: 1000;
    padding: 5px;
    display: flex;
    flex-direction: column;
    gap: 2px;
    box-sizing: border-box;

    &.align-right {
      left: auto;
      right: 0;
    }

    &::-webkit-scrollbar {
      width: 4px;
    }

    &::-webkit-scrollbar-thumb {
      background-color: var(--scrollbar-thumb-thin);
      border-radius: 2px;
    }
  }

  &__item {
    display: flex;
    align-items: center;
    gap: 10px;
    width: 100%;
    padding: 7px 10px;
    border: none;
    background: none;
    color: var(--text-primary);
    font-size: 13px;
    text-align: left;
    cursor: pointer;
    border-radius: var(--radius-md, 7px);
    transition: background-color 0.16s ease, color 0.16s ease;
    box-sizing: border-box;
    outline: none;

    &.has-desc {
      padding: 8px 10px;
    }

    &:hover {
      background-color: var(--bg-hover);
    }

    &.is-active {
      background-color: var(--color-primary-bg);
      color: var(--color-primary);

      .cus-dropdown__item-label {
        font-weight: 600;
      }
    }
  }

  &__item-icon {
    font-size: 14px;
    flex-shrink: 0;
  }

  &__item-text {
    flex: 1;
    min-width: 0;
    display: flex;
    flex-direction: column;
    gap: 2px;
  }

  &__item-label {
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
    line-height: 1.3;
  }

  &__item-desc {
    font-size: 11px;
    line-height: 1.25;
    color: var(--text-placeholder);
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  &__check {
    display: flex;
    align-items: center;
    justify-content: center;
    color: var(--color-primary);
    flex-shrink: 0;
  }
}

// Fade Slide Animation
.fade-slide-enter-active,
.fade-slide-leave-active {
  transition: opacity 0.18s ease, transform 0.18s ease;
}

.fade-slide-enter-from,
.fade-slide-leave-to {
  opacity: 0;
  transform: translateY(-6px);
}
</style>
