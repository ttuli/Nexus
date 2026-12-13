<template>
    <transition name="fade-reveal" @after-leave="handleAfterLeave">
        <div
            v-if="shouldRender"
            v-show="!finished"
            class="upload-mask"
            :class="[
                `is-${variant}`,
                { 'is-finishing': finished, 'can-cancel': canCancel }
            ]"
            :style="maskStyle"
        >
            <!-- 水位上涨样式（图片上传进度） -->
            <template v-if="variant === 'water'">
                <div class="water-veil-track">
                    <!-- 后层波浪（整片不透明纯色合并后由容器统一施加 opacity，消除遮罩与波浪交界横线） -->
                    <div class="water-layer is-back">
                        <div class="water-solid"></div>
                        <svg
                            class="water-wave-svg"
                            viewBox="0 0 240 28"
                            preserveAspectRatio="none"
                            aria-hidden="true"
                        >
                            <path
                                d="M 0 14 Q 30 30, 60 14 T 120 14 T 180 14 T 240 14 L 240 0 L 0 0 Z"
                                fill="#0a0f1c"
                            />
                        </svg>
                    </div>

                    <!-- 前层波浪 + 液面高光（共用同一水平位移动画，保证高光曲线与波浪零相位漂移） -->
                    <div class="water-front-group">
                        <div class="water-layer is-front">
                            <div class="water-solid"></div>
                            <svg
                                class="water-wave-svg"
                                viewBox="0 0 240 28"
                                preserveAspectRatio="none"
                                aria-hidden="true"
                            >
                                <path
                                    d="M 0 14 Q 30 28, 60 14 T 120 14 T 180 14 T 240 14 L 240 0 L 0 0 Z"
                                    fill="#0a0f1c"
                                />
                            </svg>
                        </div>
                        <svg
                            class="water-crest-svg"
                            viewBox="0 0 240 28"
                            preserveAspectRatio="none"
                            aria-hidden="true"
                        >
                            <defs>
                                <linearGradient :id="waterGlowId" x1="0" y1="0" x2="0" y2="1">
                                    <stop offset="0%" stop-color="currentColor" stop-opacity="0.34" />
                                    <stop offset="100%" stop-color="currentColor" stop-opacity="0" />
                                </linearGradient>
                            </defs>
                            <path
                                d="M 0 14 Q 30 28, 60 14 T 120 14 T 180 14 T 240 14 L 240 28 L 0 28 Z"
                                :fill="`url(#${waterGlowId})`"
                            />
                            <path
                                d="M 0 14 Q 30 28, 60 14 T 120 14 T 180 14 T 240 14"
                                fill="none"
                                stroke="rgba(255, 255, 255, 0.62)"
                                stroke-width="1.35"
                            />
                        </svg>
                    </div>
                </div>

                <div v-if="!indeterminate" class="water-badge">
                    <span class="water-progress-text">{{ clampedProgress }}%</span>
                    <div v-if="canCancel" class="water-cancel-btn">
                        <svg viewBox="0 0 24 24" fill="currentColor" width="16" height="16">
                            <path d="M19 6.41L17.59 5 12 10.59 6.41 5 5 6.41 10.59 12 5 17.59 6.41 19 12 13.41 17.59 19 19 17.59 13.41 12z" />
                        </svg>
                    </div>
                </div>
            </template>

            <!-- 环形进度样式（视频上传/下载等场景） -->
            <div v-else class="custom-progress" :class="{ 'can-cancel': canCancel }">
                <div class="progress-display">
                    <svg class="progress-ring" :class="{ 'is-spinning': indeterminate }" width="44" height="44">
                        <circle
                            class="ring-bg"
                            stroke="rgba(255,255,255,0.3)"
                            stroke-width="3"
                            fill="transparent"
                            r="18"
                            cx="22"
                            cy="22"
                        />
                        <circle
                            class="ring-progress"
                            stroke="#fff"
                            stroke-width="3"
                            fill="transparent"
                            :stroke-dasharray="113"
                            :stroke-dashoffset="indeterminate ? 85 : 113 - (clampedProgress / 100) * 113"
                            stroke-linecap="round"
                            r="18"
                            cx="22"
                            cy="22"
                        />
                    </svg>
                    <span v-if="!indeterminate" class="progress-text">{{ clampedProgress }}%</span>
                </div>
                <div v-if="canCancel" class="cancel-btn">
                    <svg viewBox="0 0 24 24" fill="currentColor" width="24" height="24">
                        <path d="M19 6.41L17.59 5 12 10.59 6.41 5 5 6.41 10.59 12 5 17.59 6.41 19 12 13.41 17.59 19 19 17.59 13.41 12z" />
                    </svg>
                </div>
            </div>
        </div>
    </transition>
