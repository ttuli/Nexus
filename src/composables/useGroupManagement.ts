import { computed, ref, watch, onUnmounted, toValue, type MaybeRefOrGetter } from 'vue';
import { ElMessage } from 'element-plus';
import { ApiTypes, ImTypes } from '@shared/types';
import CusDialog from '@/src/components/CusDialog';
import CusInputDialog from '@/src/components/CusInputDialog';
import { DialogResult } from '@/src/components/CusDialog/types';
import { fileService } from '@/src/services/fileService';
import { useGroup } from './useGroup';
import { useGroupActions } from './useGroupActions';

/**
 * 群组管理共享编排（群设置弹窗、头像裁剪待提交、我的群昵称编辑、群成员邀请/查看/移除、群号复制）。
 * 供群聊会话侧栏（GroupSessionSidebar）与联系人群组详情（GroupDetail）共用。
 *
 * @param groupIdInput 群 ID，可为 ref / getter / 原始值
 */
export function useGroupManagement(groupIdInput: MaybeRefOrGetter<number>) {
    const { inviteGroupMembers, removeGroupMembers, setMyGroupNickname } = useGroupActions();

    const {
        groupId,
        groupInfo,
        isMember,
        members,
        currentUserMember,
        isOwner,
        isOwnerOrAdmin,
        myNickname,
        joinTypeLabel,
        copyGroupId: copyGroupIdToClipboard,
        updateGroup,
    } = useGroup(groupIdInput);

    // ---- 群号复制 ----
    const copyGroupId = async () => {
        const ok = await copyGroupIdToClipboard();
        ok ? ElMessage.success('群号已复制') : ElMessage.error('复制失败，请手动复制');
    };

    // ---- 群头像待提交状态（裁剪后暂存，点击保存时再上传并合并提交） ----
    const pendingAvatarFile = ref<File | null>(null);
    const pendingAvatarPreview = ref('');

    const clearPendingAvatar = () => {
        if (pendingAvatarPreview.value) {
            URL.revokeObjectURL(pendingAvatarPreview.value);
            pendingAvatarPreview.value = '';
        }
        pendingAvatarFile.value = null;
    };

    const handleAvatarSelect = ({ file, previewUrl }: { file: File; previewUrl: string }) => {
        if (!groupInfo.value || !isOwnerOrAdmin.value || submitLoading.value) {
            URL.revokeObjectURL(previewUrl);
            return;
        }
        clearPendingAvatar();
        pendingAvatarFile.value = file;
        pendingAvatarPreview.value = previewUrl;
    };

    // ---- 我的群昵称编辑 ----
    const editMyNickname = async () => {
        if (!groupId.value || !isMember.value) return;
        const currentNickname = currentUserMember.value?.nickname || '';
        const newNickname = await CusInputDialog.open({
            title: '修改我在本群的昵称',
            placeholder: '请输入本群昵称（留空清除）',
            initialValue: currentNickname,
            maxLength: 20,
            allowEmpty: true,
        });
        if (newNickname === undefined || newNickname === currentNickname) return;

        try {
            const success = await setMyGroupNickname(groupId.value, newNickname);
            success ? ElMessage.success('本群昵称修改成功') : ElMessage.error('修改失败');
        } catch {
            ElMessage.error('请求失败');
        }
    };

    // ---- 群设置弹窗 ----
    const settingsDialogVisible = ref(false);
    const submitLoading = ref(false);
    const editForm = ref({
        name: '',
        join_type: ImTypes.JoinType.JOIN_TYPE_DIRECT,
        notice: '',
    });

    const openGroupSettings = () => {
        if (!groupInfo.value || !isOwnerOrAdmin.value) return;
        clearPendingAvatar();
        editForm.value = {
            name: groupInfo.value.name || '',
            join_type: groupInfo.value.join_type ?? ImTypes.JoinType.JOIN_TYPE_DIRECT,
            notice: groupInfo.value.notice || '',
        };
        settingsDialogVisible.value = true;
    };

    const closeGroupSettings = () => {
        if (submitLoading.value) return;
        settingsDialogVisible.value = false;
        clearPendingAvatar();
    };

    const saveGroupSettings = async () => {
        if (!groupInfo.value || !isOwnerOrAdmin.value || submitLoading.value) return;

        const trimmedName = editForm.value.name.trim();
        const trimmedNotice = editForm.value.notice.trim();
        if (!trimmedName) {
            ElMessage.warning('群名称不能为空');
            return;
        }

        const currentName = groupInfo.value.name || '';
        const currentNotice = groupInfo.value.notice || '';
        const currentJoinType = groupInfo.value.join_type ?? ImTypes.JoinType.JOIN_TYPE_DIRECT;

        const hasChanged = trimmedName !== currentName
            || trimmedNotice !== currentNotice
            || editForm.value.join_type !== currentJoinType
            || !!pendingAvatarFile.value;

        if (!hasChanged) {
            closeGroupSettings();
            return;
        }

        submitLoading.value = true;
        try {
            let uploadedAvatarUrl: string | undefined;
            if (pendingAvatarFile.value) {
                const { promise } = fileService.uploadFile(
                    pendingAvatarFile.value,
                    ApiTypes.file.FileType.FileTypeGroupAvatar,
                );
                uploadedAvatarUrl = await promise;
            }

            const success = await updateGroup({
                name: trimmedName,
                notice: trimmedNotice,
                join_type: editForm.value.join_type,
                ...(uploadedAvatarUrl ? { avatar: uploadedAvatarUrl } : {}),
            });
            if (success) {
                clearPendingAvatar();
                settingsDialogVisible.value = false;
                ElMessage.success('设置修改成功');
            } else {
                ElMessage.error('修改失败');
            }
        } catch {
            ElMessage.error(pendingAvatarFile.value ? '头像上传或保存失败，请重试' : '网络请求失败');
        } finally {
            submitLoading.value = false;
        }
    };

    // ---- 全部群成员弹窗 ----
    const allMembersModalVisible = ref(false);
    const viewAllMembers = () => {
        allMembersModalVisible.value = true;
    };

    // ---- 邀请新成员 ----
    const inviteDialogVisible = ref(false);
    const inviteSubmitLoading = ref(false);
    const inviteMembers = () => {
        inviteDialogVisible.value = true;
    };

    const handleInviteMembers = async (data: { name: string; userIds: number[] }) => {
        const gid = toValue(groupId);
        if (!gid || data.userIds.length === 0) return;
        inviteSubmitLoading.value = true;
        try {
            const successCount = await inviteGroupMembers(gid, data.userIds);
            if (successCount === null) {
                ElMessage.error('邀请失败');
                return;
            }
            // 邀请为待确认制：仅发送邀请，被邀请人接受后才入群
            if (successCount > 0) {
                ElMessage.success(`已向 ${successCount} 人发送入群邀请，等待对方确认`);
            } else {
                ElMessage.info('所选用户已在群中或已有待处理邀请');
            }
            inviteDialogVisible.value = false;
        } catch (error) {
            console.error('[useGroupManagement] invite members failed', error);
            ElMessage.error('网络请求失败');
        } finally {
            inviteSubmitLoading.value = false;
        }
    };

    // ---- 移除成员 ----
    const removeDialogVisible = ref(false);
    const removeSubmitLoading = ref(false);
    const removeMembers = () => {
        removeDialogVisible.value = true;
    };

    const handleRemoveMembers = async (userIds: number[]) => {
        const gid = toValue(groupId);
        if (!gid || userIds.length === 0) return;

        const confirmRes = await CusDialog.open({
            title: '提示',
            content: `确定要从群聊中移除选中的 ${userIds.length} 位成员吗？`,
            showCancel: true,
            confirmText: '确定',
            cancelText: '取消',
        });
        if (confirmRes !== DialogResult.Confirm) return;

        removeSubmitLoading.value = true;
        try {
            // 成员缓存先行摘除（列表即时刷新）；"xx 移除了 xx"系统消息与人数/本地 DB
            // 的权威同步由服务端 KICK 通知回执写入（携带 msg_id / session_id / seq）
            const ok = await removeGroupMembers(gid, userIds);
            if (ok) {
                removeDialogVisible.value = false;
                ElMessage.success('已移除选中的成员');
            } else {
                ElMessage.error('移除失败');
            }
        } catch (e) {
            console.error('[useGroupManagement] remove members failed', e);
            ElMessage.error('操作失败');
        } finally {
            removeSubmitLoading.value = false;
        }
    };

    watch(groupId, () => {
        clearPendingAvatar();
        settingsDialogVisible.value = false;
        allMembersModalVisible.value = false;
        inviteDialogVisible.value = false;
        removeDialogVisible.value = false;
    });

    onUnmounted(() => {
        clearPendingAvatar();
    });

    const existingMemberIds = computed(() => members.value.map(m => m.user_id));

    return {
        // 群状态
        groupId,
        groupInfo,
        isMember,
        members,
        existingMemberIds,
        currentUserMember,
        isOwner,
        isOwnerOrAdmin,
        myNickname,
        joinTypeLabel,
        updateGroup,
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
    };
}
