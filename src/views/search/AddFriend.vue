<template>
    <div class="add-friend-container">
        <TitleBar class="title-bar" :needMax="false" :needMin="true" title="添加好友" />

        <div class="content-area">
            <!-- Search Header -->
            <div class="search-header">
                <div class="tab-switcher">
                    <div class="tab-item" :class="{ active: searchType === 'user' }" @click="searchType = 'user'">
                        找人
                    </div>
                    <div class="tab-item" :class="{ active: searchType === 'group' }" @click="searchType = 'group'">
                        找群
                    </div>
                </div>

                <div class="search-input-wrapper">
                    <CusInput v-model="keyword" :placeholder="searchType === 'user' ? '请输入手机号/账号/名字' : '请输入群号/群名称'"
                        @submit="startSearch">
                        <template #left-area>
                            <Magnifier />
                        </template>
                        <template #right-area>
                            <button class="search-btn" @click="startSearch">搜索</button>
                        </template>
                    </CusInput>
                </div>

                <p class="search-tip">
                    {{ searchType === 'user' ? '通过手机号或账号精确查找' : '通过群号精确查找' }}
                </p>
            </div>

            <!-- Empty State (No search yet) -->
            <div v-if="!hasSearched" class="empty-state">
                <div class="illustration">🔍</div>
                <p>搜索好友，开启聊天之旅</p>
            </div>

            <!-- Results Area -->
            <div v-else class="results-area">
                <div class="result-list-wrapper" ref="listWrapperRef" v-infinite-scroll="onLoad" :infinite-scroll-disabled="loading || finished" :infinite-scroll-distance="10" :infinite-scroll-immediate="false">
                    <template v-if="searchType === 'user'">
                        <UserCard v-for="user in (resultList as ImTypes.UserInfo[])" :key="user.user_id"
                            :user-info="user" :keyword="lastKeyword" @add="handleAddUser" />
                    </template>
                    <template v-else>
                        <GroupCard v-for="group in (resultList as ImTypes.GroupInfo[])" :key="group.id"
                            :group-info="group" :keyword="lastKeyword" @join="handleAddGroup" />
                    </template>

                    <div v-if="loading" class="list-status">加载中...</div>
                    <div v-if="finished && resultList.length > 0" class="list-status">没有更多了</div>

                    <!-- No Results -->
                    <div v-if="finished && resultList.length === 0" class="no-result">
                        暂无搜索结果
                    </div>
                </div>
            </div>
        </div>

        <!-- Add Friend Dialog -->
        <ApplyRelationModal
            :visible="showAddDialog"
            :search-type="searchType"
            :target-user="targetUser"
            :target-group="targetGroup"
            @close="showAddDialog = false"
            @submit="confirmAddFriend"
        />
    </div>
</template>

<script lang="ts" setup>
import { onMounted, ref, watch } from 'vue';
import { ImTypes } from '@shared/types';
import { Magnifier } from 'reicon-vue';
import UserCard from './components/UserCard.vue';
import GroupCard from './components/GroupCard.vue';
import ApplyRelationModal from '@/src/components/ApplyRelationModal.vue';
import { useFriendActions } from '@/src/composables/useFriendActions';
import { useGroupActions } from '@/src/composables/useGroupActions';
import { signalWindowReady } from '@/src/utils/window';
import { userService, groupService } from '@/src/services';

// Search State
const searchType = ref<'user' | 'group'>('user');
const searchMode = ref<ImTypes.ApplySource.APPLY_SOURCE_SEARCH_ACCOUNT | ImTypes.ApplySource.APPLY_SOURCE_SEARCH_PHONE | ImTypes.ApplySource.APPLY_SOURCE_SEARCH_NAME>(ImTypes.ApplySource.APPLY_SOURCE_SEARCH_NAME);
const keyword = ref('');
const hasSearched = ref(false);

// Pagination State
const resultList = ref<(ImTypes.UserInfo | ImTypes.GroupInfo)[]>([]);
const loading = ref(false);
const { applyFriend, loadFriendList, loadPendingRequests } = useFriendActions();
const { joinGroup, loadUserGroupIds, loadPendingApplies, loadPendingInvites } = useGroupActions();
const finished = ref(false);
const page = ref(1);
const pageSize = 20;

