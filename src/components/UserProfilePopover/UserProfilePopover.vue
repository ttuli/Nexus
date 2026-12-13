<template>
    <Teleport to="body">
        <div
            class="user-popover-backdrop"
            :class="{ 'is-open': visible, 'is-closing': isClosing, 'is-warming': isWarming }"
            :inert="!visible"
            @mousedown.self="userProfilePopover.close()"
            @wheel.self.passive="userProfilePopover.close()"
            @contextmenu.self.prevent="userProfilePopover.close()"
        >
            <div
                ref="cardRef"
                class="user-profile-popover"
                :style="cardStyle"
                role="dialog"
                aria-modal="false"
                @click.stop
            >
                <!-- 顶部封面背景 + 头像 + 基本信息 -->
                <div class="popover-header">
                    <img :src="coverSrc" alt="" class="header-cover" draggable="false" @error="handleCoverError" />
                    <div class="header-scrim"></div>
                    <div class="header-content">
                        <Avatar
                            :uid="uid"
                            type="user"
                            width="54px"
                            height="54px"
                            radius="50%"
                            class="popover-avatar"
                        />
                        <div class="user-meta">
                            <div class="name-row">
                                <span class="user-name" :title="displayName">{{ displayName }}</span>
                                <Male
                                    v-show="userInfo?.gender === ImTypes.Gender.GENDER_MALE"
                                    class="gender-icon male app-icon app-icon--xs"
                                />
                                <Female
                                    v-show="userInfo?.gender === ImTypes.Gender.GENDER_FEMALE"
                                    class="gender-icon female app-icon app-icon--xs"
                                />
                            </div>
                            <CusTooltip :disabled="!visible" content="点击复制 ID" placement="top">
                                <button type="button" class="uid-btn" @click.stop="copyId">
                                    <span>ID: {{ uid }}</span>
                                    <Copy class="copy-icon" />
                                </button>
                            </CusTooltip>
                            <div
                                v-show="Boolean(userInfo?.personal_signature)"
                                class="signature"
                                :title="userInfo?.personal_signature || ''"
                            >
                                {{ userInfo?.personal_signature }}
                            </div>
                        </div>
                    </div>
                </div>

                <!-- 底部操作区：自己不显示；好友显示发信息/语音/@；非好友显示加好友/@ -->
                <div v-show="!isSelf" class="popover-actions">
                    <button v-show="isFriend" type="button" class="action-btn" @click="triggerPopoverMessage">
                        <MessageDots class="action-icon" />
                        <span class="action-label">发信息</span>
                    </button>
                    <button v-show="isFriend" type="button" class="action-btn" @click="triggerPopoverCall">
                        <CallCalling class="action-icon" />
                        <span class="action-label">语音</span>
                    </button>
                    <button
                        v-show="!isFriend"
                        type="button"
                        class="action-btn"
                        :class="{ 'is-disabled': isApplying }"
                        :disabled="isApplying"
                        @click="triggerPopoverAddFriend"
                    >
                        <UserCheck v-show="isApplying" class="action-icon" />
                        <UserAdd v-show="!isApplying" class="action-icon" />
                        <span class="action-label">{{ isApplying ? '等待验证' : '加好友' }}</span>
                    </button>

                    <button
                        v-show="showMention"
                        type="button"
                        class="action-btn"
                        :class="{ 'is-disabled': disableMention }"
                        :disabled="disableMention"
                        @click="triggerPopoverMention(displayName)"
                    >
                        <At class="action-icon" />
                        <span class="action-label">@TA</span>
                    </button>
                </div>
            </div>
        </div>
    </Teleport>
</template>

<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue';
import { At, CallCalling, Copy, Female, Male, MessageDots, UserAdd, UserCheck } from 'reicon-vue';
import { ImTypes } from '@shared/types';
import { CACHE_CONFIG } from '@shared/config/storage';
import { useUserStore } from '@/src/store/user';
import { useFriendActions } from '@/src/composables/useFriendActions';
import { useUserCover } from '@/src/composables/useUserCover';
import { createGroupNameResolver } from '@/src/utils/displayName';
import { copyToClipboard } from '@/src/utils/clipboard';
import {
    clearUserProfilePopoverDisplayState,
    triggerPopoverAddFriend,
    triggerPopoverCall,
    triggerPopoverMention,
    triggerPopoverMessage,
    userProfilePopover,
    userProfilePopoverState,
} from './index';

