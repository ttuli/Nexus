<template>
    <div class="message-bubble" :class="{ 'is-self': isSelf, 'is-recalling': recalling }">
        <div class="avatar-wrapper" @contextmenu="handleAvatarContextMenu">
            <Avatar
                :uid="message.fromUserId"
                type="user"
                :click-mode="selecting ? 'none' : 'custom'"
                @click="handleAvatarClick"
            />
        </div>

        <div class="content-wrapper">
            <div class="header" v-if="showHeader" :class="{ 'is-self': isSelf }">
                <span
                    v-if="senderRoleBadge"
                    class="role-badge"
                    :class="senderRoleBadge.variant"
                >{{ senderRoleBadge.label }}</span>
                <span class="name">{{ senderName }}</span>
            </div>

            <!-- New wrapper for bubble and status -->
            <div class="bubble-row" :class="{ 'is-self': isSelf, 'has-voice': isAudioMessage }">
                <div class="bubble" :class="{ 'is-sticker': !!sticker, 'is-image': isImageMessage, 'is-video': isVideoMessage, 'is-file': isFileMessage, 'is-call': isCallMessage, 'is-forward': isForwardMessage, 'is-recalling': recalling }"
                    @contextmenu.prevent="handleContextMenu">
                    <StickerRenderer v-if="sticker" :sticker="sticker" />

                    <!-- Image Messages -->
                    <ImageMessageBubble v-else-if="isImageMessage" :message="(message as ILocalImageMessage)" />

                    <!-- Video Messages -->
                    <VideoMessageBubble v-else-if="isVideoMessage" :message="(message as ILocalVideoMessage)" />

                    <VoicePlayer v-else-if="isAudioMessage" :message="message as ILocalAudioMessage"
                        :is-self="isSelf" :inert="selecting" />

                    <!-- File Messages -->
                    <FileMessageBubble v-else-if="isFileMessage" :message="(message as ILocalFileMessage)"
                        :isSelf="isSelf" />

                    <!-- 通话记录 -->
                    <CallMessageBubble v-else-if="isCallMessage" :message="(message as ILocalCallMessage)"
                        :isSelf="isSelf" />

                    <!-- 合并转发聊天记录 -->
                    <ForwardMessageBubble
                        v-else-if="isForwardMessage"
                        :message="(message as ILocalForwardMessage)"
                        :is-self="isSelf"
                        @open="emit('openForward', message as ILocalForwardMessage)"
                    />

                    <!-- Text & Fallback Messages -->
                    <div class="text" v-else>
                        <template v-if="hasMentionSegments">
                            <template v-for="(seg, idx) in textSegments" :key="idx">
                                <span
                                    v-if="seg.mention"
                                    class="at-mention"
                                    :class="{ 'is-me': seg.isMentioningMe }"
                                >{{ seg.text }}</span>
                                <template v-else>{{ seg.text }}</template>
                            </template>
                        </template>
                        <template v-else>{{ messageContent }}</template>
                    </div>
                </div>

                <!-- Status & Recalling Indicators -->
                <div class="recalling-indicator" v-if="recalling">
                    <span class="recalling-text">撤回中...</span>
                </div>
                <div class="status-indicator loading" v-else-if="showSendingSpinner"></div>
                <CusTooltip
                    v-else-if="isSelf && message.status === MessageStatus.MESSAGE_STATUS_FAILED"
                    content="点击重新发送"
                    placement="top"
                >
                    <div class="status-indicator failed" @click.stop="emit('resend', message)">!</div>
                </CusTooltip>
            </div>

            <!-- 微信 PC 风格：气泡下方独立引用小卡片 -->
            <CusTooltip
                v-if="quote"
                :content="isQuotedRecalled ? '引用内容已撤回' : '点击定位原消息'"
                placement="top"
            >
                <div class="quote-card" :class="{ 'is-recalled': isQuotedRecalled }" @click.stop="handleQuoteClick">
                    <template v-if="isQuotedRecalled">
                        <span class="quote-text">引用内容已撤回</span>
                    </template>
                    <template v-else-if="showQuoteThumb">
                        <span class="quote-sender">{{ quoteSenderName }}：</span>
                        <img :src="quoteThumbUrl" class="quote-thumb" alt="" decoding="async" @error="quoteThumbFailed = true" />
                    </template>
                    <template v-else>
                        <span class="quote-text">{{ quoteSenderName }}：{{ quote.summary }}</span>
                    </template>
                </div>
            </CusTooltip>
        </div>
    </div>
