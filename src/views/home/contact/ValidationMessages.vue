<template>
    <div class="validation-messages">
        <!-- 顶部标题占位：与外层 home/index.vue 的 TitleBar 等高，不重复渲染窗口按钮 -->
        <div class="page-header">
            <span class="page-title">验证消息</span>
        </div>

        <div class="content">
            <div class="tabs">
                <div class="tab" :class="{ active: type === 'friend' }" @click="type = 'friend'">
                    好友申请
                    <Badge :value="userStore.unreadPendingRequestCount" />
                </div>
                <div class="tab" :class="{ active: type === 'group' }" @click="type = 'group'">
                    群聊通知
                    <Badge :value="groupStore.unreadPendingRequestCount" />
                </div>
            </div>

            <Transition name="fade-slide" mode="out-in">
                <div class="list" v-if="type === 'friend'" key="friend">
                    <div v-if="friendRequests.length === 0" class="empty">暂无好友申请</div>

                    <div v-for="req in friendRequests" :key="req.id" class="req-item"
                        :class="{ unread: isUnread(req, 'friend') }">
                        <div class="avatar-box">
                            <Avatar :uid="getRelatedUserId(req)"></Avatar>
                        </div>
                        <div class="info">
                            <div class="top">
                                <div class="name-row">
                                    <span class="name">{{ getRelatedUserInfo(req)?.user_name || getRelatedUserId(req) }}</span>
                                    <Male
                                        v-if="getRelatedUserInfo(req)?.gender === ImTypes.Gender.GENDER_MALE"
                                        class="gender-icon male app-icon app-icon--xs"
                                    />
                                    <Female
                                        v-else-if="getRelatedUserInfo(req)?.gender === ImTypes.Gender.GENDER_FEMALE"
                                        class="gender-icon female app-icon app-icon--xs"
                                    />
                                </div>
                            </div>
                            <div class="msg">留言: {{ req.apply_msg }}</div>
                        </div>
                        <span class="date">{{ formatDate(req.request_time) }}</span>
                        <div class="actions">

                            <template v-if="req.status === ImTypes.ApplyStatus.APPLY_STATUS_PENDING">
                                <template v-if="req.from_user_id !== userStore.userID">
                                    <CusButton type="primary" :show-icon="false" class="action-btn"
                                        @click="handleFriendApply(req, 'accept')">同意</CusButton>
                                    <CusButton type="normal" :show-icon="false" class="action-btn"
                                        @click="handleFriendApply(req, 'reject')">拒绝</CusButton>
                                </template>
                                <span v-else class="status-text">等待验证</span>
                            </template>
                            <span v-else class="status-text">{{ getStatusText(req.status) }}</span>
                        </div>
                    </div>
                </div>

                <div class="list" v-else key="group">
                    <div v-if="groupRequests.length === 0 && groupInvites.length === 0" class="empty">暂无群聊通知</div>

                    <!-- 我收到的入群邀请 -->
                    <div v-for="invite in groupInvites" :key="'invite-' + invite.id" class="req-item"
                    :class="{ unread: isUnread(invite, 'invite') }">
                        <div class="avatar-box">
                            <Avatar :uid="invite.group_id" type="group"></Avatar>
                        </div>
                        <div class="info">
                            <div class="top">
                                <span class="name">
                                    {{ getGroupInfo(invite.group_id)?.name || invite.group_id }}
                                </span>
                                <span class="name">
                                    {{ getUserInfo(invite.inviter_id)?.user_name || invite.inviter_id }} 邀请你加入群聊
                                </span>
                            </div>
                            <div class="msg" v-if="invite.invite_msg">留言: {{ invite.invite_msg }}</div>
                        </div>
                        <span class="date">{{ formatDate(Number(invite.create_time)) }}</span>
                        <div class="actions">
                            <template v-if="invite.status === INVITE_STATUS_PENDING">
                                <CusButton type="primary" :show-icon="false" class="action-btn"
                                    @click="handleInviteAction(invite, 'accept')">同意</CusButton>
                                <CusButton type="normal" :show-icon="false" class="action-btn"
                                    @click="handleInviteAction(invite, 'reject')">拒绝</CusButton>
                            </template>
                        </div>
                    </div>

                    <div v-for="req in groupRequests" :key="req.id" class="req-item"
                        :class="{ unread: isUnread(req, 'group') }">
                        <div class="avatar-box">
                            <Avatar :uid="req.group_id" type="group"></Avatar>
                        </div>
                        <div class="info">
                            <div class="top">
                                <span class="name">
                                    {{ getGroupInfo(req.group_id)?.name || req.group_id }}
                                    {{ req.sender_id === userStore.userID ? '' : '- 用户 ' +
                                        (getUserInfo(req.sender_id)?.user_name ||
                                            req.sender_id) + ' 申请加群' }}
                                </span>
                            </div>
                            <div class="msg">留言: {{ req.apply_msg }}</div>
                        </div>
                        <span class="date">{{ formatDate(req.request_time) }}</span>
                        <div class="actions">
                            <template v-if="req.status === ImTypes.GroupApplyStatus.GROUP_APPLY_STATUS_PENDING">
                                <template v-if="req.sender_id !== userStore.userID">
                                    <CusButton type="primary" :show-icon="false" class="action-btn"
                                        @click="handleGroupApply(req, 'accept')">同意</CusButton>
                                    <CusButton type="normal" :show-icon="false" class="action-btn"
                                        @click="handleGroupApply(req, 'reject')">拒绝</CusButton>
                                </template>
                                <span v-else class="status-text">等待验证</span>
                            </template>
                            <span v-else class="status-text">{{ getGroupStatusText(req.status) }}</span>
                        </div>
                    </div>
                </div>
            </Transition>
        </div>
    </div>
