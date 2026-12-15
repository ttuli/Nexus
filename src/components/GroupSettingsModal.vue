<template>
    <CusModal :visible="visible" title="修改群设置" width="380px" :close-on-backdrop="!submitLoading" @close="emit('close')">
        <div class="group-settings-form">
            <div class="avatar-setting-card">
                <AvatarUpload
                    :uid="groupId"
                    type="group"
                    title="点击修改群头像"
                    :close-on-backdrop="false"
                    :defer-upload="true"
                    :preview-src="pendingAvatarPreview"
                    class="settings-group-avatar"
                    style="width: 56px; height: 56px;"
                    @select="emit('avatar-select', $event)"
                />
                <div class="avatar-setting-text">
                    <span class="avatar-title">群聊头像</span>
                    <span class="avatar-desc">{{ pendingAvatarPreview ? '已选择新头像，点击保存后生效' : '点击头像裁剪更换，点击保存后生效' }}</span>
                </div>
            </div>
            <div class="form-group">
                <label :for="`group-settings-name-${uid}`">群聊名称</label>
                <input
                    :id="`group-settings-name-${uid}`"
                    :value="name"
                    type="text"
                    placeholder="请输入群名"
                    class="modal-input"
                    maxlength="30"
                    @input="emit('update:name', ($event.target as HTMLInputElement).value)"
                />
            </div>
            <div class="form-group switch-card">
                <div class="switch-text">
                    <span class="switch-title">需要验证</span>
                    <span class="switch-desc">开启后，新成员加群需经管理员同意</span>
                </div>
                <CusSwitch
                    :model-value="joinType"
                    :active-value="ImTypes.JoinType.JOIN_TYPE_AFTER_APPROVAL"
                    :inactive-value="ImTypes.JoinType.JOIN_TYPE_DIRECT"
                    :cooldown="0"
                    @update:model-value="emit('update:joinType', $event as ImTypes.JoinType)"
                />
            </div>
            <div class="form-group">
                <label :for="`group-settings-notice-${uid}`">群公告</label>
                <div class="textarea-wrap">
                    <textarea
                        :id="`group-settings-notice-${uid}`"
                        :value="notice"
                        placeholder="请输入群公告"
                        class="modal-textarea scroll-bar-thin"
                        rows="4"
                        maxlength="200"
                        @input="emit('update:notice', ($event.target as HTMLTextAreaElement).value)"
                    ></textarea>
                    <span class="char-count">{{ notice.length }}/200</span>
                </div>
            </div>
        </div>
        <template #footer>
            <CusButton class="dialog-btn" type="normal" :show-icon="false" :disabled="submitLoading" @click="emit('close')">取消</CusButton>
            <CusButton class="dialog-btn" type="primary" :show-icon="false" :loading="submitLoading" @click="emit('save')">保存</CusButton>
        </template>
    </CusModal>
</template>

<script setup lang="ts">
import { ImTypes } from '@shared/types';

let modalUid = 0;

const uid = ++modalUid;

defineProps<{
    visible: boolean;
    groupId: number;
    name: string;
    joinType: ImTypes.JoinType;
    notice: string;
    pendingAvatarPreview: string;
    submitLoading: boolean;
}>();

const emit = defineEmits<{
    (e: 'close'): void;
    (e: 'save'): void;
    (e: 'avatar-select', payload: { file: File; previewUrl: string }): void;
    (e: 'update:name', value: string): void;
    (e: 'update:joinType', value: ImTypes.JoinType): void;
    (e: 'update:notice', value: string): void;
}>();
</script>

<style scoped lang="scss">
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
                box-shadow: 0 0 0 3px rgba(var(--color-primary-rgb), 0.12);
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
