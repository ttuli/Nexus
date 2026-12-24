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
                @click.stop
                @mousedown.prevent
            >
                <header class="picker-title">
                    <strong>{{ isEmoji ? 'Emoji' : currentPack?.name || '最近使用' }}</strong>
                </header>
                <div ref="scrollRef" class="picker-scroll" @scroll.passive="handleScroll">
                    <div v-show="isEmoji" class="emoji-list" :class="{ 'is-scrolling': isScrolling }">
                        <button v-for="(emoji, index) in emojiList" :key="index" type="button"
                            class="emoji-item" @click="selectEmoji(emoji)">
                            {{ emoji }}
                        </button>
                    </div>
                    <StickerGrid v-if="!isEmoji && (visible || isClosing)" :stickers="stickers"
                        :playing="visible && !isScrolling" @select="selectSticker" />
                </div>
                <nav v-if="showTabs" class="picker-tabs" aria-label="表情分类">
                    <button type="button" :aria-pressed="tab === 'recent'" @click="tab = 'recent'">
                        <History class="app-icon app-icon--sm" />最近
                    </button>
                    <button type="button" :aria-pressed="isEmoji" @click="tab = 'emoji'">
                        <Smileys class="app-icon app-icon--sm" />Emoji
                    </button>
                    <button v-for="pack in stickerPacks" :key="pack.id" type="button"
                        :aria-pressed="currentPack === pack" :title="pack.name" @click="tab = 'pack:' + pack.id">
                        <img :src="pack.cover" alt="" draggable="false" />
                        <span>{{ pack.name }}</span>
                    </button>
                </nav>
            </div>
        </div>
    </Teleport>
</template>

<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue';
import { History, Smileys } from 'reicon-vue';
import { EMOJI_UI_CONFIG } from '@shared/config/message';
import { stickerPacks } from '@/src/services/stickerService';
import { useStickerStore } from '@/src/store/sticker';
import StickerGrid from './StickerGrid.vue';
import {
    clearEmojiPickerDisplayState,
    emojiPicker,
    emojiPickerState,
    selectEmoji,
    selectSticker,
} from './index';

const { visible, anchorRect, triggerEl, openSeq } = emojiPickerState;

const store = useStickerStore();
const tab = ref('emoji');
const showTabs = ref(false);
const isEmoji = computed(() => tab.value === 'emoji');
const currentPack = computed(() => stickerPacks.find(pack => 'pack:' + pack.id === tab.value));
const stickers = computed(() => currentPack.value?.stickers ?? store.recent);
const scrollRef = ref<HTMLElement>();
const { pickerViewportPaddingPx: VIEWPORT_PADDING, pickerAnchorGapPx: ANCHOR_GAP } = EMOJI_UI_CONFIG;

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
    const pickerW = Math.min(EMOJI_UI_CONFIG.pickerWidthPx, vw - 2 * VIEWPORT_PADDING);
    const maxHeight = Math.min(EMOJI_UI_CONFIG.pickerHeightPx, vh - 2 * VIEWPORT_PADDING);
    const rect = anchorRect.value;

    if (!rect) {
        return {
            width: pickerW + 'px',
            height: maxHeight + 'px',
            left: `${Math.round(Math.max(VIEWPORT_PADDING, (vw - pickerW) / 2))}px`,
            top: `${Math.round(Math.max(VIEWPORT_PADDING, (vh - maxHeight) / 2))}px`,
            transformOrigin: 'center center',
        };
    }

    const left = Math.min(
        Math.max(VIEWPORT_PADDING, rect.left),
        Math.max(VIEWPORT_PADDING, vw - pickerW - VIEWPORT_PADDING),
    );

    // 矮窗口和拉高的输入区可能两侧都放不下完整面板，选择空间大的一侧滚动展示。
    const above = rect.top - ANCHOR_GAP - VIEWPORT_PADDING;
    const below = vh - rect.bottom - ANCHOR_GAP - VIEWPORT_PADDING;
    const placeAbove = above >= maxHeight || above >= below;
    const pickerH = Math.min(maxHeight, Math.max(above, below));
    const rawTop = placeAbove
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
        width: pickerW + 'px',
        height: pickerH + 'px',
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
    }, EMOJI_UI_CONFIG.pickerScrollIdleMs);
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

const handleResize = () => {
    const trigger = triggerEl.value;
    if (trigger) anchorRect.value = trigger.getBoundingClientRect();
    else emojiPicker.close();
};

