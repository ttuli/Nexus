<template>
    <span ref="root" class="sticker" :style="{ width: size + 'px', height: size + 'px' }">
        <img v-if="!previewFailed" :src="src" :alt="sticker.name" draggable="false" decoding="async"
            @error="onError" />
        <span v-else>{{ STICKER_CONFIG.summaryPrefix }}{{ sticker.name }}</span>
    </span>
</template>

<script lang="ts">
// 一个窗口共享可见性监听，最后一张贴纸卸载时释放。
const targets = new Map<Element, (visible: boolean) => void>();
let observer: IntersectionObserver | undefined;
const motion = window.matchMedia('(prefers-reduced-motion: reduce)');
const allowMotion = ref(false);
function updateMotion() {
    allowMotion.value = !document.hidden && !motion.matches;
}
</script>

<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue';
import { STICKER_CONFIG } from '@shared/config/sticker';
import type { StickerItem } from '@shared/types/sticker';

const props = withDefaults(defineProps<{
    sticker: StickerItem;
    size?: number;
    /** 面板中仅对悬停或键盘选中的贴纸开启播放。 */
    play?: boolean;
}>(), { size: STICKER_CONFIG.messageSizePx, play: true });

const root = ref<HTMLElement>();
const inView = ref(false);
const animationFailed = ref(false);
const previewFailed = ref(false);
const src = computed(() => props.play && inView.value && allowMotion.value && !animationFailed.value
    ? props.sticker.src : props.sticker.preview);

watch(() => props.sticker, () => {
    animationFailed.value = false;
    previewFailed.value = false;
});

function onError(event: Event) {
    const img = event.target as HTMLImageElement;
    if (img.getAttribute('src') === props.sticker.src) animationFailed.value = true;
    else previewFailed.value = true;
}

onMounted(() => {
    if (!root.value) return;
    if (!observer) {
        updateMotion();
        document.addEventListener('visibilitychange', updateMotion);
        motion.addEventListener('change', updateMotion);
        observer = new IntersectionObserver(entries => {
            for (const entry of entries) targets.get(entry.target)?.(entry.isIntersecting);
        });
    }
    targets.set(root.value, visible => { inView.value = visible; });
    observer.observe(root.value);
});

onBeforeUnmount(() => {
    if (!root.value) return;
    observer?.unobserve(root.value);
    targets.delete(root.value);
    if (!targets.size) {
        observer?.disconnect();
        observer = undefined;
        document.removeEventListener('visibilitychange', updateMotion);
        motion.removeEventListener('change', updateMotion);
    }
});
</script>

<style scoped lang="scss">
.sticker {
    display: grid;
    place-items: center;
    max-width: 100%;
    user-select: none;
    color: $color-text-primary;
    font-size: $font-size-sm;
    img {
        width: 100%;
        height: 100%;
        object-fit: contain;
        pointer-events: none;
    }
}
</style>
