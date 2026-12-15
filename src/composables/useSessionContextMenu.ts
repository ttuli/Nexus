import { storeToRefs } from 'pinia';
import { Notification, BellOff, Pin, PinOff, Trash, CheckRead, Sms } from 'reicon-vue';
import { ImTypes } from '@shared/types';
import contextMenu, { type MenuOption } from '@/src/components/ContextMenu';
import { useSessionStore } from '@/src/store/session';
import { useMessageStore } from '@/src/store/message';
import { reportSessionRead, updateSessionOptions } from '@/src/composables/sessionActions';
import { sessionService } from '@/src/services/sessionService';

/**
 * 会话列表右键菜单（设为已读/未读、置顶、免打扰、删除聊天）
 */
export function useSessionContextMenu() {
    const sessionStore = useSessionStore();
    const messageStore = useMessageStore();
    const { currentSessionKey } = storeToRefs(sessionStore);

    const handleSessionContextMenu = (event: MouseEvent, chat: ImTypes.Session) => {
        const items: MenuOption[] = [
            {
                label: chat.unread_count === 0 ? '设为未读' : '设为已读',
                key: chat.unread_count === 0 ? 'mark_unread' : 'mark_read',
                icon: chat.unread_count === 0 ? Sms : CheckRead,
                onClick: () => {
                    if (chat.unread_count === 0) {
                        sessionStore.incrementUnread(chat.session_key);
                    } else {
                        sessionStore.clearUnread(chat.session_key);
                        reportSessionRead(chat.session_key);
                    }
                },
            },
            {
                label: chat.is_top === 2 ? '取消置顶' : '置顶聊天',
                key: 'toggle_top',
                icon: chat.is_top === 2 ? PinOff : Pin,
                onClick: () => {
                    void updateSessionOptions(chat.session_key, 3 - chat.is_top, undefined);
                },
            },
            {
                label: chat.is_disturb === 2 ? '取消免打扰' : '消息免打扰',
                key: 'toggle_disturb',
                icon: chat.is_disturb === 2 ? Notification : BellOff,
                onClick: () => {
                    void updateSessionOptions(chat.session_key, undefined, 3 - chat.is_disturb);
                },
            },
            {
                label: '删除聊天',
                key: 'delete',
                icon: Trash,
                danger: true,
                dividerBefore: true,
                onClick: () => {
                    sessionStore.removeSession(chat.session_key);
                    messageStore.invalidateMessageCache(chat.session_key);
                    void sessionService.deleteOne(chat.session_key);
                    if (currentSessionKey.value === chat.session_key) {
                        // 如果删除的是当前会话，需要清空当前会话
                        sessionStore.setCurrentSession('');
                        messageStore.resetMessageState();
                    }
                },
            },
        ];

        contextMenu.open(event, items);
    };

    return {
        handleSessionContextMenu,
    };
}
