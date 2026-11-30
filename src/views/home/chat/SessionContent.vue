<template>
    <div class="chat-content" v-if="currentSession" @click="closeSidebar">
        <!-- Header -->
        <ChatHeader
            :title="title"
            :group-member-count="groupMemberCount"
            :show-audio-call="currentSession.type === ImTypes.SessionType.SESSION_TYPE_PRIVATE"
            :can-open-sidebar="canOpenSidebar"
            @start-call="startCall"
            @toggle-sidebar="toggleSidebar"
        />

        <!-- Content Area (Relative for Sidebar & Drag-Drop) -->
        <div
            class="content-wrapper"
            @dragenter="handleWrapperDragEnter"
            @dragover="handleWrapperDragOver"
            @dragleave="handleWrapperDragLeave"
            @drop="handleWrapperDrop"
        >
            <div v-if="isChatDragging" class="chat-drop-mask">
                <div class="chat-drop-box">松开鼠标添加到发送框</div>
            </div>

            <!-- Message List -->
            <MessageList
                :active="isPageActive"
                @message-contextmenu="handleMessageContextMenu"
                @resend="handleResendMessage"
                @jump-quote="handleJumpQuote"
            />

            <!-- Chat Sidebar -->
            <ChatSidebar :visible="sidebarVisible" :chat="currentSession" @close="sidebarVisible = false" @click.stop />

            <ContextMenu v-model:visible="menuVisible" :x="menuX" :y="menuY" :options="menuOptions"
                @select="handleMenuSelect" />

            <!-- Resize Handle -->
            <div class="resize-handle" @mousedown="startResize"></div>

            <!-- Input Area -->
            <div class="input-area" :style="{ height: inputHeight + 'px' }">
                <ChatInput ref="chatInputRef" :disable-reason="chatDisableReason" :quote="quotingMessage"
                    :external-drop="true" @send="handleSendMessage" @sendImage="handleSendImage"
                    @sendFile="handleSendFile" @openHistory="openHistory" @clearQuote="quotingMessage = null" />
            </div>
        </div>
    </div>
    <BlankPage v-else />
</template>

<script setup lang="ts">
import { ref, computed, watch, nextTick, onMounted, onActivated, onDeactivated, onBeforeUnmount } from 'vue';

defineOptions({ name: 'SessionContent' });

import { storeToRefs } from 'pinia';
import { ElMessage } from 'element-plus';
import { IChatMessage, type QuotePayload } from '@shared/types/chatMessage';
import { ImTypes } from '@shared/types';
import { WindowKey } from '@shared/config/windowKeys';
import { useSessionStore } from '@/src/store/session';
import { useMessageStore } from '@/src/store/message';
import { useUserStore } from '@/src/store/user';
import { useGroupStore } from '@/src/store/group';
import { windowService } from '@/src/services';
import { useChatPage } from '@/src/composables/useChatPage';
import { useMessageContextMenu } from '@/src/composables/useMessageContextMenu';
import { useChatDropZone } from '@/src/composables/useChatDropZone';
import { useResizableHeight } from '@/src/composables/useResizableHeight';
import { jumpToMessage } from '@/src/composables/messageJump';
import CusDialog from '@/src/components/CusDialog';
import { DialogResult } from '@/src/components/CusDialog/types';
import { extractTargetIdFromSessionId } from '@/src/utils/sessionUtils';
import { serializeQuoteExt } from '@/src/utils/messageQuote';
import { getSessionTitle } from '@/src/utils/displayName';
import { openAudioCallWindow } from '@/src/utils/window';
import ChatHeader from './components/ChatHeader.vue';
import MessageList from './components/MessageList.vue';
import ChatInput from './components/ChatInput/ChatInput.vue';
import ChatSidebar from './components/Sidebar/index.vue';

const sessionStore = useSessionStore();
const messageStore = useMessageStore();
const userStore = useUserStore();
const groupStore = useGroupStore();

const { currentSession, currentSessionKey } = storeToRefs(sessionStore);
const { sendTextMessage, sendImageMessage, sendVideoMessage, sendFileMessage, resendMessage, recallMessage, deleteMessage } = useChatPage();

const currentTargetId = computed(() =>
    extractTargetIdFromSessionId(currentSessionKey.value, userStore.getUserID()),
);

const isSelf = (uid: number) => uid === userStore.userID;

