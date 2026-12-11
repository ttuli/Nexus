import { ref, toValue, type MaybeRefOrGetter } from 'vue';
import { ElMessage } from 'element-plus';
import { MESSAGE_FORWARD_CONFIG } from '@shared/config/message';
import { ImTypes } from '@shared/types';
import type { IChatMessage, ILocalForwardMessage } from '@shared/types/chatMessage';
import { useUserStore } from '@/src/store/user';
import CusDialog from '@/src/components/CusDialog';
import { DialogResult } from '@/src/components/CusDialog/types';
import { createGroupNameResolver, getSessionTitle } from '@/src/utils/displayName';
import {
    buildMergeForwardTitle,
    canForwardMessage,
    type ForwardSenderInfo,
    type ForwardTarget,
} from '@/src/utils/messageForward';

export interface UseForwardFlowOptions {
    currentSession: MaybeRefOrGetter<ImTypes.Session | null | undefined>;
    currentTargetId: MaybeRefOrGetter<number | null | undefined>;
    forwardableMessages: MaybeRefOrGetter<IChatMessage[]>;
    unforwardableCount: MaybeRefOrGetter<number>;
    isSelecting: MaybeRefOrGetter<boolean>;
    exitSelection: () => void;
    forwardMessages: (
        sourceMessages: IChatMessage[],
        targets: ForwardTarget[],
        note?: string,
    ) => Promise<{ sentCount: number; failedCount: number }>;
    mergeForwardMessages: (
        sourceMessages: IChatMessage[],
        title: string,
        targets: ForwardTarget[],
        resolveSender: (userId: number) => ForwardSenderInfo,
        note?: string,
    ) => Promise<{ sentCount: number; failedCount: number }>;
}

const formatForwardTargetsDesc = (targets: ForwardTarget[]) => {
    if (targets.length === 1) return `「${targets[0].name}」`;
    if (targets.length === 2) return `「${targets[0].name}」、「${targets[1].name}」`;
    return `「${targets[0].name}」、「${targets[1].name}」等 ${targets.length} 个会话`;
};

/**
 * 聊天页消息转发流程编排：
 * 管理单条/逐条/合并转发弹窗状态、二次确认与执行反馈，以及合并转发记录详情查看态。
 */
