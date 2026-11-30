<template>
    <div class="profile-window">
        <TitleBar :needMax="false" title="个人资料" />
        <div class="scroll-container scroll-bar-thin">
            <div class="profile-content">
                <!-- 顶部 Hero 个人名片 -->
                <div class="hero-card">
                    <div class="hero-banner"></div>
                    <div class="hero-body">
                        <div class="avatar-ring">
                            <AvatarUpload :uid="userStore.getUserID()" :close-on-backdrop="false"
                                @success="handleAvatarSuccess" />
                        </div>
                        <div class="name-row">
                            <span class="user-name">{{ userInfo?.user_name || '加载中...' }}</span>
                            <Male v-if="userInfo?.gender === ImTypes.Gender.GENDER_MALE"
                                class="gender-icon male app-icon app-icon--sm" />
                            <Female v-else-if="userInfo?.gender === ImTypes.Gender.GENDER_FEMALE"
                                class="gender-icon female app-icon app-icon--sm" />
                        </div>
                        <CusTooltip v-if="userInfo?.user_id" content="点击复制 ID" placement="top">
                            <div class="uid-pill" @click="copyId(String(userInfo.user_id))">
                                <span>ID: {{ userInfo.user_id }}</span>
                                <Copy class="copy-icon app-icon app-icon--xs" />
                            </div>
                        </CusTooltip>
                        <p class="user-signature" :class="{ muted: !userInfo?.personal_signature }">
                            {{ userInfo?.personal_signature || '这个人很懒，还没有填写个性签名' }}
                        </p>
                    </div>
                </div>

                <!-- 信息卡片组 -->
                <div class="info-cards">
                    <div class="info-card">
                        <div class="card-title">基本信息</div>
                        <div class="info-row">
                            <span class="label">用户 ID</span>
                            <CusTooltip :content="userInfo?.user_id ? '点击复制' : ''" placement="top">
                                <span class="value copyable" @click="copyId(String(userInfo?.user_id || ''))">
                                    <span class="mono">{{ userInfo?.user_id ?? '-' }}</span>
                                    <Copy v-if="userInfo?.user_id" class="copy-icon app-icon app-icon--xs" />
                                </span>
                            </CusTooltip>
                        </div>
                        <div class="info-row">
                            <span class="label">用户名</span>
                            <span class="value">{{ userInfo?.user_name || '-' }}</span>
                        </div>
                        <div class="info-row">
                            <span class="label">性别</span>
                            <span class="value">{{ genderText }}</span>
                        </div>
                        <div class="info-row">
                            <span class="label">手机号</span>
                            <span class="value mono">{{ maskPhone(userInfo?.phone) }}</span>
                        </div>
                    </div>

                    <div class="info-card">
                        <div class="card-title">账号与隐私</div>
                        <div class="info-row">
                            <span class="label">加好友方式</span>
                            <span class="value">{{ joinTypeText }}</span>
                        </div>
                        <div class="info-row">
                            <span class="label">个性签名</span>
                            <span class="value signature" :class="{ muted: !userInfo?.personal_signature }">
                                {{ userInfo?.personal_signature || '未设置' }}
                            </span>
                        </div>
                    </div>
                </div>

                <!-- 底部操作按钮 -->
                <div class="action-buttons">
                    <CusButton type="primary" @click="openEditDialog" :show-icon="false">
                        编辑资料
                    </CusButton>
                </div>

                <!-- 编辑资料模态框：禁止点击遮罩关闭，避免填表误触丢失 -->
                <CusModal :visible="showEditDialog" title="编辑资料" width="380px" :close-on-backdrop="false"
                    @close="closeEditDialog">
                    <div class="edit-form">
                        <div class="form-item">
                            <label for="profile-username">用户名</label>
                            <input id="profile-username" v-model="editForm.user_name" type="text" maxlength="24"
                                placeholder="请输入用户名" />
                        </div>

                        <div class="form-item">
                            <label>性别</label>
                            <div class="gender-segment">
                                <button type="button" class="gender-btn"
                                    :class="{ active: editForm.gender === ImTypes.Gender.GENDER_MALE }"
                                    @click="editForm.gender = ImTypes.Gender.GENDER_MALE">
                                    <Male class="gender-icon male app-icon app-icon--xs" />
                                    <span>男</span>
                                </button>
                                <button type="button" class="gender-btn"
                                    :class="{ active: editForm.gender === ImTypes.Gender.GENDER_FEMALE }"
                                    @click="editForm.gender = ImTypes.Gender.GENDER_FEMALE">
                                    <Female class="gender-icon female app-icon app-icon--xs" />
                                    <span>女</span>
                                </button>
                            </div>
                        </div>

                        <div class="form-item switch-card">
                            <div class="switch-text">
                                <span class="switch-title">加好友需要验证</span>
                                <span class="switch-desc">开启后对方添加你时需经你同意</span>
                            </div>
                            <CusSwitch v-model="editForm.join_type"
                                :active-value="ImTypes.JoinType.JOIN_TYPE_AFTER_APPROVAL"
                                :inactive-value="ImTypes.JoinType.JOIN_TYPE_DIRECT" :cooldown="0" />
                        </div>

                        <div class="form-item">
                            <label for="profile-signature">个性签名</label>
                            <div class="textarea-wrap">
                                <textarea id="profile-signature" v-model="editForm.personal_signature"
                                    placeholder="介绍一下自己吧~" maxlength="100" rows="3"></textarea>
                                <span class="char-count">{{ editForm.personal_signature.length }}/100</span>
                            </div>
                        </div>
                    </div>

                    <template #footer>
                        <CusButton class="modal-btn" type="normal" @click="closeEditDialog" :disabled="updating"
                            :show-icon="false">
                            取消
                        </CusButton>
                        <CusButton class="modal-btn" type="primary" @click="handleUpdateProfile" :loading="updating"
                            :show-icon="false">
                            保存修改
                        </CusButton>
                    </template>
                </CusModal>
            </div>
        </div>
    </div>
