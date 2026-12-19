<template>
    <div class="section-card">
        <div class="section-header">
            <span class="title">群成员 ({{ totalCount }})</span>
            <span class="view-all" v-if="sortedMembers.length > previewMembers.length" @click="$emit('view-all')">
                查看全部 &gt;
            </span>
        </div>
        <div class="member-grid">
            <div v-for="member in previewMembers" :key="member.user_id" class="member-item">
                <div class="avatar-wrapper">
                    <Avatar :uid="member.user_id" type="user" :width="'48px'"
                        :height="'48px'" :radius="'50%'"
                        :disable-click="true" />
                    <span v-if="member.role === ImTypes.GroupRole.GROUP_ROLE_OWNER" class="role-badge owner">群主</span>
                    <span v-else-if="member.role === ImTypes.GroupRole.GROUP_ROLE_ADMIN" class="role-badge admin">管理员</span>
                </div>
                <CusTooltip :content="getMemberDisplayName(member)" placement="top">
                    <span class="member-name" :class="{
                        'is-owner': member.role === ImTypes.GroupRole.GROUP_ROLE_OWNER,
                        'is-admin': member.role === ImTypes.GroupRole.GROUP_ROLE_ADMIN
                    }">{{ getMemberDisplayName(member) }}</span>
                </CusTooltip>
            </div>
            <div v-if="canInvite" class="member-item" @click="$emit('invite')">
                <div class="avatar-wrapper">
                    <div class="action-btn invite">
                        <el-icon><Plus /></el-icon>
                    </div>
                </div>
                <span class="member-name">邀请</span>
            </div>
            <div v-if="canManage" class="member-item" @click="$emit('manage')">
                <div class="avatar-wrapper">
                    <div class="action-btn manage">
                        <UserEdit class="app-icon app-icon--md" />
                    </div>
                </div>
                <span class="member-name">管理</span>
            </div>
        </div>
    </div>
</template>

<script setup lang="ts">
import { computed, watch } from 'vue';
import { Plus } from '@element-plus/icons-vue';
import { UserEdit } from 'reicon-vue';
import { ImTypes } from '@shared/types';
import { useUserStore } from '@/src/store/user';
import { userService } from '@/src/services';
import { sortGroupMembersByRole } from '@/src/utils/displayName';

const userStore = useUserStore();
const props = withDefaults(defineProps<{
    members: ImTypes.GroupMember[];
    totalCount: number;
    maxWidth?: number; // Max width in pixels
    canInvite?: boolean;
    canManage?: boolean;
}>(), {
    canInvite: false,
    canManage: false,
});

defineEmits(['view-all', 'invite', 'manage']);

const sortedMembers = computed(() => sortGroupMembersByRole(props.members));

const getMemberDisplayName = (member: ImTypes.GroupMember) => {
    return member.nickname || userStore.getUser(member.user_id)?.user_name || String(member.user_id);
};

const previewMembers = computed(() => {
    const buttonCount = (props.canInvite ? 1 : 0) + (props.canManage ? 1 : 0);
    if (!props.maxWidth) {
        return sortedMembers.value.slice(0, Math.max(0, 10 - buttonCount));
    }
    // Calculate how many fit in one row, reserving slots for action buttons
    // Item width: 64px, Gap: 16px, Padding: 20px * 2 = 40px
    const itemWidth = 64;
    const gap = 16;
    const padding = 40;
    const availableWidth = props.maxWidth - padding;

    if (availableWidth <= 0) return [];

    const slotCount = Math.floor((availableWidth + gap) / (itemWidth + gap));
    return sortedMembers.value.slice(0, Math.max(0, slotCount - buttonCount));
});

watch(() => props.members, async (newMembers) => {
    const missingIds = newMembers
        .map(m => m.user_id)
        .filter(id => !userStore.getUser(id));
    if (missingIds.length === 0) return;
    const users = await userService.fetchByIds(missingIds);
    if (users.length > 0) {
        userStore.setUsers(users);
    }
}, { immediate: true });
</script>

<style scoped lang="scss">
.section-card {
    background: $bg-card;
    border-radius: 12px;
    padding: 20px;
    box-shadow: 0 2px 8px rgba(0, 0, 0, 0.02);

    .section-header {
        display: flex;
        justify-content: space-between;
        align-items: center;
        margin-bottom: 16px;

        .title {
            font-size: 16px;
            font-weight: 600;
            color: $color-text-primary;
        }

        .view-all {
            font-size: 13px;
            color: $color-primary;
            cursor: pointer;
            -webkit-app-region: no-drag;
            transition: opacity 0.15s ease;

            &:hover {
                opacity: 0.8;
            }
        }
    }
}

.member-grid {
    display: flex;
    flex-wrap: wrap;
    gap: 16px;
    -webkit-app-region: no-drag;

    .member-item {
        display: flex;
        flex-direction: column;
        align-items: center;
        gap: 6px;
        cursor: pointer;
        flex-shrink: 0; // Prevent shrinking
        width: 64px; // Fixed width for consistency
        padding-top: 5px;

        .avatar-wrapper {
            position: relative;

            .role-badge {
                position: absolute;
                right: -4px;
                bottom: 0;
                font-size: 10px;
                padding: 2px 4px;
                border-radius: 4px;
                color: white;
                line-height: 1;
                transform: scale(0.9);
                box-shadow: 0 0 0 1px $bg-card;

                &.owner {
                    background-color: $color-owner;
                }

                &.admin {
                    background-color: $color-admin;
                }
            }

            .action-btn {
                width: 48px;
                height: 48px;
                border-radius: 50%;
                box-sizing: border-box;
                display: flex;
                align-items: center;
                justify-content: center;
                background-color: $bg-hover;
                color: $color-text-secondary;
                border: 1px dashed $color-border;
                font-size: 18px;
                transition: all 0.2s ease;

                &:hover {
                    background-color: $bg-active;
                    color: $color-text-primary;
                    border-color: $color-text-secondary;
                }

                &.manage:hover {
                    background-color: var(--color-primary-bg);
                    color: $color-primary;
                    border-color: rgba(var(--color-primary-rgb), 0.45);
                }
            }
        }

        .member-name {
            font-size: 12px;
            color: $color-text-secondary;
            text-align: center;
            width: 100%;
            overflow: hidden;
            text-overflow: ellipsis;
            white-space: nowrap;

            &.is-owner {
                color: $color-owner;
            }

            &.is-admin {
                color: $color-admin;
            }
        }
    }
}
</style>
