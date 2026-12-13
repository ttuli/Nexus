<template>
    <Teleport to="body">
        <div
            class="emoji-picker-backdrop"
            :class="{ 'is-open': visible, 'is-closing': isClosing, 'is-warming': isWarming }"
            :inert="!visible"
        >
            <div
                ref="pickerRef"
                class="emoji-picker-container"
                :style="positionStyle"
                role="dialog"
                aria-modal="false"
                aria-label="选择表情"
                @scroll.passive="handleScroll"
                @click.stop
            >
                <div class="emoji-list" :class="{ 'is-scrolling': isScrolling }">
                    <span
                        v-for="(emoji, index) in emojiList"
                        :key="index"
                        class="emoji-item"
                        @mousedown.prevent
                        @click="selectEmoji(emoji)"
                    >
                        {{ emoji }}
                    </span>
                </div>
            </div>
        </div>
    </Teleport>
</template>

<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue';
import {
    clearEmojiPickerDisplayState,
    emojiPicker,
    emojiPickerState,
    selectEmoji,
} from './index';

const { visible, anchorRect, triggerEl, openSeq } = emojiPickerState;

const PICKER_HEIGHT = 260;
const VIEWPORT_PADDING = 8;
const ANCHOR_GAP = 10;

// 估算初始宽度，仅用于定位防溢出（与 CSS calc(cell * 8 + 6 * 7 + 34) 对齐）
const getEstimatedPickerWidth = (): number => {
    if (typeof document !== 'undefined') {
        const raw = getComputedStyle(document.documentElement)
            .getPropertyValue('--emoji-picker-cell-size')
            .trim();
        const cellSize = Number.parseFloat(raw);
        if (Number.isFinite(cellSize) && cellSize > 0) {
            return cellSize * 8 + 6 * 7 + 34;
        }
    }
    return 32 * 8 + 6 * 7 + 34;
};

// A lightweight list of frequently used emojis
const emojiList = [
    '😀', '😃', '😄', '😁', '😆', '😅', '😂', '🤣', '😊', '😇', '🙂', '🙃', '😉', '😌', '😍', '🥰',
    '😘', '😗', '😙', '😚', '😋', '😛', '😝', '😜', '🤪', '🤨', '🧐', '🤓', '😎', '🤩', '🥳', '😏',
    '😒', '😞', '😔', '😟', '😕', '🙁', '☹️', '😣', '😖', '😫', '😩', '🥺', '😢', '😭', '😤', '😠',
    '😡', '🤬', '🤯', '😳', '🥵', '🥶', '😱', '😨', '😰', '😥', '😓', '🤗', '🤔', '🤭', '🤫', '🤥',
    '😶', '😐', '😑', '😬', '🙄', '😯', '😦', '😧', '😮', '😲', '🥱', '😴', '🤤', '😪', '😵', '🤐',
    '🥴', '🤢', '🤮', '🤧', '😷', '🤒', '🤕', '🤑', '🤠', '😈', '👿', '👹', '👺', '🤡', '💩', '👻',
    '💀', '☠️', '👽', '👾', '🤖', '🎃', '😺', '😸', '😹', '😻', '😼', '😽', '🙀', '😿', '😾',
    '👋', '🤚', '🖐️', '✋', '🖖', '👌', '🤏', '✌️', '🤞', '🤟', '🤘', '🤙', '👈', '👉', '👆', '🖕', '👇',
    '☝️', '👍', '👎', '✊', '👊', '🤛', '🤜', '👏', '🙌', '👐', '🤲', '🤝', '🙏', '✍️', '💅', '🤳', '💪',
    '🧠', '🫀', '🫁', '🦷', '🦴', '👀', '👁️', '👅', '👄', '💋', '🩸',
    '❤️', '🧡', '💛', '💚', '💙', '💜', '🖤', '🤍', '🤎', '💔', '❣️', '💕', '💞', '💓', '💗',
    '💖', '💘', '💝', '💟',
    '🐶', '🐱', '🐭', '🐹', '🐰', '🦊', '🐻', '🐼', '🐻‍❄️', '🐨', '🐯', '🦁', '🐮', '🐷', '🐸', '🐵',
];

const pickerRef = ref<HTMLElement | null>(null);
const isClosing = ref(false);
const isWarming = ref(false);
const isScrolling = ref(false);

let scrollTimer: ReturnType<typeof setTimeout> | null = null;
let activeAnimation: Animation | null = null;
let warmupTimer: ReturnType<typeof setTimeout> | null = null;
let warmupRaf1: number | null = null;
let warmupRaf2: number | null = null;
let listenersAttached = false;
let isUnmounted = false;

