<template>
    <div class="group-sidebar">
        <div class="sidebar-content scroll-bar-thin" v-if="groupInfo">

            <!-- 群信息卡片 -->
            <div class="group-info-card">
                <Avatar type="group" :uid="targetIdVal" width="50px" height="50px" class="group-avatar" />
                <CusTooltip :content="groupInfo.name" placement="top">
                    <div class="group-name">{{ groupInfo.name }}</div>
                </CusTooltip>
                <div class="group-id-row">
                    <span>群号: {{ groupInfo.id }}</span>
                    <CusTooltip content="复制群号" placement="top">
                        <el-icon class="copy-icon" @click="copyGroupId">
                            <CopyDocument />
                        </el-icon>
                    </CusTooltip>
                </div>
                <CusTooltip v-if="isOwnerOrAdmin" content="群设置" placement="top">
                    <button type="button" class="group-action-btn" aria-label="群设置" @click="openGroupSettings">
                        <Setting class="app-icon app-icon--sm" />
                    </button>
                </CusTooltip>
            </div>

            <!-- 群成员列表 -->
            <GroupMembersCard :members="groupMembers" :max-display="14" 
            :can-invite="true" @view-all="viewAllMembers"
            @invite="inviteMembers" @remove="removeMembers" />

            <!-- 我在本群的昵称 -->
            <div class="detail-group mt-15">
                <div class="detail-item remark-item clickable" @click="editMyNickname">
                    <span class="label">我在本群的昵称</span>
                    <div class="value-wrapper">
                        <CusTooltip :content="currentUserMember?.nickname || ''" placement="top">
                            <span class="value" :class="{ muted: !currentUserMember?.nickname }">
                                {{ currentUserMember?.nickname || '未设置' }}
                            </span>
                        </CusTooltip>
                        <el-icon class="edit-icon">
                            <Edit />
                        </el-icon>
                    </div>
                </div>
            </div>

            <div class="detail-group mt-15">
                <div class="detail-item notice-item">
                    <div class="label">群公告</div>
                    <div class="value notice-text">{{ groupInfo.notice || '暂无群公告' }}</div>
                </div>
            </div>

            <div class="detail-group mt-15">
                <div class="detail-item action-toggle">
                    <span class="label">置顶聊天</span>
                    <CusSwitch :model-value="props.chat.is_top" :active-value="2" :inactive-value="1"
                        @change="handleUpdatePinned" :loading="pinLoading" />
                </div>
                <div class="detail-item action-toggle">
                    <span class="label">消息免打扰</span>
                    <CusSwitch :model-value="props.chat.is_disturb" :active-value="2" :inactive-value="1"
                        @change="handleUpdateDisturb" :loading="disturbLoading" />
                </div>
            </div>

            <div class="actions-section">
                <CusButton class="action-btn" type="normal" :show-icon="false" @click="handleClearChatData">
                    清除聊天记录
                </CusButton>
                <CusButton class="action-btn danger mt-15" type="normal" :show-icon="false" @click="confirmQuitGroup">
                    {{ isOwner ? '解散该群' : '退出群聊' }}
                </CusButton>
            </div>
        </div>

        <!-- 群设置模态弹窗 -->
        <CusModal :visible="settingsDialogVisible" title="修改群设置" width="380px" :close-on-backdrop="!submitLoading" @close="closeGroupSettings">
            <div class="group-settings-form">
                <div class="avatar-setting-card">
                    <AvatarUpload
                        :uid="targetIdVal"
                        type="group"
                        title="点击修改群头像"
                        :close-on-backdrop="false"
                        :defer-upload="true"
                        :preview-src="pendingAvatarPreview"
                        class="settings-group-avatar"
                        style="width: 56px; height: 56px;"
                        @select="handleAvatarSelect"
                    />
                    <div class="avatar-setting-text">
                        <span class="avatar-title">群聊头像</span>
                        <span class="avatar-desc">{{ pendingAvatarPreview ? '已选择新头像，点击保存后生效' : '点击头像裁剪更换，点击保存后生效' }}</span>
                    </div>
                </div>
                <div class="form-group">
                    <label for="group-settings-name">群聊名称</label>
                    <input
                        id="group-settings-name"
                        v-model="editForm.name"
                        type="text"
                        placeholder="请输入群名"
                        class="modal-input"
                        maxlength="30"
                    />
                </div>
                <div class="form-group switch-card">
                    <div class="switch-text">
                        <span class="switch-title">需要验证</span>
                        <span class="switch-desc">开启后，新成员加群需经管理员同意</span>
                    </div>
                    <CusSwitch
                        v-model="editForm.join_type"
                        :active-value="ImTypes.JoinType.JOIN_TYPE_AFTER_APPROVAL"
                        :inactive-value="ImTypes.JoinType.JOIN_TYPE_DIRECT"
                        :cooldown="0"
                    />
                </div>
                <div class="form-group">
                    <label for="group-settings-notice">群公告</label>
                    <div class="textarea-wrap">
                        <textarea
                            id="group-settings-notice"
                            v-model="editForm.notice"
                            placeholder="请输入群公告"
                            class="modal-textarea scroll-bar-thin"
                            rows="4"
                            maxlength="200"
                        ></textarea>
                        <span class="char-count">{{ editForm.notice.length }}/200</span>
                    </div>
                </div>
            </div>
            <template #footer>
                <CusButton class="dialog-btn" type="normal" :show-icon="false" :disabled="submitLoading" @click="closeGroupSettings">取消</CusButton>
                <CusButton class="dialog-btn" type="primary" :show-icon="false" :loading="submitLoading" @click="saveGroupSettings">保存</CusButton>
            </template>
        </CusModal>

        <!-- 邀请群成员弹窗 -->
        <UserSelectorModal
            :visible="inviteDialogVisible"
            title="邀请新成员"
            confirm-text="邀请"
            :existing-member-ids="groupMembers.map(m => m.user_id)"
            :submit-loading="inviteSubmitLoading"
            @close="inviteDialogVisible = false"
            @submit="handleInviteMembers"
        />

        <!-- 全部群成员弹窗 -->
        <GroupMembersModal
            mode="view"
            :visible="allMembersModalVisible"
            :members="groupMembers"
            @close="allMembersModalVisible = false"
        />

        <!-- 移除群成员弹窗 -->
        <GroupMembersModal
            mode="remove"
            :visible="removeDialogVisible"
            :members="groupMembers"
            :submit-loading="removeSubmitLoading"
            @close="removeDialogVisible = false"
            @submit="handleRemoveMembers"
        />
    </div>