const {
    visible,
    uid,
    anchorRect,
    groupId,
    showMention,
    disableMention,
    openSeq,
} = userProfilePopoverState;

const CARD_WIDTH = 288;
const VIEWPORT_PADDING = 12;
const ANCHOR_GAP = 10;

const userStore = useUserStore();
const { refreshUserInfoIfStale } = useFriendActions();
const cardRef = ref<HTMLElement | null>(null);
const isClosing = ref(false);
const isWarming = ref(false);

let activeAnimation: Animation | null = null;
let warmupTimer: ReturnType<typeof setTimeout> | null = null;
let warmupRaf1: number | null = null;
let warmupRaf2: number | null = null;
let isUnmounted = false;

const userInfo = computed(() => userStore.getUser(uid.value));
const { coverSrc, handleCoverError } = useUserCover(() => userInfo.value?.background);
const isSelf = computed(() => uid.value > 0 && uid.value === userStore.getUserID());
const isFriend = computed(() => uid.value > 0 && userStore.isFriend(uid.value));
const isApplying = computed(() => !isFriend.value && userStore.isFriendRequest(uid.value));

const displayName = computed(() => {
    if (!uid.value) return '';
    return createGroupNameResolver(groupId.value)(uid.value) || `用户${uid.value}`;
});

const estimatedCardHeight = computed(() => (isSelf.value ? 104 : 184));

const cardStyle = computed(() => {
    const vw = typeof window !== 'undefined' ? window.innerWidth : 1000;
    const vh = typeof window !== 'undefined' ? window.innerHeight : 800;
    const rect = anchorRect.value;

    if (!rect) {
        return {
            left: `${Math.max(VIEWPORT_PADDING, (vw - CARD_WIDTH) / 2)}px`,
            top: `${Math.max(VIEWPORT_PADDING, (vh - estimatedCardHeight.value) / 2)}px`,
            transformOrigin: 'center center',
        };
    }

    const canPlaceRight = rect.right + ANCHOR_GAP + CARD_WIDTH + VIEWPORT_PADDING <= vw;
    const rawLeft = canPlaceRight
        ? rect.right + ANCHOR_GAP
        : rect.left - CARD_WIDTH - ANCHOR_GAP;
    const left = Math.min(
        Math.max(VIEWPORT_PADDING, rawLeft),
        Math.max(VIEWPORT_PADDING, vw - CARD_WIDTH - VIEWPORT_PADDING),
    );

    const cardH = estimatedCardHeight.value;
    const top = Math.min(
        Math.max(VIEWPORT_PADDING, rect.top),
        Math.max(VIEWPORT_PADDING, vh - cardH - VIEWPORT_PADDING),
    );

    // 缩放锚点指向被点击头像中心，呈现「从头像位置由小到大弹出」的效果
    const anchorCenterX = rect.left + rect.width / 2;
    const anchorCenterY = rect.top + rect.height / 2;
    const originX = anchorCenterX - left;
    const originY = anchorCenterY - top;

    return {
        left: `${Math.round(left)}px`,
        top: `${Math.round(top)}px`,
        transformOrigin: `${Math.round(originX)}px ${Math.round(originY)}px`,
    };
});

const copyId = () => {
    if (!uid.value) return;
    void copyToClipboard(String(uid.value), { successMsg: '用户 ID 已复制' });
};

const handleKeydown = (event: KeyboardEvent) => {
    if (event.key === 'Escape' && visible.value) {
        event.stopPropagation();
        userProfilePopover.close();
    }
};

const cancelActiveAnimation = () => {
    if (activeAnimation) {
        const anim = activeAnimation;
        activeAnimation = null;
        anim.onfinish = null;
        anim.cancel();
    }
};

const cancelWarmup = () => {
    if (warmupTimer !== null) {
        clearTimeout(warmupTimer);
        warmupTimer = null;
    }
    if (warmupRaf1 !== null) {
        cancelAnimationFrame(warmupRaf1);
        warmupRaf1 = null;
    }
    if (warmupRaf2 !== null) {
        cancelAnimationFrame(warmupRaf2);
        warmupRaf2 = null;
    }
    isWarming.value = false;
};