</template>

<script setup lang="ts">
import { ref, computed, watch } from 'vue';
import { Female, Male } from 'reicon-vue';

import { useUserStore } from '@/src/store/user';
import { useGroupStore } from '@/src/store/group';

defineOptions({ name: 'ValidationMessages' });
import { ImTypes, ValidationType } from '@shared/types';
import { useFriendActions } from '@/src/composables/useFriendActions';
import { useGroupActions } from '@/src/composables/useGroupActions';
import GlobalLoading from '@/src/components/GlobalLoading';
import { ElMessage } from 'element-plus';
import { currentValidationTab } from '@/src/composables/useValidationTab';

const type = ref<'friend' | 'group'>('friend');
const userStore = useUserStore();
const { handleFriendApply, loadUserInfos } = useFriendActions();
const { loadPendingInvites, handleInvite, handleGroupApply } = useGroupActions();
const groupStore = useGroupStore();

// 入群邀请「待处理」状态（proto 生成的 InviteStatus 枚举）
const INVITE_STATUS_PENDING = ImTypes.InviteStatus.INVITE_STATUS_PENDING;

const enterTimeFriend = ref(0);
const enterTimeGroup = ref(0);

userStore.$onAction(({ name, store }) => {
    if (name === 'updateLastReadFriendRequestTime') {
        const oldVal = store.lastReadFriendRequestTime;
        if (oldVal !== undefined) {
            enterTimeFriend.value = oldVal;
        }
    }
});

groupStore.$onAction(({ name, store }) => {
    if (name === 'updateLastReadGroupRequestTime') {
        const oldVal = store.lastReadGroupRequestTime;
        if (oldVal !== undefined) {
            enterTimeGroup.value = oldVal;
        }
    }
});

// 当进入页面或者切换标签时清除对应的未读红点，并记录时间供闪烁特效使用
watch(type, (newType) => {
    // 记录当前的验证消息标签类型
    if (newType === 'friend') {
        currentValidationTab.value = ValidationType.Friend
        userStore.updateLastReadFriendRequestTime();
    } else if (newType === 'group') {
        currentValidationTab.value = ValidationType.Group
        groupStore.updateLastReadGroupRequestTime(userStore.userID);
        // 打开群聊通知时刷新邀请列表，确保收件箱为最新
        void loadPendingInvites();
    }
}, { immediate: true });

