<template>
  <div class="heroui-spinner-container">
    <div class="spinner-wrapper">
      <i class="spinner-ring ring-ease"></i>
      <i class="spinner-ring ring-linear"></i>
    </div>
    <div v-if="text" class="spinner-label">{{ text }}</div>
  </div>
</template>

<script setup lang="ts">
defineProps<{
  text?: string;
}>();
</script>

<style lang="scss" scoped>
.heroui-spinner-container {
  display: inline-flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: $spacing-sm;
  max-width: 100%;

  .spinner-wrapper {
    position: relative;
    display: flex;
    width: var(--spinner-size);
    height: var(--spinner-size);

    .spinner-ring {
      position: absolute;
      width: 100%;
      height: 100%;
      border-radius: var(--radius-full);
      border: var(--spinner-stroke) solid transparent;
      border-bottom-color: $color-primary; // Using project primary color
      box-sizing: border-box;

      &.ring-ease {
        border-style: solid;
        animation: spinner-spin var(--spinner-duration) var(--spinner-easing) infinite;
      }

      &.ring-linear {
        border-style: dotted;
        animation: spinner-spin var(--spinner-duration) linear infinite;
        opacity: 0.75;
      }
    }
  }

  .spinner-label {
    font-size: $font-size-base;
    color: $color-text-secondary;
    font-weight: $font-weight-medium;
    max-width: 100%;
  }
}

@keyframes spinner-spin {
  0% {
    transform: rotate(0deg);
  }
  100% {
    transform: rotate(360deg);
  }
}
</style>