const lastKeyword = ref('');
const listWrapperRef = ref<HTMLElement | null>(null);
let searchToken = 0;

// Dialog State
const showAddDialog = ref(false);
const targetUser = ref<ImTypes.UserInfo | null>(null);
const targetGroup = ref<ImTypes.GroupInfo | null>(null);

// Reset state when switching types
watch(searchType, () => {
    keyword.value = '';
    hasSearched.value = false;
    resetSearch();
});

const getItemId = (item: ImTypes.UserInfo | ImTypes.GroupInfo, type: 'user' | 'group'): number => {
    return type === 'user'
        ? (item as ImTypes.UserInfo).user_id
        : (item as ImTypes.GroupInfo).id;
};

const resetSearch = () => {
    searchToken++;
    resultList.value = [];
    page.value = 1;
    finished.value = false;
    loading.value = false;
    lastKeyword.value = '';
};

// Start a fresh search
const startSearch = async () => {
    const currentKeyword = keyword.value.trim();
    if (!currentKeyword) return;

    // Invalidate in-flight requests and reset list/pagination
    searchToken++;
    resultList.value = [];
    page.value = 1;
    finished.value = false;
    loading.value = false;
    hasSearched.value = true;
    lastKeyword.value = currentKeyword;

    if (listWrapperRef.value) {
        listWrapperRef.value.scrollTop = 0;
    }

    await onLoad();
};

// Load more data
const onLoad = async () => {
    if (loading.value || finished.value) return;

    const currentToken = searchToken;
    const currentType = searchType.value;
    const currentKeyword = lastKeyword.value;
    if (!currentKeyword) return;

    loading.value = true;

    try {
        const offset = (page.value - 1) * pageSize;
        let newItems: (ImTypes.UserInfo | ImTypes.GroupInfo)[] = [];
        let reachedEnd = false;

        if (currentType === 'user') {
            const isPhone = /^1[3-9]\d{9}$/.test(currentKeyword);
            const isUserId = /^\d{10}$/.test(currentKeyword);

            if (isPhone) {
                searchMode.value = ImTypes.ApplySource.APPLY_SOURCE_SEARCH_PHONE;
                if (page.value === 1) {
                    newItems = await userService.fetchByPhone(currentKeyword);
                }
                reachedEnd = true;
            } else if (isUserId) {
                searchMode.value = ImTypes.ApplySource.APPLY_SOURCE_SEARCH_ACCOUNT;
                if (page.value === 1) {
                    newItems = await userService.fetchByIds([parseInt(currentKeyword)]);
                }
                reachedEnd = true;
            } else {
                searchMode.value = ImTypes.ApplySource.APPLY_SOURCE_SEARCH_NAME;
                newItems = await userService.fetchByName(currentKeyword, pageSize, offset);
                reachedEnd = newItems.length < pageSize;
            }
        } else {
            const isGroupId = /^\d{8}$/.test(currentKeyword);
            if (isGroupId) {
                if (page.value === 1) {
                    newItems = await groupService.fetchByIds([parseInt(currentKeyword)]);
                }
                reachedEnd = true;
            } else {
                newItems = await groupService.fetchByName(currentKeyword, pageSize, offset);
                reachedEnd = newItems.length < pageSize;
            }
        }

        if (currentToken !== searchToken) return;

        const existingIds = new Set(resultList.value.map(item => getItemId(item, currentType)));
        const uniqueNewItems: (ImTypes.UserInfo | ImTypes.GroupInfo)[] = [];
        for (const item of newItems) {
            const id = getItemId(item, currentType);
            if (!existingIds.has(id)) {
                existingIds.add(id);
                uniqueNewItems.push(item);
            }
        }

        resultList.value.push(...uniqueNewItems);

        if (reachedEnd || (newItems.length > 0 && uniqueNewItems.length === 0)) {
            finished.value = true;
        } else {
            page.value++;
        }
    } catch (error) {
        if (currentToken === searchToken) {
            console.error('Search failed:', error);
            finished.value = true;
        }
    } finally {
        if (currentToken === searchToken) {
            loading.value = false;
        }
    }
};
// Handle Add Click
const handleAddUser = (user: ImTypes.UserInfo) => {
    targetUser.value = user;
    targetGroup.value = null;
    showAddDialog.value = true;
};