const isUnread = (req: any, reqType: 'friend' | 'group' | 'invite') => {
    if (reqType === 'friend') {
        if (req.from_user_id === userStore.userID && req.status === ImTypes.ApplyStatus.APPLY_STATUS_PENDING) {
            return false;
        }
        return req.request_time > enterTimeFriend.value;
    } else if (reqType === 'group') {
        if (req.sender_id === userStore.userID && req.status === ImTypes.GroupApplyStatus.GROUP_APPLY_STATUS_PENDING) {
            return false;
        }
        return req.request_time > enterTimeGroup.value;
    } else if (reqType === 'invite') {
        if (req.receiver_id === userStore.userID && req.status === ImTypes.InviteStatus.INVITE_STATUS_PENDING) {
            return false;
        }
        return req.create_time > enterTimeGroup.value;
    }
};

const friendRequests = computed(() => {
    return Array.from(userStore.friendRequestMap.values()).sort((a, b) => b.request_time - a.request_time);
});

const groupRequests = computed(() => {
    return Array.from(groupStore.groupRequestMap.values()).sort((a, b) => b.request_time - a.request_time);
});

const groupInvites = computed(() => {
    return Array.from(groupStore.groupInviteMap.values()).sort((a, b) => Number(b.create_time) - Number(a.create_time));
});

const inviteHandling = ref<Set<number>>(new Set());

const handleInviteAction = async (invite: ImTypes.GroupInvite, actionType: 'accept' | 'reject') => {
    if (inviteHandling.value.has(invite.id)) return;
    inviteHandling.value.add(invite.id);
    try {
        GlobalLoading.show();
        await handleInvite(invite, actionType === 'accept');
        ElMessage.success(actionType === 'accept' ? '已加入群聊' : '已拒绝');
    } catch (e) {
        console.error('[ValidationMessages] handle invite failed', e);
        ElMessage.error('处理失败');
    } finally {
        inviteHandling.value.delete(invite.id);
        GlobalLoading.close();
    }
};

const formatDate = (ts: number) => {
    return new Date(ts).toLocaleDateString();
};

const getStatusText = (status: ImTypes.ApplyStatus) => {
    switch (status) {
        case ImTypes.ApplyStatus.APPLY_STATUS_AGREED: return '已同意';
        case ImTypes.ApplyStatus.APPLY_STATUS_REJECTED: return '已拒绝';
        case ImTypes.ApplyStatus.APPLY_STATUS_IGNORED: return '已忽略';
        default: return '待处理';
    }
};

const getGroupStatusText = (status: ImTypes.GroupApplyStatus | ImTypes.InviteStatus) => {
    switch (status) {
        case ImTypes.InviteStatus.INVITE_STATUS_ACCEPTED:
        case ImTypes.GroupApplyStatus.GROUP_APPLY_STATUS_ACCEPTED: return '已同意';
        case ImTypes.InviteStatus.INVITE_STATUS_REJECTED:
        case ImTypes.GroupApplyStatus.GROUP_APPLY_STATUS_REJECTED: return '已拒绝';
        case ImTypes.GroupApplyStatus.GROUP_APPLY_STATUS_IGNORED: return '已忽略';
        default: return '待处理';
    }
};

const getRelatedUserId = (req: ImTypes.FriendRequest) => {
    const isSelf = req.from_user_id === userStore.userID;
    return isSelf ? req.to_user_id : req.from_user_id;
};

const getRelatedUserInfo = (req: ImTypes.FriendRequest) => {
    return userStore.getUser(getRelatedUserId(req));
};

const getUserInfo = (userId: number) => {
    return userStore.getUser(userId);
};

const getGroupInfo = (groupId: number) => {
    return groupStore.getGroup(groupId);
};

// 记录本次挂载已触发拉取过的用户 ID，避免对不存在的 ID 重复请求
const attemptedUserIds = new Set<number>();

