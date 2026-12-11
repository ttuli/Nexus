import { computed, toValue, watch, type MaybeRefOrGetter } from 'vue';
import { useUserStore } from '@/src/store/user';
import { useGroupStore } from '@/src/store/group';
import { useGroupActions } from '@/src/composables/useGroupActions';
import { sortGroupMembersByRole } from '@/src/utils/displayName';
import {
    AT_ALL_LABEL,
    AT_ALL_USER_ID,
    type MentionCandidate,
} from '@/src/utils/messageMention';

/**
 * 群聊 @ 候选人列表与成员预拉取：
 * - 进入已加入的群聊或触发 @ 时确保群成员已加载
 * - 自动在顶部附加「所有人」，其余成员按角色排序并排除自己
 */
export function useGroupMentionCandidates(groupIdInput: MaybeRefOrGetter<number | undefined>) {
    const userStore = useUserStore();
    const groupStore = useGroupStore();
    const { loadGroupMembers } = useGroupActions();

    const ensureGroupMembersLoaded = () => {
        const gid = toValue(groupIdInput);
        if (!gid || !groupStore.isJoinedGroup(gid)) return;
        if (groupStore.getGroupMembers(gid).length === 0) {
            void loadGroupMembers(gid);
        }
    };

    watch(
        () => toValue(groupIdInput),
        (gid) => {
            if (gid && gid > 0 && groupStore.isJoinedGroup(gid) && groupStore.getGroupMembers(gid).length === 0) {
                void loadGroupMembers(gid);
            }
        },
        { immediate: true },
    );

    const mentionCandidates = computed<MentionCandidate[]>(() => {
        const gid = toValue(groupIdInput);
        if (!gid) return [];
        const meId = userStore.userID;
        const members = sortGroupMembersByRole(groupStore.getGroupMembers(gid));
        const list: MentionCandidate[] = [
            {
                userId: AT_ALL_USER_ID,
                name: AT_ALL_LABEL,
                isAll: true,
                searchTokens: ['all', '所有人', '全体'],
            },
        ];
        for (const member of members) {
            if (member.user_id === meId) continue;
            const user = userStore.getUser(member.user_id);
            const friend = userStore.getFriend(member.user_id);
            const displayName = member.nickname || userStore.getDisplayName(member.user_id) || `用户${member.user_id}`;
            const searchTokens = [
                member.nickname,
                friend?.remark,
                user?.user_name,
                String(member.user_id),
            ].filter((v): v is string => Boolean(v));
            list.push({
                userId: member.user_id,
                name: displayName,
                role: member.role,
                searchTokens,
            });
        }
        return list;
    });

    return {
        mentionCandidates,
        ensureGroupMembersLoaded,
    };
}
