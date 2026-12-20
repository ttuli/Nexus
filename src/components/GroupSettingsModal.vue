<template>
    <CusModal :visible="visible" title="修改群设置" width="var(--modal-group-settings-width)" :close-on-backdrop="!submitLoading" @close="emit('close')">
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
                    style="width: var(--modal-profile-size); height: var(--modal-profile-size);"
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
            <CusButton type="normal" :show-icon="false" :disabled="submitLoading" @click="emit('close')">取消</CusButton>
            <CusButton type="primary" :show-icon="false" :loading="submitLoading" @click="emit('save')">保存</CusButton>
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
    gap: $spacing-md;

    .avatar-setting-card {
        display: flex;
        align-items: center;
        gap: $spacing-md;
        padding: $spacing-compact $spacing-base;
        border-radius: var(--radius-md);
        background: $bg-body;
        border: 1px solid $color-border;

        .settings-group-avatar {
            flex-shrink: 0;
        }

        .avatar-setting-text {
            display: flex;
            flex-direction: column;
            gap: $spacing-xs;
            min-width: 0;

            .avatar-title {
                font-size: $font-size-compact;
                font-weight: $font-weight-medium;
                color: $color-text-primary;
            }

            .avatar-desc {
                font-size: $font-size-sm;
                color: $color-text-secondary;
            }
        }
    }

    .form-group {
        display: flex;
        flex-direction: column;
        gap: $spacing-sm;

        label {
            font-size: $font-size-sm;
            font-weight: $font-weight-medium;
            color: $color-text-secondary;
        }

        .modal-input,
        .modal-textarea {
            width: 100%;
            box-sizing: border-box;
            padding: $spacing-compact $spacing-base;
            border-radius: var(--radius-md);
            border: 1px solid $color-border;
            background: $bg-body;
            color: $color-text-primary;
            font-family: inherit;
            font-size: $font-size-base;
            line-height: $line-height-normal;
            outline: none;
            transition: border-color var(--dialog-transition), box-shadow var(--dialog-transition), background-color var(--dialog-transition);

            &::placeholder {
                color: $color-text-placeholder;
            }

            &:focus {
                background: $bg-card;
                border-color: $color-primary;
                box-shadow: var(--focus-ring);
            }
        }

        .modal-textarea {
            resize: none;
            padding-bottom: $spacing-lg;
            display: block;
        }
    }

    .switch-card {
        flex-direction: row;
        align-items: center;
        justify-content: space-between;
        gap: $spacing-base;
        padding: $spacing-compact $spacing-base;
        border-radius: var(--radius-md);
        background: $bg-body;
        border: 1px solid $color-border;

        .switch-text {
            display: flex;
            flex-direction: column;
            gap: $spacing-xxs;
            min-width: 0;

            .switch-title {
                font-size: $font-size-compact;
                font-weight: $font-weight-medium;
                color: $color-text-primary;
            }

            .switch-desc {
                font-size: $font-size-sm;
                color: $color-text-secondary;
            }
        }
    }

    .textarea-wrap {
        position: relative;

        .char-count {
            position: absolute;
            right: $spacing-compact;
            bottom: $spacing-tight;
            font-size: $font-size-xs;
            font-variant-numeric: tabular-nums;
            color: $color-text-placeholder;
            pointer-events: none;
        }
    }
}
</style>
