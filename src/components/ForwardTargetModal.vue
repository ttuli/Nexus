<template>
    <CusModal :visible="visible" :title="modalTitle" width="430px" @close="handleClose">
        <!-- Source Segmented Tabs -->
        <div class="source-selector">
            <div class="active-indicator" :class="`tab-${activeTab}`"></div>
            <div class="selector-item" :class="{ active: activeTab === 'recent' }" @click="activeTab = 'recent'">
                最近聊天
            </div>
            <div class="selector-item" :class="{ active: activeTab === 'friend' }" @click="activeTab = 'friend'">
                好友
            </div>
            <div class="selector-item" :class="{ active: activeTab === 'group' }" @click="activeTab = 'group'">
                群聊
            </div>
        </div>

        <!-- Search Bar -->
        <div class="search-bar-wrapper">
            <CusInput v-model="searchQuery" placeholder="搜索联系人或群聊" class="search-input">
                <template #left-area>
                    <Search4 class="search-icon" />
                </template>
            </CusInput>
        </div>

        <!-- Selected Chips -->
        <div v-if="selectedList.length > 0" class="selected-chips scroll-bar-thin">
            <div v-for="target in selectedList" :key="target.sessionKey" class="selected-chip">
                <Avatar
                    :uid="target.targetId"
                    :type="target.sessionType === ImTypes.SessionType.SESSION_TYPE_GROUP ? 'group' : 'user'"
                    width="20px"
                    height="20px"
                    :disable-click="true"
                />
                <span class="chip-name">{{ target.name }}</span>
                <button type="button" class="chip-remove" @click="removeTarget(target.sessionKey)">
                    <Xmark class="chip-remove-icon" />
                </button>
            </div>
        </div>

        <!-- Target List -->
        <div class="target-list-container scroll-bar-normal">
            <Transition name="tab-fade" mode="out-in">
                <div v-if="loading" key="loading" class="loading-state">
                    <CusSpinner text="加载中..." />
                </div>
                <div v-else-if="filteredItems.length === 0" key="empty" class="empty-state">
                    {{ searchQuery.trim() ? '未找到匹配目标' : '暂无可转发目标' }}
                </div>
                <div v-else :key="activeTab" class="target-list">
                    <div
                        v-for="item in filteredItems"
                        :key="item.sessionKey"
                        class="target-item"
                        :class="{ 'is-selected': selectedTargets.has(item.sessionKey) }"
                        @click="toggleTarget(item)"
                    >
                        <div class="checkbox" :class="{ checked: selectedTargets.has(item.sessionKey) }">
                            <Check v-if="selectedTargets.has(item.sessionKey)" class="check-icon" />
                        </div>
                        <Avatar
                            :uid="item.targetId"
                            :type="item.sessionType === ImTypes.SessionType.SESSION_TYPE_GROUP ? 'group' : 'user'"
                            width="34px"
                            height="34px"
                            :disable-click="true"
                        />
                        <div class="target-info">
                            <span class="name" v-html="highlightName(item.name)"></span>
                            <span
                                v-if="item.sessionType === ImTypes.SessionType.SESSION_TYPE_GROUP"
                                class="type-tag"
                            >群聊</span>
                        </div>
                    </div>
                </div>
            </Transition>
        </div>

        <!-- Optional Note -->
        <div class="forward-footer-box">
            <input
                v-model="note"
                type="text"
                class="note-input"
                :maxlength="MESSAGE_FORWARD_CONFIG.maxNoteLength"
                placeholder="给朋友留言（可选）"
                @keydown.enter.prevent="handleSubmit"
            />
        </div>

        <template #footer>
            <CusButton class="dialog-btn" type="normal" :show-icon="false" @click="handleClose">取消</CusButton>
            <CusButton
                class="dialog-btn"
                type="primary"
                :show-icon="false"
                :disabled="selectedList.length === 0"
                :loading="submitting"
                @click="handleSubmit"
            >
                {{ selectedList.length > 0 ? `发送 (${selectedList.length})` : '发送' }}
            </CusButton>
        </template>
    </CusModal>
</template>

<script setup lang="ts">
import { computed, reactive, ref, watch } from 'vue';
import { ElMessage } from 'element-plus';
import { Check, Search4, Xmark } from 'reicon-vue';
import { MESSAGE_FORWARD_CONFIG } from '@shared/config/message';
import { ImTypes } from '@shared/types';
import { useSessionStore } from '@/src/store/session';
import { useUserStore } from '@/src/store/user';
import { useGroupStore } from '@/src/store/group';
import { groupService, userService } from '@/src/services';
import {
    extractTargetIdFromSessionId,
    generateGroupSessionId,
    generateSessionId,
} from '@/src/utils/sessionUtils';
import { type ForwardTarget } from '@/src/utils/messageForward';

