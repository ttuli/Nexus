import { onBeforeUnmount, onDeactivated, ref, toValue, type MaybeRefOrGetter } from 'vue';
import { ElMessage } from 'element-plus';
import { ImTypes } from '@shared/types';
import { useUserStore } from '@/src/store/user';
import { useSessionStore } from '@/src/store/session';
import { useFriendActions } from '@/src/composables/useFriendActions';
import { useChatNavigation } from '@/src/composables/useChatNavigation';
import { generateSessionId } from '@/src/utils/sessionUtils';
import { openAudioCallWindow } from '@/src/utils/window';
import {
    userProfilePopover,
    type UserProfilePopoverMentionPayload,
} from '@/src/components/UserProfilePopover';

export interface UseUserProfilePopoverOptions {
    /** 群聊上下文 ID（用于展示群昵称与标注加好友来源） */
    groupId?: MaybeRefOrGetter<number | undefined>;
    /** 禁用「@TA」时的原因提示（为空则允许） */
    disableMentionReason?: MaybeRefOrGetter<string | undefined>;
    /** 传入即显示「@TA」按钮，不传则隐藏（适配群成员列表等无输入框场景） */
    onMention?: (payload: UserProfilePopoverMentionPayload) => void;
    /** 点击「发信息」且当前已在对应私聊时触发（如聚焦输入框） */
    onFocusCurrentChat?: () => void;
}

export function useUserProfilePopover(options: UseUserProfilePopoverOptions = {}) {
    const userStore = useUserStore();
    const sessionStore = useSessionStore();
    const { applyFriend, loadUserInfo } = useFriendActions();
    const { navigateToChat } = useChatNavigation();

    const showApplyModal = ref(false);
    const applyingUser = ref<ImTypes.UserInfo | null>(null);
    const applySource = ref<ImTypes.ApplySource>(ImTypes.ApplySource.APPLY_SOURCE_SEARCH_ACCOUNT);

    const closeUserPopover = () => {
        userProfilePopover.close();
    };

    const isUserPopoverOpen = () => userProfilePopover.isOpen();

    const closeApplyModal = () => {
        showApplyModal.value = false;
        applyingUser.value = null;
    };

    const openPrivateChat = (targetUid: number) => {
        const myId = userStore.getUserID();
        if (!targetUid || !myId) return;
        const sessionKey = generateSessionId(targetUid, myId);
        if (sessionKey === sessionStore.currentSessionKey) {
            options.onFocusCurrentChat?.();
            return;
        }
        if (!sessionStore.getSession(sessionKey)) {
            sessionStore.upsertSession({
                session_key: sessionKey,
                type: ImTypes.SessionType.SESSION_TYPE_PRIVATE,
                max_seq: '0',
                update_time: Date.now(),
                last_content: '',
                last_sender: 0,
            });
        }
        navigateToChat(sessionKey, { toggle: false });
    };

    const openAddFriendModal = async (targetUid: number, groupIdOverride?: number) => {
        let target = userStore.getUser(targetUid);
        if (!target) {
            target = await loadUserInfo(targetUid);
        }
        if (!target) {
            ElMessage.error('获取用户信息失败');
            return;
        }
        const effectiveGroupId = groupIdOverride ?? toValue(options.groupId);
        applySource.value = effectiveGroupId
            ? ImTypes.ApplySource.APPLY_SOURCE_FROM_GROUP
            : ImTypes.ApplySource.APPLY_SOURCE_SEARCH_ACCOUNT;
        applyingUser.value = target;
        showApplyModal.value = true;
    };

    const openUserPopover = ({ uid, rect }: { uid: number; rect: DOMRect }) => {
        if (!uid) return;
        const currentGroupId = toValue(options.groupId);
        const disableReason = toValue(options.disableMentionReason);

        userProfilePopover.open({
            uid,
            anchorRect: rect,
            groupId: currentGroupId,
            // 仅群聊场景显示「@TA」入口，私聊不启用 @ 功能
            showMention: Boolean(options.onMention && currentGroupId),
            disableMention: Boolean(disableReason),
            onMessage: openPrivateChat,
            onCall: (targetUid) => {
                const myId = userStore.getUserID();
                if (!targetUid || !myId) return;
                openAudioCallWindow(targetUid, generateSessionId(targetUid, myId));
            },
            onAddFriend: (targetUid) => openAddFriendModal(targetUid, currentGroupId),
            onMention: options.onMention
                ? (payload) => {
                    const reason = toValue(options.disableMentionReason);
                    if (reason) {
                        ElMessage.warning(reason);
                        return;
                    }
                    options.onMention?.(payload);
                }
                : undefined,
        });
    };

    const confirmApplyFriend = async (message: string) => {
        if (!applyingUser.value) return;
        try {
            await applyFriend({
                to_user_id: applyingUser.value.user_id,
                apply_msg: message,
                source: applySource.value,
            });
        } finally {
            closeApplyModal();
        }
    };

    onDeactivated(() => {
        closeUserPopover();
        closeApplyModal();
    });

    onBeforeUnmount(() => {
        closeUserPopover();
        closeApplyModal();
    });

    return {
        showApplyModal,
        applyingUser,
        openUserPopover,
        openPrivateChat,
        openAddFriendModal,
        closeUserPopover,
        isUserPopoverOpen,
        closeApplyModal,
        confirmApplyFriend,
    };
}