const handleAddGroup = (group: ImTypes.GroupInfo) => {
    targetGroup.value = group;
    targetUser.value = null;
    showAddDialog.value = true;
};

// Confirm Add
const confirmAddFriend = async (message: string) => {
    if (!targetUser.value && !targetGroup.value) return;

    try {
        if (targetUser.value) {
            await applyFriend({
                to_user_id: targetUser.value.user_id,
                apply_msg: message,
                source: searchMode.value
            });
        } else if (targetGroup.value) {
            await joinGroup({
                group_id: targetGroup.value.id,
                message: message
            });
        }
    } finally {
        showAddDialog.value = false;
    }
};
onMounted(async () => {
    signalWindowReady()

    await loadUserGroupIds()
    await loadFriendList()
    await loadPendingRequests()
    await loadPendingApplies()
    await loadPendingInvites()
})
</script>

<style lang="scss" scoped>
.add-friend-container {
    width: 100%;
    height: 100%;
    display: flex;
    flex-direction: column;
    background-color: $bg-body;
    user-select: none;

    .title-bar {
        background-color: transparent;
        flex-shrink: 0;
    }

    .content-area {
        flex: 1;
        display: flex;
        flex-direction: column;
        align-items: center;
        padding: $spacing-xl; // Initial padding
        gap: $spacing-xl;
        overflow: hidden; // Contain scroll
    }

    .search-header {
        width: 100%;
        max-width: 480px;
        display: flex;
        flex-direction: column;
        align-items: center;
        gap: $spacing-lg;
        flex-shrink: 0; // Don't shrink

        .tab-switcher {
            display: flex;
            background-color: $bg-card;
            border-radius: 8px;
            padding: 4px;
            gap: 4px;
            box-shadow: 0 2px 8px rgba(0, 0, 0, 0.05);
            -webkit-app-region: no-drag;

            .tab-item {
                padding: 6px 24px;
                border-radius: 6px;
                font-size: $font-size-base;
                color: $color-text-secondary;
                cursor: pointer;
                transition: all $transition-base;

                &:hover {
                    color: $color-text-primary;
                }

                &.active {
                    background-color: $color-primary;
                    color: #fff;
                    font-weight: $font-weight-medium;
                    box-shadow: 0 2px 4px rgba(var(--color-primary-rgb), 0.2);
                }
            }
        }

        .search-input-wrapper {
            width: 100%;
            background-color: transparent;
            border-radius: 12px;
            display: flex;
            align-items: center;
            box-shadow: 0 4px 12px rgba(0, 0, 0, 0.05);

            -webkit-app-region: no-drag;

            .search-btn {
                border: none;
                background: none;
                font-size: $font-size-base;
                color: $color-primary;
                font-weight: $font-weight-medium;
                cursor: pointer;
                padding: 0 12px;
                line-height: 1;
                border-left: 1px solid $color-border;
                margin-left: 4px;

                &:hover {
                    opacity: 0.8;
                }
            }
        }

        .search-tip {
            font-size: $font-size-sm;
            color: $color-text-secondary;
            margin: 0;
            opacity: 0.8;
        }
    }

    .empty-state {
        flex: 1;
        width: 100%;
        display: flex;
        flex-direction: column;
        align-items: center;
        justify-content: center;
        color: $color-text-placeholder;
        -webkit-app-region: drag;

        .illustration {
            font-size: 64px;
            margin-bottom: $spacing-md;
            opacity: 0.5;
        }
    }

    .results-area {
        flex: 1;
        width: 100%;
        max-width: 600px; // Limit width for list
        display: flex;
        flex-direction: column;
        overflow: hidden; // For scroll
        margin-top: -$spacing-md; // Pull up slightly
        -webkit-app-region: no-drag;

        .result-list-wrapper {
            flex: 1;
            overflow-y: auto;
            padding: $spacing-md;

            // Hide scrollbar but allow scroll
            &::-webkit-scrollbar {
                width: 6px;
            }

            &::-webkit-scrollbar-thumb {
                background-color: rgba(0, 0, 0, 0.1);
                border-radius: 3px;
            }

            .no-result {
                text-align: center;
                color: $color-text-secondary;
                margin-top: 40px;
            }

            .list-status {
                text-align: center;
                color: $color-text-placeholder;
                font-size: $font-size-sm;
                padding: $spacing-md 0;
            }
        }
    }
}


</style>