const positionStyle = computed(() => {
    const vw = typeof window !== 'undefined' ? window.innerWidth : 1000;
    const vh = typeof window !== 'undefined' ? window.innerHeight : 800;
    const pickerW = pickerRef.value?.offsetWidth || getEstimatedPickerWidth();
    const pickerH = pickerRef.value?.offsetHeight || PICKER_HEIGHT;
    const rect = anchorRect.value;

    if (!rect) {
        return {
            left: `${Math.round(Math.max(VIEWPORT_PADDING, (vw - pickerW) / 2))}px`,
            top: `${Math.round(Math.max(VIEWPORT_PADDING, (vh - pickerH) / 2))}px`,
            transformOrigin: 'center center',
        };
    }

    const left = Math.min(
        Math.max(VIEWPORT_PADDING, rect.left),
        Math.max(VIEWPORT_PADDING, vw - pickerW - VIEWPORT_PADDING),
    );

    const canPlaceAbove = rect.top - ANCHOR_GAP - pickerH >= VIEWPORT_PADDING;
    const rawTop = canPlaceAbove
        ? rect.top - ANCHOR_GAP - pickerH
        : rect.bottom + ANCHOR_GAP;
    const top = Math.min(
        Math.max(VIEWPORT_PADDING, rawTop),
        Math.max(VIEWPORT_PADDING, vh - pickerH - VIEWPORT_PADDING),
    );

    const anchorCenterX = rect.left + rect.width / 2;
    const anchorCenterY = rect.top + rect.height / 2;
    const originX = anchorCenterX - left;
    const originY = anchorCenterY - top;

    return {
        left: `${Math.round(left)}px`,
        top: `${Math.round(top)}px`,
        transformOrigin: `${Math.round(originX)}px ${Math.round(originY)}px`,
    };
});

const clearScrollTimer = () => {
    if (scrollTimer !== null) {
        clearTimeout(scrollTimer);
        scrollTimer = null;
    }
};

const handleScroll = () => {
    if (!isScrolling.value) {
        isScrolling.value = true;
    }
    clearScrollTimer();
    scrollTimer = setTimeout(() => {
        isScrolling.value = false;
        scrollTimer = null;
    }, 120);
};

const handleOutsideAction = (event: Event) => {
    if (!visible.value) return;
    const target = event.target as Node | null;
    if (!target) return;
    if (pickerRef.value && pickerRef.value.contains(target)) return;
    if (triggerEl.value && triggerEl.value.contains(target)) return;
    emojiPicker.close();
};

const handleKeydown = (event: KeyboardEvent) => {
    if (event.key === 'Escape' && visible.value) {
        event.stopPropagation();
        emojiPicker.close();
    }
};

const addOutsideListeners = () => {
    if (listenersAttached) return;
    listenersAttached = true;
    window.addEventListener('pointerdown', handleOutsideAction, true);
    window.addEventListener('mousedown', handleOutsideAction, true);
    window.addEventListener('wheel', handleOutsideAction, { capture: true, passive: true });
    window.addEventListener('contextmenu', handleOutsideAction, true);
    window.addEventListener('keydown', handleKeydown, true);
};

const removeOutsideListeners = () => {
    if (!listenersAttached) return;
    listenersAttached = false;
    window.removeEventListener('pointerdown', handleOutsideAction, true);
    window.removeEventListener('mousedown', handleOutsideAction, true);
    window.removeEventListener('wheel', handleOutsideAction, true);
    window.removeEventListener('contextmenu', handleOutsideAction, true);
    window.removeEventListener('keydown', handleKeydown, true);
};

const cancelActiveAnimation = () => {
    if (activeAnimation) {
        const anim = activeAnimation;
        activeAnimation = null;
        anim.onfinish = null;
        anim.cancel();
    }
};

const cancelWarmup = () => {
    if (warmupTimer !== null) {
        clearTimeout(warmupTimer);
        warmupTimer = null;
    }
    if (warmupRaf1 !== null) {
        cancelAnimationFrame(warmupRaf1);
        warmupRaf1 = null;
    }
    if (warmupRaf2 !== null) {
        cancelAnimationFrame(warmupRaf2);
        warmupRaf2 = null;
    }
    isWarming.value = false;
};

const resetScroll = () => {
    if (pickerRef.value && pickerRef.value.scrollTop !== 0) {
        pickerRef.value.scrollTop = 0;
    }
};

const playEnterAnimation = () => {
    cancelActiveAnimation();
    const el = pickerRef.value;
    if (!el) return;
    activeAnimation = el.animate(
        [
            { opacity: 0, transform: 'translate3d(0, 0, 0) scale(0.86)' },
            { opacity: 1, transform: 'translate3d(0, 0, 0) scale(1)' },
        ],
        { duration: 180, easing: 'cubic-bezier(0.22, 1.15, 0.36, 1)' },
    );
    const anim = activeAnimation;
    anim.onfinish = () => {
        if (activeAnimation === anim) activeAnimation = null;
    };
};