</template>

<script lang="ts">
/** 记录仍在待确认发送态（SENDING / SENT）消息的首次入态时间戳，跨虚拟列表卸载/重挂复用 */
const pendingStartMap = new Map<string, number>();
</script>

<script setup lang="ts">
import { computed, onBeforeUnmount, ref, watch } from 'vue';
import { useUserStore } from '@/src/store/user';
import { useMessageStore } from '@/src/store/message';
import { isRecalling } from '@/src/composables/useChatPage';
import VoicePlayer from '@/src/components/VoicePlayer.vue';
import StickerRenderer from '@/src/components/StickerRenderer.vue';
import { resolveMessageSticker, resolveSticker } from '@/src/services/stickerService';
import type { ILocalAudioMessage } from '@shared/types/chatMessage';
import ImageMessageBubble from './ImageMessageBubble.vue';
import FileMessageBubble from './FileMessageBubble.vue';
import CallMessageBubble from './CallMessageBubble.vue';
import ForwardMessageBubble from './ForwardMessageBubble.vue';
import VideoMessageBubble from './VideoMessageBubble.vue';
import { parseQuoteFromMessage } from '@/src/utils/messageQuote';
import { splitTextWithMentions } from '@/src/utils/messageMention';
import { createGroupNameResolver, getGroupMemberRoleBadge } from '@/src/utils/displayName';
import { toResourceUrl } from '@/src/utils/resourceUrl';
import type { AvatarClickPayload } from '@/src/components/Avatar.vue';

// Replace MessageItem definition with IChatMessage import
import { IChatMessage, ILocalTextMessage, ILocalFileMessage, ILocalImageMessage, ILocalVideoMessage, ILocalCallMessage, ILocalForwardMessage, type QuotePayload } from '@shared/types/chatMessage';
import { CacheOptionType, ImTypes } from '@shared/types';
import { MESSAGE_UI_CONFIG } from '@shared/config/message';

// Rename MessageType/Status to avoid conflict if needed, or just use types.MessageType
const MessageType = ImTypes.MessageType;
const MessageStatus = ImTypes.MessageStatus;

interface Props {
    message: IChatMessage;
    isSelf: boolean;
    /** 群会话的群 ID：用于展示群主/管理员身份标识与群昵称 */
    groupId?: number;
    selecting?: boolean;
}

const props = withDefaults(defineProps<Props>(), {
    selecting: false,
});
const userStore = useUserStore();
const messageStore = useMessageStore();

const recalling = computed(() => isRecalling(props.message.msgId));
const sticker = computed(() => resolveMessageSticker(props.message));

const isPendingSend = computed(() =>
    props.isSelf && (
        props.message.status === MessageStatus.MESSAGE_STATUS_SENDING
        || props.message.status === MessageStatus.MESSAGE_STATUS_SENT
    )
);

const showSendingSpinner = ref(false);
let sendingSpinnerTimer: ReturnType<typeof setTimeout> | null = null;

const clearSendingSpinnerTimer = () => {
    if (sendingSpinnerTimer !== null) {
        clearTimeout(sendingSpinnerTimer);
        sendingSpinnerTimer = null;
    }
};

watch(
    [() => props.message.clientId || props.message.msgId || '', isPendingSend],
    ([key, pending], [prevKey]) => {
        clearSendingSpinnerTimer();
        if (prevKey && prevKey !== key) {
            showSendingSpinner.value = false;
        }
        if (!pending) {
            showSendingSpinner.value = false;
            if (key) pendingStartMap.delete(key);
            return;
        }

        const now = Date.now();
        const startedAt = key ? (pendingStartMap.get(key) ?? now) : now;
        if (key && !pendingStartMap.has(key)) {
            pendingStartMap.set(key, startedAt);
        }

        const remaining = MESSAGE_UI_CONFIG.sendingSpinnerDelayMs - (now - startedAt);
        if (remaining <= 0) {
            showSendingSpinner.value = true;
            return;
        }

        showSendingSpinner.value = false;
        sendingSpinnerTimer = setTimeout(() => {
            sendingSpinnerTimer = null;
            if (isPendingSend.value) {
                showSendingSpinner.value = true;
            }
        }, remaining);
    },
    { immediate: true },
);