</template>

<script lang="ts">
let waterGradientUid = 0;
</script>

<script setup lang="ts">
import { computed, ref, watch } from 'vue';

const props = withDefaults(defineProps<{
    finished: boolean;
    progress?: number;
    indeterminate?: boolean;
    canCancel?: boolean;
    variant?: 'ring' | 'water';
}>(), {
    progress: 0,
    indeterminate: false,
    canCancel: false,
    variant: 'ring',
});

const waterGlowId = `media-water-glow-${++waterGradientUid}`;

// 延迟挂载 + 退场后卸载：
// 1. 历史消息初始 finished=true 时零额外 DOM/SVG 开销；
// 2. 上传从 <100% 瞬间跳到 100% 且 finished=true 时，配合 v-show 仍能将 --water-progress 更新到 100，
//    让水位平滑升至顶边并伴随淡出，退场动画结束后再卸载 DOM。
const shouldRender = ref(!props.finished);
watch(() => props.finished, (fin) => {
    if (!fin) {
        shouldRender.value = true;
    }
});

const handleAfterLeave = () => {
    if (props.finished) {
        shouldRender.value = false;
    }
};

const clampedProgress = computed(() => {
    const raw = Number.isFinite(props.progress) ? props.progress : 0;
    return Math.max(0, Math.min(100, Math.round(raw)));
});

const maskStyle = computed(() => (
    props.variant === 'water'
        ? { '--water-progress': String(clampedProgress.value) }
        : undefined
));
</script>