const addOutsideListeners = () => {
    if (listenersAttached) return;
    listenersAttached = true;
    window.addEventListener('pointerdown', handleOutsideAction, true);
    window.addEventListener('mousedown', handleOutsideAction, true);
    window.addEventListener('wheel', handleOutsideAction, { capture: true, passive: true });
    window.addEventListener('contextmenu', handleOutsideAction, true);
    window.addEventListener('keydown', handleKeydown, true);
    window.addEventListener('resize', handleResize);
};

const removeOutsideListeners = () => {
    if (!listenersAttached) return;
    listenersAttached = false;
    window.removeEventListener('pointerdown', handleOutsideAction, true);
    window.removeEventListener('mousedown', handleOutsideAction, true);
    window.removeEventListener('wheel', handleOutsideAction, true);
    window.removeEventListener('contextmenu', handleOutsideAction, true);
    window.removeEventListener('keydown', handleKeydown, true);
    window.removeEventListener('resize', handleResize);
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
    if (scrollRef.value) scrollRef.value.scrollTop = 0;
};

watch(tab, resetScroll);
watch(openSeq, () => {
    // 关闭时回调先清空，保留当前分类直到离场完成。
    showTabs.value = !!emojiPickerState.onSelectSticker.value && stickerPacks.length > 0;
    if (!showTabs.value) tab.value = 'emoji';
});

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
    display: flex;
    flex-direction: column;
    color: $color-text-primary;
    background: var(--surface-default);
    border-radius: var(--radius-lg);
    box-sizing: border-box;
    box-shadow: var(--shadow-card);
    border: 1px solid $color-border;
    overflow: hidden;
    contain: layout style paint;
    -webkit-app-region: no-drag;
    opacity: 0;
    // 关闭空闲态不保留 translate3d / will-change，避免常驻未释放的超大 Emoji 滚动 GPU 瓦片
    transform: scale(0.86);

    button {
        background: transparent;
        border: none;
        padding: 0;
        cursor: pointer;
        color: inherit;
        &:focus-visible { outline: $spacing-xxs solid $color-primary; }
    }
}

.picker-title {
    display: flex;
    align-items: center;
    justify-content: space-between;
    padding: $spacing-base $spacing-md $spacing-sm;
    gap: $spacing-sm;
    font-size: $font-size-sm;
    color: $color-text-secondary;

    strong {
        @include ellipsis;
        font-weight: $font-weight-semibold;
        color: $color-text-title;
        font-size: $font-size-compact;
    }
    span { flex: none; }
}

.picker-tabs {
    flex: none;
    display: flex;
    gap: $spacing-xs;
    padding: $spacing-tight $spacing-base;
    border-top: 1px solid $color-border-divider;
    overflow-x: auto;
    overscroll-behavior: contain;

    button {
        flex: none;
        display: flex;
        justify-content: center;
        align-items: center;
        gap: $spacing-xs;
        padding: 0 $spacing-compact;
        height: $spacing-xl;
        max-width: 50%;
        font-size: $font-size-sm;
        border-radius: var(--radius-md);
        &:hover { background: $bg-hover; }
        &[aria-pressed="true"] {
            background: $color-primary-bg;
            color: $color-text-title;
            box-shadow: inset 0 (-$spacing-xxs) $color-primary;
            font-weight: $font-weight-semibold;
        }
        img { width: $icon-size-lg; height: $icon-size-lg; }
        span { @include ellipsis; }
    }
}

.picker-scroll {
    flex: 1;
    padding: $spacing-xs $spacing-base $spacing-base;
    overflow-y: auto;
    overscroll-behavior: contain;

    /* Custom lightweight scrollbar */
    &::-webkit-scrollbar {
        width: $spacing-tight;
    }

    &::-webkit-scrollbar-thumb {
        background-color: var(--border-divider);
        border-radius: var(--radius-full);

        &:hover {
            background-color: var(--text-secondary);
        }
    }

    .emoji-list {
        display: grid;
        grid-template-columns: repeat(auto-fit, var(--emoji-picker-cell-size));
        justify-content: space-between;
        gap: $spacing-tight;

        &.is-scrolling {
            pointer-events: none;
        }

        .emoji-item {
            display: flex;
            align-items: center;
            justify-content: center;
            font-family: "Segoe UI Emoji", "Apple Color Emoji", "Noto Color Emoji", sans-serif;
            font-size: var(--emoji-picker-font-size);
            line-height: 1;
            width: var(--emoji-picker-cell-size);
            height: var(--emoji-picker-cell-size);
            border-radius: var(--radius-md);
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