const props = withDefaults(defineProps<{
    visible: boolean;
    messageCount: number;
    mode?: 'single' | 'merge';
    submitting?: boolean;
}>(), {
    mode: 'single',
    submitting: false,
});

const emit = defineEmits<{
    (e: 'close'): void;
    (e: 'submit', payload: { targets: ForwardTarget[]; note: string }): void;
}>();

type TabKey = 'recent' | 'friend' | 'group';

const sessionStore = useSessionStore();
const userStore = useUserStore();
const groupStore = useGroupStore();

const activeTab = ref<TabKey>('recent');
const searchQuery = ref('');
const note = ref('');
const loading = ref(false);
const selectedTargets = reactive(new Map<string, ForwardTarget>());

const modalTitle = computed(() => {
    if (props.messageCount <= 1) return '转发消息';
    if (props.mode === 'merge') return `合并转发 ${props.messageCount} 条消息`;
    return `逐条转发 ${props.messageCount} 条消息`;
});

const recentTargets = computed<ForwardTarget[]>(() => {
    const meId = userStore.getUserID();
    const list: ForwardTarget[] = [];

    for (const session of sessionStore.sessionList) {
        const key = session.session_key;
        if (!key) continue;
        const targetId = extractTargetIdFromSessionId(key, meId);
        if (!targetId) continue;

        if (session.type === ImTypes.SessionType.SESSION_TYPE_PRIVATE) {
            if (!userStore.isFriend(targetId)) continue;
            list.push({
                sessionKey: key,
                sessionType: ImTypes.SessionType.SESSION_TYPE_PRIVATE,
                targetId,
                name: userStore.getDisplayName(targetId) || `用户${targetId}`,
            });
        } else if (session.type === ImTypes.SessionType.SESSION_TYPE_GROUP) {
            if (!groupStore.isJoinedGroup(targetId)) continue;
            list.push({
                sessionKey: key,
                sessionType: ImTypes.SessionType.SESSION_TYPE_GROUP,
                targetId,
                name: groupStore.getGroup(targetId)?.name || `群组${targetId}`,
            });
        }
    }
    return list;
});

const friendTargets = computed<ForwardTarget[]>(() => {
    const meId = userStore.getUserID();
    return userStore.friendList.map(friend => ({
        sessionKey: generateSessionId(meId, friend.friend_id),
        sessionType: ImTypes.SessionType.SESSION_TYPE_PRIVATE,
        targetId: friend.friend_id,
        name: userStore.getDisplayName(friend.friend_id) || `用户${friend.friend_id}`,
    }));
});

const groupTargets = computed<ForwardTarget[]>(() =>
    Array.from(groupStore.joinedGroupIds).map(groupId => ({
        sessionKey: generateGroupSessionId(groupId),
        sessionType: ImTypes.SessionType.SESSION_TYPE_GROUP,
        targetId: groupId,
        name: groupStore.getGroup(groupId)?.name || `群组${groupId}`,
    })),
);

const currentTabItems = computed<ForwardTarget[]>(() => {
    if (activeTab.value === 'friend') return friendTargets.value;
    if (activeTab.value === 'group') return groupTargets.value;
    return recentTargets.value;
});

const filteredItems = computed(() => {
    const q = searchQuery.value.trim().toLowerCase();
    if (!q) return currentTabItems.value;
    return currentTabItems.value.filter(
        item => item.name.toLowerCase().includes(q) || String(item.targetId).includes(q),
    );
});

const selectedList = computed(() => Array.from(selectedTargets.values()));

const escapeHtml = (text: string) =>
    text
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;');