</template>

<script setup lang="ts">
import { computed, onMounted, ref } from 'vue';
import { ElMessage } from 'element-plus';
import { Copy, Female, Male } from 'reicon-vue';
import { ImTypes, ResourceType, UpdateAction } from '@shared/types';
import { useUserStore } from '@/src/store/user';
import { useFriendActions } from '@/src/composables/useFriendActions';
import { signalWindowReady } from '@/src/utils/window';
import { copyToClipboard } from '@/src/utils/clipboard';
import { cacheService, userService } from '@/src/services';

const userStore = useUserStore();
const { updateMyUserInfo, loadUserInfo } = useFriendActions();

const userInfo = computed(() => userStore.getUser(userStore.getUserID()));

const genderText = computed(() => {
    if (!userInfo.value) return '-';
    switch (userInfo.value.gender) {
        case ImTypes.Gender.GENDER_MALE: return '男';
        case ImTypes.Gender.GENDER_FEMALE: return '女';
        default: return '未知';
    }
});

const joinTypeText = computed(() => {
    if (!userInfo.value) return '-';
    switch (userInfo.value.join_type) {
        case ImTypes.JoinType.JOIN_TYPE_DIRECT: return '直接添加';
        case ImTypes.JoinType.JOIN_TYPE_AFTER_APPROVAL: return '需要验证';
        default: return '未知';
    }
});

const maskPhone = (phone?: string) => {
    if (!phone) return '-';
    if (phone.length >= 7) {
        return phone.slice(0, 3) + '****' + phone.slice(-4);
    }
    return phone;
};

const copyId = (id: string) => {
    if (!id) return;
    void copyToClipboard(id, { successMsg: '用户 ID 已复制' });
};

const handleAvatarSuccess = async (url: string) => {
    if (!userInfo.value) {
        ElMessage.error('用户信息不存在');
        return;
    }
    try {
        await cacheService.updateItems(UpdateAction.Update, ResourceType.USER, [{ ...userInfo.value, avatar: url }]);
        await userService.cacheLoginAccount(userStore.getUserID());
        ElMessage.success('头像更新成功');
    } catch (error) {
        console.error('Failed to update avatar:', error);
        ElMessage.error('头像更新失败');
    }
};

// Edit Profile Logic
const showEditDialog = ref(false);
const editForm = ref({
    user_name: '',
    gender: ImTypes.Gender.GENDER_MALE,
    join_type: ImTypes.JoinType.JOIN_TYPE_DIRECT,
    personal_signature: ''
});
const updating = ref(false);