// 好友申请用户与群信息由 init / WS 预取及 Avatar.ensureResourceLoaded 兜底；
// 群通知中的申请人 / 邀请人未渲染对应用户头像，需在此按需补拉昵称
const hydrateGroupNoticeUsers = () => {
    const missingUserIds = new Set<number>();

    for (const req of groupRequests.value) {
        if (req.sender_id > 0 && !userStore.getUser(req.sender_id) && !attemptedUserIds.has(req.sender_id)) {
            missingUserIds.add(req.sender_id);
        }
    }

    for (const invite of groupInvites.value) {
        if (invite.inviter_id > 0 && !userStore.getUser(invite.inviter_id) && !attemptedUserIds.has(invite.inviter_id)) {
            missingUserIds.add(invite.inviter_id);
        }
    }

    if (missingUserIds.size > 0) {
        const ids = Array.from(missingUserIds);
        ids.forEach((id) => attemptedUserIds.add(id));
        void loadUserInfos(ids).catch(() => {
            ids.forEach((id) => attemptedUserIds.delete(id));
        });
    }
};

watch([groupRequests, groupInvites], hydrateGroupNoticeUsers, { immediate: true });

</script>

<style scoped lang="scss">
.validation-messages {
    height: 100%;
    display: flex;
    flex-direction: column;
    background-color: $bg-body;

    .page-header {
        height: 35px;
        flex-shrink: 0;
        display: flex;
        align-items: center;
        justify-content: center;
        padding: 0 120px;
        box-sizing: border-box;
        -webkit-app-region: drag;

        .page-title {
            font-size: 13px;
            font-weight: 500;
            color: $color-text-secondary;
            @include ellipsis;
        }
    }

    .content {
        flex: 1;
        padding: 20px;
        overflow: hidden;
        display: flex;
        flex-direction: column;
    }

    .tabs {
        display: flex;
        gap: 20px;
        margin-bottom: 20px;
        border-bottom: 1px solid $color-border;
        -webkit-app-region: no-drag;

        .tab {
            padding-bottom: 8px;
            cursor: pointer;
            color: $color-text-secondary;
            font-size: 15px;
            display: flex;
            align-items: center;
            gap: 6px;
            position: relative;
            transition: color 0.3s;

            &::after {
                content: '';
                position: absolute;
                bottom: -1px;
                left: 0;
                width: 100%;
                height: 2px;
                background-color: $color-primary;
                transform: scaleX(0);
                transform-origin: center;
                transition: transform 0.28s cubic-bezier(0.25, 1, 0.5, 1);
            }

            &.active {
                color: $color-primary;
                font-weight: 500;

                &::after {
                    transform: scaleX(1);
                }
            }
        }
    }

    .list {
        flex: 1;
        overflow-y: auto;
    }

    .empty {
        text-align: center;
        color: $color-text-placeholder;
        margin-top: 40px;
    }

    .req-item {
        display: flex;
        align-items: center;
        padding: 16px;
        background-color: $bg-card;
        border-radius: 8px;
        margin-bottom: 12px;
        gap: 16px;
        transition: background-color 0.3s;

        &.unread {
            animation: highlight-yellow 2s ease-out;
        }

        @keyframes highlight-yellow {
            0% {
                background-color: rgba(255, 193, 7, 0.4); // Highlight yellow color
            }

            100% {
                background-color: $bg-card;
            }
        }

        .avatar-box {
            .avatar {
                width: 56px;
                height: 56px;
            }
        }

        .info {
            flex: 1;
            min-width: 0;

            .top {
                display: flex;
                justify-content: space-between;
                flex-direction: column;

                .name-row {
                    display: flex;
                    align-items: center;
                    gap: 6px;
                    min-width: 0;
                }

                .name {
                    font-weight: 500;
                    font-size: 15px;
                    color: $color-text-secondary;
                }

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

            .msg {
                font-size: 13px;
                color: $color-text-secondary;
            }
        }

        .date {
            font-size: 12px;
            color: $color-text-secondary;
        }

        .actions {
            display: flex;
            align-items: center;
            gap: 10px;

            .action-btn {
                width: 72px;
                height: 32px;
                padding: 0;
            }

            .status-text {
                font-size: 13px;
                color: $color-text-secondary;
                white-space: nowrap;
            }
        }
    }

    /* Fade & Slide Transition */
    .fade-slide-enter-active,
    .fade-slide-leave-active {
        transition: opacity 0.22s ease, transform 0.22s ease;
    }

    .fade-slide-enter-from {
        opacity: 0;
        transform: translateY(8px);
    }

    .fade-slide-leave-to {
        opacity: 0;
        transform: translateY(-8px);
    }
}
</style>
