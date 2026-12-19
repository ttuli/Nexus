<template>
    <div class="group-detail">
        <!-- 顶部标题占位：与外层 home/index.vue 的 TitleBar 等高，不重复渲染窗口按钮 -->
        <div class="page-header">
            <span class="page-title">群组详情</span>
        </div>

        <div class="main-content" v-if="groupInfo">
            <div class="content-scroll">
                <!-- Header Info -->
                <div class="info-card">
                    <div class="header-row">
                        <Avatar :uid="groupInfo.id" type="group" :width="'80px'" :height="'80px'"
                            class="group-avatar" />
                        <div class="text-info">
                            <div class="main-info">
                                <CusTooltip :content="groupInfo.name" placement="top">
                                    <h2 class="group-name">{{ groupInfo.name }}</h2>
                                </CusTooltip>
                            </div>
                            <CusTooltip content="点击复制" placement="top">
                                <div class="group-id" @click="copyGroupId">
                                    群号: {{ groupInfo.id }}
                                    <el-icon class="copy-icon">
                                        <CopyDocument />
                                    </el-icon>
                                </div>
                            </CusTooltip>
                        </div>
                        <CusTooltip v-if="isMember && isOwnerOrAdmin" content="群设置" placement="top">
                            <button type="button" class="group-action-btn" aria-label="群设置" @click="openGroupSettings">
                                <Setting class="app-icon app-icon--sm" />
                            </button>
                        </CusTooltip>
                    </div>
                </div>

                <!-- Members Grid -->
                <GroupMemberGrid
                    :members="members"
                    :total-count="members.length || groupInfo.member_count"
                    :max-width="600"
                    :can-invite="isMember"
                    :can-manage="isMember && isOwnerOrAdmin"
                    @view-all="viewAllMembers"
                    @invite="inviteMembers"
                    @manage="manageMembers"
                />

                <!-- Group Announcement -->
                <div class="notice-card">
                    <div class="notice-header">
                        <span class="title">群公告</span>
                    </div>
                    <div class="notice-content">
                        {{ groupInfo.notice || '暂无群公告' }}
                    </div>
                </div>

                <!-- Settings List -->
                <div class="section-card settings">
                    <div class="setting-item static">
                        <span class="label">群聊名称</span>
                        <CusTooltip :content="groupInfo.name" placement="top">
                            <span class="value">{{ groupInfo.name }}</span>
                        </CusTooltip>
                    </div>
                    <div v-if="isMember" class="setting-item clickable" @click="editMyNickname">
                        <span class="label">我在本群的昵称</span>
                        <div class="value-wrapper">
                            <CusTooltip :content="myNickname" placement="top">
                                <span class="value">{{ myNickname }}</span>
                            </CusTooltip>
                            <el-icon class="edit-icon">
                                <Edit />
                            </el-icon>
                        </div>
                    </div>
                </div>
            </div>

            <!-- Actions Section -->
            <div class="quit-section">
                <template v-if="isMember">
                    <CusButton type="primary" @click="toChat" :show-icon="false">发消息</CusButton>
                    <CusButton class="danger-btn" :show-icon="false" @click="confirmQuit">
                        {{ isOwner ? '解散该群' : '退出群聊' }}
                    </CusButton>
                </template>
                <template v-else>
                    <CusButton class="join-btn" type="primary" :show-icon="false" @click="handleJoin">加入群聊</CusButton>
                </template>
            </div>
        </div>

        <div v-else class="loading-state">
            <GlobalLoading />
        </div>

        <!-- 群设置模态弹窗 -->
        <GroupSettingsModal
            :visible="settingsDialogVisible"
            :group-id="groupId"
            v-model:name="editForm.name"
            v-model:join-type="editForm.join_type"
            v-model:notice="editForm.notice"
            :pending-avatar-preview="pendingAvatarPreview"
            :submit-loading="submitLoading"
            @avatar-select="handleAvatarSelect"
            @close="closeGroupSettings"
            @save="saveGroupSettings"
        />

        <!-- 邀请群成员弹窗 -->
        <UserSelectorModal
            :visible="inviteDialogVisible"
            title="邀请新成员"
            confirm-text="邀请"
            :existing-member-ids="existingMemberIds"
            :submit-loading="inviteSubmitLoading"
            @close="inviteDialogVisible = false"
            @submit="handleInviteMembers"
        />

        <!-- 全部群成员弹窗 -->
        <GroupMembersModal
            mode="view"
            :visible="allMembersModalVisible"
            :members="members"
            @close="allMembersModalVisible = false"
        />

        <!-- 管理群成员弹窗 -->
        <GroupMembersModal
            mode="manage"
            :visible="manageDialogVisible"
            :members="members"
            :submit-loading="manageSubmitLoading"
            :pending-role-user-id="pendingRoleUserId"
            :pending-kick-user-id="pendingKickUserId"
            @close="manageDialogVisible = false"
            @kick="handleRemoveMembers"
            @set-role="handleSetMemberRole"
        />
    </div>