export function useForwardFlow(options: UseForwardFlowOptions) {
    const userStore = useUserStore();

    const forwardModalVisible = ref(false);
    const forwarding = ref(false);
    const confirmingForward = ref(false);
    const pendingForwardMessages = ref<IChatMessage[]>([]);
    const forwardMode = ref<'single' | 'merge'>('single');
    const pendingForwardTitle = ref('');
    const viewingForwardMessage = ref<ILocalForwardMessage | null>(null);

    const resolveForwardSender = (userId: number): ForwardSenderInfo => {
        const session = toValue(options.currentSession);
        const targetId = toValue(options.currentTargetId);
        const groupId = session?.type === ImTypes.SessionType.SESSION_TYPE_GROUP
            ? (targetId || undefined)
            : undefined;
        const resolveName = createGroupNameResolver(groupId);
        return {
            name: resolveName(userId) || `用户${userId}`,
            avatar: userStore.getUser(userId)?.avatar || '',
        };
    };

    const openForwardModal = (msgs: IChatMessage[], mode: 'single' | 'merge' = 'single', title = '') => {
        const valid = msgs.filter(canForwardMessage);
        if (valid.length === 0) {
            ElMessage.warning('所选消息暂不支持转发');
            return;
        }
        if (valid.length > MESSAGE_FORWARD_CONFIG.maxMessages) {
            ElMessage.warning(`单次最多转发 ${MESSAGE_FORWARD_CONFIG.maxMessages} 条消息`);
            return;
        }
        forwardMode.value = mode;
        pendingForwardTitle.value = title;
        pendingForwardMessages.value = valid;
        forwardModalVisible.value = true;
    };

    const closeForwardModal = () => {
        if (forwarding.value || confirmingForward.value) return;
        forwardModalVisible.value = false;
        pendingForwardMessages.value = [];
        pendingForwardTitle.value = '';
        forwardMode.value = 'single';
    };

    /** 会话切换 / 页面失活时强制重置转发相关弹窗态 */
    const resetForwardState = () => {
        forwardModalVisible.value = false;
        pendingForwardMessages.value = [];
        pendingForwardTitle.value = '';
        forwardMode.value = 'single';
        viewingForwardMessage.value = null;
    };

    const handleMultiForward = () => {
        const forwardable = toValue(options.forwardableMessages);
        const unforwardable = toValue(options.unforwardableCount);
        if (forwardable.length === 0) {
            ElMessage.warning('所选消息暂不支持转发');
            return;
        }
        if (forwardable.length > MESSAGE_FORWARD_CONFIG.maxMessages) {
            ElMessage.warning(`单次最多转发 ${MESSAGE_FORWARD_CONFIG.maxMessages} 条消息`);
            return;
        }
        if (unforwardable > 0) {
            ElMessage.info(`已自动跳过 ${unforwardable} 条不支持转发的消息`);
        }
        openForwardModal(forwardable, 'single');
    };

    const handleMultiMergeForward = () => {
        const forwardable = toValue(options.forwardableMessages);
        const unforwardable = toValue(options.unforwardableCount);
        if (forwardable.length === 0) {
            ElMessage.warning('所选消息暂不支持转发');
            return;
        }
        if (forwardable.length > MESSAGE_FORWARD_CONFIG.maxMessages) {
            ElMessage.warning(`单次最多合并转发 ${MESSAGE_FORWARD_CONFIG.maxMessages} 条消息`);
            return;
        }
        if (unforwardable > 0) {
            ElMessage.info(`已自动跳过 ${unforwardable} 条不支持转发的消息`);
        }
        const session = toValue(options.currentSession);
        const meName = userStore.getUser(userStore.userID)?.user_name
            || userStore.getDisplayName(userStore.userID)
            || '我';
        const peerName = getSessionTitle(session);
        const title = buildMergeForwardTitle(
            session?.type ?? ImTypes.SessionType.SESSION_TYPE_PRIVATE,
            meName,
            peerName,
        );
        openForwardModal(forwardable, 'merge', title);
    };

    const handleConfirmForward = async (payload: { targets: ForwardTarget[]; note: string }) => {
        if (
            forwarding.value
            || confirmingForward.value
            || pendingForwardMessages.value.length === 0
            || payload.targets.length === 0
        ) {
            return;
        }

        confirmingForward.value = true;
        try {
            const msgCount = pendingForwardMessages.value.length;
            const targetDesc = formatForwardTargetsDesc(payload.targets);
            const confirmContent = forwardMode.value === 'merge'
                ? `确定将选中的 ${msgCount} 条消息合并转发给${targetDesc}吗？`
                : msgCount === 1
                    ? `确定将该消息转发给${targetDesc}吗？`
                    : `确定将选中的 ${msgCount} 条消息逐条转发给${targetDesc}吗？`;

            const res = await CusDialog.open({
                title: '确认转发',
                content: confirmContent,
                showCancel: true,
                confirmText: '确认转发',
                cancelText: '取消',
            });
            if (res !== DialogResult.Confirm) return;

            forwarding.value = true;
            const { sentCount, failedCount } = forwardMode.value === 'merge'
                ? await options.mergeForwardMessages(
                    pendingForwardMessages.value,
                    pendingForwardTitle.value,
                    payload.targets,
                    resolveForwardSender,
                    payload.note,
                )
                : await options.forwardMessages(
                    pendingForwardMessages.value,
                    payload.targets,
                    payload.note,
                );
            forwardModalVisible.value = false;
            pendingForwardMessages.value = [];
            pendingForwardTitle.value = '';
            forwardMode.value = 'single';
            if (toValue(options.isSelecting)) {
                options.exitSelection();
            }
            if (failedCount === 0 && sentCount > 0) {
                ElMessage.success(`已转发到 ${payload.targets.length} 个会话`);
            } else if (sentCount > 0) {
                ElMessage.warning(`部分转发失败（成功 ${sentCount} 条，失败 ${failedCount} 条）`);
            } else {
                ElMessage.error('转发失败');
            }
        } finally {
            confirmingForward.value = false;
            forwarding.value = false;
        }
    };

    return {
        forwardModalVisible,
        forwarding,
        pendingForwardMessages,
        forwardMode,
        viewingForwardMessage,
        openForwardModal,
        closeForwardModal,
        resetForwardState,
        handleMultiForward,
        handleMultiMergeForward,
        handleConfirmForward,
    };
}