const playEnterAnimation = () => {
    cancelActiveAnimation();
    const el = cardRef.value;
    if (!el) return;
    activeAnimation = el.animate(
        [
            { opacity: 0, transform: 'translate3d(0, 0, 0) scale(0.72)' },
            { opacity: 1, transform: 'translate3d(0, 0, 0) scale(1)' },
        ],
        { duration: 220, easing: 'cubic-bezier(0.22, 1.18, 0.36, 1)' },
    );
    const anim = activeAnimation;
    anim.onfinish = () => {
        if (activeAnimation === anim) activeAnimation = null;
    };
};

const playLeaveAnimation = () => {
    cancelActiveAnimation();
    const el = cardRef.value;
    if (!el) {
        isClosing.value = false;
        clearUserProfilePopoverDisplayState();
        return;
    }
    const anim = el.animate(
        [
            { opacity: 1, transform: 'translate3d(0, 0, 0) scale(1)' },
            { opacity: 0, transform: 'translate3d(0, 0, 0) scale(0.84)' },
        ],
        { duration: 140, easing: 'ease-in', fill: 'forwards' },
    );
    activeAnimation = anim;
    anim.onfinish = () => {
        if (activeAnimation !== anim) return;
        activeAnimation = null;
        isClosing.value = false;
        anim.cancel();
        clearUserProfilePopoverDisplayState();
    };
};

watch([visible, uid], ([isOpen, targetUid]) => {
    if (isOpen && targetUid > 0) {
        void refreshUserInfoIfStale(targetUid, CACHE_CONFIG.userRefreshCooldownMs.activeView);
    }
});

watch(
    visible,
    (open, wasOpen) => {
        if (open) {
            cancelWarmup();
            isClosing.value = false;
            window.addEventListener('keydown', handleKeydown, true);
        } else {
            window.removeEventListener('keydown', handleKeydown, true);
            if (wasOpen) {
                isClosing.value = true;
            }
        }
    },
    { immediate: true },
);

watch(
    [visible, openSeq],
    ([isVisible, seq], [wasVisible, prevSeq]) => {
        if (isVisible && (!wasVisible || seq !== prevSeq)) {
            playEnterAnimation();
        } else if (!isVisible && wasVisible) {
            playLeaveAnimation();
        }
    },
    { flush: 'post' },
);

onMounted(() => {
    warmupTimer = setTimeout(() => {
        warmupTimer = null;
        if (isUnmounted || visible.value) return;
        // 在视口底层静默绘制 2 帧，提前完成 Layout/Paint/GPU 纹理与 Shader 编译
        isWarming.value = true;
        warmupRaf1 = requestAnimationFrame(() => {
            warmupRaf1 = null;
            warmupRaf2 = requestAnimationFrame(() => {
                warmupRaf2 = null;
                isWarming.value = false;
            });
        });
    }, 250);
});

onBeforeUnmount(() => {
    isUnmounted = true;
    cancelWarmup();
    cancelActiveAnimation();
    window.removeEventListener('keydown', handleKeydown, true);
    isClosing.value = false;
    userProfilePopover.close();
    clearUserProfilePopoverDisplayState();
});
</script>

<style scoped lang="scss">
.user-popover-backdrop {
    position: fixed;
    inset: 0;
    z-index: 2100;
    background: transparent;
    visibility: hidden;
    pointer-events: none;

    &.is-open {
        visibility: visible;
        pointer-events: auto;

        .user-profile-popover {
            opacity: 1;
            transform: translate3d(0, 0, 0) scale(1);
            will-change: transform, opacity;
        }
    }

    &.is-closing {
        visibility: visible;
        pointer-events: none;

        .user-profile-popover {
            will-change: transform, opacity;
        }
    }

    &.is-warming {
        z-index: -1;
        visibility: visible;
        pointer-events: none;

        .user-profile-popover {
            opacity: 0.001;
            transform: scale(1);
        }
    }
}