</template>

<script setup lang="ts">
import { computed, watch } from 'vue';
import { useRoute, useRouter } from 'vue-router';
import { ElMessage } from 'element-plus';
import { CopyDocument, Edit } from '@element-plus/icons-vue';
import { Setting } from 'reicon-vue';
import GroupMemberGrid from './components/GroupMemberGrid.vue';
import GroupSettingsModal from '@/src/components/GroupSettingsModal.vue';
import GroupMembersModal from '@/src/views/home/chat/components/Sidebar/components/GroupMembersModal.vue';
import { generateGroupSessionId } from '@/src/utils/sessionUtils';
import { useChatNavigation } from '@/src/composables/useChatNavigation';
import { useGroupActions } from '@/src/composables/useGroupActions';
import { useGroupManagement } from '@/src/composables/useGroupManagement';
import { useGroupStore } from '@/src/store/group.ts';
import { groupService } from '@/src/services';
import CusInputDialog from '@/src/components/CusInputDialog';
import { ImTypes } from '@shared/types';

defineOptions({ name: 'GroupDetail' });

const route = useRoute();
const router = useRouter();
const groupStore = useGroupStore();
const { navigateToChat } = useChatNavigation();
const { quitOrDismissGroup, loadGroupInfo, loadGroupMembers } = useGroupActions();

const groupId = computed(() => parseInt(route.query.id as string) || 0);
const {
    groupInfo,
    members,
    existingMemberIds,
    myNickname,
    isMember,
    isOwner,
    isOwnerOrAdmin,
    copyGroupId,
    pendingAvatarPreview,
    handleAvatarSelect,
    editMyNickname,
    settingsDialogVisible,
    submitLoading,
    editForm,
    openGroupSettings,
    closeGroupSettings,
    saveGroupSettings,
    allMembersModalVisible,
    viewAllMembers,
    inviteDialogVisible,
    inviteSubmitLoading,
    inviteMembers,
    handleInviteMembers,
    manageDialogVisible,
    manageSubmitLoading,
    pendingRoleUserId,
    pendingKickUserId,
    manageMembers,
    handleRemoveMembers,
    handleSetMemberRole,
} = useGroupManagement(groupId);

watch(groupId, (newId) => {
    if (newId) {
        loadGroupInfo(newId, false);
        loadGroupMembers(newId, false);
    }
}, { immediate: true });

const toChat = () => {
    if (!groupInfo.value) return;
    const sessionId = generateGroupSessionId(groupInfo.value.id);
    navigateToChat(sessionId, { toggle: false });
};

const confirmQuit = async () => {
    if (!groupInfo.value) return;
    const ok = await quitOrDismissGroup(groupInfo.value.id, isOwner.value, { groupName: groupInfo.value.name });
    if (ok) {
        router.replace('/home/contacts/empty');
    }
};

const handleJoin = async () => {
    if (!groupInfo.value) return;

    let message = '';
    if (groupInfo.value.join_type === ImTypes.JoinType.JOIN_TYPE_AFTER_APPROVAL) {
        const inputVal = await CusInputDialog.open({
            title: '申请加入群聊',
            placeholder: '请填写验证信息',
            confirmText: '确定',
            cancelText: '取消'
        });
        if (inputVal === undefined) return;
        message = inputVal;
    }

    try {
        await groupService.joinGroup({
            group_id: groupInfo.value.id,
            message: message
        });
        if (groupInfo.value.join_type === ImTypes.JoinType.JOIN_TYPE_AFTER_APPROVAL) {
            ElMessage.success("发送入群申请成功");
        } else {
            ElMessage.success("加入群聊成功");
            groupStore.addJoinedGroup(groupInfo.value.id);
            loadGroupInfo(groupInfo.value.id, true);
            loadGroupMembers(groupInfo.value.id, true);
        }
    } catch (e) {
        ElMessage.error("加入群聊失败");
    }
};
</script>

