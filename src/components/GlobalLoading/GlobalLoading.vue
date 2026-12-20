<template>
    <ModalBackground :visible="visible" :z-index="10001"
        :close-on-backdrop="false">
        <div class="loading-card scroll-bar-thin" role="status" :aria-label="text || '加载中'">
            <CusSpinner :text="text" />
        </div>
    </ModalBackground>
</template>

<script setup lang="ts">
import { ref } from 'vue';
import ModalBackground from '../ModalBackground/ModalBackground.vue';
import CusSpinner from '../CusSpinner.vue';

const visible = ref(false);
const text = ref('');

const open = (loadingText?: string) => {
    text.value = loadingText || '';
    visible.value = true;
};

const close = () => {
    visible.value = false;
};

defineExpose({ open, close });
</script>

<style lang="scss" scoped>
.loading-card {
    box-sizing: border-box;
    width: fit-content;
    min-width: min(var(--loading-card-width), 90vw);
    max-width: min(var(--dialog-width), 90vw);
    max-height: var(--modal-max-height);
    overflow: auto;
    padding: $spacing-lg $spacing-xl;
    border-radius: var(--radius-md);
    border: 1px solid $color-border;
    background: var(--surface-default);
    box-shadow: var(--shadow-card);
    text-align: center;
    overflow-wrap: anywhere;
}
</style>
