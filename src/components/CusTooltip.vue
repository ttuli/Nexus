<template>
    <el-tooltip
        :content="content"
        :placement="placement"
        :show-after="showAfter"
        :hide-after="hideAfter"
        :disabled="isDisabled"
        :persistent="false"
        :enterable="false"
        popper-class="cus-tooltip-popper"
    >
        <slot />
    </el-tooltip>
</template>

<script setup lang="ts">
import { computed } from 'vue';
import type { Placement } from 'element-plus';

interface Props {
    content?: string;
    placement?: Placement;
    showAfter?: number;
    hideAfter?: number;
    disabled?: boolean;
}

const props = withDefaults(defineProps<Props>(), {
    content: '',
    placement: 'top',
    showAfter: 500,
    hideAfter: 0,
    disabled: false,
});

const isDisabled = computed(() => props.disabled || !props.content);
</script>
