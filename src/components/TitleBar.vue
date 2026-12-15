<template>
    <div class="title-bar-container" :class="{ dark: isDark }">
        <div class="center-content">
            <span class="title-content" v-if="props.title">{{ props.title }}</span>
            <Transition name="status-fade">
                <div class="connection-status"
                    v-if="showConnectionStatus && wsState !== ConnectionState.CONNECTED && wsState !== ConnectionState.UNRECOGNIZED">
                    <div class="status-pill loading"
                        v-if="wsState === ConnectionState.CONNECTING || wsState === ConnectionState.RECONNECTING">
                        <span class="spinner"></span>
                        <span class="text">{{ wsState === ConnectionState.RECONNECTING ? '正在重连…' : '正在连接…' }}</span>
                    </div>
                    <div class="status-pill error" v-else>
                        <WifiOff class="status-icon app-icon app-icon--xs" />
                        <span class="text">网络已断开</span>
                    </div>
                </div>
            </Transition>
        </div>
        <button class="min-btn" @click="onMin" v-if="needMin">
            <Minus class="app-icon app-icon--xs" />
        </button>
        <button v-if="needMax" class="max-btn" @click="onMax">
            <ExitFullscreenSquare class="app-icon app-icon--xs" v-if="isMax" />
            <AspectRatioSquare class="app-icon app-icon--xs" v-else />
        </button>
        <button class="close-btn" @click="handleClose">
            <X class="app-icon app-icon--xs" />
        </button>
    </div>
</template>

<script lang="ts" setup>
import { Minus, AspectRatioSquare, ExitFullscreenSquare, X, WifiOff } from 'reicon-vue';
import { onMounted, onUnmounted, ref, computed } from 'vue';
import { windowService, websocketService } from '@/src/services';
import { ConnectionState } from '@shared/types';
import { isDarkTheme } from '@/src/composables/useTheme';

const props = withDefaults(
    defineProps<{
        height?: string
        needMin?: boolean
        needMax?: boolean
        title?: string
        theme?: 'dark' | 'light' | 'auto'
        /** 仅主窗口标题栏需要显示全局 WebSocket 连接状态提示 */
        showConnectionStatus?: boolean
        beforeClose?: () => boolean | Promise<boolean>
    }>(),
    {
        height: '35px',
        needMin: true,
        needMax: false,
        title: '',
        theme: 'auto',
        showConnectionStatus: false,
        beforeClose: undefined
    }
)
const isMax = ref(false)
const wsState = ref(ConnectionState.UNRECOGNIZED)
let unbindWsState: (() => void) | null = null

const isDark = computed(() => {
    if (props.theme === 'dark') return true
    if (props.theme === 'light') return false
    return isDarkTheme.value
})

const onMin = () => {
    windowService.minimize()
}
const onMax = () => {
    windowService.maximize()
}
const handleClose = async () => {
    if (props.beforeClose) {
        const allowClose = await props.beforeClose()
        if (!allowClose) return
    }
    windowService.close()
}

onMounted(() => {
    windowService.onWindowState((state) => {
        isMax.value = state === 'maximized'
    })
    if (props.showConnectionStatus) {
        unbindWsState = websocketService.onStateChange((state) => {
            wsState.value = state
        })
    }
})

onUnmounted(() => {
    unbindWsState?.()
    unbindWsState = null
})
</script>

<style lang="scss" scoped>
.title-bar-container {
    position: relative;
    top: 0;
    left: 0;
    width: 100%;
    height: v-bind('props.height');
    display: flex;
    flex-direction: row;
    justify-content: flex-end;
    pointer-events: none;
    background-color: transparent;
    -webkit-app-region: drag;

    .center-content {
        position: absolute;
        top: 50%;
        left: 50%;
        transform: translate(-50%, -50%);
        display: flex;
        align-items: center;
        gap: 8px;
        max-width: 50%;
        pointer-events: none;
        justify-content: center;

        .title-content {
            font-size: 16px;
            color: $color-text-primary;
            white-space: nowrap;
            overflow: hidden;
            text-overflow: ellipsis;
            min-width: 0;
            flex-shrink: 1;
        }

        .connection-status {
            display: flex;
            align-items: center;
            flex-shrink: 0;

            .status-pill {
                display: inline-flex;
                align-items: center;
                gap: 6px;
                height: 22px;
                padding: 0 10px;
                border-radius: 999px;
                font-size: 11px;
                font-weight: 500;
                line-height: 1;
                letter-spacing: 0.01em;
                box-shadow: 0 1px 4px rgba(0, 0, 0, 0.06);

                &.loading {
                    background-color: rgba(var(--color-primary-rgb), 0.1);
                    border: 1px solid rgba(var(--color-primary-rgb), 0.22);
                    color: $color-primary;

                    .spinner {
                        width: 11px;
                        height: 11px;
                        border: 1.75px solid currentColor;
                        border-top-color: transparent;
                        border-radius: 50%;
                        animation: spin 0.9s linear infinite;
                    }
                }

                &.error {
                    background-color: rgba(255, 77, 79, 0.1);
                    border: 1px solid rgba(255, 77, 79, 0.24);
                    color: #ff4d4f;

                    .status-icon {
                        width: 12px;
                        height: 12px;
                        flex-shrink: 0;
                    }
                }
            }
        }
    }

    .status-fade-enter-active,
    .status-fade-leave-active {
        transition: opacity 0.2s ease, transform 0.2s ease;
    }

    .status-fade-enter-from,
    .status-fade-leave-to {
        opacity: 0;
        transform: translateY(-2px);
    }

    @keyframes spin {
        to {
            transform: rotate(360deg);
        }
    }

    button {
        width: v-bind('props.height');
        height: v-bind('props.height');
        border: none;
        background-color: transparent;
        color: var(--text-primary);
        cursor: pointer;
        transition: all 0.3s ease;
        -webkit-app-region: no-drag;
        pointer-events: auto;
        display: flex;
        align-items: center;
        justify-content: center;

    }

    .close-btn {
        &:hover {
            background-color: red;
            color: #ffffff;
        }

        &:hover:active {
            background-color: #cc0000; // red 变暗 10%
            color: #ffffff;
        }
    }

    .max-btn,
    .min-btn {
        &:hover {
            background-color: rgba(163, 163, 163, 0.305);
        }

        &:hover:active {
            background-color: rgba(140, 140, 140, 0.305); // 变暗 10%
        }
    }
}

.title-bar-container.dark {
    .title-content {
        color: #e2e8f0; // Force white/light text when theme is dark
    }

    button {
        color: #e2e8f0;
    }

    .close-btn {
        &:hover {
            color: #ffffff;
        }
    }

    .center-content {
        .connection-status {
            .status-pill {
                box-shadow: 0 2px 6px rgba(0, 0, 0, 0.22);

                &.loading {
                    background-color: rgba(var(--color-primary-rgb), 0.14);
                    border-color: rgba(var(--color-primary-rgb), 0.28);
                    color: var(--color-primary-light, #69c0ff);
                }

                &.error {
                    background-color: rgba(255, 77, 79, 0.16);
                    border-color: rgba(255, 77, 79, 0.32);
                    color: #ff7875;
                }
            }
        }
    }

    .max-btn,
    .min-btn {
        &:hover {
            background-color: rgba(255, 255, 255, 0.1);
        }

        &:hover:active {
            background-color: rgba(255, 255, 255, 0.2);
        }
    }
}
</style>