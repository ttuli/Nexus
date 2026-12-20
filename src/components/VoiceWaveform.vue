<template>
    <div ref="track" class="voice-wave" :class="{ live }" aria-hidden="true">
        <i v-for="(height, i) in bars" :key="i" :class="{ filled: live ? height >= 0 : i < progress * bars.length }"
            :style="{ height: Math.max(0, height * 100) + '%' }" />
    </div>
</template>

<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref } from 'vue';

const props = withDefaults(defineProps<{ levels: number[]; progress?: number; live?: boolean }>(), {
    progress: 0, live: false,
});
const track = ref<HTMLElement>();
const count = ref(1);
let observer: ResizeObserver | undefined;
onMounted(() => {
    observer = new ResizeObserver(([entry]) => {
        // 保持不同长度气泡和宽屏试听区的波形密度一致。
        const step = parseFloat(getComputedStyle(entry.target).getPropertyValue('--wave-step'));
        count.value = Math.max(1, Math.floor(entry.contentRect.width / step));
    });
    observer.observe(track.value!);
});
onBeforeUnmount(() => observer?.disconnect());

const bars = computed(() => {
    const values = props.levels;
    const n = count.value;
    return Array.from({ length: n }, (_, i) => {
        if (props.live) return values[values.length - n + i] ?? -1;
        const left = Math.floor(i * values.length / n);
        const right = Math.floor((i + 1) * values.length / n);
        if (right > left) return Math.max(...values.slice(left, right));
        return values[left] ?? 0;
    });
});
</script>

<style scoped lang="scss">
.voice-wave {
    --wave-step: #{$spacing-xs};
    display: flex;
    align-items: center;
    justify-content: space-around;
    height: $icon-size-lg;
    width: 100%;
    color: var(--voice-rest, var(--voice-wave-rest));

    i {
        width: $voice-bar-width;
        min-height: $voice-bar-width;
        border-radius: var(--radius-full);
        background: currentColor;
        transform: scaleX(0.84);
    }

    .filled { color: var(--voice-fill, var(--color-primary)); }

    &.live {
        --wave-step: #{$voice-bar-width + $spacing-xxs};
        --voice-fill: var(--color-error);
        color: var(--voice-wave-empty);
        height: $icon-size-xl;
    }
}
</style>
