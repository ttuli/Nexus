<template>
    <div v-if="stickers.length" class="sticker-grid">
        <button v-for="item in stickers" :key="item.packId + '/' + item.id" type="button"
            :aria-label="'发送' + item.name" :title="item.name"
            @mouseenter="active = item" @mouseleave="active = undefined"
            @focus="active = item" @blur="active = undefined"
            @click="emit('select', item)">
            <StickerRenderer :sticker="item" :size="STICKER_CONFIG.pickerSizePx"
                :play="playing && active === item" />
            <span class="label">{{ item.name }}</span>
        </button>
    </div>
    <div v-else class="empty">发送过的贴纸会显示在这里</div>
</template>

<script setup lang="ts">
import { shallowRef } from 'vue';
import type { StickerItem } from '@shared/types/sticker';
import { STICKER_CONFIG } from '@shared/config/sticker';
import StickerRenderer from '../StickerRenderer.vue';

defineProps<{ stickers: StickerItem[]; playing: boolean }>();
const emit = defineEmits<{ select: [item: StickerItem] }>();
const active = shallowRef<StickerItem>();
</script>

<style scoped lang="scss">
.sticker-grid {
    display: grid;
    grid-template-columns: repeat(4, minmax(0, 1fr));
    gap: $spacing-sm $spacing-xs;

    button {
        display: flex;
        flex-direction: column;
        align-items: center;
        gap: $spacing-xxs;
        padding: $spacing-xs;
        border: none;
        background: transparent;
        color: $color-text-secondary;
        border-radius: var(--radius-md);
        cursor: pointer;
        &:hover, &:focus-visible {
            background: $bg-hover;
            color: $color-text-primary;
        }
        &:focus-visible { outline: $spacing-xxs solid $color-primary; }
        &:active { background: $bg-active; }
    }

    .label {
        max-width: 100%;
        font-size: $font-size-sm;
        @include ellipsis;
    }
}

.empty {
    display: grid;
    place-items: center;
    height: 100%;
    color: $color-text-secondary;
    font-size: $font-size-compact;
}
</style>
