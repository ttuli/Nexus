import { ref, type Ref } from 'vue';
import { ElMessage } from 'element-plus';
import { Copy, Document, Folder, QuoteUp, Refresh, Trash, Undo } from 'reicon-vue';
import { ImTypes } from '@shared/types';
import type { IChatMessage, ILocalTextMessage, QuotePayload } from '@shared/types/chatMessage';
import type { MenuOption } from '@/src/components/ContextMenu.vue';
import CusDialog from '@/src/components/CusDialog';
import { DialogResult } from '@/src/components/CusDialog/types';
import { useUserStore } from '@/src/store/user';
import { isFileMessageDownloaded, openLocalFileFolder, openLocalFileMessage } from '@/src/composables/fileMessageActions';
import { isSystemNotificationMessage } from '@/src/utils/messageConverter';
import { buildQuotePayload, canQuoteMessage } from '@/src/utils/messageQuote';
import { copyToClipboard } from '@/src/utils/clipboard';

const MessageType = ImTypes.MessageType;
const MessageStatus = ImTypes.MessageStatus;
const RECALL_WINDOW_MS = 2 * 60 * 1000; // 撤回时间窗口：2 分钟（与服务端一致）

/** 撤回消息原类型不变但 status=RECALLED，与系统/通知消息一样居中渲染 */
export function isSystemOrRecalled(msg: IChatMessage): boolean {
    return isSystemNotificationMessage(msg.type)
        || msg.status === MessageStatus.MESSAGE_STATUS_RECALLED;
}

export interface UseMessageContextMenuOptions {
    isSelf: (uid: number) => boolean;
    chatDisableReason: Ref<string>;
    onResend: (message: IChatMessage) => Promise<void>;
    onQuote: (quote: QuotePayload) => void;
    onRecall: (message: IChatMessage) => Promise<boolean>;
    onDelete: (message: IChatMessage) => Promise<boolean>;
}

/**
 * 聊天消息右键菜单状态与动作处理（重发、复制、引用、打开文件/文件夹、撤回、删除）
 */
export function useMessageContextMenu(options: UseMessageContextMenuOptions) {
    const userStore = useUserStore();

    const menuVisible = ref(false);
    const menuX = ref(0);
    const menuY = ref(0);
    const contextMenuTarget = ref<IChatMessage | null>(null);
    const menuOptions = ref<MenuOption[]>([]);

    const handleMessageContextMenu = (event: MouseEvent, message: IChatMessage) => {
        if (isSystemOrRecalled(message)) return;

        const items: MenuOption[] = [];

        if (options.isSelf(message.fromUserId)
            && message.status === MessageStatus.MESSAGE_STATUS_FAILED
            && !options.chatDisableReason.value) {
            items.push({ label: '重新发送', key: 'resend', icon: Refresh });
        }
        if (message.type === MessageType.CHAT_TEXT || message.type === MessageType.GROUP_TEXT) {
            items.push({ label: '复制', key: 'copy', icon: Copy });
        }
        if (canQuoteMessage(message) && !options.chatDisableReason.value) {
            items.push({ label: '引用', key: 'quote', icon: QuoteUp });
        }

        if (isFileMessageDownloaded(message)) {
            items.push({ label: '打开', key: 'open-file', icon: Document });
            items.push({ label: '打开文件夹', key: 'open-folder', icon: Folder });
        }

        items.push({ label: '删除', key: 'remove', icon: Trash, danger: true, dividerBefore: true });

        // 撤回：仅本人、已落库（有 msgId）、2 分钟内的消息（服务端亦校验）
        if (options.isSelf(message.fromUserId)
            && message.msgId
            && Date.now() - Number(message.sendTime) <= RECALL_WINDOW_MS) {
            items.push({ label: '撤回', key: 'recall', icon: Undo });
        }

        menuOptions.value = items;
        menuX.value = event.clientX;
        menuY.value = event.clientY;
        contextMenuTarget.value = message;
        menuVisible.value = true;
    };

    const handleMenuSelect = async (option: MenuOption) => {
        const target = contextMenuTarget.value;
        if (!target) return;

        if (option.key === 'resend') {
            await options.onResend(target);
        } else if (option.key === 'quote') {
            if (canQuoteMessage(target)) {
                const senderName = userStore.getDisplayName(target.fromUserId) || `用户${target.fromUserId}`;
                const quote = buildQuotePayload(
                    target,
                    senderName,
                    userStore.userID,
                    (id) => userStore.getDisplayName(id),
                );
                options.onQuote(quote);
            }
        } else if (option.key === 'open-file') {
            if (isFileMessageDownloaded(target)) {
                await openLocalFileMessage(target);
            }
        } else if (option.key === 'open-folder') {
            if (isFileMessageDownloaded(target)) {
                await openLocalFileFolder(target);
            }
        } else if (option.key === 'copy') {
            let content = '';
            if (target.type === MessageType.CHAT_TEXT || target.type === MessageType.GROUP_TEXT) {
                content = (target as ILocalTextMessage).content;
            }
            if (content) {
                await copyToClipboard(content);
            }
        } else if (option.key === 'recall') {
            if (!target.msgId) return;
            // 失败文案由请求拦截器统一 toast（如"超过撤回时间限制"）
            const ok = await options.onRecall(target);
            if (ok) ElMessage.success('已撤回');
        } else if (option.key === 'remove') {
            // 删除仅作用于本机，且会记墓碑（翻页回源也不会再拉回来），故不可恢复
            const res = await CusDialog.open({
                title: '删除消息',
                content: '该消息将从本设备永久删除，确定删除吗？',
                showCancel: true,
                confirmText: '确定删除',
                cancelText: '取消',
            });
            if (res !== DialogResult.Confirm) return;

            const ok = await options.onDelete(target);
            if (ok) {
                ElMessage.success('已删除');
            } else {
                ElMessage.error('删除失败');
            }
        }
    };

    return {
        menuVisible,
        menuX,
        menuY,
        menuOptions,
        handleMessageContextMenu,
        handleMenuSelect,
    };
}
