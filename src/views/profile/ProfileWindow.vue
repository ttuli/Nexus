<template>
    <div class="profile-window">
        <!-- 顶部固定区域：封面图紧贴窗口顶部 + 右上角窗口控制按钮 + 头像区（不参与滚动） -->
        <div class="profile-hero">
            <div class="cover-banner">
                <img :src="coverSrc" alt="个人资料封面" class="cover-image" draggable="false" @error="handleCoverError" />
                <!-- 仅顶部 34px 保留窗口拖拽，避免覆盖整个封面导致 Electron 下吞掉 :hover -->
                <div class="window-drag-strip"></div>
                <CusTooltip content="更换背景图" placement="top">
                    <button
                        type="button"
                        class="cover-camera-btn"
                        aria-label="更换背景图"
                        @click="handleCoverClick"
                    >
                        <svg viewBox="0 0 24 24" class="camera-icon">
                            <path
                                d="M12 15.5c1.93 0 3.5-1.57 3.5-3.5s-1.57-3.5-3.5-3.5-3.5 1.57-3.5 3.5 1.57 3.5 3.5 3.5zM17.5 9c.28 0 .5-.22.5-.5s-.22-.5-.5-.5-.5.22-.5.5.22.5.5.5zM20 4h-3.17l-1.24-1.35c-.37-.41-.91-.65-1.47-.65H9.88c-.56 0-1.1.24-1.47.65L7.17 4H4c-1.1 0-2 .9-2 2v12c0 1.1.9 2 2 2h16c1.1 0 2-.9 2-2V6c0-1.1-.9-2-2-2zm-8 13c-2.76 0-5-2.24-5-5s2.24-5 5-5 5 2.24 5 5-2.24 5-5 5z"
                            />
                        </svg>
                    </button>
                </CusTooltip>
                <div class="window-controls">
                    <button type="button" class="control-btn min-btn" aria-label="最小化" @click="handleMinimize">
                        <Minus class="app-icon app-icon--xs" />
                    </button>
                    <button type="button" class="control-btn close-btn" aria-label="关闭" @click="handleClose">
                        <X class="app-icon app-icon--xs" />
                    </button>
                </div>
            </div>

            <!-- 左下重叠圆形头像 + 昵称预览 -->
            <div class="avatar-bar">
                <div class="avatar-ring">
                    <AvatarUpload
                        :uid="userStore.getUserID()"
                        :close-on-backdrop="false"
                        style="width: 100%; height: 100%;"
                        @success="handleAvatarSuccess"
                    />
                </div>
                <div class="identity-meta">
                    <div class="identity-name-row">
                        <span class="identity-name">{{ form.user_name || userInfo?.user_name || '加载中...' }}</span>
                        <Male
                            v-if="form.gender === ImTypes.Gender.GENDER_MALE"
                            class="gender-icon male app-icon app-icon--sm"
                        />
                        <Female
                            v-else-if="form.gender === ImTypes.Gender.GENDER_FEMALE"
                            class="gender-icon female app-icon app-icon--sm"
                        />
                    </div>
                </div>
            </div>
        </div>

        <!-- 仅下方信息表单区滚动，左右各留 5px 空白 -->
        <div class="scroll-container scroll-bar-thin">
            <!-- 页面内直接编辑表单 -->
            <div class="profile-form">
                <div class="form-row two-cols">
                    <div class="form-item">
                        <label>用户 ID</label>
                        <CusInput :model-value="String(userInfo?.user_id ?? '-')" size="sm" readonly>
                            <template v-if="userInfo?.user_id" #right-area>
                                <CusTooltip content="点击复制 ID" placement="top">
                                    <button
                                        type="button"
                                        class="input-action-btn"
                                        aria-label="复制用户 ID"
                                        @click="copyId(String(userInfo.user_id))"
                                    >
                                        <Copy class="app-icon app-icon--xs" />
                                    </button>
                                </CusTooltip>
                            </template>
                        </CusInput>
                    </div>

                    <div class="form-item">
                        <label>手机号</label>
                        <CusInput :model-value="maskPhone(userInfo?.phone)" size="sm" readonly />
                    </div>
                </div>

                <div class="form-item">
                    <label for="profile-username">用户名</label>
                    <CusInput
                        id="profile-username"
                        v-model="form.user_name"
                        size="sm"
                        :maxlength="24"
                        placeholder="请输入用户名"
                    >
                        <template v-if="form.user_name.trim()" #right-area>
                            <Check class="valid-check-icon app-icon app-icon--xs" />
                        </template>
                    </CusInput>
                </div>

                <div class="form-item">
                    <label>性别</label>
                    <div class="gender-segment">
                        <button
                            type="button"
                            class="gender-btn"
                            :class="{ active: form.gender === ImTypes.Gender.GENDER_MALE }"
                            @click="form.gender = ImTypes.Gender.GENDER_MALE"
                        >
                            <Male class="gender-icon male app-icon app-icon--xs" />
                            <span>男</span>
                        </button>
                        <button
                            type="button"
                            class="gender-btn"
                            :class="{ active: form.gender === ImTypes.Gender.GENDER_FEMALE }"
                            @click="form.gender = ImTypes.Gender.GENDER_FEMALE"
                        >
                            <Female class="gender-icon female app-icon app-icon--xs" />
                            <span>女</span>
                        </button>
                    </div>
                </div>

                <div class="switch-card">
                    <div class="switch-text">
                        <span class="switch-title">加好友需要验证</span>
                        <span class="switch-desc">开启后对方添加你时需经你同意</span>
                    </div>
                    <CusSwitch
                        v-model="form.join_type"
                        :active-value="ImTypes.JoinType.JOIN_TYPE_AFTER_APPROVAL"
                        :inactive-value="ImTypes.JoinType.JOIN_TYPE_DIRECT"
                        :cooldown="0"
                    />
                </div>

                <div class="form-item">
                    <label for="profile-signature">个性签名</label>
                    <textarea
                        id="profile-signature"
                        v-model="form.personal_signature"
                        class="signature-textarea scroll-bar-thin"
                        placeholder="介绍一下自己吧~"
                        maxlength="100"
                        rows="3"
                    ></textarea>
                    <div class="char-hint">还可输入 {{ 100 - form.personal_signature.length }} 字</div>
                </div>
            </div>
        </div>

        <!-- 底部操作区：默认隐藏，内容有修改时以高度动画平滑展开 -->
        <div class="footer-collapse" :class="{ open: hasChanges }">
            <div class="footer-collapse-inner">
                <div class="footer-bar">
                    <CusButton
                        class="footer-btn"
                        type="normal"
                        :disabled="updating"
                        :show-icon="false"
                        @click="handleCancel"
                    >
                        取消
                    </CusButton>
                    <CusButton
                        class="footer-btn"
                        type="primary"
                        :loading="updating"
                        :show-icon="false"
                        @click="handleUpdateProfile"
                    >
                        保存更改
                    </CusButton>
                </div>
            </div>
        </div>

        <CoverUploadModal ref="coverUploadModalRef" @success="handleCoverSuccess" />
    </div>