<style scoped lang="scss">
.upload-mask {
    position: absolute;
    inset: 0;
    display: flex;
    align-items: center;
    justify-content: center;
    overflow: hidden;
    z-index: 10;

    &.is-ring {
        background-color: rgba(0, 0, 0, 0.282);
        clip-path: circle(100% at center);
        transition: clip-path 0.4s cubic-bezier(0.4, 0, 0.2, 1), opacity 0.4s ease;
    }

    &.is-water {
        background-color: transparent;
        pointer-events: none;

        &.can-cancel {
            pointer-events: auto;
        }

        .water-veil-track {
            position: absolute;
            inset: 0;
            // 随进度 0 -> 100 从底向顶平滑退去（同时把底部 28px 波浪带一并推出顶边）
            transform: translateY(calc(var(--water-progress, 0) * -1% - var(--water-progress, 0) * 0.28px));
            transition: transform 0.28s cubic-bezier(0.22, 1, 0.36, 1);
            will-change: transform;

            .water-front-group {
                position: absolute;
                top: 0;
                left: 0;
                width: 200%;
                height: calc(100% + 28px);
                animation: media-water-wave 2.2s linear infinite;
            }

            .water-layer {
                position: absolute;
                top: 0;
                left: 0;
                width: 100%;
                height: 100%;

                &.is-back {
                    width: 200%;
                    height: calc(100% + 28px);
                    opacity: 0.22;
                    animation: media-water-wave-rev 3.4s linear infinite;
                }

                &.is-front {
                    opacity: 0.36;
                }

                .water-solid {
                    position: absolute;
                    top: 0;
                    left: 0;
                    right: 0;
                    // 向下多铺 2px 与底部 28px SVG 纯色无缝合并，外层统一 opacity 既无暗线也无白缝
                    bottom: 26px;
                    background-color: #0a0f1c;
                }

                .water-wave-svg {
                    position: absolute;
                    left: 0;
                    right: 0;
                    bottom: 0;
                    width: 100%;
                    height: 28px;
                    display: block;
                }
            }

            .water-crest-svg {
                position: absolute;
                left: 0;
                right: 0;
                bottom: 0;
                width: 100%;
                height: 28px;
                display: block;
                color: $color-primary;
            }
        }

        .water-badge {
            position: relative;
            z-index: 2;
            min-width: 44px;
            height: 24px;
            padding: 0 9px;
            border-radius: 999px;
            background-color: rgba(10, 15, 28, 0.38);
            backdrop-filter: blur(4px);
            box-shadow: 0 2px 8px rgba(0, 0, 0, 0.2);
            display: inline-flex;
            align-items: center;
            justify-content: center;
            transition: transform 0.25s ease, opacity 0.25s ease;

            .water-progress-text {
                font-size: 12px;
                line-height: 1;
                font-weight: 600;
                font-variant-numeric: tabular-nums;
                color: #ffffff;
                text-shadow: 0 1px 2px rgba(0, 0, 0, 0.35);
                transition: opacity 0.2s ease;
            }

            .water-cancel-btn {
                position: absolute;
                inset: 0;
                display: flex;
                align-items: center;
                justify-content: center;
                color: #ffffff;
                opacity: 0;
                transition: opacity 0.2s ease;
            }
        }

        &.can-cancel:hover .water-badge {
            .water-progress-text {
                opacity: 0;
            }

            .water-cancel-btn {
                opacity: 1;
            }
        }
    }

    .custom-progress {
        position: relative;
        width: 44px;
        height: 44px;
        display: flex;
        align-items: center;
        justify-content: center;
        transition: opacity 0.3s ease, transform 0.3s cubic-bezier(0.4, 0, 0.2, 1);

        .progress-display {
            position: absolute;
            inset: 0;
            display: flex;
            align-items: center;
            justify-content: center;
            transition: opacity 0.2s ease;

            .progress-ring {
                transform: rotate(-90deg);

                &.is-spinning {
                    animation: media-progress-spin 1s linear infinite;
                }

                circle {
                    transition: stroke-dashoffset 0.2s linear;
                }
            }

            .progress-text {
                position: absolute;
                font-size: 11px;
                color: #fff;
                font-weight: 500;
                font-family: monospace;
            }
        }

        .cancel-btn {
            position: absolute;
            inset: 0;
            display: flex;
            align-items: center;
            justify-content: center;
            color: #fff;
            opacity: 0;
            transition: opacity 0.2s ease;
            border-radius: 50%;
            background-color: rgba(255, 255, 255, 0.2);
        }

        &.can-cancel:hover {
            .progress-display {
                opacity: 0;
            }

            .cancel-btn {
                opacity: 1;
            }
        }
    }

    &.is-finishing {
        opacity: 0;

        .custom-progress {
            opacity: 0;
            transform: scale(1.5);
        }
    }
}

@keyframes media-water-wave {
    from {
        transform: translateX(0);
    }

    to {
        transform: translateX(-50%);
    }
}

@keyframes media-water-wave-rev {
    from {
        transform: translateX(-50%);
    }

    to {
        transform: translateX(0);
    }
}

@keyframes media-progress-spin {
    from {
        transform: rotate(-90deg);
    }

    to {
        transform: rotate(270deg);
    }
}

.fade-reveal-enter-active,
.fade-reveal-leave-active {
    transition: opacity 0.35s ease;
}

.fade-reveal-enter-from,
.fade-reveal-leave-to {
    opacity: 0;

    .water-badge {
        transform: scale(0.92);
    }
}
</style>