const playLeaveAnimation = () => {
    cancelActiveAnimation();
    const el = pickerRef.value;
    if (!el) {
        isClosing.value = false;
        resetScroll();
        clearEmojiPickerDisplayState();
        return;
    }
    const anim = el.animate(
        [
            { opacity: 1, transform: 'translate3d(0, 0, 0) scale(1)' },
            { opacity: 0, transform: 'translate3d(0, 0, 0) scale(0.92)' },
        ],
        { duration: 120, easing: 'ease-in', fill: 'forwards' },
    );
    activeAnimation = anim;
    anim.onfinish = () => {
        if (activeAnimation !== anim) return;
        activeAnimation = null;
        isClosing.value = false;
        anim.cancel();
        resetScroll();
        clearEmojiPickerDisplayState();
    };
};

watch(
    visible,
    (open, wasOpen) => {
        if (open) {
            cancelWarmup();
            isClosing.value = false;
            addOutsideListeners();
        } else {
            removeOutsideListeners();
            clearScrollTimer();
            isScrolling.value = false;
            if (wasOpen) {
                isClosing.value = true;
            }
        }
    },
    { immediate: true },
);

watch(
    [visible, openSeq],
    ([isVisible, seq], [wasVisible, prevSeq]) => {
        if (isVisible && (!wasVisible || seq !== prevSeq)) {
            resetScroll();
            playEnterAnimation();
        } else if (!isVisible && wasVisible) {
            playLeaveAnimation();
        }
    },
    { flush: 'post' },
);

onMounted(() => {
    // 主窗口就绪后在视口底层静默绘制 2 帧：提前完成 191 个节点 Layout/Paint、
    // GPU 合成层建立及彩色 Emoji 字形栅格化缓存，保证首次点击呼出零卡顿。
    warmupTimer = setTimeout(() => {
        warmupTimer = null;
        if (isUnmounted || visible.value) return;
        isWarming.value = true;
        warmupRaf1 = requestAnimationFrame(() => {
            warmupRaf1 = null;
            warmupRaf2 = requestAnimationFrame(() => {
                warmupRaf2 = null;
                isWarming.value = false;
            });
        });
    }, 300);
});

onBeforeUnmount(() => {
    isUnmounted = true;
    cancelWarmup();
    cancelActiveAnimation();
    clearScrollTimer();
    removeOutsideListeners();
    isClosing.value = false;
    isScrolling.value = false;
    emojiPicker.close();
    clearEmojiPickerDisplayState();
});
</script>

<style scoped lang="scss">
.emoji-picker-backdrop {
    position: fixed;
    inset: 0;
    z-index: 2050;
    visibility: hidden;
    pointer-events: none;

    &.is-open {
        visibility: visible;

        .emoji-picker-container {
            pointer-events: auto;
            opacity: 1;
            transform: translate3d(0, 0, 0) scale(1);
            will-change: transform, opacity;
        }
    }

    &.is-closing {
        visibility: visible;

        .emoji-picker-container {
            pointer-events: none;
            will-change: transform, opacity;
        }
    }

    &.is-warming {
        z-index: -1;
        visibility: visible;
        pointer-events: none;

        .emoji-picker-container {
            pointer-events: none;
            opacity: 0.001;
            transform: scale(1);
        }
    }
}

.emoji-picker-container {
    position: fixed;
    background: $bg-card;
    border-radius: 8px;
    padding: 12px;
    width: calc(var(--emoji-picker-cell-size, 32px) * 8 + 6px * 7 + 34px);
    height: 260px;
    box-sizing: border-box;
    box-shadow: var(--shadow-md);
    border: 1px solid $color-border;
    overflow-y: auto;
    overscroll-behavior: contain;
    contain: layout style paint;
    -webkit-app-region: no-drag;
    opacity: 0;
    // 关闭空闲态不保留 translate3d / will-change，避免常驻未释放的超大 Emoji 滚动 GPU 瓦片
    transform: scale(0.86);

    /* Custom lightweight scrollbar */
    &::-webkit-scrollbar {
        width: 6px;
    }

    &::-webkit-scrollbar-thumb {
        background-color: var(--border-divider);
        border-radius: 3px;

        &:hover {
            background-color: var(--text-secondary);
        }
    }

    .emoji-list {
        display: grid;
        grid-template-columns: repeat(8, var(--emoji-picker-cell-size, 32px));
        gap: 6px;

        &.is-scrolling {
            pointer-events: none;
        }

        .emoji-item {
            display: flex;
            align-items: center;
            justify-content: center;
            font-family: "Segoe UI Emoji", "Apple Color Emoji", "Noto Color Emoji", sans-serif;
            font-size: var(--emoji-picker-font-size, 22px);
            line-height: 1;
            width: var(--emoji-picker-cell-size, 32px);
            height: var(--emoji-picker-cell-size, 32px);
            border-radius: 6px;
            cursor: pointer;
            user-select: none;

            /* 只过渡真正会变的两个属性。写 all 会让浏览器为这 191 个元素逐个跟踪
               每一项可动画属性，鼠标划过网格时样式重算成本被成倍放大 */
            transition: background-color 0.15s ease-out, transform 0.15s ease-out;

            &:hover {
                background-color: $bg-hover;
                transform: scale(1.15);
            }

            &:active {
                transform: scale(0.95);
            }
        }
    }
}
</style>