onBeforeUnmount(() => {
    clearSendingSpinnerTimer();
});

const resolveGroupName = computed(() => createGroupNameResolver(props.groupId));

const senderName = computed(() =>
    resolveGroupName.value(props.message.fromUserId) || `用户${props.message.fromUserId}`
);

const senderRoleBadge = computed(() =>
    getGroupMemberRoleBadge(props.groupId, props.message.fromUserId)
);

const showHeader = computed(() => !props.isSelf || Boolean(senderRoleBadge.value));

const isImageMessage = computed(() => {
    return props.message.type === MessageType.CHAT_IMAGE || props.message.type === MessageType.GROUP_IMAGE;
});

const isVideoMessage = computed(() => {
    return props.message.type === MessageType.CHAT_VIDEO || props.message.type === MessageType.GROUP_VIDEO;
});

const isFileMessage = computed(() => {
    return props.message.type === MessageType.CHAT_FILE || props.message.type === MessageType.GROUP_FILE;
});

const isCallMessage = computed(() => props.message.type === MessageType.CHAT_CALL);
const isAudioMessage = computed(() => props.message.type === MessageType.CHAT_AUDIO || props.message.type === MessageType.GROUP_AUDIO);

const isForwardMessage = computed(() => {
    return props.message.type === MessageType.CHAT_FORWARD || props.message.type === MessageType.GROUP_FORWARD;
});

// Helper to get message content based on type (for text & fallback messages)
const messageContent = computed(() => {
    switch (props.message.type) {
        case MessageType.CHAT_TEXT:
        case MessageType.GROUP_TEXT:
        case MessageType.CHAT_STICKER:
        case MessageType.GROUP_STICKER:
            return props.message.content;
        default:
            return '[未知消息]';
    }
});

const textSegments = computed(() => {
    if (props.message.type !== MessageType.GROUP_TEXT) return [];
    const textMsg = props.message as ILocalTextMessage;
    if (!textMsg.atList || textMsg.atList.length === 0) return [];
    return splitTextWithMentions(textMsg.content, textMsg.atList, userStore.userID);
});

const hasMentionSegments = computed(() => textSegments.value.some(seg => Boolean(seg.mention)));

const quote = computed(() => parseQuoteFromMessage(props.message));

const isQuotedRecalled = computed(() => {
    const q = quote.value;
    if (!q?.msgId) return false;
    return messageStore.recalledMsgIds.has(q.msgId);
});

const quoteSenderName = computed(() => {
    const q = quote.value;
    if (!q) return '';
    return (q.fromUserId ? resolveGroupName.value(q.fromUserId) : '') || q.senderName || `用户${q.fromUserId}`;
});

const quoteThumbUrl = computed(() => {
    const q = quote.value;
    if (q?.sticker) return resolveSticker(q.sticker)?.preview || '';
    if (!q?.thumbUrl) return '';
    const isVideo = q.type === MessageType.CHAT_VIDEO || q.type === MessageType.GROUP_VIDEO;
    return toResourceUrl(q.thumbUrl, {
        cacheType: isVideo ? CacheOptionType.VIDEO_THUMB : CacheOptionType.IMAGE_THUMB,
        width: 56,
        height: 56,
    });
});

const quoteThumbFailed = ref(false);
watch(quoteThumbUrl, () => {
    quoteThumbFailed.value = false;
});
const showQuoteThumb = computed(() => !!quoteThumbUrl.value && !quoteThumbFailed.value);

const emit = defineEmits<{
    (e: 'contextmenu', event: MouseEvent, message: IChatMessage): void;
    (e: 'resend', message: IChatMessage): void;
    (e: 'jumpQuote', quote: QuotePayload): void;
    (e: 'openForward', message: ILocalForwardMessage): void;
    (e: 'avatarClick', payload: { uid: number; rect: DOMRect }): void;
    (e: 'avatarContextmenu', event: MouseEvent, uid: number): void;
}>();

