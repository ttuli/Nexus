export interface UserProfilePopoverMentionPayload {
    uid: number;
    name: string;
}

export interface UserProfilePopoverOpenOptions {
    uid: number;
    anchorRect: DOMRect | null;
    groupId?: number;
    /** 是否显示「@TA」按钮（未传时随 onMention 是否存在自动决定） */
    showMention?: boolean;
    /** 是否禁用「@TA」按钮（如禁言或不可发送消息时） */
    disableMention?: boolean;
    onMessage?: (uid: number) => void | Promise<void>;
    onCall?: (uid: number) => void | Promise<void>;
    onAddFriend?: (uid: number) => void | Promise<void>;
    onMention?: (payload: UserProfilePopoverMentionPayload) => void | Promise<void>;
    onClose?: () => void;
}
