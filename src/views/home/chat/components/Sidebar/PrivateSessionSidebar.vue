<template>
    <div class="private-sidebar">
        <!-- Header -->
        <div class="sidebar-content scroll-bar-thin" v-if="friendInfo || userInfo">
            <!-- Profile Hero: 8:3 背景图横幅 + 叠层圆形头像 -->
            <div class="profile-hero">
                <div
                    class="cover-banner"
                    :class="{ clickable: hasCustomCover }"
                    @click="previewCover"
                >
                    <img :src="coverSrc" alt="用户背景图" class="cover-image" draggable="false" @error="handleCoverError" />
                    <div class="cover-scrim"></div>
                </div>

                <div class="profile-card">
                    <div class="avatar-wrapper">
                        <Avatar :uid="targetId" type="user" width="100%" height="100%" class="profile-avatar" />
                    </div>
                    <div class="profile-name-row">
                        <h3 class="profile-name">{{ friendInfo?.remark || userInfo?.user_name || '未知用户' }}</h3>
                        <Male
                            v-if="userInfo?.gender === ImTypes.Gender.GENDER_MALE"
                            class="gender-icon male app-icon app-icon--xs"
                        />
                        <Female
                            v-else-if="userInfo?.gender === ImTypes.Gender.GENDER_FEMALE"
                            class="gender-icon female app-icon app-icon--xs"
                        />
                    </div>
                    <div class="profile-id" v-if="friendInfo?.remark && userInfo?.user_name">
                        <span>用户名: {{ userInfo.user_name }}</span>
                    </div>
                    <div class="profile-id profile-account" v-if="targetId">
                        <span>账号: {{ targetId }}</span>
                        <CusTooltip content="复制账号" placement="top">
                            <el-icon class="copy-icon" @click="copyAccount">
                                <CopyDocument />
                            </el-icon>
                        </CusTooltip>
                    </div>
                    <CusTooltip v-if="userInfo?.personal_signature" :content="userInfo.personal_signature" placement="top">
                        <div class="profile-signature">
                            “{{ userInfo.personal_signature }}”
                        </div>
                    </CusTooltip>
                </div>
            </div>

            <div class="sidebar-sections">
                <!-- Settings Group 1: Remark -->
                <div class="detail-group">
                    <div class="detail-item remark-item" :class="{ clickable: !!friendInfo }" @click="friendInfo && openEditRemark()">
                        <span class="label">备注</span>
                        <div class="value-wrapper">
                            <CusTooltip :content="friendInfo?.remark || ''" placement="top">
                                <span class="value" :class="{ muted: !friendInfo?.remark }">
                                    {{ friendInfo?.remark || '暂无备注' }}
                                </span>
                            </CusTooltip>
                            <el-icon class="edit-icon" v-if="friendInfo">
                                <Edit />
                            </el-icon>
                        </div>
                    </div>
                </div>

                <!-- Settings Group 2: Switches -->
                <div class="detail-group mt-15">
                    <div class="detail-item action-toggle">
                        <span class="label">置顶聊天</span>
                        <CusSwitch :model-value="props.chat.is_top" :active-value="2" :inactive-value="1"
                            @change="handleUpdatePinned" />
                    </div>
                    <div class="detail-item action-toggle">
                        <span class="label">消息免打扰</span>
                        <CusSwitch :model-value="props.chat.is_disturb" :active-value="2" :inactive-value="1"
                            @change="handleUpdateDisturb" />
                    </div>
                    <div class="detail-item action-toggle" v-if="friendInfo">
                        <span class="label">加入黑名单</span>
                        <CusSwitch :model-value="friendInfo.blocked" :loading="blockLoading"
                            @change="handleToggleBlocked" />
                    </div>
                </div>

                <!-- Actions Section -->
                <div class="actions-section">
                    <CusButton class="action-btn" type="normal" :show-icon="false" @click="clearChatData">
                        清除聊天记录
                    </CusButton>
                    <CusButton class="action-btn danger mt-15" type="normal" :show-icon="false" @click="confirmDeleteFriend">
                        删除好友
                    </CusButton>
                </div>
            </div>
        </div>
    </div>
</template>

<script setup lang="ts">
import { computed, ref, watch } from 'vue';
import { useUserStore } from '@/src/store/user';
import { ImTypes } from '@shared/types';
import { CACHE_CONFIG } from '@shared/config/storage';
import { extractTargetIdFromSessionId } from '@/src/utils/sessionUtils';
import { copyToClipboard } from '@/src/utils/clipboard';
import { openPhotoViewer } from '@/src/utils/window';
import { CopyDocument, Edit } from '@element-plus/icons-vue';
import { Female, Male } from 'reicon-vue';
import CusInputDialog from '@/src/components/CusInputDialog';
import { useFriendActions } from '@/src/composables/useFriendActions';
import { useUserCover } from '@/src/composables/useUserCover';
import { updateSessionOptions, clearSessionMessages } from '@/src/composables/sessionActions';

