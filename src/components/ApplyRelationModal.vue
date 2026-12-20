<template>
  <CusModal
    :visible="visible"
    :title="searchType === 'user' ? '申请添加好友' : '申请加入群聊'"
    width="var(--modal-compact-width)"
    @close="handleClose"
  >
    <div class="dialog-content" v-if="targetUser || targetGroup">
      <div class="user-preview">
        <Avatar
          :uid="targetUser ? targetUser.user_id : (targetGroup?.id || 0)"
          :type="targetUser ? 'user' : 'group'"
          width="var(--modal-profile-size)" height="var(--modal-profile-size)"
          class="avatar"
        />
        <div class="info">
          <div class="name">{{ (targetUser ? targetUser.user_name : targetGroup?.name) || '未命名' }}</div>
          <div class="sub-info">
            <span>{{ targetUser ? '账号: ' + targetUser.user_id : '群号: ' + targetGroup?.id }}</span>
            <template v-if="targetUser">
              <Male class="gender-icon app-icon app-icon--sm male" v-if="targetUser.gender === ImTypes.Gender.GENDER_MALE" />
              <Female class="gender-icon app-icon app-icon--sm female" v-else-if="targetUser.gender === ImTypes.Gender.GENDER_FEMALE" />
            </template>
          </div>
          <div class="sub-info" v-if="targetUser && targetUser.phone">手机: {{ targetUser.phone }}</div>
        </div>
      </div>

      <div class="input-form">
        <div class="label">验证信息</div>
        <textarea v-model="localApplyMessage" class="msg-input" placeholder="请输入验证信息，例如：我是..." rows="3"></textarea>
      </div>
    </div>

    <template #footer>
      <CusButton type="normal" :show-icon="false" @click="handleClose">取消</CusButton>
      <CusButton type="primary" :show-icon="false" @click="handleSubmit">确认</CusButton>
    </template>
  </CusModal>
</template>

<script setup lang="ts">
import { ref, watch } from 'vue';
import { ImTypes } from '@shared/types';
import { Male, Female } from 'reicon-vue';

defineOptions({ name: 'ApplyRelationModal' });

const props = defineProps<{
  visible: boolean;
  searchType: 'user' | 'group';
  targetUser: ImTypes.UserInfo | null;
  targetGroup: ImTypes.GroupInfo | null;
}>();

const emit = defineEmits<{
  (e: 'close'): void;
  (e: 'submit', message: string): void;
}>();

const localApplyMessage = ref('');

// Reset message on visible changes
watch(() => props.visible, (newVal) => {
  if (newVal) {
    localApplyMessage.value = '';
  }
});

const handleClose = () => {
  emit('close');
};

const handleSubmit = () => {
  emit('submit', localApplyMessage.value);
};
</script>

<style scoped lang="scss">
.dialog-content {
  display: flex;
  flex-direction: column;
  gap: $spacing-lg;

  .user-preview {
    display: flex;
    align-items: center;
    gap: $spacing-md;
    background-color: var(--bg-body);
    padding: $spacing-md;
    border-radius: var(--radius-md);

    .avatar {
      flex: none;
      border-radius: var(--radius-full);
      object-fit: cover;
      border: 1px solid var(--border-color);
    }

    .info {
      display: flex;
      flex-direction: column;
      gap: $spacing-xxs;
      flex: 1;
      min-width: 0;

      .name {
        font-size: $font-size-lg;
        font-weight: $font-weight-bold;
        color: var(--text-title);
        @include ellipsis;
      }

      .sub-info {
        font-size: $font-size-sm;
        color: var(--text-secondary);
        display: flex;
        align-items: center;
        gap: $spacing-tight;

        .gender-icon {
          width: $icon-size-xs;
          height: $icon-size-xs;
          &.male {
            color: var(--gender-male);
          }
          &.female {
            color: var(--gender-female);
          }
        }
      }
    }
  }

  .input-form {
    display: flex;
    flex-direction: column;
    gap: $spacing-sm;

    .label {
      font-size: $font-size-sm;
      color: var(--text-title);
      font-weight: $font-weight-medium;
    }

    .msg-input {
      width: 100%;
      padding: $spacing-compact;
      border: 1px solid var(--border-divider);
      border-radius: var(--radius-md);
      font-size: $font-size-sm;
      color: var(--text-primary);
      background-color: var(--bg-body);
      resize: none;
      overflow-y: auto;
      outline: none;
      transition: border-color var(--dialog-transition), box-shadow var(--dialog-transition);
      font-family: inherit;
      box-sizing: border-box;

      &:focus {
        border-color: $color-primary;
        background-color: var(--surface-default);
        box-shadow: var(--focus-ring);
      }

      &::placeholder {
        color: var(--text-placeholder);
      }
    }
  }
}
</style>
