import type { Ref } from 'vue';
import { ElMessage } from 'element-plus';
import { Checklist, CloseCircle, Copy, Document, Download, Folder, Forward, QuoteUp, Refresh, Trash, Undo } from 'reicon-vue';
import { ImTypes } from '@shared/types';
import type { IChatMessage, ILocalTextMessage, QuotePayload } from '@shared/types/chatMessage';
import contextMenu, { type MenuOption } from '@/src/components/ContextMenu';
import CusDialog from '@/src/components/CusDialog';
import { DialogResult } from '@/src/components/CusDialog/types';
import { useUserStore } from '@/src/store/user';
import {
    cancelFileMessageDownload,
    isFileMessage,
    isFileMessageDownloaded,
    isFileMessageDownloading,
    isFileMessageUploading,
    openLocalFileFolder,
    openLocalFileMessage,
    startFileMessageDownload,
} from '@/src/composables/fileMessageActions';
import { cancelUpload } from '@/src/composables/useChatPage';
import { isSystemNotificationMessage } from '@/src/utils/messageConverter';
import { buildQuotePayload, canQuoteMessage } from '@/src/utils/messageQuote';
import { canForwardMessage } from '@/src/utils/messageForward';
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
    onForward: (message: IChatMessage) => void;
    onMultiSelect: (message: IChatMessage) => void;
    onRecall: (message: IChatMessage) => Promise<boolean>;
    onDelete: (message: IChatMessage) => Promise<boolean>;
}

/**
 * 聊天消息右键菜单状态与动作处理（重发、复制、引用、打开文件/文件夹、撤回、删除）
 */
export function useMessageContextMenu(options: UseMessageContextMenuOptions) {
    const userStore = useUserStore();

    const handleMessageContextMenu = (event: MouseEvent, message: IChatMessage) => {
        if (isSystemOrRecalled(message)) return;

        const items: MenuOption[] = [];

        if (options.isSelf(message.fromUserId)
            && message.status === MessageStatus.MESSAGE_STATUS_FAILED
            && !options.chatDisableReason.value) {
            items.push({
                label: '重新发送',
                key: 'resend',
                icon: Refresh,
                onClick: () => options.onResend(message),
            });
        }

        if (message.type === MessageType.CHAT_TEXT || message.type === MessageType.GROUP_TEXT) {
            const content = (message as ILocalTextMessage).content;
            items.push({
                label: '复制',
                key: 'copy',
                icon: Copy,
                onClick: async () => {
                    if (content) {
                        await copyToClipboard(content);
                    }
                },
            });
        }

        if (isFileMessage(message)) {
            if (isFileMessageDownloaded(message)) {
                items.push({
                    label: '打开',
                    key: 'open-file',
                    icon: Document,
                    onClick: () => openLocalFileMessage(message),
                });
                items.push({
                    label: '打开文件夹',
                    key: 'open-folder',
                    icon: Folder,
                    onClick: () => openLocalFileFolder(message),
                });
            } else if (isFileMessageDownloading(message)) {
                items.push({
                    label: '取消下载',
                    key: 'cancel-download',
                    icon: CloseCircle,
                    onClick: () => cancelFileMessageDownload(message),
                });
            } else if (options.isSelf(message.fromUserId) && isFileMessageUploading(message)) {
                items.push({
                    label: '取消上传',
                    key: 'cancel-upload',
                    icon: CloseCircle,
                    onClick: () => {
                        if (message.clientId) {
                            cancelUpload(message.clientId);
                            ElMessage.success('已取消上传');
                        }
                    },
                });
            } else if (message.status !== MessageStatus.MESSAGE_STATUS_FAILED && message.url) {
                items.push({
                    label: '下载',
                    key: 'download-file',
                    icon: Download,
                    onClick: () => startFileMessageDownload(message),
                });
            }
        }

        if (canQuoteMessage(message) && !options.chatDisableReason.value) {
            items.push({
                label: '引用',
                key: 'quote',
                icon: QuoteUp,
                onClick: () => {
                    const senderName = userStore.getDisplayName(message.fromUserId) || `用户${message.fromUserId}`;
                    const quote = buildQuotePayload(
                        message,
                        senderName,
                        userStore.userID,
                        (id) => userStore.getDisplayName(id),
                    );
                    options.onQuote(quote);
                },
            });
        }

        if (canForwardMessage(message)) {
            items.push({
                label: '转发',
                key: 'forward',
                icon: Forward,
                onClick: () => options.onForward(message),
            });
        }

        items.push({
            label: '多选',
            key: 'multi-select',
            icon: Checklist,
            dividerBefore: true,
            onClick: () => options.onMultiSelect(message),
        });

        items.push({
            label: '删除',
            key: 'remove',
            icon: Trash,
            danger: true,
            dividerBefore: true,
            onClick: async () => {
                // 删除仅作用于本机，且会记墓碑（翻页回源也不会再拉回来），故不可恢复
                const res = await CusDialog.open({
                    title: '删除这条消息？',
                    content: '这条消息将从本设备永久删除，无法恢复。',
                    status: 'danger',
                    deleteIcon: true,
                    confirmText: '删除消息',
                });
                if (res !== DialogResult.Confirm) return;

                const ok = await options.onDelete(message);
                if (ok) {
                    ElMessage.success('已删除');
                } else {
                    ElMessage.error('删除失败');
                }
            },
        });

        // 撤回：仅本人、已落库（有 msgId）、2 分钟内的消息（服务端亦校验）
        if (options.isSelf(message.fromUserId)
            && message.msgId
            && Date.now() - Number(message.sendTime) <= RECALL_WINDOW_MS) {
            items.push({
                label: '撤回',
                key: 'recall',
                icon: Undo,
                onClick: async () => {
                    if (!message.msgId) return;
                    // 失败文案由请求拦截器统一 toast（如"超过撤回时间限制"）
                    const ok = await options.onRecall(message);
                    if (ok) ElMessage.success('已撤回');
                },
            });
        }

        contextMenu.open(event, items);
    };

    return {
        handleMessageContextMenu,
    };
}
