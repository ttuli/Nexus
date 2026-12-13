<template>
    <Teleport to="body">
        <Transition name="mention-pop">
            <div
                v-if="visible && candidates.length > 0"
                ref="pickerRef"
                class="mention-picker"
                :style="positionStyle"
                role="listbox"
                aria-label="选择要@的群成员"
                @mousedown.prevent
                @click.stop
            >
                <div class="mention-list scroll-bar-thin" ref="listRef">
                    <div
                        v-for="(item, index) in candidates"
                        :key="item.isAll ? 'all' : item.userId"
                        class="mention-item"
                        :class="{ 'is-active': index === activeIndex, 'is-all': item.isAll }"
                        role="option"
                        :aria-selected="index === activeIndex"
                        :data-index="index"
                        @mouseenter="emit('hover', index)"
                        @mousedown.prevent
                        @click="emit('select', item)"
                    >
                        <div v-if="item.isAll" class="all-avatar">@</div>
                        <Avatar
                            v-else
                            :uid="item.userId"
                            type="user"
                            width="28px"
                            height="28px"
                            radius="50%"
                            disable-click
                            class="member-avatar"
                        />

                        <div class="item-info">
                            <span class="item-name">{{ item.name }}</span>
                            <span v-if="item.isAll" class="item-sub">通知群内所有成员</span>
                        </div>

                        <span
                            v-if="!item.isAll && item.role === ImTypes.GroupRole.GROUP_ROLE_OWNER"
                            class="role-tag owner"
                        >群主</span>
                        <span
                            v-else-if="!item.isAll && item.role === ImTypes.GroupRole.GROUP_ROLE_ADMIN"
                            class="role-tag admin"
                        >管理</span>
                    </div>
                </div>
            </div>
        </Transition>
    </Teleport>
</template>

<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, ref, watch } from 'vue';
import { ImTypes } from '@shared/types';
import type { MentionCandidate } from '@/src/utils/messageMention';

const props = withDefaults(defineProps<{
    visible: boolean;
    anchorRect: DOMRect | null;
    candidates: MentionCandidate[];
    activeIndex: number;
}>(), {
    visible: false,
    anchorRect: null,
    candidates: () => [],
    activeIndex: 0,
});

const emit = defineEmits<{
    (e: 'select', candidate: MentionCandidate): void;
    (e: 'hover', index: number): void;
    (e: 'close'): void;
}>();

const PICKER_WIDTH = 240;
const PICKER_MAX_HEIGHT = 256;
const VIEWPORT_PADDING = 10;
const ANCHOR_GAP = 6;

const pickerRef = ref<HTMLElement | null>(null);
const listRef = ref<HTMLElement | null>(null);
const measuredHeight = ref(0);

const estimatedHeight = computed(() => {
    const itemHeight = 40;
    const verticalPadding = 12;
    return Math.min(PICKER_MAX_HEIGHT, props.candidates.length * itemHeight + verticalPadding);
});

const positionStyle = computed(() => {
    const vw = typeof window !== 'undefined' ? window.innerWidth : 1000;
    const vh = typeof window !== 'undefined' ? window.innerHeight : 800;
    const rect = props.anchorRect;
    const pickerH = measuredHeight.value > 0
        ? Math.min(measuredHeight.value, PICKER_MAX_HEIGHT)
        : estimatedHeight.value;

    if (!rect) {
        return {
            left: `${Math.round(Math.max(VIEWPORT_PADDING, (vw - PICKER_WIDTH) / 2))}px`,
            top: `${Math.round(Math.max(VIEWPORT_PADDING, (vh - pickerH) / 2))}px`,
            transformOrigin: 'left bottom',
        };
    }

    const left = Math.min(
        Math.max(VIEWPORT_PADDING, rect.left - 8),
        Math.max(VIEWPORT_PADDING, vw - PICKER_WIDTH - VIEWPORT_PADDING),
    );

    const canPlaceAbove = rect.top - ANCHOR_GAP - pickerH >= VIEWPORT_PADDING;
    const rawTop = canPlaceAbove
        ? rect.top - ANCHOR_GAP - pickerH
        : rect.bottom + ANCHOR_GAP;
    const top = Math.min(
        Math.max(VIEWPORT_PADDING, rawTop),
        Math.max(VIEWPORT_PADDING, vh - pickerH - VIEWPORT_PADDING),
    );

    return {
        left: `${Math.round(left)}px`,
        top: `${Math.round(top)}px`,
        transformOrigin: canPlaceAbove ? 'left bottom' : 'left top',
    };
});

const syncHeight = () => {
    nextTick(() => {
        if (pickerRef.value) {
            measuredHeight.value = pickerRef.value.offsetHeight;
        }
    });
};

