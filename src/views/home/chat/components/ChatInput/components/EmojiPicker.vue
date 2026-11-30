<template>
    <div v-if="hasOpened" v-show="visible" class="emoji-picker-overlay" @click.self="$emit('close')">
        <div class="emoji-picker-container" :style="positionStyle" @scroll.passive="handleScroll">
            <div class="emoji-list" :class="{ 'is-scrolling': isScrolling }">
                <span v-for="(emoji, index) in emojiList" :key="index" class="emoji-item" @click="onSelect(emoji)">
                    {{ emoji }}
                </span>
            </div>
        </div>
    </div>
</template>

<script setup lang="ts">
import { computed, onBeforeUnmount, ref, watch } from 'vue';

const props = defineProps<{
    visible: boolean;
    triggerRect: DOMRect | null;
}>();

const emit = defineEmits(['select', 'close']);

// 首次打开前不挂载，打开过之后就常驻 DOM，仅靠 v-show 切换显隐。
//
// 原来用 v-if，每次开关都要重建 191 个节点、重算样式、并重新栅格化 191 个彩色
// emoji 字形（Windows 上走 Segoe UI Emoji 的彩色字形，这步相当贵）——这是点开
// 表情框卡顿的主因。改成只付一次代价，之后开关就只是改一个 display。
const hasOpened = ref(false);
const isScrolling = ref(false);
let scrollTimer: ReturnType<typeof setTimeout> | null = null;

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

watch(
    () => props.visible,
    (v) => {
        if (v) {
            hasOpened.value = true;
        } else {
            clearScrollTimer();
            isScrolling.value = false;
        }
    },
    { immediate: true }
);

onBeforeUnmount(() => {
    clearScrollTimer();
});

// A lightweight list of frequently used emojis
const emojiList = [
    "😀", "😃", "😄", "😁", "😆", "😅", "😂", "🤣", "😊", "😇", "🙂", "🙃", "😉", "😌", "😍", "🥰",
    "😘", "😗", "😙", "😚", "😋", "😛", "😝", "😜", "🤪", "🤨", "🧐", "🤓", "😎", "🤩", "🥳", "😏",
    "😒", "😞", "😔", "😟", "😕", "🙁", "☹️", "😣", "😖", "😫", "😩", "🥺", "😢", "😭", "😤", "😠",
    "😡", "🤬", "🤯", "😳", "🥵", "🥶", "😱", "😨", "😰", "😥", "😓", "🤗", "🤔", "🤭", "🤫", "🤥",
    "😶", "😐", "😑", "😬", "🙄", "😯", "😦", "😧", "😮", "😲", "🥱", "😴", "🤤", "😪", "😵", "🤐",
    "🥴", "🤢", "🤮", "🤧", "😷", "🤒", "🤕", "🤑", "🤠", "😈", "👿", "👹", "👺", "🤡", "💩", "👻",
    "💀", "☠️", "👽", "👾", "🤖", "🎃", "😺", "😸", "😹", "😻", "😼", "😽", "🙀", "😿", "😾",
    "👋", "🤚", "🖐️", "✋", "🖖", "👌", "🤏", "✌️", "🤞", "🤟", "🤘", "🤙", "👈", "👉", "👆", "🖕", "👇",
    "☝️", "👍", "👎", "✊", "👊", "🤛", "🤜", "👏", "🙌", "👐", "🤲", "🤝", "🙏", "✍️", "💅", "🤳", "💪",
    "🧠", "🫀", "🫁", "🦷", "🦴", "👀", "👁️", "👅", "👄", "💋", "🩸",
    "❤️", "🧡", "💛", "💚", "💙", "💜", "🖤", "🤍", "🤎", "💔", "❣️", "💕", "💞", "💓", "💗",
    "💖", "💘", "💝", "💟",
    "🐶", "🐱", "🐭", "🐹", "🐰", "🦊", "🐻", "🐼", "🐻‍❄️", "🐨", "🐯", "🦁", "🐮", "🐷", "🐸", "🐵"
];

const positionStyle = computed(() => {
    if (!props.triggerRect) return {};

    const left = props.triggerRect.left;
    const bottom = window.innerHeight - props.triggerRect.top + 10;

    return {
        position: 'absolute' as const,
        left: `${left}px`,
        bottom: `${bottom}px`,
        zIndex: 2000
    };
});

const onSelect = (emoji: string) => {
    emit('select', emoji);
};
</script>

<style scoped lang="scss">
.emoji-picker-overlay {
    position: fixed;
    top: 0;
    left: 0;
    right: 0;
    bottom: 0;
    z-index: 1999;
}

.emoji-picker-container {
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
    contain: layout paint;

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