const openEditDialog = () => {
    if (!userInfo.value) return;
    editForm.value = {
        user_name: userInfo.value.user_name,
        gender: userInfo.value.gender,
        join_type: userInfo.value.join_type,
        personal_signature: userInfo.value.personal_signature || ''
    };
    showEditDialog.value = true;
};

const closeEditDialog = () => {
    if (updating.value) return;
    showEditDialog.value = false;
};

const handleUpdateProfile = async () => {
    if (!userInfo.value) {
        ElMessage.error('用户信息不存在');
        return;
    }
    if (!editForm.value.user_name.trim()) {
        ElMessage.warning('用户名不能为空');
        return;
    }

    updating.value = true;
    try {
        const changes: ImTypes.UserInfo = {
            user_id: userInfo.value.user_id,
            user_name: '',
            avatar: userInfo.value.avatar,
            phone: userInfo.value.phone,
            gender: userInfo.value.gender,
            join_type: userInfo.value.join_type,
            status: userInfo.value.status,
            personal_signature: '',
            create_time: userInfo.value.create_time,
            update_time: userInfo.value.update_time,
        };
        let hasChanged = false;
        if (userInfo.value.user_name !== editForm.value.user_name) { changes.user_name = editForm.value.user_name; hasChanged = true; }
        if (userInfo.value.gender !== editForm.value.gender) { changes.gender = editForm.value.gender; hasChanged = true; }
        if (userInfo.value.join_type !== editForm.value.join_type) { changes.join_type = editForm.value.join_type; hasChanged = true; }
        if (userInfo.value.personal_signature !== editForm.value.personal_signature) { changes.personal_signature = editForm.value.personal_signature; hasChanged = true; }

        if (!hasChanged) {
            showEditDialog.value = false;
            return;
        }

        const success = await updateMyUserInfo(changes);
        if (success) {
            ElMessage.success('修改成功');
            showEditDialog.value = false;
        } else {
            ElMessage.error('修改失败');
        }
    } catch (error) {
        console.error('Failed to update profile:', error);
    } finally {
        updating.value = false;
    }
};

onMounted(async () => {
    await loadUserInfo(userStore.getUserID());
    signalWindowReady();
});
</script>

<style scoped lang="scss">
.profile-window {
    display: flex;
    flex-direction: column;
    width: 100%;
    height: 100%;
    overflow: hidden;
    background: $bg-body;

    .scroll-container {
        flex: 1;
        -webkit-app-region: no-drag;
        overflow-y: auto;
        position: relative;
    }
}

.profile-content {
    display: flex;
    flex-direction: column;
    align-items: center;
    padding: 16px 24px 28px;
    max-width: 420px;
    width: 100%;
    margin: 0 auto;
    box-sizing: border-box;
    gap: 14px;
}