const highlightName = (name: string) => {
    const safeName = escapeHtml(name);
    const q = searchQuery.value.trim();
    if (!q) return safeName;
    const escapedQuery = escapeHtml(q).replace(/[-[\]{}()*+?.,\\^$|#\s]/g, '\\$&');
    const regex = new RegExp(`(${escapedQuery})`, 'gi');
    return safeName.replace(regex, '<span class="highlight">$1</span>');
};

const toggleTarget = (target: ForwardTarget) => {
    if (selectedTargets.has(target.sessionKey)) {
        selectedTargets.delete(target.sessionKey);
        return;
    }
    if (selectedTargets.size >= MESSAGE_FORWARD_CONFIG.maxTargets) {
        ElMessage.warning(`一次最多只能转发给 ${MESSAGE_FORWARD_CONFIG.maxTargets} 个会话`);
        return;
    }
    selectedTargets.set(target.sessionKey, target);
};

const removeTarget = (sessionKey: string) => {
    selectedTargets.delete(sessionKey);
};

const handleClose = () => {
    if (props.submitting) return;
    emit('close');
};

const handleSubmit = () => {
    if (props.submitting || selectedList.value.length === 0) return;
    emit('submit', {
        targets: selectedList.value,
        note: note.value.trim(),
    });
};

const loadMissingMeta = async () => {
    loading.value = true;
    try {
        const meId = userStore.getUserID();
        const userIdSet = new Set<number>();
        for (const friend of userStore.friendList) {
            if (!userStore.getUser(friend.friend_id)) {
                userIdSet.add(friend.friend_id);
            }
        }
        for (const session of sessionStore.sessionList) {
            if (session.type !== ImTypes.SessionType.SESSION_TYPE_PRIVATE) continue;
            const uid = extractTargetIdFromSessionId(session.session_key || '', meId);
            if (uid && !userStore.getUser(uid)) {
                userIdSet.add(uid);
            }
        }

        const missingGroupIds = Array.from(groupStore.joinedGroupIds).filter(
            gid => !groupStore.getGroup(gid),
        );

        const [users, groups] = await Promise.all([
            userIdSet.size > 0 ? userService.fetchByIds(Array.from(userIdSet)) : Promise.resolve([]),
            missingGroupIds.length > 0 ? groupService.fetchByIds(missingGroupIds) : Promise.resolve([]),
        ]);

        if (users.length > 0) userStore.setUsers(users);
        for (const group of groups) {
            groupStore.setGroup(group);
        }
    } catch (e) {
        console.error('[ForwardTargetModal] loadMissingMeta failed:', e);
    } finally {
        loading.value = false;
    }
};

watch(() => props.visible, (val) => {
    if (val) {
        activeTab.value = 'recent';
        searchQuery.value = '';
        note.value = '';
        selectedTargets.clear();
        void loadMissingMeta();
    }
});
</script>

<style lang="scss" scoped>
$primary-color: var(--color-primary, #3370ff);
$text-color: var(--text-primary, #1d2129);
$border-color: var(--border-divider, #e5e6eb);

.source-selector {
    display: flex;
    width: 100%;
    padding: 3px;
    box-sizing: border-box;
    border-radius: 9px;
    background-color: var(--bg-body, #f3f5f8);
    user-select: none;
    position: relative;

    .selector-item {
        flex: 1;
        text-align: center;
        padding: 6px 0;
        font-size: 13px;
        cursor: pointer;
        color: var(--text-secondary, #64748b);
        position: relative;
        z-index: 1;
        transition: color 0.2s ease;

        &:hover {
            color: $text-color;
        }

        &.active {
            color: $primary-color;
            font-weight: 500;
        }
    }

    .active-indicator {
        position: absolute;
        top: 3px;
        bottom: 3px;
        left: 3px;
        width: calc((100% - 6px) / 3);
        background-color: var(--surface-default, #ffffff);
        border-radius: 7px;
        box-shadow: 0 1px 4px rgba(0, 0, 0, 0.08);
        transition: transform 0.24s cubic-bezier(0.4, 0, 0.2, 1);

        [data-color-scheme='dark'] & {
            background-color: var(--bg-hover, #334155);
            box-shadow: 0 1px 4px rgba(0, 0, 0, 0.28);
        }

        &.tab-recent {
            transform: translateX(0%);
        }

        &.tab-friend {
            transform: translateX(100%);
        }

        &.tab-group {
            transform: translateX(200%);
        }
    }
}

.search-bar-wrapper {
    margin-top: 12px;
    width: 100%;

    :deep(.chat-input-wrapper) {
        height: 36px;
        padding-left: 12px;
        border-radius: 8px;
        background-color: var(--bg-body, #f5f7fa);
        border: 1px solid transparent;
        transition: border-color 0.16s ease, background-color 0.16s ease;

        &:focus-within {
            background-color: var(--surface-default, #ffffff);
            border-color: color-mix(in srgb, var(--color-primary) 55%, transparent);
        }

        .chat-input-field {
            font-size: 13px;
            padding: 6px 0;
        }
    }

    .search-icon {
        width: 15px;
        height: 15px;
        opacity: 0.5;
    }
}

.selected-chips {
    display: flex;
    flex-wrap: wrap;
    gap: 6px;
    margin-top: 10px;
    max-height: 68px;
    overflow-y: auto;

    .selected-chip {
        display: inline-flex;
        align-items: center;
        gap: 5px;
        padding: 3px 6px 3px 4px;
        border-radius: 999px;
        background-color: color-mix(in srgb, var(--color-primary) 10%, transparent);
        border: 1px solid color-mix(in srgb, var(--color-primary) 26%, transparent);
        max-width: 140px;

        .chip-name {
            font-size: 12px;
            color: $text-color;
            white-space: nowrap;
            overflow: hidden;
            text-overflow: ellipsis;
        }

        .chip-remove {
            width: 14px;
            height: 14px;
            padding: 0;
            border: none;
            background: transparent;
            color: var(--text-secondary, #86909c);
            cursor: pointer;
            display: flex;
            align-items: center;
            justify-content: center;

            &:hover {
                color: $text-color;
            }

            .chip-remove-icon {
                width: 11px;
                height: 11px;
            }
        }
    }
}

.target-list-container {
    width: 100%;
    height: 248px;
    overflow-y: auto;
    border: 1px solid $border-color;
    border-radius: 10px;
    padding: 4px;
    margin-top: 12px;
    box-sizing: border-box;
    background-color: var(--bg-body, #f8fafc);
    user-select: none;

    [data-color-scheme='dark'] & {
        background-color: rgba(15, 23, 42, 0.35);
    }

    .loading-state,
    .empty-state {
        display: flex;
        justify-content: center;
        align-items: center;
        height: 100%;
        color: var(--text-placeholder, #86909c);
        font-size: 13px;
    }

    .target-list {
        display: flex;
        flex-direction: column;
        gap: 2px;

        .target-item {
            display: flex;
            align-items: center;
            padding: 8px 10px;
            border-radius: 8px;
            cursor: pointer;
            transition: background-color 0.15s ease;
            gap: 10px;

            &:hover {
                background-color: var(--bg-hover, rgba(128, 128, 128, 0.08));
            }

            &.is-selected {
                background-color: color-mix(in srgb, var(--color-primary) 9%, transparent);
            }

            .checkbox {
                width: 18px;
                height: 18px;
                border: 1.5px solid var(--border-color, #c9cdd4);
                background-color: var(--surface-default, #ffffff);
                border-radius: 50%;
                display: flex;
                align-items: center;
                justify-content: center;
                flex-shrink: 0;
                box-sizing: border-box;
                transition: all 0.15s ease;

                &.checked {
                    background-color: $primary-color;
                    border-color: $primary-color;
                }

                .check-icon {
                    width: 11px;
                    height: 11px;
                    color: #ffffff;
                }
            }

            .target-info {
                flex: 1;
                min-width: 0;
                display: flex;
                align-items: center;
                justify-content: space-between;
                gap: 8px;

                .name {
                    font-size: 13.5px;
                    color: $text-color;
                    white-space: nowrap;
                    overflow: hidden;
                    text-overflow: ellipsis;

                    :deep(.highlight) {
                        color: $primary-color;
                        font-weight: 600;
                    }
                }

                .type-tag {
                    font-size: 11px;
                    color: var(--text-secondary, #86909c);
                    background-color: var(--surface-default, #ffffff);
                    border: 1px solid $border-color;
                    padding: 1px 6px;
                    border-radius: 4px;
                    flex-shrink: 0;
                }
            }
        }
    }
}

.forward-footer-box {
    margin-top: 12px;

    .note-input {
        width: 100%;
        box-sizing: border-box;
        height: 36px;
        padding: 0 12px;
        border-radius: 8px;
        border: 1px solid $border-color;
        background-color: var(--bg-body, #f5f7fa);
        color: $text-color;
        font-size: 13px;
        outline: none;
        transition: border-color 0.16s ease, background-color 0.16s ease, box-shadow 0.16s ease;

        &::placeholder {
            color: var(--text-placeholder, #86909c);
        }

        &:focus {
            background-color: var(--surface-default, #ffffff);
            border-color: $primary-color;
            box-shadow: 0 0 0 2px color-mix(in srgb, var(--color-primary) 14%, transparent);
        }
    }
}

.dialog-btn {
    width: auto;
    min-width: 86px;
    height: 34px;
    padding: 0 18px;
    font-size: 13px;
    border-radius: 8px;
    user-select: none;
}

.tab-fade-enter-active,
.tab-fade-leave-active {
    transition: opacity 0.16s ease, transform 0.16s ease;
}

.tab-fade-enter-from {
    opacity: 0;
    transform: translateY(3px);
}

.tab-fade-leave-to {
    opacity: 0;
    transform: translateY(-3px);
}
</style>
