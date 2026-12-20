<template>
    <Transition name="dialog" @after-leave="emit('closed')">
        <div v-if="visible" class="modal-background-overlay" :style="{
            zIndex: zIndex,
            background: maskColor,
            backdropFilter: `blur(${blur})`
        }" @click="handleBackdropClick">
            <div class="modal-content-wrapper" @click.stop>
                <slot></slot>
            </div>
        </div>
    </Transition>
</template>

<script setup lang="ts">
// Compiler macros are auto-imported in <script setup>

interface Props {
    visible?: boolean;
    zIndex?: number;
    maskColor?: string;
    blur?: string;
    closeOnBackdrop?: boolean;
}

const props = withDefaults(defineProps<Props>(), {
    visible: false,
    zIndex: 1000,
    maskColor: 'var(--dialog-mask-color)',
    blur: 'var(--dialog-mask-blur)',
    closeOnBackdrop: true
});

const emit = defineEmits<{
    (e: 'close'): void;
    (e: 'closed'): void;
}>();

const handleBackdropClick = () => {
    if (props.closeOnBackdrop) {
        emit('close');
    }
};
</script>

<style lang="scss" scoped>
.modal-background-overlay {
    position: fixed;
    top: 0;
    left: 0;
    right: 0;
    bottom: 0;
    display: flex;
    align-items: center;
    justify-content: center;
    -webkit-app-region: no-drag;
}

.modal-content-wrapper {
    display: flex;
    align-items: center;
    justify-content: center;
    /* Ensure content maintains its own styling */
}

/* Animations */
.dialog-enter-active,
.dialog-leave-active {
    transition: opacity var(--dialog-transition);

    .modal-content-wrapper {
        transition: transform var(--dialog-transition);
    }
}

.dialog-enter-from,
.dialog-leave-to {
    opacity: 0;

    .modal-content-wrapper {
        transform: scale(var(--dialog-scale));
    }
}

</style>