watch(
    () => [props.visible, props.candidates.length] as const,
    ([open]) => {
        if (open) {
            syncHeight();
        } else {
            measuredHeight.value = 0;
        }
    },
    { flush: 'post' },
);

watch(
    () => props.activeIndex,
    (idx) => {
        if (!props.visible) return;
        nextTick(() => {
            const container = listRef.value;
            if (!container) return;
            const activeEl = container.querySelector<HTMLElement>(`.mention-item[data-index="${idx}"]`);
            activeEl?.scrollIntoView({ block: 'nearest' });
        });
    },
);

const handleOutsidePointerDown = (event: Event) => {
    if (!props.visible) return;
    const target = event.target as HTMLElement | null;
    if (!target) return;
    if (pickerRef.value?.contains(target)) return;
    if (target.closest?.('.rich-editor-field')) return;
    emit('close');
};

let listening = false;
const handleWindowResize = () => {
    if (props.visible) emit('close');
};

const attachListeners = () => {
    if (listening) return;
    listening = true;
    window.addEventListener('mousedown', handleOutsidePointerDown, true);
    window.addEventListener('resize', handleWindowResize);
};

const detachListeners = () => {
    if (!listening) return;
    listening = false;
    window.removeEventListener('mousedown', handleOutsidePointerDown, true);
    window.removeEventListener('resize', handleWindowResize);
};

watch(
    () => props.visible,
    (open) => {
        if (open) {
            attachListeners();
        } else {
            detachListeners();
        }
    },
    { immediate: true },
);

onBeforeUnmount(() => {
    detachListeners();
});
</script>

<style scoped lang="scss">
.mention-picker {
    position: fixed;
    z-index: 2060;
    width: 240px;
    max-height: 256px;
    padding: 6px;
    box-sizing: border-box;
    border-radius: 10px;
    background: var(--surface-default, #ffffff);
    border: 1px solid $color-border;
    box-shadow: 0 10px 28px rgba(15, 23, 42, 0.14), 0 2px 8px rgba(15, 23, 42, 0.06);
    display: flex;
    flex-direction: column;
    user-select: none;
    -webkit-app-region: no-drag;

    [data-color-scheme='dark'] & {
        background: $bg-card;
        border-color: $color-border;
        box-shadow: 0 12px 32px rgba(0, 0, 0, 0.48);
    }

    .mention-list {
        overflow-y: auto;
        overscroll-behavior: contain;
        max-height: 242px;
        display: flex;
        flex-direction: column;
        gap: 2px;
    }

    .mention-item {
        display: flex;
        align-items: center;
        gap: 10px;
        padding: 6px 8px;
        border-radius: 7px;
        cursor: pointer;
        transition: background-color 0.12s ease;

        &:hover,
        &.is-active {
            background-color: $bg-hover;
        }

        &.is-active {
            background-color: var(--color-primary-bg, #f0f7ff);
        }

        &.is-all {
            border-bottom: 1px solid $color-border-divider;
            border-radius: 7px;
            margin-bottom: 2px;
        }

        .all-avatar {
            width: 28px;
            height: 28px;
            border-radius: 50%;
            flex-shrink: 0;
            display: flex;
            align-items: center;
            justify-content: center;
            background: rgba(24, 144, 255, 0.14);
            color: $color-primary;
            font-size: 15px;
            font-weight: $font-weight-semibold;

            [data-color-scheme='dark'] & {
                background: rgba(60, 154, 232, 0.24);
                color: $color-primary-light;
            }
        }

        .member-avatar {
            flex-shrink: 0;
        }

        .item-info {
            flex: 1;
            min-width: 0;
            display: flex;
            flex-direction: column;
            gap: 1px;

            .item-name {
                font-size: 13px;
                font-weight: $font-weight-medium;
                color: $color-text-primary;
                line-height: 1.3;
                @include ellipsis;
            }

            .item-sub {
                font-size: 11px;
                color: $color-text-placeholder;
                line-height: 1.2;
                @include ellipsis;
            }
        }

        .role-tag {
            flex-shrink: 0;
            font-size: 10px;
            font-weight: $font-weight-medium;
            padding: 1px 5px;
            border-radius: 4px;
            line-height: 1.35;
            color: #ffffff;

            &.owner {
                background-color: $color-owner;
            }

            &.admin {
                background-color: $color-admin;
            }
        }
    }
}

.mention-pop-enter-active {
    transition: opacity 0.14s ease-out, transform 0.14s ease-out;
}

.mention-pop-leave-active {
    transition: opacity 0.1s ease-in, transform 0.1s ease-in;
}

.mention-pop-enter-from,
.mention-pop-leave-to {
    opacity: 0;
    transform: scale(0.96) translateY(4px);
}
</style>