<style scoped lang="scss">
.group-detail {
    width: 100%;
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

    .main-content {
        flex: 1;
        display: flex;
        flex-direction: column;
        overflow: hidden;
        width: 100%;

        .content-scroll {
            flex: 1;
            padding: 24px;
            overflow-y: auto;
            display: flex;
            flex-direction: column;
            gap: 20px;
            max-width: 650px; // Limit width for large screens
            margin: 0 auto;
            width: 100%;
            box-sizing: border-box;

            // Hide scrollbar but allow scrolling
            &::-webkit-scrollbar {
                width: 6px;
                background-color: transparent;
            }

            &::-webkit-scrollbar-thumb {
                background-color: transparent;
                border-radius: 4px;
            }

            &:hover::-webkit-scrollbar-thumb {
                background-color: var(--border-divider);
            }

            .info-card {
                background: $bg-card;
                border-radius: 12px;
                padding: 20px;
                box-shadow: 0 2px 8px rgba(0, 0, 0, 0.02);
                display: flex;
                flex-direction: column;
                gap: 20px;

                .header-row {
                    display: flex;
                    gap: 20px;
                    align-items: flex-start;

                    .group-avatar {
                        flex-shrink: 0;
                    }

                    .text-info {
                        flex: 1;
                        min-width: 0;
                        display: flex;
                        flex-direction: column;
                        gap: 8px;

                        .main-info {
                            display: flex;
                            align-items: center;
                            gap: 8px;

                            .group-name {
                                margin: 0;
                                font-size: 20px;
                                font-weight: 600;
                                color: $color-text-primary;
                                @include ellipsis;
                            }
                        }

                        .group-id {
                            align-self: flex-start;
                            font-size: 14px;
                            color: $color-text-secondary;
                            -webkit-app-region: no-drag;
                            cursor: pointer;
                            display: flex;
                            align-items: center;
                            gap: 4px;
                            transition: color 0.2s;

                            &:hover {
                                color: $color-primary;
                            }
                        }
                    }

                    .group-action-btn {
                        flex-shrink: 0;
                        width: 32px;
                        height: 32px;
                        padding: 0;
                        border: none;
                        border-radius: 8px;
                        background: transparent;
                        color: $color-text-secondary;
                        cursor: pointer;
                        -webkit-app-region: no-drag;
                        display: inline-flex;
                        align-items: center;
                        justify-content: center;
                        transition: background-color 0.18s ease, color 0.18s ease, transform 0.15s ease;

                        &:hover {
                            background-color: var(--bg-hover);
                            color: $color-primary;
                        }

                        &:active {
                            background-color: var(--bg-active);
                            transform: scale(0.94);
                        }
                    }
                }
            }

            .notice-card {
                background: $bg-card;
                border-radius: 12px;
                padding: 20px;
                box-shadow: 0 2px 8px rgba(0, 0, 0, 0.02);
                -webkit-app-region: no-drag;

                .notice-header {
                    display: flex;
                    justify-content: space-between;
                    align-items: center;
                    margin-bottom: 12px;

                    .title {
                        font-size: 16px;
                        font-weight: 600;
                        color: $color-text-primary;
                    }
                }

                .notice-content {
                    font-size: 14px;
                    color: $color-text-secondary;
                    line-height: 1.6;
                    white-space: pre-wrap;
                    word-break: break-all;
                }
            }

            .settings {
                background: $bg-card;
                border-radius: 12px;
                box-shadow: 0 2px 8px rgba(0, 0, 0, 0.02);
                padding: 0;
                overflow: hidden;

                .setting-item {
                    display: flex;
                    justify-content: space-between;
                    align-items: center;
                    gap: 16px;
                    padding: 16px 20px;
                    border-bottom: 1px solid $color-border;
                    cursor: pointer;
                    transition: background 0.2s;
                    -webkit-app-region: no-drag;

                    &:last-child {
                        border-bottom: none;
                    }

                    &:hover {
                        background-color: var(--bg-hover);
                    }

                    &.static {
                        cursor: default;
                        &:hover {
                            background-color: transparent;
                        }
                    }

                    &.clickable:hover .edit-icon {
                        color: $color-primary;
                    }

                    .label {
                        font-size: 15px;
                        color: $color-text-primary;
                        flex-shrink: 0;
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
                            color: $color-text-secondary;
                            font-size: 14px;
                            transition: all 0.2s;

                            &:hover {
                                color: $color-primary;
                                transform: scale(1.15);
                            }
                        }
                    }

                    .value {
                        font-size: 14px;
                        color: $color-text-secondary;
                        @include ellipsis;
                        min-width: 0;
                    }
                }
            }
        }

        .quit-section {
            display: flex;
            gap: 10px;
            padding: 24px;
            max-width: 600px;
            margin: 0 auto;
            width: 90%;
            box-sizing: border-box;
        }
    }

    .loading-state {
        flex: 1;
        display: flex;
        align-items: center;
        justify-content: center;
    }
}

:deep(.danger-btn) {
    background-color: $color-error !important;
    color: white !important;

    &:hover {
        filter: brightness(0.9);
    }
}

:deep(.join-btn) {
    flex: 1;
    background-color: $color-primary !important;
    color: white !important;
    height: 44px !important;
    border-radius: 10px !important;

    &:hover {
        filter: brightness(0.9);
    }
}
</style>