const props = defineProps<{
    chat: ImTypes.Session;
}>();

const emit = defineEmits(['close']);

const userStore = useUserStore();
const { updateFriendRemark, toggleFriendBlocked, deleteFriend, refreshUserInfoIfStale } = useFriendActions();
const blockLoading = ref(false);

const targetId = computed(() => extractTargetIdFromSessionId(props.chat.session_key, userStore.getUserID()) || 0);
const friendInfo = computed(() => userStore.getFriend(targetId.value));
const userInfo = computed(() => userStore.getUser(targetId.value));
const { coverSrc, remoteCoverUrl, hasCustomCover, handleCoverError } = useUserCover(() => userInfo.value?.background);

const previewCover = () => {
    if (!hasCustomCover.value || !remoteCoverUrl.value) return;
    void openPhotoViewer([remoteCoverUrl.value], 0);
};

watch(
    targetId,
    (uid) => {
        if (uid > 0) {
            void refreshUserInfoIfStale(uid, CACHE_CONFIG.userRefreshCooldownMs.activeView);
        }
    },
    { immediate: true },
);

const copyAccount = () => copyToClipboard(String(targetId.value), {
    successMsg: '已复制',
    errorMsg: '复制失败，请手动复制',
});

// Remark Editing Logic
const openEditRemark = async () => {
    if (!targetId.value || !friendInfo.value) return;

    const newRemark = await CusInputDialog.open({
        title: '设置备注',
        placeholder: '请输入好友备注（留空清除）',
        initialValue: friendInfo.value.remark || '',
        maxLength: 20,
        allowEmpty: true,
    });

    if (newRemark !== undefined && newRemark !== (friendInfo.value.remark || '')) {
        try {
            await updateFriendRemark(targetId.value, newRemark);
        } catch {
            // Error handled inside useFriendActions
        }
    }
};

const debounce = (fn: Function, delay = 300) => {
    let timeoutId: ReturnType<typeof setTimeout> | null = null;
    return (...args: any[]) => {
        if (timeoutId) clearTimeout(timeoutId);
        timeoutId = setTimeout(() => {
            fn(...args);
        }, delay);
    };
};

const handleUpdatePinned = debounce(async (_val: string | number | boolean) => {
    try {
        await updateSessionOptions(props.chat.session_key, 3 - props.chat.is_top, undefined);
    } catch (error) {
        console.error(error);
    }
});

const handleUpdateDisturb = debounce(async (_val: string | number | boolean) => {
    try {
        await updateSessionOptions(props.chat.session_key, undefined, 3 - props.chat.is_disturb);
    } catch (error) {
        console.error(error);
    }
});

const handleToggleBlocked = async (val: string | number | boolean) => {
    if (!targetId.value || !friendInfo.value || blockLoading.value) return;
    blockLoading.value = true;
    try {
        await toggleFriendBlocked(targetId.value, Boolean(val));
    } catch {
        // Error handled inside useFriendActions
    } finally {
        blockLoading.value = false;
    }
};

const clearChatData = () => {
    void clearSessionMessages(props.chat.session_key, () => emit('close'));
};

const confirmDeleteFriend = async () => {
    if (!targetId.value || !friendInfo.value) return;
    const ok = await deleteFriend(targetId.value, {
        friendName: userStore.getDisplayName(targetId.value) || String(targetId.value),
    });
    if (ok) emit('close');
};
</script>