const chatDisableReason = computed(() => {
    if (!currentSession.value) return '';
    const targetId = currentTargetId.value;
    if (!targetId) return '';

    // targetId 语义随会话类型变化（私聊=对方用户 ID、群聊=群 ID），
    // 必须按类型分别判断，合并判断会对所有会话恒成立
    if (currentSession.value.type === ImTypes.SessionType.SESSION_TYPE_PRIVATE) {
        if (!userStore.isFriend(targetId)) {
            return '您与对方非好友关系，无法发送消息';
        }
    } else if (!groupStore.isJoinedGroup(targetId)) {
        return '您已不在此群聊中，无法发送消息';
    }
    return '';
});

// Sidebar Logic
const sidebarVisible = ref(false);

// 群会话侧栏展示的是成员视角信息（成员列表/群昵称/退群等），
// 已退群或被移出后不再允许打开；私聊侧栏不受限
const canOpenSidebar = computed(() => {
    if (!currentSession.value) return false;
    if (currentSession.value.type !== ImTypes.SessionType.SESSION_TYPE_GROUP) return true;
    const targetId = currentTargetId.value;
    return !!targetId && groupStore.isJoinedGroup(targetId);
});

const toggleSidebar = () => {
    if (!canOpenSidebar.value) return;
    sidebarVisible.value = !sidebarVisible.value;
};

const closeSidebar = () => {
    if (sidebarVisible.value) {
        sidebarVisible.value = false;
    }
};

// 侧栏开着时被移出群/退群：立即收起，避免展示已失效的成员视角内容
watch(canOpenSidebar, (allowed) => {
    if (!allowed && sidebarVisible.value) {
        sidebarVisible.value = false;
    }
});

// Context Menu & Input Quote
const chatInputRef = ref<InstanceType<typeof ChatInput> | null>(null);
const quotingMessage = ref<QuotePayload | null>(null);

const {
    menuVisible,
    menuX,
    menuY,
    menuOptions,
    handleMessageContextMenu,
    handleMenuSelect,
} = useMessageContextMenu({
    isSelf,
    chatDisableReason,
    onResend: handleResendMessage,
    onQuote: (quote) => {
        quotingMessage.value = quote;
        chatInputRef.value?.focus();
    },
    onRecall: recallMessage,
    onDelete: deleteMessage,
});

// Header Computed
const title = computed(() => getSessionTitle(currentSession.value));

const groupMemberCount = computed<number | null>(() => {
    if (currentSession.value?.type !== ImTypes.SessionType.SESSION_TYPE_GROUP) return null;
    const targetId = currentTargetId.value;
    if (!targetId || !groupStore.isJoinedGroup(targetId)) return null;
    const count = groupStore.getGroup(targetId)?.member_count || groupStore.getGroupMembers(targetId).length;
    return count > 0 ? count : null;
});

// Draft & Keep-Alive Lifecycle
const restoreSessionInput = (key: string, clearIfEmpty = false) => {
    if (!key || currentSessionKey.value !== key) return;
    const pendingDraft = sessionStore.takeDraft(key);
    if (pendingDraft || clearIfEmpty) {
        chatInputRef.value?.restoreDraft(pendingDraft);
    }
    if (!chatDisableReason.value) {
        chatInputRef.value?.focus();
    }
};

watch(currentSessionKey, (newKey, oldKey) => {
    if (oldKey) {
        const draft = chatInputRef.value?.exportDraft() ?? null;
        sessionStore.setDraft(oldKey, draft);
    }

    quotingMessage.value = null;

    if (newKey) {
        sidebarVisible.value = false;
        void nextTick(() => restoreSessionInput(newKey, true));
    }
});

const isPageActive = ref(true);

onMounted(() => {
    if (currentSessionKey.value) {
        void nextTick(() => restoreSessionInput(currentSessionKey.value));
    }
});

onActivated(() => {
    // 先读取再激活，避免子组件响应 active 变化清掉 jumpRequest 后误触发输入框聚焦
    const hasPendingJump = !!messageStore.jumpRequest;
    isPageActive.value = true;
    if (!hasPendingJump && currentSessionKey.value) {
        void nextTick(() => restoreSessionInput(currentSessionKey.value));
    }
});

onDeactivated(() => {
    isPageActive.value = false;
});

onBeforeUnmount(() => {
    if (currentSessionKey.value) {
        const draft = chatInputRef.value?.exportDraft() ?? null;
        sessionStore.setDraft(currentSessionKey.value, draft);
    }
});

