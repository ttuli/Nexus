<template>
    <CusModal :visible="visible" :title="title" @close="handleClose">
        <!-- Group Name Input -->
        <div v-if="showGroupNameInput" class="form-group">
            <label>群聊名称</label>
            <div class="input-wrapper">
                <input v-model="groupName" type="text" placeholder="请输入群聊名称" class="group-name-input" />
            </div>
        </div>

        <!-- Source Selector -->
        <div class="source-selector">
            <div class="selector-item" :class="{ active: source === 'chat' }" @click="source = 'chat'">
                从聊天列表选择
            </div>
            <div class="selector-item" :class="{ active: source === 'friend' }" @click="source = 'friend'">
                从好友列表选择
            </div>
            <div class="active-indicator" :class="{ 'is-right': source === 'friend' }"></div>
        </div>

        <!-- Search Bar -->
        <div class="search-bar-wrapper">
            <CusInput v-model="searchQuery" placeholder="搜索成员名称" class="search-input">
                <template #left-area>
                    <Search4 class="search-icon" />
                </template>
            </CusInput>
        </div>

        <!-- User List -->
        <div class="user-list-container scroll-bar-normal">
            <Transition name="tab-fade" mode="out-in">
                <div v-if="loading" key="loading" class="loading-state">
                    <CusSpinner text="加载中..." />
                </div>
                <div v-else-if="filteredUsers.length === 0" key="empty" class="empty-state">
                    暂无用户
                </div>
                <div v-else :key="source" class="user-list">
                    <div v-for="user in filteredUsers" :key="user.id" class="user-item"
                        :class="{ disabled: isExistingMember(user.id) }" @click="toggleSelection(user.id)">
                        <div class="checkbox"
                            :class="{ checked: isExistingMember(user.id) || selectedUsers.has(user.id), disabled: isExistingMember(user.id) }">
                            <Check v-if="isExistingMember(user.id) || selectedUsers.has(user.id)" class="check-icon" />
                        </div>
                        <img :src="user.avatar || DefaultAvatar" class="avatar" />
                        <div class="user-info">
                            <span class="name" v-html="highlightName(user.name)"></span>
                            <span v-if="isExistingMember(user.id)" class="status-tag">已在群中</span>
                        </div>
                    </div>
                </div>
            </Transition>
        </div>

        <template #footer>
            <CusButton type="normal" :show-icon="false" @click="handleClose">取消</CusButton>
            <CusButton type="primary" :show-icon="false" :disabled="!isValid"
                :loading="submitLoading" @click="handleSubmit">
                {{ confirmText }}
            </CusButton>
        </template>
    </CusModal>
</template>

<script setup lang="ts">
import { ref, computed, watch } from 'vue';
import { useSessionStore } from '@/src/store/session';
import { useUserStore } from '@/src/store/user';
import { userService } from '@/src/services';
import { extractTargetIdFromSessionId } from '@/src/utils/sessionUtils';
import { ImTypes } from '@shared/types';
import DefaultAvatar from '@/src/assets/avatar/default.png?url';
import { Check, Search4 } from 'reicon-vue';

const props = withDefaults(defineProps<{
    visible: boolean;
    title: string;
    confirmText?: string;
    showGroupNameInput?: boolean;
    existingMemberIds?: number[];
    submitLoading?: boolean;
}>(), {
    confirmText: '确定',
    showGroupNameInput: false,
    existingMemberIds: () => [],
    submitLoading: false
});

const emit = defineEmits<{
    (e: 'close'): void;
    (e: 'submit', data: { name: string; userIds: number[] }): void;
}>();

const sessionStore = useSessionStore();
const userStore = useUserStore();

const groupName = ref('');
const searchQuery = ref('');
const source = ref<'chat' | 'friend'>('chat');
const selectedUsers = ref<Set<number>>(new Set());
const loading = ref(false);
const chatUserIds = ref<number[]>([]);
const friendUserIds = ref<number[]>([]);

