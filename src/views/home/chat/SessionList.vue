<template>
    <div class="chat-list">
        <div class="scroll-container scroll-bar-thin">
            <SessionCard v-for="chat in filteredSessionList" :key="chat.session_id || chat.session_key" :data="chat"
                 :isActive="currentSessionKey === chat.session_key" @click="navigateToChat(chat.session_key)"
                 @mousedown.left="prefetchSessionOnIntent(chat.session_key)"
                 @contextmenu.prevent="handleSessionContextMenu($event, chat)" />
            <div v-if="filteredSessionList.length === 0" class="empty-state">
                 <span>{{ isFiltering ? '没有找到相关聊天' : '暂无聊天' }}</span>
            </div>
        </div>
    </div>
</template>

<script setup lang="ts">
import { storeToRefs } from 'pinia';
import { onMounted, onActivated, computed } from 'vue';

defineOptions({ name: 'SessionList' });
import { useSessionStore } from '@/src/store/session';
import { useUserStore } from '@/src/store/user';
import { useGroupStore } from '@/src/store/group';
import { extractTargetIdFromSessionId } from '@/src/utils/sessionUtils';
import { useChatNavigation } from '@/src/composables/useChatNavigation';
import { useSessionContextMenu } from '@/src/composables/useSessionContextMenu';
import { prefetchSessionOnIntent } from '@/src/composables/sessionWarmup';
import SessionCard from './components/SessionCard.vue';
import { ImTypes } from '@shared/types';

const props = withDefaults(defineProps<{
    searchKeyword?: string;
}>(), {
    searchKeyword: ''
});

const sessionStore = useSessionStore();
const userStore = useUserStore();
const groupStore = useGroupStore();

const { sessionList, currentSessionKey } = storeToRefs(sessionStore);
const { navigateToChat } = useChatNavigation();
const { handleSessionContextMenu } = useSessionContextMenu();

const normalizedKeyword = computed(() => props.searchKeyword.trim().toLowerCase());
const isFiltering = computed(() => normalizedKeyword.value.length > 0);

const matchesSession = (chat: ImTypes.Session, kw: string) => {
    const targetId = extractTargetIdFromSessionId(chat.session_key || '', userStore.getUserID());
    if (!targetId) return false;

    if (chat.type === ImTypes.SessionType.SESSION_TYPE_PRIVATE) {
        const user = userStore.getUser(targetId);
        const friend = userStore.getFriend(targetId);
        const candidates = [friend?.remark, user?.user_name, `用户${targetId}`, String(targetId)];
        return candidates.some(text => text && text.toLowerCase().includes(kw));
    }

    const group = groupStore.getGroup(targetId);
    const candidates = [group?.name, `群组${targetId}`, String(targetId)];
    return candidates.some(text => text && text.toLowerCase().includes(kw));
};

const filteredSessionList = computed(() => {
    const kw = normalizedKeyword.value;
    if (!kw) return sessionList.value;
    return sessionList.value.filter(chat => matchesSession(chat, kw));
});

const clearCurrentUnread = () => {
    if (currentSessionKey.value) {
        sessionStore.clearUnread(currentSessionKey.value);
    }
};

onMounted(() => {
    clearCurrentUnread();
});

onActivated(() => {
    clearCurrentUnread();
});
</script>

<style scoped lang="scss">
.chat-list {
    height: 100%;
    width: 100%;
    display: flex;
    flex-direction: column;
    // 透出外层 .left-pane 的主题列表背景层（含底色 / 图片 / 遮罩）
    background-color: transparent;
    overflow: hidden;

    .scroll-container {
        flex: 1;
        overflow-y: auto;
    }

    .empty-state {
        display: flex;
        justify-content: center;
        align-items: center;
        height: 200px;
        color: $color-text-placeholder;
        font-size: 14px;
    }
}
</style>
