import { ref, shallowRef } from 'vue';
import { contextMenu } from '@/src/components/ContextMenu';
import { emojiPicker } from '@/src/components/EmojiPicker';
import type {
    UserProfilePopoverMentionPayload,
    UserProfilePopoverOpenOptions,
} from './types';

export type {
    UserProfilePopoverMentionPayload,
    UserProfilePopoverOpenOptions,
} from './types';

export const userProfilePopoverState = {
    visible: ref(false),
    uid: ref(0),
    anchorRect: shallowRef<DOMRect | null>(null),
    groupId: ref<number | undefined>(undefined),
    showMention: ref(false),
    disableMention: ref(false),
    openSeq: ref(0),
    onMessage: shallowRef<((uid: number) => void | Promise<void>) | undefined>(undefined),
    onCall: shallowRef<((uid: number) => void | Promise<void>) | undefined>(undefined),
    onAddFriend: shallowRef<((uid: number) => void | Promise<void>) | undefined>(undefined),
    onMention: shallowRef<((payload: UserProfilePopoverMentionPayload) => void | Promise<void>) | undefined>(undefined),
    onClose: shallowRef<(() => void) | undefined>(undefined),
};

export function triggerPopoverMessage(): void {
    const uid = userProfilePopoverState.uid.value;
    const onMessage = userProfilePopoverState.onMessage.value;
    userProfilePopover.close();
    if (uid) void onMessage?.(uid);
}

export function triggerPopoverCall(): void {
    const uid = userProfilePopoverState.uid.value;
    const onCall = userProfilePopoverState.onCall.value;
    userProfilePopover.close();
    if (uid) void onCall?.(uid);
}

export function triggerPopoverAddFriend(): void {
    const uid = userProfilePopoverState.uid.value;
    const onAddFriend = userProfilePopoverState.onAddFriend.value;
    userProfilePopover.close();
    if (uid) void onAddFriend?.(uid);
}

export function triggerPopoverMention(name: string): void {
    const uid = userProfilePopoverState.uid.value;
    const onMention = userProfilePopoverState.onMention.value;
    userProfilePopover.close();
    if (uid) void onMention?.({ uid, name });
}

export function clearUserProfilePopoverDisplayState(): void {
    if (userProfilePopoverState.visible.value) return;
    userProfilePopoverState.uid.value = 0;
    userProfilePopoverState.anchorRect.value = null;
    userProfilePopoverState.groupId.value = undefined;
    userProfilePopoverState.showMention.value = false;
    userProfilePopoverState.disableMention.value = false;
}

export const userProfilePopover = {
    open(options: UserProfilePopoverOpenOptions): void {
        if (!options.uid) {
            userProfilePopover.close();
            return;
        }

        // 与右键菜单、表情选择器互斥，避免同时浮在页面上
        contextMenu.close();
        emojiPicker.close();

        if (userProfilePopoverState.visible.value && userProfilePopoverState.onClose.value) {
            const prevClose = userProfilePopoverState.onClose.value;
            userProfilePopoverState.onClose.value = undefined;
            prevClose();
        }

        userProfilePopoverState.uid.value = options.uid;
        userProfilePopoverState.anchorRect.value = options.anchorRect;
        userProfilePopoverState.groupId.value = options.groupId;
        userProfilePopoverState.showMention.value = options.showMention ?? Boolean(options.onMention);
        userProfilePopoverState.disableMention.value = Boolean(options.disableMention);
        userProfilePopoverState.onMessage.value = options.onMessage;
        userProfilePopoverState.onCall.value = options.onCall;
        userProfilePopoverState.onAddFriend.value = options.onAddFriend;
        userProfilePopoverState.onMention.value = options.onMention;
        userProfilePopoverState.onClose.value = options.onClose;
        userProfilePopoverState.openSeq.value += 1;
        userProfilePopoverState.visible.value = true;
    },

    close(): void {
        if (!userProfilePopoverState.visible.value) return;

        const prevClose = userProfilePopoverState.onClose.value;
        userProfilePopoverState.visible.value = false;
        userProfilePopoverState.onMessage.value = undefined;
        userProfilePopoverState.onCall.value = undefined;
        userProfilePopoverState.onAddFriend.value = undefined;
        userProfilePopoverState.onMention.value = undefined;
        userProfilePopoverState.onClose.value = undefined;
        // 保留 uid/anchorRect/groupId 至离场动画结束，避免 140ms 淡出期间闪烁 ID: 0 或跳到视口中央
        prevClose?.();
    },

    isOpen(): boolean {
        return userProfilePopoverState.visible.value;
    },
};

export default userProfilePopover;
