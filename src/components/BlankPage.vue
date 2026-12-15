<template>
    <div class="blank-page">
        <img :src="BlankIcon" alt="" class="icon">
    </div>
</template>

<script lang="ts" setup>
import { APP_ICON } from '@shared/config/constants'
import { publicUrl } from '@/src/utils/resourceUrl'

const BlankIcon = publicUrl(APP_ICON.decolor)

defineOptions({ name: 'BlankPage' })
</script>

<style scoped lang="scss">
.blank-page {
    display: flex;
    flex-direction: column;
    justify-content: center;
    align-items: center;
    height: 100%;
    width: 100%;
    background: var(--bg-blank);
    color: $color-text-placeholder;
    -webkit-app-region: no-drag;

    .icon {
        width: 200px;
        height: 200px;
        opacity: var(--blank-icon-opacity);
        filter: var(--blank-icon-filter);
        pointer-events: none;
    }
}
</style>