<style scoped lang="scss">
.private-sidebar {
    height: 100%;
    display: flex;
    flex-direction: column;
    width: 100%;
    background: var(--chat-sidebar-bg);

    .sidebar-content {
        flex: 1;
        overflow-y: auto;
        padding: 0 0 20px;
        display: flex;
        flex-direction: column;

        .mt-15 {
            margin-top: 15px;
        }

        .profile-hero {
            flex-shrink: 0;
            border-bottom: 1px solid var(--border-divider);

            .cover-banner {
                width: 100%;
                height: 105px;
                position: relative;
                overflow: hidden;
                background: #1e293b;

                .cover-image {
                    width: 100%;
                    height: 100%;
                    object-fit: cover;
                    display: block;
                    user-select: none;
                    -webkit-user-drag: none;
                    transition: transform 0.35s ease;
                }

                .cover-scrim {
                    position: absolute;
                    inset: 0;
                    background: linear-gradient(
                        180deg,
                        rgba(15, 23, 42, 0.08) 0%,
                        rgba(15, 23, 42, 0.02) 45%,
                        rgba(15, 23, 42, 0.28) 100%
                    );
                    pointer-events: none;
                }

                &.clickable {
                    cursor: pointer;

                    &:hover .cover-image {
                        transform: scale(1.03);
                    }
                }
            }
        }

        .profile-card {
            display: flex;
            flex-direction: column;
            align-items: center;
            padding: 0 16px 18px;

            .avatar-wrapper {
                position: relative;
                z-index: 2;
                width: 68px;
                height: 68px;
                padding: 3px;
                margin: -34px auto 10px;
                border-radius: 50%;
                background: var(--bg-card);
                box-shadow: 0 4px 14px rgba(0, 0, 0, 0.16);
                box-sizing: border-box;
                display: inline-flex;
                flex-shrink: 0;
            }

            .profile-avatar {
                cursor: pointer;
            }

            .profile-name-row {
                display: flex;
                align-items: center;
                justify-content: center;
                gap: 5px;
                max-width: 100%;
                min-width: 0;

                .gender-icon {
                    flex-shrink: 0;

                    &.male {
                        color: #3b82f6;
                    }

                    &.female {
                        color: #ec4899;
                    }
                }
            }

            .profile-name {
                font-size: 16px;
                font-weight: 600;
                color: var(--text-title);
                margin: 0;
                @include ellipsis;
            }

            .profile-id {
                font-size: 12px;
                color: var(--text-secondary);
                margin-top: 4px;
            }

            .profile-account {
                display: flex;
                align-items: center;
                gap: 4px;

                .copy-icon {
                    cursor: pointer;
                    font-size: 13px;
                    transition: color 0.2s;

                    &:hover {
                        color: var(--color-primary);
                    }
                }
            }

            .profile-signature {
                margin-top: 10px;
                font-size: 12px;
                color: var(--text-secondary);
                font-style: italic;
                text-align: center;
                max-width: 100%;
                white-space: nowrap;
                overflow: hidden;
                text-overflow: ellipsis;
                padding: 4px 10px;
                background-color: var(--surface-subtle);
                border-radius: 6px;
                box-sizing: border-box;
            }
        }

        .sidebar-sections {
            padding: 14px 16px 0;
            display: flex;
            flex-direction: column;
        }

        .detail-group {
            background-color: var(--surface-subtle);
            border: 1px solid var(--border-color);
            border-radius: var(--radius-lg);
            padding: 4px 14px;
            transition: border-color 0.2s, box-shadow 0.2s;

            .detail-item {
                display: flex;
                justify-content: space-between;
                align-items: center;
                padding: 12px 0;
                font-size: 14px;
                border-bottom: 1px solid var(--border-divider);

                &:last-child {
                    border-bottom: none;
                }

                &.action-toggle {
                    padding: 8px 0;
                }

                &.remark-item {
                    &.clickable {
                        cursor: pointer;

                        &:hover .edit-icon {
                            color: var(--color-primary);
                        }
                    }

                    .value-wrapper {
                        display: flex;
                        align-items: center;
                        justify-content: flex-end;
                        flex: 1;
                        min-width: 0;
                        gap: 8px;
                        overflow: hidden;

                        .edit-icon {
                            flex-shrink: 0;
                            cursor: pointer;
                            color: var(--text-secondary);
                            font-size: 14px;
                            transition: all 0.2s;

                            &:hover {
                                color: var(--color-primary);
                                transform: scale(1.15);
                            }
                        }
                    }

                    .value.muted {
                        color: var(--text-placeholder, $color-text-placeholder);
                    }
                }

                .label {
                    color: var(--text-secondary);
                    flex-shrink: 0;
                    margin-right: 15px;
                }

                .value {
                    color: var(--text-primary);
                    text-align: right;
                    overflow: hidden;
                    text-overflow: ellipsis;
                    white-space: nowrap;
                }
            }
        }

        .actions-section {
            margin-top: 24px;
            display: flex;
            flex-direction: column;

            .action-btn {
                &.danger {
                    color: $color-error;
                    border-color: rgba(var(--color-error-rgb), 0.2);

                    &:hover:not(:disabled) {
                        color: #ffffff;
                        border-color: $color-error;
                        background-color: $color-error;
                    }
                }
            }
        }
    }
}
</style>