</template>

<script setup lang="ts">
import { computed, onMounted, ref, watch } from 'vue';
import { ElMessage } from 'element-plus';
import { Check, Copy, Female, Male, Minus, X } from 'reicon-vue';
import { ApiTypes, ImTypes, ResourceType, UpdateAction } from '@shared/types';
import { useUserStore } from '@/src/store/user';
import { useFriendActions } from '@/src/composables/useFriendActions';
import { useUserCover } from '@/src/composables/useUserCover';
import { signalWindowReady } from '@/src/utils/window';
import { copyToClipboard } from '@/src/utils/clipboard';
import { cacheService, userService, windowService } from '@/src/services';
import CoverUploadModal from '@/src/components/CoverUploadModal.vue';

const userStore = useUserStore();
const { updateMyUserInfo, loadUserInfo } = useFriendActions();

const userInfo = computed(() => userStore.getUser(userStore.getUserID()));
const coverUploadModalRef = ref<InstanceType<typeof CoverUploadModal> | null>(null);
const { coverSrc, handleCoverError } = useUserCover(() => userInfo.value?.background);

const initialized = ref(false);
const updating = ref(false);
const form = ref({
    user_name: '',
    gender: ImTypes.Gender.GENDER_MALE,
    join_type: ImTypes.JoinType.JOIN_TYPE_DIRECT,
    personal_signature: '',
});