.hero-card {
    width: 100%;
    background: $bg-card;
    border: 1px solid $color-border;
    border-radius: 14px;
    overflow: hidden;
    box-shadow: 0 2px 10px rgba(0, 0, 0, 0.03);

    .hero-banner {
        height: 58px;
        background: linear-gradient(135deg, rgba(24, 144, 255, 0.16) 0%, rgba(56, 189, 248, 0.1) 100%);
        border-bottom: 1px solid var(--border-divider, rgba(128, 128, 128, 0.12));
    }

    .hero-body {
        display: flex;
        flex-direction: column;
        align-items: center;
        padding: 0 20px 20px;
        margin-top: -44px;

        .avatar-ring {
            padding: 4px;
            border-radius: 50%;
            background: $bg-card;
            box-shadow: 0 4px 14px rgba(0, 0, 0, 0.1);
        }

        .name-row {
            margin-top: 10px;
            display: flex;
            align-items: center;
            justify-content: center;
            gap: 6px;
            max-width: 100%;

            .user-name {
                font-size: 18px;
                font-weight: $font-weight-semibold;
                color: $color-text-primary;
                @include ellipsis;
            }
        }

        .uid-pill {
            margin-top: 6px;
            display: inline-flex;
            align-items: center;
            gap: 5px;
            padding: 2px 10px;
            border-radius: 999px;
            background: $bg-hover;
            color: $color-text-secondary;
            font-size: 12px;
            font-variant-numeric: tabular-nums;
            cursor: pointer;
            transition: background-color 0.15s ease, color 0.15s ease;

            .copy-icon {
                width: 12px;
                height: 12px;
                opacity: 0.7;
            }

            &:hover {
                background: $bg-active;
                color: $color-primary;

                .copy-icon {
                    opacity: 1;
                }
            }
        }

        .user-signature {
            margin: 10px 0 0;
            font-size: 12.5px;
            line-height: 1.5;
            color: $color-text-secondary;
            text-align: center;
            max-width: 100%;
            word-break: break-word;

            &.muted {
                color: $color-text-placeholder;
            }
        }
    }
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

.info-cards {
    width: 100%;
    display: flex;
    flex-direction: column;
    gap: 14px;

    .info-card {
        background: $bg-card;
        border-radius: 14px;
        padding: 14px 18px 6px;
        border: 1px solid $color-border;
        box-shadow: 0 2px 10px rgba(0, 0, 0, 0.02);

        .card-title {
            font-size: 12px;
            font-weight: $font-weight-semibold;
            color: $color-text-secondary;
            letter-spacing: 0.03em;
            margin-bottom: 6px;
        }

        .info-row {
            display: flex;
            justify-content: space-between;
            align-items: flex-start;
            gap: 16px;
            padding: 10px 0;
            border-bottom: 1px solid var(--border-divider, rgba(128, 128, 128, 0.12));

            &:last-child {
                border-bottom: none;
            }

            .label {
                font-size: 13px;
                color: $color-text-secondary;
                flex-shrink: 0;
            }

            .value {
                font-size: 13px;
                color: $color-text-primary;
                text-align: right;
                word-break: break-word;
                max-width: 65%;

                &.mono,
                .mono {
                    font-variant-numeric: tabular-nums;
                }

                &.muted {
                    color: $color-text-placeholder;
                }

                &.signature {
                    line-height: 1.5;
                }

                &.copyable {
                    display: inline-flex;
                    align-items: center;
                    gap: 5px;
                    cursor: pointer;
                    transition: color 0.15s ease;

                    .copy-icon {
                        width: 12px;
                        height: 12px;
                        color: $color-text-placeholder;
                    }

                    &:hover {
                        color: $color-primary;

                        .copy-icon {
                            color: $color-primary;
                        }
                    }
                }
            }
        }
    }
}

.action-buttons {
    margin-top: 2px;
    display: flex;
    width: 100%;

    :deep(.cus-button) {
        flex: 1;
        height: 42px !important;
        border-radius: 10px !important;
        font-size: 14px !important;
        font-weight: 500;
    }
}

/* 编辑资料表单（承载于 CusModal） */
.edit-form {
    display: flex;
    flex-direction: column;
    gap: 16px;

    .form-item {
        display: flex;
        flex-direction: column;
        gap: 7px;

        label {
            font-size: 12.5px;
            font-weight: 500;
            color: $color-text-secondary;
        }

        input[type="text"],
        textarea {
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

        textarea {
            resize: none;
            padding-bottom: 22px;
        }
    }

    .gender-segment {
        display: grid;
        grid-template-columns: 1fr 1fr;
        gap: 8px;

        .gender-btn {
            height: 36px;
            display: inline-flex;
            align-items: center;
            justify-content: center;
            gap: 6px;
            border-radius: 8px;
            border: 1px solid $color-border;
            background: $bg-body;
            color: $color-text-secondary;
            font-family: inherit;
            font-size: 13px;
            font-weight: 500;
            cursor: pointer;
            transition: all 0.18s ease;

            &:hover {
                border-color: var(--color-primary-light, #40a9ff);
                color: $color-text-primary;
            }

            &.active {
                background: rgba(24, 144, 255, 0.1);
                border-color: $color-primary;
                color: $color-primary;
            }
        }
    }

    .switch-card {
        flex-direction: row !important;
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

.modal-btn {
    min-width: 84px;
    height: 36px !important;
    border-radius: 8px !important;
    font-size: 13.5px !important;
}
</style>
