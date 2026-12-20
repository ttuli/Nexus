<template>
    <CusModal :visible="visible" :title="modalTitle" width="var(--modal-forward-target-width)" @close="handleClose">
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
                    width="var(--modal-chip-avatar-size)"
                    height="var(--modal-chip-avatar-size)"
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
                            width="var(--modal-avatar-size)"
                            height="var(--modal-avatar-size)"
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
            <CusButton type="normal" :show-icon="false" @click="handleClose">取消</CusButton>
            <CusButton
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
.source-selector {
    display: flex;
    width: 100%;
    padding: $modal-indicator-inset;
    box-sizing: border-box;
    border-radius: var(--radius-md);
    background-color: var(--bg-body);
    user-select: none;
    position: relative;

    .selector-item {
        flex: 1;
        text-align: center;
        padding: $spacing-tight 0;
        font-size: $font-size-compact;
        cursor: pointer;
        color: var(--text-secondary);
        position: relative;
        z-index: 1;
        transition: color var(--dialog-transition);

        &:hover {
            color: $color-text-primary;
        }

        &.active {
            color: $color-primary;
            font-weight: $font-weight-medium;
        }
    }

    .active-indicator {
        position: absolute;
        top: $modal-indicator-inset;
        bottom: $modal-indicator-inset;
        left: $modal-indicator-inset;
        width: calc((100% - 2 * $modal-indicator-inset) / 3);
        background-color: var(--modal-tab-bg);
        border-radius: var(--radius-md);
        box-shadow: var(--shadow-sm);
        transition: transform var(--dialog-transition);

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
    margin-top: $spacing-base;
    width: 100%;

    :deep(.chat-input-wrapper) {
        height: var(--dialog-button-height);
        padding-left: $spacing-base;
        border-radius: var(--radius-md);
        background-color: var(--bg-body);
        border: 1px solid transparent;
        transition: border-color var(--dialog-transition), background-color var(--dialog-transition);

        &:focus-within {
            background-color: var(--surface-default);
            border-color: $color-primary;
        }

        .chat-input-field {
            font-size: $font-size-compact;
            padding: $spacing-tight 0;
        }
    }

    .search-icon {
        width: $icon-size-sm;
        height: $icon-size-sm;
        opacity: 0.5;
    }
}

.selected-chips {
    display: flex;
    flex-wrap: wrap;
    gap: $spacing-tight;
    margin-top: $spacing-compact;
    max-height: var(--modal-chip-list-height);
    overflow-y: auto;

    .selected-chip {
        display: inline-flex;
        align-items: center;
        gap: $spacing-xs;
        padding: $spacing-xxs $spacing-tight $spacing-xxs $spacing-xs;
        border-radius: var(--radius-full);
        background-color: var(--modal-selection-bg);
        border: 1px solid var(--modal-selection-border);
        max-width: var(--modal-chip-max-width);

        .chip-name {
            font-size: $font-size-sm;
            color: $color-text-primary;
            white-space: nowrap;
            overflow: hidden;
            text-overflow: ellipsis;
        }

        .chip-remove {
            width: $icon-size-xs;
            height: $icon-size-xs;
            padding: 0;
            border: none;
            background: transparent;
            color: var(--text-secondary);
            cursor: pointer;
            display: flex;
            align-items: center;
            justify-content: center;

            &:hover {
                color: $color-text-primary;
            }

            .chip-remove-icon {
                width: $icon-size-xxs;
                height: $icon-size-xxs;
            }
        }
    }
}

.target-list-container {
    width: 100%;
    height: var(--modal-target-list-height);
    overflow-y: auto;
    border: 1px solid $color-border-divider;
    border-radius: var(--radius-md);
    padding: $spacing-xs;
    margin-top: $spacing-base;
    box-sizing: border-box;
    background-color: var(--bg-body);
    user-select: none;

    .loading-state,
    .empty-state {
        display: flex;
        justify-content: center;
        align-items: center;
        height: 100%;
        color: var(--text-placeholder);
        font-size: $font-size-compact;
    }

    .target-list {
        display: flex;
        flex-direction: column;
        gap: $spacing-xxs;

        .target-item {
            display: flex;
            align-items: center;
            padding: $spacing-sm $spacing-compact;
            border-radius: var(--radius-md);
            cursor: pointer;
            transition: background-color var(--dialog-transition);
            gap: $spacing-compact;

            &:hover {
                background-color: var(--bg-hover);
            }

            &.is-selected {
                background-color: var(--modal-selection-bg);
            }

            .checkbox {
                width: $modal-checkbox-size;
                height: $modal-checkbox-size;
                border: 1.5px solid var(--border-color);
                background-color: var(--surface-default);
                border-radius: var(--radius-full);
                display: flex;
                align-items: center;
                justify-content: center;
                flex-shrink: 0;
                box-sizing: border-box;
                transition: all var(--dialog-transition);

                &.checked {
                    background-color: $color-primary;
                    border-color: $color-primary;
                }

                .check-icon {
                    width: $icon-size-xxs;
                    height: $icon-size-xxs;
                    color: var(--button-solid-text);
                }
            }

            .target-info {
                flex: 1;
                min-width: 0;
                display: flex;
                align-items: center;
                justify-content: space-between;
                gap: $spacing-sm;

                .name {
                    font-size: $font-size-base;
                    color: $color-text-primary;
                    white-space: nowrap;
                    overflow: hidden;
                    text-overflow: ellipsis;

                    :deep(.highlight) {
                        color: $color-primary;
                        font-weight: $font-weight-semibold;
                    }
                }

                .type-tag {
                    font-size: $font-size-xs;
                    color: var(--text-secondary);
                    background-color: var(--surface-default);
                    border: 1px solid $color-border-divider;
                    padding: 1px $spacing-tight;
                    border-radius: var(--radius-sm);
                    flex-shrink: 0;
                }
            }
        }
    }
}

.forward-footer-box {
    margin-top: $spacing-base;

    .note-input {
        width: 100%;
        box-sizing: border-box;
        height: var(--dialog-button-height);
        padding: 0 $spacing-base;
        border-radius: var(--radius-md);
        border: 1px solid $color-border-divider;
        background-color: var(--bg-body);
        color: $color-text-primary;
        font-size: $font-size-compact;
        outline: none;
        transition: border-color var(--dialog-transition), background-color var(--dialog-transition), box-shadow var(--dialog-transition);

        &::placeholder {
            color: var(--text-placeholder);
        }

        &:focus {
            background-color: var(--surface-default);
            border-color: $color-primary;
            box-shadow: var(--focus-ring);
        }
    }
}

.tab-fade-enter-active,
.tab-fade-leave-active {
    transition: opacity var(--dialog-transition), transform var(--dialog-transition);
}

.tab-fade-enter-from {
    opacity: 0;
    transform: translateY($modal-indicator-inset);
}

.tab-fade-leave-to {
    opacity: 0;
    transform: translateY(-$modal-indicator-inset);
}
</style>