const handleAvatarClick = (payload: AvatarClickPayload) => {
    if (props.selecting) return;
    emit('avatarClick', { uid: payload.uid, rect: payload.rect });
};

const handleAvatarContextMenu = (event: MouseEvent) => {
    if (props.selecting || !props.groupId || props.isSelf) return;
    event.preventDefault();
    event.stopPropagation();
    emit('avatarContextmenu', event, props.message.fromUserId);
};

const handleContextMenu = (event: MouseEvent) => {
    emit('contextmenu', event, props.message);
};

const handleQuoteClick = () => {
    if (!quote.value || isQuotedRecalled.value) return;
    emit('jumpQuote', quote.value);
};

</script>

<style scoped lang="scss">
.message-bubble {
    display: flex;
    margin-bottom: 20px;
    padding: 0 16px;
    width: 100%;
    box-sizing: border-box;

    &.is-recalling {
        pointer-events: none;
        user-select: none;

        .bubble {
            animation: messageRecallingPulse 1.2s ease-in-out infinite;
        }
    }

    &.is-self {
        flex-direction: row-reverse;

        .avatar-wrapper {
            margin-right: 0;
            margin-left: 12px;
        }

        .content-wrapper {
            align-items: flex-end;

            .bubble {
                background: var(--bubble-self-bg);
                color: var(--bubble-self-text);
                border-color: transparent;
                box-shadow: var(--bubble-self-shadow);
                border-top-left-radius: 12px;
                border-top-right-radius: 2px;
                border-bottom-right-radius: 12px;
                border-bottom-left-radius: 12px;

                .text .at-mention {
                    color: var(--chat-mention-self-color);
                    font-weight: $font-weight-semibold;
                    background: var(--chat-mention-self-bg);
                    border-radius: 4px;
                    padding: 0 3px;
                }
            }
        }
    }

    .avatar-wrapper {
        flex-shrink: 0;
        margin-right: 12px;
        margin-top: 2px; // Align with top of bubble or name

        // 头像尺寸在这里写死（与 Avatar 默认的 40px 一致）：Avatar 的宽高靠 CSS v-bind，挂载后才生效，
        // 虚拟列表在挂载那一刻测行高，默认头像图还是原图尺寸，整行会被量成近千像素。
        // 行很快滚出视口被卸载的话，错误高度留在缓存里，跳转定位（scrollToIndex）会落到别处
        :deep(.avatar) {
            width: 40px;
            height: 40px;
        }
    }

    .content-wrapper {
        display: flex;
        flex-direction: column;
        max-width: 70%;
        align-items: flex-start;

        .header {
            display: flex;
            align-items: center;
            gap: 6px;
            margin-bottom: 4px;
            max-width: 100%;

            &.is-self {
                flex-direction: row-reverse;
            }

            .role-badge {
                flex-shrink: 0;
                font-size: 10px;
                font-weight: $font-weight-medium;
                line-height: 1;
                padding: 2px 5px;
                border-radius: 4px;
                color: #ffffff;
                letter-spacing: 0.02em;
                user-select: none;

                &.owner {
                    background-color: $color-owner;
                }

                &.admin {
                    background-color: $color-admin;
                }
            }

            .name {
                font-size: 12px;
                line-height: 1.3;
                color: var(--chat-sender-color);
                @include ellipsis;
            }
        }

        .bubble-row {
            display: flex;
            align-items: flex-end;
            &.has-voice {
                max-width: 100%;
                .bubble {
                    padding: $spacing-sm $spacing-base;
                    min-width: 0;
                }
            }
            gap: 8px;
            /* Space between status and bubble */

            /* Reverse order for self messages so status is on the left */
            &.is-self {
                flex-direction: row-reverse;
            }
        }

        .recalling-indicator {
            display: flex;
            align-items: center;
            height: 20px;
            user-select: none;
            padding: 0 2px;

            .recalling-text {
                font-size: 11px;
                font-weight: 500;
                line-height: 1;
                white-space: nowrap;
                color: #94a3b8;
                background: linear-gradient(
                    90deg,
                    #94a3b8 0%,
                    #94a3b8 35%,
                    #ffffff 50%,
                    #94a3b8 65%,
                    #94a3b8 100%
                );
                background-size: 200% 100%;
                -webkit-background-clip: text;
                -webkit-text-fill-color: transparent;
                background-clip: text;
                animation: recallingTextPulse 1.6s linear infinite;
            }
        }

        .status-indicator {
            display: flex;
            align-items: center;
            justify-content: center;
            width: 20px;
            height: 20px;

            &.loading {
                border: 2px solid $color-border;
                border-top: 2px solid $color-primary;
                border-radius: 50%;
                width: 14px;
                height: 14px;
                animation: spin 1s linear infinite;
            }

            &.failed {
                background-color: $color-error;
                color: white;
                border-radius: 50%;
                width: 16px;
                height: 16px;
                font-size: 11px;
                font-weight: bold;
                line-height: 16px;
                cursor: pointer;
            }
        }

        .bubble {
            padding: 10px 14px;
            background: var(--bubble-other-bg);
            border: 1px solid var(--bubble-other-border);
            border-top-left-radius: 2px;
            border-top-right-radius: 12px;
            border-bottom-right-radius: 12px;
            border-bottom-left-radius: 12px;
            box-shadow: var(--bubble-other-shadow);
            position: relative;
            word-break: break-all;
            line-height: 1.5;
            font-size: 14px;
            color: var(--bubble-other-text);
            transition: all 0.2s;

            .text {
                white-space: pre-wrap;

                .at-mention {
                    color: var(--chat-mention-color);
                    font-weight: $font-weight-medium;

                    &.is-me {
                        background: var(--chat-mention-bg);
                        border-radius: 4px;
                        padding: 0 3px;
                    }
                }
            }

            &.is-sticker,
            &.is-image,
            &.is-video,
            &.is-file,
            &.is-call,
            &.is-forward {
                padding: 0; // 图片、视频、文件、通话或聊天记录气泡不需要外层 padding
                background: transparent !important; // 不需要外层背景色/渐变
                border: none !important; // 不需要外层边框
                box-shadow: none !important; // 阴影移交到内层
            }

            &:hover {
                box-shadow: 0 4px 12px rgba(0, 0, 0, 0.08);

                &:not(.is-sticker):not(.is-image):not(.is-video):not(.is-file):not(.is-call):not(.is-forward) {
                    filter: brightness(0.93);
                }
            }
        }

        .quote-card {
            margin-top: 6px;
            max-width: 100%;
            display: inline-flex;
            align-items: center;
            gap: 6px;
            padding: 5px 10px;
            border-radius: 6px;
            background-color: var(--chat-quote-bg);
            color: $color-text-secondary;
            font-size: 12px;
            line-height: 1.45;
            cursor: pointer;
            transition: background-color 0.15s ease;
            box-sizing: border-box;

            &:hover:not(.is-recalled) {
                background-color: var(--chat-quote-hover-bg);
            }

            &.is-recalled {
                cursor: default;
                opacity: 0.72;
                font-style: italic;
            }

            .quote-sender {
                white-space: nowrap;
                flex-shrink: 0;
            }

            .quote-thumb {
                width: 32px;
                height: 32px;
                border-radius: 4px;
                object-fit: cover;
                flex-shrink: 0;
            }

            .quote-text {
                display: -webkit-box;
                -webkit-line-clamp: 2;
                -webkit-box-orient: vertical;
                overflow: hidden;
                word-break: break-all;
            }
        }
    }
}

@keyframes spin {
    0% {
        transform: rotate(0deg);
    }

    100% {
        transform: rotate(360deg);
    }
}

@keyframes messageRecallingPulse {
    0% {
        opacity: 1;
        transform: scale(1);
    }

    50% {
        opacity: 0.45;
        transform: scale(0.98);
        filter: blur(0.6px);
    }

    100% {
        opacity: 1;
        transform: scale(1);
    }
}

@keyframes recallingTextPulse {
    0% {
        background-position: 200% 0;
    }

    100% {
        background-position: -200% 0;
    }
}
</style>
