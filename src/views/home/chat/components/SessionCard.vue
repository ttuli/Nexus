<template>
    <div class="chat-card" :class="{ active: props.isActive, 'is-top': props.data.is_top === 2 }"
        @click.capture.stop="handleClick">
        <div class="avatar-container">
            <Avatar :uid="getTargetId(props.data) || 0"
                :type="props.data.type === ImTypes.SessionType.SESSION_TYPE_GROUP ? 'group' : 'user'" />
        </div>
        <div class="content-container">
            <div class="left-column">
                <span class="name">{{ displayName }}</span>
                <span class="message">
                    <span v-if="hasAtMe" class="at-tag">{{ MENTION_PREVIEW_PREFIX }}</span>
                    <template v-if="voiceDraft">
                        <span class="draft-tag">[语音草稿]</span> {{ formatVoiceTime(Math.round(voiceDraft.duration)) }}
                    </template>
                    <template v-else-if="draftPreview">
                        <span class="draft-tag">[草稿]</span> {{ draftPreview }}
                    </template>
                    <template v-else>{{ displayContent }}</template>
                </span>
            </div>
            <div class="right-column">
                <span class="time" v-if="props.data.last_content">{{ formatTime(props.data.last_message_time) }}</span>
                <Badge class="session-badge" :class="{ 'disturb-badge': props.data.is_disturb === 2 }"
                    :value="props.data.unread_count" :is-dot="props.data.is_disturb === 2"
                    :hidden="props.data.unread_count === 0" />
                <BellOff class="disturb-icon app-icon app-icon--xs" v-if="props.data.is_disturb === 2 && props.data.unread_count === 0" />
            </div>
        </div>
    </div>
</template>

<script setup lang="ts">
import { computed } from 'vue';
import { ImTypes } from '@shared/types';
import { useUserStore } from '@/src/store/user';
import { useSessionStore, type LocalSession } from '@/src/store/session';
import { extractTargetIdFromSessionId } from '@/src/utils/sessionUtils';
import { getSessionTitle } from '@/src/utils/displayName';
import { formatSessionTime as formatTime } from '@/src/utils/messageTime';
import { MENTION_PREVIEW_PREFIX } from '@/src/utils/messageMention';
import { BellOff } from 'reicon-vue';
import { formatVoiceTime } from '@/src/utils/voice';

// Props
interface Props {
    data: LocalSession;
    isActive?: boolean;
}
const props = defineProps<Props>();

// Emits
const emit = defineEmits<{
    (e: 'click', sessionId: string): void;
}>();

const userStore = useUserStore();
const sessionStore = useSessionStore();

const hasAtMe = computed(() =>
    props.data.type === ImTypes.SessionType.SESSION_TYPE_GROUP
    && !props.isActive
    && Boolean(props.data.has_at_me)
);

const voiceDraft = computed(() => !props.isActive && sessionStore.voiceDrafts[props.data.session_key || '']);
const draftPreview = computed(() =>
    !props.isActive ? (sessionStore.drafts[props.data.session_key || '']?.previewText || '') : ''
);

const getTargetId = (chat: ImTypes.Session) => {
    return extractTargetIdFromSessionId(chat.session_key || '', userStore.getUserID());
}

// 动态获取名称
const displayName = computed(() => getSessionTitle(props.data));

const displayContent = computed(() => {
    if (props.data.type === ImTypes.SessionType.SESSION_TYPE_GROUP) {
        const lastContent = props.data.last_content || '';
        // 自己发送的消息不加发送者前缀
        if (props.data.last_sender === userStore.userID) return lastContent;
        // last_sender 为 0（系统消息，摘要已含操作人）或用户信息未缓存时同样不加前缀
        const user = userStore.getUser(props.data.last_sender);
        return user?.user_name ? `${user.user_name}: ${lastContent}` : lastContent;
    }
    return props.data.last_content
})

const handleClick = () => {
    emit('click', props.data.session_key || '');
};
</script>

<style scoped lang="scss">
.chat-card {
    display: flex;
    align-items: center;
    padding: 12px 16px;
    background-color: transparent; // Parent handles bg
    cursor: pointer;
    transition: background-color 0.2s;
    height: 72px; // Fixed height for consistency
    box-sizing: border-box;

    &.is-top {
        background-color: var(--list-item-top-bg);
    }

    &:hover {
        background-color: var(--list-item-hover-bg);
    }

    &.active {
        background-color: var(--list-item-active-bg);
    }

    .avatar-container {
        margin-right: 12px;
        flex-shrink: 0;
        pointer-events: none;
    }

    .content-container {
        flex: 1;
        min-width: 0; // flex child truncation fix
        display: flex;
        flex-direction: row;
        align-items: center;
        height: 100%;

        .left-column {
            flex: 1;
            min-width: 0;
            display: flex;
            flex-direction: column;
            justify-content: center;

            .name {
                font-size: 16px;
                font-weight: 500;
                color: $color-text-primary;
                @include ellipsis;
                line-height: 22px;
                margin-bottom: 4px;
            }

            .message {
                font-size: 14px;
                color: $color-text-secondary;
                @include ellipsis;
                line-height: 20px;

                .at-tag {
                    color: var(--color-error, #ff4d4f);
                    font-weight: 500;
                    margin-right: 4px;
                }

                .draft-tag {
                    color: var(--color-error, #ff4d4f);
                    font-weight: 500;
                }
            }
        }

        .right-column {
            display: flex;
            flex-direction: column;
            align-items: flex-end;
            flex-shrink: 0;
            margin-left: 12px;
            height: 46px; // aligns with 22(name) + 4(margin) + 20(message)

            .time {
                font-size: 12px;
                color: $color-text-placeholder;
                line-height: 22px;
            }

            .session-badge {
                margin-top: auto;

                &:only-child {
                    margin-bottom: auto;
                }

                &.disturb-badge {
                    background: var(--text-disabled);
                    box-shadow: none;
                }
            }

            .disturb-icon {
                margin-top: auto;
                width: 14px;
                height: 20px;
                display: flex;
                align-items: center;
                justify-content: center;
                color: $color-text-placeholder;

                &:only-child {
                    margin-bottom: auto;
                }

                :deep(svg) {
                    width: 14px;
                    height: 14px;
                }
            }
        }
    }
}
</style>
