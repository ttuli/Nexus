import { computed, ref, watch, onMounted, toValue, type MaybeRefOrGetter } from 'vue';
import { ImTypes } from '@shared/types';
import { useUserStore } from '@/src/store/user';
import { useGroupActions } from './useGroupActions';
import { useGroupManagement } from './useGroupManagement';
import { updateSessionOptions } from './sessionActions';
import { extractTargetIdFromSessionId } from '@/src/utils/sessionUtils';

/**
 * 群聊会话侧栏的视图逻辑（GroupSessionSidebar 专属 view-model）。
 *
 * 定位：组合 useGroupManagement 提供的跨视图群管理能力，并补充会话侧栏特有的
 * 成员拉取时机及置顶 / 免打扰开关编排。
 *
 * @param chatInput 当前群会话（ref / getter / 原始值）
 */
export function useGroupSessionSidebar(
    chatInput: MaybeRefOrGetter<ImTypes.Session>,
) {
    const userStore = useUserStore();
    const { loadGroupMembers } = useGroupActions();

    const chat = computed(() => toValue(chatInput));
    const targetIdVal = computed(() =>
        extractTargetIdFromSessionId(chat.value.session_key, userStore.getUserID()) || 0);

    const {
        groupInfo,
        members: groupMembers,
        currentUserMember,
        isOwner,
        isOwnerOrAdmin,
        myNickname,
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
    } = useGroupManagement(targetIdVal);

    onMounted(() => {
        if (targetIdVal.value && groupMembers.value.length === 0) {
            loadGroupMembers(targetIdVal.value);
        }
    });

    watch(() => targetIdVal.value, (newId) => {
        if (newId) {
            loadGroupMembers(newId);
        }
    });

    // ---- 置顶 / 免打扰 ----
    const pinLoading = ref(false);
    const disturbLoading = ref(false);

    const handleUpdatePinned = async () => {
        if (pinLoading.value) return;
        pinLoading.value = true;
        try {
            await updateSessionOptions(chat.value.session_key, 3 - chat.value.is_top, undefined);
        } finally {
            pinLoading.value = false;
        }
    };

    const handleUpdateDisturb = async () => {
        if (disturbLoading.value) return;
        disturbLoading.value = true;
        try {
            await updateSessionOptions(chat.value.session_key, undefined, 3 - chat.value.is_disturb);
        } finally {
            disturbLoading.value = false;
        }
    };

    return {
        // 群状态
        targetIdVal,
        groupInfo,
        groupMembers,
        currentUserMember,
        isOwner,
        isOwnerOrAdmin,
        myNickname,
        // 群号
        copyGroupId,
        // 群头像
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
        manageDialogVisible,
        manageSubmitLoading,
        pendingRoleUserId,
        pendingKickUserId,
        manageMembers,
        handleRemoveMembers,
        handleSetMemberRole,
    };
}