const syncForm = (info: ImTypes.UserInfo) => {
    form.value = {
        user_name: info.user_name || '',
        gender: info.gender,
        join_type: info.join_type,
        personal_signature: info.personal_signature || '',
    };
};

const hasChanges = computed(() => {
    if (!initialized.value || !userInfo.value) return false;
    return (
        form.value.user_name !== (userInfo.value.user_name || '') ||
        form.value.gender !== userInfo.value.gender ||
        form.value.join_type !== userInfo.value.join_type ||
        form.value.personal_signature !== (userInfo.value.personal_signature || '')
    );
});

watch(userInfo, (info) => {
    if (!info) return;
    if (!initialized.value) {
        syncForm(info);
        initialized.value = true;
        return;
    }
    if (!hasChanges.value) {
        syncForm(info);
    }
}, { immediate: true });

const handleMinimize = () => {
    windowService.minimize();
};

const handleClose = () => {
    windowService.close();
};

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

const handleCoverClick = () => {
    coverUploadModalRef.value?.openPicker();
};

const handleCoverSuccess = async (url: string) => {
    if (!userInfo.value) {
        ElMessage.error('用户信息不存在');
        return;
    }
    try {
        const success = await updateMyUserInfo({
            user_name: '',
            gender: 0,
            avatar: '',
            join_type: 0,
            personal_signature: '',
            background: url,
        });
        if (success) {
            ElMessage.success('背景图更新成功');
        } else {
            ElMessage.error('背景图更新失败');
        }
    } catch (error) {
        console.error('Failed to update cover:', error);
        ElMessage.error('背景图更新失败');
    }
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

const handleCancel = () => {
    if (updating.value || !userInfo.value) return;
    syncForm(userInfo.value);
};

const handleUpdateProfile = async () => {
    if (!userInfo.value || !hasChanges.value || updating.value) return;
    const trimmedName = form.value.user_name.trim();
    if (!trimmedName) {
        ElMessage.warning('用户名不能为空');
        return;
    }

    updating.value = true;
    try {
        const changes: ApiTypes.user.UpdateInfoReq = {
            user_name: trimmedName !== (userInfo.value.user_name || '') ? trimmedName : '',
            gender: form.value.gender,
            avatar: userInfo.value.avatar,
            join_type: form.value.join_type,
            personal_signature: form.value.personal_signature,
            background: userInfo.value.background || '',
        };

        const success = await updateMyUserInfo(changes);
        if (success) {
            form.value.user_name = trimmedName;
            ElMessage.success('修改成功');
        } else {
            ElMessage.error('修改失败');
        }
    } catch (error) {
        console.error('Failed to update profile:', error);
        ElMessage.error('修改失败');
    } finally {
        updating.value = false;
    }
};

onMounted(async () => {
    const myId = userStore.getUserID();
    await loadUserInfo(myId);
    signalWindowReady();
    // 后台强刷同步多端修改的最新资料
    void loadUserInfo(myId, true);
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
    user-select: none;
}

.profile-hero {
    flex-shrink: 0;
}

.cover-banner {
    width: 100%;
    height: 180px;
    overflow: hidden;
    position: relative;
    background: #1e293b;
    -webkit-app-region: no-drag;

    .cover-image {
        width: 100%;
        height: 100%;
        object-fit: cover;
        display: block;
        user-select: none;
        -webkit-user-drag: none;
    }

    .window-drag-strip {
        position: absolute;
        top: 0;
        left: 0;
        right: 72px;
        height: 34px;
        z-index: 2;
        -webkit-app-region: drag;
    }

    .cover-camera-btn {
        position: absolute;
        top: 50%;
        left: 50%;
        transform: translate(-50%, -50%) scale(0.92);
        z-index: 2;
        width: 40px;
        height: 40px;
        padding: 0;
        border-radius: 50%;
        border: 1px solid rgba(255, 255, 255, 0.18);
        background: rgba(0, 0, 0, 0.45);
        backdrop-filter: blur(4px);
        display: flex;
        align-items: center;
        justify-content: center;
        cursor: pointer;
        opacity: 0;
        pointer-events: none;
        transition: opacity 0.24s ease, transform 0.24s ease, background-color 0.2s ease;

        .camera-icon {
            width: 20px;
            height: 20px;
            fill: #ffffff;
            filter: drop-shadow(0 1px 3px rgba(0, 0, 0, 0.25));
        }

        &:hover {
            background: rgba(0, 0, 0, 0.62);
            transform: translate(-50%, -50%) scale(1.06);
        }

        &:active {
            transform: translate(-50%, -50%) scale(0.96);
        }
    }

    &:hover .cover-camera-btn {
        opacity: 1;
        pointer-events: auto;
        transform: translate(-50%, -50%) scale(1);
    }

    .window-controls {
        position: absolute;
        top: 0;
        right: 0;
        z-index: 3;
        display: flex;
        align-items: center;
        -webkit-app-region: no-drag;

        .control-btn {
            width: 36px;
            height: 34px;
            border: none;
            background: transparent;
            color: rgba(255, 255, 255, 0.92);
            display: flex;
            align-items: center;
            justify-content: center;
            cursor: pointer;
            transition: background-color 0.2s ease, color 0.2s ease;

            &.min-btn:hover {
                background: rgba(255, 255, 255, 0.18);
                color: #ffffff;
            }

            &.min-btn:hover:active {
                background: rgba(255, 255, 255, 0.28);
            }

            &.close-btn:hover {
                background: red;
                color: #ffffff;
            }

            &.close-btn:hover:active {
                background: #cc0000;
                color: #ffffff;
            }
        }
    }
}

.avatar-bar {
    padding: 0 24px 12px;
    display: flex;
    align-items: flex-end;
    gap: 14px;

    .avatar-ring {
        width: 84px;
        height: 84px;
        padding: 4px;
        box-sizing: border-box;
        margin-top: -42px;
        border-radius: 50%;
        background: $bg-body;
        box-shadow: 0 4px 16px rgba(0, 0, 0, 0.14);
        flex-shrink: 0;
        position: relative;
        z-index: 2;
        -webkit-app-region: no-drag;
    }

    .identity-meta {
        flex: 1;
        min-width: 0;
        padding-bottom: 15px;
        display: flex;
        flex-direction: column;
        gap: 2px;

        .identity-name-row {
            display: flex;
            align-items: center;
            gap: 6px;
            min-width: 0;

            .identity-name {
                font-size: 16px;
                font-weight: $font-weight-semibold;
                color: $color-text-title;
                @include ellipsis;
            }
        }

    }
}

.scroll-container {
    flex: 1;
    min-height: 0;
    overflow-y: auto;
    margin: 0 5px;
    -webkit-app-region: no-drag;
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

.profile-form {
    padding: 12px 19px 24px;
    display: flex;
    flex-direction: column;
    gap: 16px;

    .form-row.two-cols {
        display: grid;
        grid-template-columns: 1fr 1fr;
        gap: 14px;
    }

    .form-item {
        display: flex;
        flex-direction: column;
        gap: 6px;
        min-width: 0;

        label {
            font-size: 12.5px;
            font-weight: $font-weight-medium;
            color: $color-text-title;
        }
    }

    .input-action-btn {
        border: none;
        background: transparent;
        color: $color-text-placeholder;
        width: 24px;
        height: 24px;
        padding: 0;
        border-radius: 6px;
        display: inline-flex;
        align-items: center;
        justify-content: center;
        cursor: pointer;
        transition: background-color 0.16s ease, color 0.16s ease;

        &:hover {
            background: $bg-hover;
            color: $color-primary;
        }
    }

    .valid-check-icon {
        color: #10b981;
        flex-shrink: 0;
    }

    .gender-segment {
        display: grid;
        grid-template-columns: 1fr 1fr;
        gap: 10px;

        .gender-btn {
            height: 38px;
            display: inline-flex;
            align-items: center;
            justify-content: center;
            gap: 6px;
            border-radius: var(--radius-md, 8px);
            border: 1px solid $color-border;
            background: var(--surface-default, #ffffff);
            color: $color-text-secondary;
            font-family: inherit;
            font-size: 13.5px;
            font-weight: $font-weight-medium;
            cursor: pointer;
            box-shadow: 0 1px 2px rgba(0, 0, 0, 0.03);
            transition: all 0.18s ease;

            [data-color-scheme='dark'] & {
                background: $bg-card;
            }

            &:hover {
                border-color: var(--color-primary-light, #40a9ff);
                color: $color-text-primary;
            }

            &.active {
                background: $color-primary-bg;
                border-color: $color-primary;
                color: $color-primary;
            }
        }
    }

    .switch-card {
        display: flex;
        align-items: center;
        justify-content: space-between;
        gap: 12px;
        padding: 11px 14px;
        border-radius: 10px;
        background: $bg-card;
        border: 1px solid $color-border;

        .switch-text {
            display: flex;
            flex-direction: column;
            gap: 2px;
            min-width: 0;

            .switch-title {
                font-size: 13px;
                font-weight: $font-weight-medium;
                color: $color-text-primary;
            }

            .switch-desc {
                font-size: 11.5px;
                color: $color-text-placeholder;
            }
        }
    }

    .signature-textarea {
        width: 100%;
        box-sizing: border-box;
        padding: 10px 12px;
        border-radius: var(--radius-md, 8px);
        border: 1px solid $color-border;
        background: var(--surface-default, #ffffff);
        color: $color-text-title;
        font-family: inherit;
        font-size: 13.5px;
        line-height: 1.55;
        resize: none;
        outline: none;
        user-select: text;
        box-shadow: 0 1px 2px rgba(0, 0, 0, 0.03);
        transition: border-color 0.18s ease, box-shadow 0.18s ease, background-color 0.18s ease;

        [data-color-scheme='dark'] & {
            background: $bg-card;
        }

        &::placeholder {
            color: $color-text-placeholder;
        }

        &:focus {
            border-color: $color-primary;
            box-shadow: 0 0 0 3px rgba(var(--color-primary-rgb), 0.12);
        }
    }

    .char-hint {
        font-size: 12px;
        color: $color-text-secondary;
        text-align: right;
        font-variant-numeric: tabular-nums;
    }
}

.footer-collapse {
    display: grid;
    grid-template-rows: 0fr;
    opacity: 0;
    visibility: hidden;
    pointer-events: none;
    flex-shrink: 0;
    transition:
        grid-template-rows 0.28s cubic-bezier(0.22, 1, 0.36, 1),
        opacity 0.22s ease,
        visibility 0.28s ease;

    &.open {
        grid-template-rows: 1fr;
        opacity: 1;
        visibility: visible;
        pointer-events: auto;
    }

    .footer-collapse-inner {
        overflow: hidden;
        min-height: 0;
    }

    .footer-bar {
        display: flex;
        align-items: center;
        justify-content: flex-end;
        gap: 10px;
        padding: 14px 24px 16px;
        border-top: 1px solid $color-border-divider;
        background: $bg-body;
        -webkit-app-region: no-drag;

        .footer-btn {
            width: auto;
            min-width: 88px;
            height: 36px !important;
            border-radius: 8px !important;
            font-size: 13.5px !important;
        }
    }
}
</style>