// Drag & Drop
const {
    isDragging: isChatDragging,
    handleDragEnter: handleWrapperDragEnter,
    handleDragOver: handleWrapperDragOver,
    handleDragLeave: handleWrapperDragLeave,
    handleDrop: handleWrapperDrop,
} = useChatDropZone({
    disabled: () => !!chatDisableReason.value,
    onDropFiles: (files) => chatInputRef.value?.insertFiles(files),
});

// Send / Resend / Actions
const handleSendMessage = async (content: string) => {
    const ext = quotingMessage.value ? serializeQuoteExt(quotingMessage.value) : undefined;
    quotingMessage.value = null;
    await sendTextMessage(content, ext);
};

const handleJumpQuote = async (quote: QuotePayload) => {
    if (!currentSessionKey.value || !quote.msgId) return;
    await jumpToMessage(
        { sessionKey: currentSessionKey.value, msgId: quote.msgId, seq: quote.seq },
        () => {},
    );
};

async function handleResendMessage(message: IChatMessage) {
    if (message.status !== ImTypes.MessageStatus.MESSAGE_STATUS_FAILED) return;
    if (chatDisableReason.value) {
        ElMessage.warning(chatDisableReason.value);
        return;
    }
    const res = await CusDialog.open({
        title: '重新发送',
        content: '确定要重新发送这条消息吗？',
        showCancel: true,
        confirmText: '重新发送',
        cancelText: '取消',
    });
    if (res !== DialogResult.Confirm) return;

    await resendMessage(message);
}

const handleSendImage = async (file: File) => {
    try {
        await sendImageMessage(file);
    } catch {
        ElMessage.error('上传图片失败');
    }
};

const handleSendFile = async (file: File) => {
    try {
        if (file.type.startsWith('video/')) {
            await sendVideoMessage(file);
        } else {
            await sendFileMessage(file);
        }
    } catch {
        ElMessage.error(file.type.startsWith('video/') ? '上传视频失败' : '上传文件失败');
    }
};

const openHistory = () => {
    if (!currentSessionKey.value) return;
    windowService.createWindow(WindowKey.History, { sessionKey: currentSessionKey.value });
};

const startCall = () => {
    if (!currentSession.value) return;
    const targetId = currentTargetId.value;
    if (!targetId) return;

    openAudioCallWindow(targetId, currentSessionKey.value);
};

// Resizer Logic
const { height: inputHeight, startResize } = useResizableHeight({
    initial: 200,
    min: 160,
    max: 450,
});
</script>

<style scoped lang="scss">
.chat-content {
    display: flex;
    flex-direction: column;
    height: 100%;
    width: 100%;
    background-color: $bg-body;
    position: relative;
    overflow: hidden; // Ensure sidebar doesn't overflow container
    // 自成层叠上下文：内部 header / 侧栏的 z-index 只在本组件内比较，
    // 不会盖过外层 TitleBar（z-index: 1）的窗口按钮
    isolation: isolate;

    .content-wrapper {
        flex: 1;
        display: flex;
        flex-direction: column;
        position: relative;
        overflow: hidden;
        height: 100%;

        .chat-drop-mask {
            position: absolute;
            inset: 10px;
            z-index: 40;
            border-radius: 12px;
            border: 2px dashed $color-primary;
            background: rgba(var(--color-primary-rgb, 24, 144, 255), 0.08);
            backdrop-filter: blur(2px);
            display: flex;
            align-items: center;
            justify-content: center;
            pointer-events: none;

            .chat-drop-box {
                padding: 10px 20px;
                border-radius: 999px;
                background-color: $bg-card;
                border: 1px solid $color-border;
                box-shadow: 0 4px 16px rgba(0, 0, 0, 0.1);
                color: $color-primary;
                font-size: 13px;
                font-weight: 500;
            }
        }

        .resize-handle {
            -webkit-app-region: no-drag;
            height: 4px;
            flex-shrink: 0;
            cursor: ns-resize;
            background-color: transparent;
            transition: background-color 0.2s;
            z-index: 10; // Ensure handle is above input

            &:hover {
                background-color: rgba($color-primary, 0.2);
            }
        }

        .input-area {
            -webkit-app-region: no-drag;
            border-top: 1px solid $color-border;
            background-color: var(--surface-default, #ffffff);
            flex-shrink: 0;
        }
    }
}
</style>