const isExistingMember = (userId: number) => {
    return props.existingMemberIds.includes(userId);
};

// Helper to get display info
const getUserDisplayInfo = (userId: number) => {
    const user = userStore.getUser(userId);
    const friend = userStore.getFriend(userId);

    return {
        id: userId,
        name: friend?.remark || user?.user_name || user?.user_id.toString() || userId.toString(),
        avatar: user?.avatar || ''
    };
};

const displayUsers = computed(() => {
    const ids = source.value === 'chat' ? chatUserIds.value : friendUserIds.value;
    return ids.map(id => getUserDisplayInfo(id));
});

const filteredUsers = computed(() => {
    const q = searchQuery.value.trim().toLowerCase();
    if (!q) return displayUsers.value;
    return displayUsers.value.filter(user => user.name.toLowerCase().includes(q));
});

const highlightName = (name: string) => {
    const q = searchQuery.value.trim();
    if (!q) return name;
    const escapedQuery = q.replace(/[-[\]{}()*+?.,\\^$|#\s]/g, '\\$&');
    const regex = new RegExp(`(${escapedQuery})`, 'gi');
    return name.replace(regex, '<span class="highlight">$1</span>');
};

const isValid = computed(() => {
    if (props.showGroupNameInput && groupName.value.trim().length === 0) {
        return false;
    }
    return selectedUsers.value.size > 0;
});

const handleClose = () => {
    emit('close');
};

const handleSubmit = () => {
    if (!isValid.value) return;
    emit('submit', {
        name: groupName.value,
        userIds: Array.from(selectedUsers.value)
    });
};

const toggleSelection = (userId: number) => {
    if (isExistingMember(userId)) return;
    if (selectedUsers.value.has(userId)) {
        selectedUsers.value.delete(userId);
    } else {
        selectedUsers.value.add(userId);
    }
};

const loadData = async () => {
    loading.value = true;
    try {
        // 1. Load Friend List
        const friends = userStore.friendList;
        if (friends.length > 0) {
            const ids = friends.map(f => f.friend_id);
            const friendDetails = await userService.fetchByIds(ids);
            userStore.setUsers(friendDetails);
            friendUserIds.value = ids;
        } else {
            friendUserIds.value = [];
        }

        // 2. Load Chat List Users (Private Chats)
        const privateChats = sessionStore.sessionList.filter(c => c.type === ImTypes.SessionType.SESSION_TYPE_PRIVATE);
        if (privateChats.length > 0) {
            const ids = privateChats.map(c => extractTargetIdFromSessionId(c.session_key, userStore.getUserID())).filter((id): id is number => id !== null);
            const users = await userService.fetchByIds(ids);
            userStore.setUsers(users);
            chatUserIds.value = ids;
        } else {
            chatUserIds.value = [];
        }

    } catch (error) {
        console.error('Failed to load users for selector', error);
    } finally {
        loading.value = false;
    }
};

watch(() => props.visible, (val) => {
    if (val) {
        groupName.value = '';
        searchQuery.value = '';
        selectedUsers.value.clear();
        source.value = 'chat';
        loadData();
    }
});

</script>

<style lang="scss" scoped>
.form-group {
    display: flex;
    flex-direction: column;
    gap: $spacing-sm;
    align-items: flex-start;
    width: 100%;

    label {
        font-size: $font-size-base;
        color: var(--text-secondary);
        user-select: none;
        -webkit-user-select: none;
    }

    .input-wrapper {
        width: 100%;
        background: var(--bg-body);
        border-radius: var(--radius-md);
        padding: $spacing-sm $spacing-base;
        box-sizing: border-box;

        .group-name-input {
            width: 100%;
            border: none;
            background: transparent;
            outline: none;
            font-size: $font-size-base;
            color: $color-text-primary;
            padding: 0;
        }
    }
}

.source-selector {
    display: flex;
    border-bottom: 1px solid $color-border-divider;
    width: 100%;
    margin-top: $spacing-md;
    user-select: none;
    -webkit-user-select: none;
    position: relative;

    .selector-item {
        flex: 1;
        text-align: center;
        padding: $spacing-compact 0;
        font-size: $font-size-base;
        cursor: pointer;
        color: var(--text-secondary);
        position: relative;
        transition: color var(--dialog-transition);
        z-index: 1;

        &:hover {
            color: var(--text-primary);
        }

        &.active {
            color: $color-primary;
            font-weight: $font-weight-medium;
        }
    }

    .active-indicator {
        position: absolute;
        bottom: -1px;
        left: 0;
        width: 50%;
        height: 2px;
        background-color: $color-primary;
        border-radius: var(--radius-full);
        transition: transform var(--dialog-transition);

        &.is-right {
            transform: translateX(100%);
        }
    }
}

.search-bar-wrapper {
    margin-top: $spacing-md;
    width: 100%;

    :deep(.chat-input-wrapper) {
        height: var(--dialog-button-height);
        padding-left: $spacing-base;
        border-radius: var(--radius-md);
        background-color: var(--bg-body);

        &:focus-within {
            background-color: var(--surface-default);
        }

        .chat-input-field {
            font-size: $font-size-base;
            padding: $spacing-sm 0;
        }
    }

    .search-icon {
        width: $icon-size-sm;
        height: $icon-size-sm;
        opacity: 0.5;
    }
}

.user-list-container {
    width: 100%;
    height: var(--modal-user-list-height);
    overflow-y: auto;
    border: 1px solid $color-border-divider;
    border-radius: var(--radius-md);
    margin-top: $spacing-md;
    box-sizing: border-box;
    user-select: none;
    -webkit-user-select: none;
    background-color: transparent;

    .loading-state,
    .empty-state {
        display: flex;
        justify-content: center;
        align-items: center;
        height: 100%;
        color: var(--text-placeholder);
        font-size: $font-size-base;
    }

    .user-list {
        .user-item {
            display: flex;
            align-items: center;
            padding: $spacing-compact $spacing-base;
            cursor: pointer;
            transition: background-color var(--dialog-transition);
            gap: $spacing-base;

            &:hover {
                background-color: var(--bg-hover);
            }

            &.disabled {
                cursor: not-allowed;
                opacity: 0.6;

                &:hover {
                    background-color: transparent;
                }
            }

            .checkbox {
                width: $modal-checkbox-size;
                height: $modal-checkbox-size;
                border: 1px solid var(--border-color);
                border-radius: var(--radius-sm);
                display: flex;
                align-items: center;
                justify-content: center;
                transition: all var(--dialog-transition);

                &.checked {
                    background-color: $color-primary;
                    border-color: $color-primary;
                }

                &.disabled {
                    background-color: var(--bg-disabled);
                    border-color: var(--border-divider);
                    cursor: not-allowed;
                }

                &.checked.disabled {
                    background-color: var(--bg-hover);
                    border-color: var(--border-color);
                    .check-icon { color: $color-text-secondary; }
                }

                .check-icon {
                    width: $icon-size-xxs;
                    height: $icon-size-xxs;
                    color: var(--button-solid-text);
                }
            }

            .avatar {
                width: var(--modal-avatar-size);
                height: var(--modal-avatar-size);
                border-radius: var(--radius-full);
                object-fit: cover;
            }

            .user-info {
                flex: 1;
                overflow: hidden;
                text-align: left;
                display: flex;
                align-items: center;
                justify-content: space-between;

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

                .status-tag {
                    font-size: $font-size-sm;
                    color: var(--text-placeholder);
                    background-color: var(--bg-hover);
                    padding: $spacing-xxs $spacing-tight;
                    border-radius: var(--radius-sm);
                    flex-shrink: 0;
                    margin-left: $spacing-sm;
                }
            }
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
