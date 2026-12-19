import { ref, toValue, type MaybeRefOrGetter } from 'vue';
import { ElMessage } from 'element-plus';
import { At, MessageDots, ShieldCheck, ShieldCross, UserAdd, UserCheck } from 'reicon-vue';
import { ImTypes } from '@shared/types';
import contextMenu, { type MenuOption } from '@/src/components/ContextMenu';
import { userProfilePopover } from '@/src/components/UserProfilePopover';
import { useUserStore } from '@/src/store/user';
import { useGroupStore } from '@/src/store/group';
import { useGroupActions } from '@/src/composables/useGroupActions';
import { createGroupNameResolver } from '@/src/utils/displayName';

export interface UseGroupAvatarContextMenuOptions {
    /** 当前群聊 ID；非群聊时为 undefined */
    groupId: MaybeRefOrGetter<number | undefined>;
    /** 禁用 @ 功能时的提示原因（为空则允许） */
    disableMentionReason: MaybeRefOrGetter<string | undefined>;
    /** 点击「发消息」时进入私聊 */
    onMessage: (uid: number) => void;
    /** 点击「添加好友」时打开好友申请弹窗 */
    onAddFriend: (uid: number) => void | Promise<void>;
    /** 点击「@TA」时向输入框插入 @ 提及 */
    onMention: (payload: { uid: number; name: string }) => void;
}

/**
 * 群聊消息中右键成员头像的上下文菜单（发消息 / @TA / 添加好友 / 群主设为或取消管理员）
 */
export function useGroupAvatarContextMenu(options: UseGroupAvatarContextMenuOptions) {
    const userStore = useUserStore();
    const groupStore = useGroupStore();
    const { setGroupMemberRole } = useGroupActions();

    const pendingRoleUserId = ref<number | null>(null);

    const handleAvatarContextMenu = (event: MouseEvent, targetUid: number) => {
        const gid = toValue(options.groupId);
        const myId = userStore.getUserID();
        if (!gid || !targetUid || !myId || targetUid === myId) return;

        // 与头像左键名片卡互斥，避免双弹层重叠
        userProfilePopover.close();

        const members = groupStore.getGroupMembers(gid);
        const targetMember = members.find(m => m.user_id === targetUid);
        const myMember = members.find(m => m.user_id === myId);
        const isInGroup = groupStore.isJoinedGroup(gid);
        const amOwner = myMember?.role === ImTypes.GroupRole.GROUP_ROLE_OWNER
            || (!myMember && groupStore.getGroup(gid)?.owner_id === myId);

        const isFriend = userStore.isFriend(targetUid);
        const isApplying = !isFriend && userStore.isFriendRequest(targetUid);
        const displayName = createGroupNameResolver(gid)(targetUid) || `用户${targetUid}`;
        const disableReason = toValue(options.disableMentionReason);

        const items: MenuOption[] = [];

        if (isFriend) {
            items.push({
                key: 'message',
                label: '发消息',
                icon: MessageDots,
                onClick: () => options.onMessage(targetUid),
            });
        }

        // 仅自己在群内且对方仍在群中（成员未加载完时放行）才展示「@TA」
        const targetStillInGroup = members.length === 0 || Boolean(targetMember);
        if (isInGroup && targetStillInGroup) {
            items.push({
                key: 'mention',
                label: '@TA',
                icon: At,
                disabled: Boolean(disableReason),
                onClick: () => {
                    const reason = toValue(options.disableMentionReason);
                    if (reason) {
                        ElMessage.warning(reason);
                        return;
                    }
                    options.onMention({ uid: targetUid, name: displayName });
                },
            });
        }

        if (!isFriend) {
            items.push({
                key: 'add-friend',
                label: isApplying ? '等待验证' : '添加好友',
                icon: isApplying ? UserCheck : UserAdd,
                disabled: isApplying,
                onClick: () => options.onAddFriend(targetUid),
            });
        }

        // 群主专属：对仍在群内的非群主成员可设为 / 取消管理员
        if (amOwner && isInGroup && targetMember && targetMember.role !== ImTypes.GroupRole.GROUP_ROLE_OWNER) {
            const isAdmin = targetMember.role === ImTypes.GroupRole.GROUP_ROLE_ADMIN;
            const nextRole = isAdmin
                ? ImTypes.GroupRole.GROUP_ROLE_MEMBER
                : ImTypes.GroupRole.GROUP_ROLE_ADMIN;

            items.push({
                key: isAdmin ? 'remove-admin' : 'set-admin',
                label: isAdmin ? '取消管理员' : '设为管理员',
                icon: isAdmin ? ShieldCross : ShieldCheck,
                dividerBefore: items.length > 0,
                disabled: pendingRoleUserId.value === targetUid,
                onClick: async () => {
                    if (pendingRoleUserId.value !== null) return;
                    pendingRoleUserId.value = targetUid;
                    try {
                        const ok = await setGroupMemberRole(gid, targetUid, nextRole);
                        if (ok) {
                            ElMessage.success(
                                nextRole === ImTypes.GroupRole.GROUP_ROLE_ADMIN
                                    ? `已将「${displayName}」设为管理员`
                                    : `已取消「${displayName}」的管理员职位`,
                            );
                        } else {
                            ElMessage.error('职位设置失败');
                        }
                    } catch (e) {
                        console.error('[useGroupAvatarContextMenu] set member role failed', e);
                    } finally {
                        pendingRoleUserId.value = null;
                    }
                },
            });
        }

        if (items.length === 0) return;
        contextMenu.open(event, items);
    };

    return {
        handleAvatarContextMenu,
    };
}