.user-profile-popover {
    position: fixed;
    width: 288px;
    border-radius: 14px;
    overflow: hidden;
    background: var(--surface-default, #ffffff);
    border: 1px solid var(--border-color, #e2e8f0);
    box-shadow: 0 14px 36px rgba(15, 23, 42, 0.14), 0 4px 12px rgba(15, 23, 42, 0.06);
    user-select: none;
    box-sizing: border-box;
    -webkit-app-region: no-drag;
    opacity: 0;
    // 关闭空闲态不保留 translate3d / will-change，释放 GPU 合成层纹理
    transform: scale(0.72);
    contain: layout style paint;

    [data-color-scheme='dark'] & {
        background: $bg-card;
        border-color: $color-border;
        box-shadow: 0 18px 44px rgba(0, 0, 0, 0.48);
    }
}

.popover-header {
    position: relative;
    overflow: hidden;
    padding: 18px 18px 16px;
    min-height: 92px;
    box-sizing: border-box;
    display: flex;
    align-items: center;
    background: #1e293b;

    .header-cover {
        position: absolute;
        inset: 0;
        width: 100%;
        height: 100%;
        object-fit: cover;
        pointer-events: none;
        user-select: none;
        -webkit-user-drag: none;
    }

    .header-scrim {
        position: absolute;
        inset: 0;
        background: linear-gradient(
            135deg,
            rgba(15, 23, 42, 0.72) 0%,
            rgba(15, 23, 42, 0.48) 55%,
            rgba(15, 23, 42, 0.64) 100%
        );
        pointer-events: none;
    }

    .header-content {
        position: relative;
        z-index: 1;
        width: 100%;
        display: flex;
        align-items: center;
        gap: 14px;
        min-width: 0;

        .popover-avatar {
            flex-shrink: 0;

            :deep(.avatar-img) {
                border: 2px solid rgba(255, 255, 255, 0.9);
                box-shadow: 0 4px 12px rgba(0, 0, 0, 0.28);
            }
        }

        .user-meta {
            flex: 1;
            min-width: 0;
            display: flex;
            flex-direction: column;
            gap: 4px;

            .name-row {
                display: flex;
                align-items: center;
                gap: 6px;
                min-width: 0;

                .user-name {
                    font-size: 15.5px;
                    font-weight: $font-weight-semibold;
                    color: #ffffff;
                    text-shadow: 0 1px 2px rgba(0, 0, 0, 0.3);
                    @include ellipsis;
                }

                .gender-icon {
                    flex-shrink: 0;

                    &.male {
                        color: #60a5fa;
                    }

                    &.female {
                        color: #f472b6;
                    }
                }
            }

            .uid-btn {
                width: fit-content;
                max-width: 100%;
                padding: 1px 6px;
                margin-left: -6px;
                border: none;
                border-radius: 6px;
                background: transparent;
                color: rgba(241, 245, 249, 0.88);
                font-family: inherit;
                font-size: 12px;
                font-variant-numeric: tabular-nums;
                display: inline-flex;
                align-items: center;
                gap: 5px;
                cursor: pointer;
                transition: background-color 0.16s ease, color 0.16s ease;

                .copy-icon {
                    width: 11px;
                    height: 11px;
                    opacity: 0.72;
                    flex-shrink: 0;
                }

                &:hover {
                    background: rgba(255, 255, 255, 0.14);
                    color: #ffffff;

                    .copy-icon {
                        opacity: 1;
                    }
                }
            }

            .signature {
                font-size: 11.5px;
                color: rgba(226, 232, 240, 0.82);
                @include ellipsis;
            }
        }
    }
}

.popover-actions {
    display: flex;
    align-items: stretch;
    justify-content: center;
    gap: 12px;
    padding: 12px 16px;
    border-top: 1px solid $color-border-divider;
    background: var(--surface-default, #ffffff);

    [data-color-scheme='dark'] & {
        background: $bg-card;
    }

    .action-btn {
        min-width: 68px;
        padding: 8px 10px;
        border: none;
        border-radius: 10px;
        background: transparent;
        color: $color-text-secondary;
        font-family: inherit;
        display: flex;
        flex-direction: column;
        align-items: center;
        justify-content: center;
        gap: 5px;
        cursor: pointer;
        transition: background-color 0.18s ease, color 0.18s ease, transform 0.15s ease;

        .action-icon {
            width: 19px;
            height: 19px;
            flex-shrink: 0;
        }

        .action-label {
            font-size: 12px;
            font-weight: $font-weight-medium;
            line-height: 1.2;
            white-space: nowrap;
        }

        &:hover:not(:disabled) {
            background: $bg-hover;
            color: $color-primary;
        }

        &:active:not(:disabled) {
            transform: scale(0.95);
        }

        &.is-disabled,
        &:disabled {
            opacity: 0.48;
            cursor: not-allowed;
        }
    }
}
</style>