</template>

<script setup lang="ts">
import { CopyDocument, Edit } from '@element-plus/icons-vue';
import { Setting } from 'reicon-vue';
import { ImTypes } from '@shared/types';
import { useGroupActions } from '@/src/composables/useGroupActions';
import { useGroupSessionSidebar } from '@/src/composables/useGroupSessionSidebar';
import { clearSessionMessages } from '@/src/composables/sessionActions';
import GroupMembersCard from './components/GroupMembersCard.vue';
import GroupMembersModal from './components/GroupMembersModal.vue';

const props = defineProps<{
    chat: ImTypes.Session;
}>();

const emit = defineEmits(['close']);

const { quitOrDismissGroup } = useGroupActions();

const handleClearChatData = () => {
    void clearSessionMessages(props.chat.session_key, () => emit('close'));
};

const {
    // 群状态
    targetIdVal,
    groupInfo,
    groupMembers,
    currentUserMember,
    isOwner,
    isOwnerOrAdmin,
    // 群号
    copyGroupId,
    pendingAvatarPreview,
    handleAvatarSelect,
    // 昵称编辑
    editMyNickname,
    // 群设置
    settingsDialogVisible,
    submitLoading,
    editForm,
    openGroupSettings,
    closeGroupSettings,
    saveGroupSettings,
    // 置顶/免打扰
    pinLoading,
    disturbLoading,
    handleUpdatePinned,
    handleUpdateDisturb,
    // 成员弹窗
    allMembersModalVisible,
    viewAllMembers,
    inviteDialogVisible,
    inviteSubmitLoading,
    inviteMembers,
    handleInviteMembers,
    removeDialogVisible,
    removeSubmitLoading,
    removeMembers,
    handleRemoveMembers,
} = useGroupSessionSidebar(() => props.chat);

const confirmQuitGroup = async () => {
    if (!targetIdVal.value) return;
    const ok = await quitOrDismissGroup(targetIdVal.value, isOwner.value, { groupName: groupInfo.value?.name });
    if (ok) {
        emit('close');
    }
};
</script>

