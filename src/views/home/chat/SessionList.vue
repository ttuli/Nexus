<template>
    <div class="chat-list">
        <div class="scroll-container scroll-bar-thin">
            <SessionCard v-for="chat in filteredSessionList" :key="chat.session_key || chat.session_id" :data="chat"
                 :isActive="currentSessionKey === chat.session_key" @click="navigateToChat(chat.session_key)"
                 @mousedown.left="prefetchSessionOnIntent(chat.session_key)"
                 :draggable="!isFiltering && !!chat.session_key"
                 :class="dropTarget?.key === chat.session_key && dropTarget.edge"
                 @dragstart="startDrag($event, chat)" @dragend="endDrag"
                 @dragenter="dragOver($event, chat)" @dragover="dragOver($event, chat)"
                 @dragleave="leaveCard($event, chat)" @drop="dropSession($event, chat)"
                 @contextmenu.prevent="handleSessionContextMenu($event, chat)" />
            <div v-if="filteredSessionList.length === 0" class="empty-state">
                 <span>{{ isFiltering ? '没有找到相关聊天' : '暂无聊天' }}</span>
            </div>
        </div>
    </div>
</template>

<script setup lang="ts">
import { storeToRefs } from 'pinia';
import { onMounted, onActivated, onDeactivated, computed, shallowRef, watch } from 'vue';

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

const dragging = shallowRef<ImTypes.Session>();
const dropTarget = shallowRef<{ key: string; edge: 'drop-before' | 'drop-after' }>();

function endDrag() {
    dragging.value = undefined;
    dropTarget.value = undefined;
}

function startDrag(event: DragEvent, chat: ImTypes.Session) {
    if (isFiltering.value || !chat.session_key || !event.dataTransfer) {
        event.preventDefault();
        return;
    }
    dragging.value = chat;
    event.dataTransfer.effectAllowed = 'move';
    event.dataTransfer.setData('application/x-nexus-session', 'move');
}

function dragOver(event: DragEvent, chat: ImTypes.Session) {
    const source = dragging.value;
    if (!source || isFiltering.value || !chat.session_key || source === chat || source.is_top !== chat.is_top) {
        dropTarget.value = undefined;
        return;
    }
    event.preventDefault();
    if (event.dataTransfer) event.dataTransfer.dropEffect = 'move';
    const rect = (event.currentTarget as HTMLElement).getBoundingClientRect();
    const edge = event.clientY < rect.top + rect.height / 2 ? 'drop-before' : 'drop-after';
    if (dropTarget.value?.key !== chat.session_key || dropTarget.value.edge !== edge) {
        dropTarget.value = { key: chat.session_key, edge };
    }
}

function leaveCard(event: DragEvent, chat: ImTypes.Session) {
    if ((event.currentTarget as HTMLElement).contains(event.relatedTarget as Node | null)) return;
    if (dropTarget.value?.key === chat.session_key) dropTarget.value = undefined;
}

function dropSession(event: DragEvent, chat: ImTypes.Session) {
    const target = dropTarget.value;
    if (dragging.value && !isFiltering.value && target?.key === chat.session_key) {
        event.preventDefault();
        sessionStore.moveSession(dragging.value.session_key, target.key, target.edge === 'drop-after');
    }
    endDrag();
}

watch(isFiltering, endDrag);
onDeactivated(endDrag);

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

    .drop-before {
        box-shadow: inset 0 $spacing-xxs $color-primary;
    }

    .drop-after {
        box-shadow: inset 0 (-$spacing-xxs) $color-primary;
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
