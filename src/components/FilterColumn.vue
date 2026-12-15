<template>
    <div class="filter-column">
        <div class="search-wrapper">
            <div class="search-input-box">
                <Search class="app-icon app-icon--sm search-icon" />
                <input :value="modelValue" class="search-input" placeholder="搜索" spellcheck="false"
                    @input="handleInput" @keydown.esc="clearSearch" />
                <CusTooltip v-if="modelValue" content="清空" placement="bottom">
                    <span class="clear-btn" @click="clearSearch">
                        <CloseCircle class="app-icon app-icon--sm" />
                    </span>
                </CusTooltip>
            </div>
            <button class="add-btn" @click="toggleMenu">
                <Add class="app-icon app-icon--sm add-icon" />
            </button>
        </div>

    </div>
</template>

<script lang="ts" setup>
import { onBeforeUnmount } from 'vue';
import { Search, Add, UserAdd, Messages, CloseCircle } from 'reicon-vue';
import contextMenu, { type MenuOption } from '@/src/components/ContextMenu';

withDefaults(defineProps<{
    modelValue?: string;
}>(), {
    modelValue: ''
});

const emit = defineEmits<{
    (e: 'update:modelValue', value: string): void;
    (e: 'menu-select', key: string): void;
}>();

const handleInput = (event: Event) => {
    emit('update:modelValue', (event.target as HTMLInputElement).value);
};

const clearSearch = () => {
    emit('update:modelValue', '');
};

const FILTER_MENU_ID = 'filter-column-add';

const menuOptions: MenuOption[] = [
    { label: '添加关系', key: 'search', icon: UserAdd, onClick: () => emit('menu-select', 'search') },
    { label: '发起群聊', key: 'createGroup', icon: Messages, onClick: () => emit('menu-select', 'createGroup') }
];

const toggleMenu = (event: MouseEvent) => {
    const btn = event.currentTarget as HTMLElement;
    const rect = btn.getBoundingClientRect();
    contextMenu.toggle(
        FILTER_MENU_ID,
        { x: rect.right, y: rect.bottom + 5, align: 'right' },
        menuOptions,
        { triggerEl: btn },
    );
};

onBeforeUnmount(() => {
    contextMenu.close(FILTER_MENU_ID);
});
</script>

<style lang="scss" scoped>
.filter-column {
    width: 100%;
    height: 65px;
    display: flex;
    align-items: center;
    padding: 0 $spacing-md;
    box-sizing: border-box;
    background: var(--list-header-bg);
    -webkit-backdrop-filter: var(--list-header-blur);
    backdrop-filter: var(--list-header-blur);
    z-index: 3;

    .search-wrapper {
        width: 100%;
        display: flex;
        align-items: center;
        gap: $spacing-sm;
        height: 100%;

        .search-input-box {
            flex: 1;
            height: 32px;
            min-width: 0;
            background-color: var(--list-search-bg);
            border-radius: 4px;
            display: flex;
            align-items: center;
            padding: 0 $spacing-sm;
            transition: all $transition-base;
            border: 1px solid transparent;

            -webkit-app-region: no-drag; // Ensure clickable in draggable window

            &:focus-within {
                background-color: $bg-card;
                border-color: $color-primary;
                box-shadow: 0 0 0 2px rgba(var(--color-primary-rgb), 0.1);
            }

            .search-icon {
                width: 16px;
                height: 16px;
                opacity: 0.5;
                margin-right: $spacing-xs;
                pointer-events: none;
                display: flex;
                align-items: center;
                justify-content: center;
                color: $color-text-secondary;

                :deep(svg) {
                    width: 100%;
                    height: 100%;
                }
            }

            .search-input {
                flex: 1;
                border: none;
                background: none;
                height: 100%;
                font-size: $font-size-sm;
                color: $color-text-primary;
                outline: none;
                min-width: 0;

                &::placeholder {
                    color: $color-text-placeholder;
                }
            }

            .clear-btn {
                display: flex;
                align-items: center;
                justify-content: center;
                margin-left: $spacing-xs;
                color: $color-text-placeholder;
                cursor: pointer;
                flex-shrink: 0;

                &:hover {
                    color: $color-text-secondary;
                }
            }
        }

        .add-btn {
            width: 32px;
            height: 32px;
            border-radius: 4px;
            background-color: var(--list-search-bg);
            border: none;
            display: flex;
            align-items: center;
            justify-content: center;
            cursor: pointer;
            transition: all $transition-base;
            padding: 0;
            -webkit-app-region: no-drag; // Ensure clickable in draggable window

            .add-icon {
                width: 18px;
                height: 18px;
                opacity: 0.6;
                transition: transform $transition-base;
                pointer-events: none;
                display: flex;
                align-items: center;
                justify-content: center;
                color: $color-text-secondary;

                :deep(svg) {
                    width: 100%;
                    height: 100%;
                }
            }

            &:hover {
                background-color: $bg-hover;
                // better to use a var if defined for hover, using opacity for now
                opacity: 0.8;

                .add-icon {
                    transform: rotate(90deg);
                    opacity: 1;
                    color: $color-primary; // Note: img src color won't change this way unless using masking or svg component
                }
            }

            &:active {
                transform: scale(0.95);
            }
        }
    }
}
</style>