<style scoped lang="scss">
.group-sidebar {
    height: 100%;
    display: flex;
    flex-direction: column;
    width: 100%;

    .sidebar-content {
        flex: 1;
        overflow-y: auto;
        padding: 20px;

        .group-info-card {
            background-color: var(--surface-subtle, #f8fafc);
            border: 1px solid var(--border-color, #e2e8f0);
            border-radius: var(--radius-lg, 12px);
            padding: 15px;
            margin-bottom: 20px;
            // 群号独占第二行并延伸到「设置」按钮下方：与按钮同排时可用宽度不足，"群号 + 8 位数字 + 复制按钮" 会被挤成两行
            display: grid;
            grid-template-columns: auto minmax(0, 1fr) auto;
            grid-template-areas:
                "avatar name action"
                "avatar id   id";
            row-gap: 4px;
            align-items: center;

            .group-avatar {
                grid-area: avatar;
                margin-right: 12px;
                width: 50px;
                height: 50px;
                border-radius: 50%;
                object-fit: cover;
                background-color: var(--bg-hover, #e2e8f0);
            }

            .group-name {
                grid-area: name;
                font-size: 15px;
                font-weight: 600;
                color: $color-text-primary;
                @include ellipsis;
            }

            .group-id-row {
                grid-area: id;
                display: flex;
                align-items: center;
                gap: 4px;
                white-space: nowrap;
                font-size: 12px;
                color: $color-text-secondary;

                .copy-icon {
                    cursor: pointer;
                    font-size: 13px;
                    transition: color 0.2s;

                    &:hover {
                        color: var(--color-primary);
                    }
                }
            }

            .group-action-btn {
                grid-area: action;
                margin-left: 6px;
                width: 28px;
                height: 28px;
                padding: 0;
                border: none;
                border-radius: 8px;
                background: transparent;
                color: $color-text-secondary;
                cursor: pointer;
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

        .mt-15 {
            margin-top: 15px;
        }

        .detail-group {
            background-color: var(--surface-subtle, #f8fafc);
            border: 1px solid var(--border-color, #e2e8f0);
            border-radius: var(--radius-lg, 12px);
            padding: 4px 14px;

            .detail-item {
                display: flex;
                justify-content: space-between;
                align-items: center;
                padding: 12px 0;
                font-size: 14px;
                border-bottom: 1px solid var(--border-divider, #e5e7eb);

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

                    .value {
                        @include ellipsis;
                        min-width: 0;

                        &.muted {
                            color: $color-text-placeholder;
                        }
                    }
                }

                &.notice-item {
                    flex-direction: column;
                    align-items: flex-start;

                    .label {
                        margin-bottom: 8px;
                        font-weight: 600;
                        color: $color-text-primary;
                    }

                    .notice-text {
                        color: $color-text-secondary;
                        font-size: 13px;
                        line-height: 1.5;
                        text-align: left;
                        white-space: pre-wrap;
                        @include ellipsis;
                        -webkit-line-clamp: 3;
                        line-clamp: 3;
                        -webkit-box-orient: vertical;
                        display: -webkit-box;
                        white-space: normal;
                    }
                }

                .label {
                    color: $color-text-secondary;
                    flex-shrink: 0;
                    margin-right: 15px;
                }

                .value {
                    color: $color-text-primary;
                    text-align: right;
                }
            }
        }

        .actions-section {
            margin-top: 30px;
            display: flex;
            flex-direction: column;

            .action-btn {
                &.danger {
                    color: $color-error;
                    border-color: rgba($color-error, 0.2);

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

.group-settings-form {
    display: flex;
    flex-direction: column;
    gap: 16px;

    .avatar-setting-card {
        display: flex;
        align-items: center;
        gap: 14px;
        padding: 10px 12px;
        border-radius: 10px;
        background: $bg-body;
        border: 1px solid $color-border;

        .settings-group-avatar {
            flex-shrink: 0;
        }

        .avatar-setting-text {
            display: flex;
            flex-direction: column;
            gap: 3px;
            min-width: 0;

            .avatar-title {
                font-size: 13px;
                font-weight: 500;
                color: $color-text-primary;
            }

            .avatar-desc {
                font-size: 11.5px;
                color: $color-text-placeholder;
            }
        }
    }

    .form-group {
        display: flex;
        flex-direction: column;
        gap: 7px;

        label {
            font-size: 12.5px;
            font-weight: 500;
            color: $color-text-secondary;
        }

        .modal-input,
        .modal-textarea {
            width: 100%;
            box-sizing: border-box;
            padding: 9px 12px;
            border-radius: 8px;
            border: 1px solid $color-border;
            background: $bg-body;
            color: $color-text-primary;
            font-family: inherit;
            font-size: 13.5px;
            line-height: 1.5;
            outline: none;
            transition: border-color 0.18s ease, box-shadow 0.18s ease, background-color 0.18s ease;

            &::placeholder {
                color: $color-text-placeholder;
            }

            &:focus {
                background: $bg-card;
                border-color: $color-primary;
                box-shadow: 0 0 0 3px rgba(24, 144, 255, 0.12);
            }
        }

        .modal-textarea {
            resize: none;
            padding-bottom: 22px;
            display: block;
        }
    }

    .switch-card {
        flex-direction: row;
        align-items: center;
        justify-content: space-between;
        gap: 12px;
        padding: 10px 12px;
        border-radius: 10px;
        background: $bg-body;
        border: 1px solid $color-border;

        .switch-text {
            display: flex;
            flex-direction: column;
            gap: 2px;
            min-width: 0;

            .switch-title {
                font-size: 13px;
                font-weight: 500;
                color: $color-text-primary;
            }

            .switch-desc {
                font-size: 11.5px;
                color: $color-text-placeholder;
            }
        }
    }

    .textarea-wrap {
        position: relative;

        .char-count {
            position: absolute;
            right: 10px;
            bottom: 6px;
            font-size: 11px;
            font-variant-numeric: tabular-nums;
            color: $color-text-placeholder;
            pointer-events: none;
        }
    }
}

.dialog-btn {
    min-width: 84px;
    height: 36px !important;
    border-radius: 8px !important;
    font-size: 13.5px !important;
}
</style>
