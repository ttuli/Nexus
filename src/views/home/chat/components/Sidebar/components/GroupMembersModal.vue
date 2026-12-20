<template>
  <CusModal
    :visible="visible"
    :title="modalTitle"
    :width="isManageMode ? 'var(--modal-manage-members-width)' : 'var(--modal-members-width)'"
    :close-on-backdrop="!isBusy"
    @close="handleClose"
  >
    <div class="members-modal-container">
      <div class="toolbar">
        <div class="search-box">
          <CusInput v-model="searchQuery" size="sm" placeholder="搜索群成员..." class="search-input">
            <template #left-area>
              <Search4 class="search-icon" />
            </template>
          </CusInput>
        </div>

        <button
          v-if="isManageMode && kickableMembers.length > 0"
          type="button"
          class="batch-toggle-btn"
          :class="{ active: isBatchKickMode }"
          :disabled="isBusy"
          @click="toggleBatchKickMode"
        >
          {{ isBatchKickMode ? '完成' : '批量移除' }}
        </button>
      </div>

      <div v-if="isManageMode" class="filter-bar">
        <button
          v-for="tab in filterTabs"
          :key="tab.key"
          type="button"
          class="filter-chip"
          :class="{ active: roleFilter === tab.key }"
          @click="selectRoleFilter(tab.key)"
        >
          {{ tab.label }}
          <span class="chip-count">{{ tab.count }}</span>
        </button>
      </div>

      <div class="member-list scroll-bar-normal" @scroll="closeOwnMenu">
        <div
          v-for="member in filteredMembers"
          :key="member.user_id"
          class="member-item"
          :class="{
            selectable: isBatchKickMode && canKickMember(member),
            'is-unselectable': isBatchKickMode && !canKickMember(member),
            'is-menu-open': isMemberMenuOpen(member.user_id),
          }"
          @click="handleRowClick(member)"
        >
          <CusCheckBox
            v-if="isBatchKickMode"
            class="member-checkbox"
            :model-value="selectedIds.has(member.user_id)"
            :disabled="!canKickMember(member) || submitLoading"
            @click.stop
            @change="toggleSelect(member.user_id)"
          />

          <Avatar :uid="member.user_id" width="var(--modal-avatar-size)" height="var(--modal-avatar-size)" disable-click class="member-avatar" />

          <div class="member-info">
            <div class="name-row">
              <span class="name">{{ getMemberName(member) }}</span>
              <span v-if="member.user_id === myId" class="role-badge me">我</span>
              <span v-if="member.role === ImTypes.GroupRole.GROUP_ROLE_OWNER" class="role-badge owner">群主</span>
              <span v-else-if="member.role === ImTypes.GroupRole.GROUP_ROLE_ADMIN" class="role-badge admin">管理员</span>
            </div>
            <span class="user-id">ID: {{ member.user_id }}</span>
          </div>

          <div v-if="isManageMode && !isBatchKickMode && (canAssignRole(member) || canKickMember(member))" class="member-actions">
            <button
              type="button"
              class="action-menu-trigger"
              :class="{ 'is-open': isMemberMenuOpen(member.user_id) }"
              :disabled="isMemberBusy(member.user_id) || submitLoading"
              :aria-expanded="isMemberMenuOpen(member.user_id)"
              aria-haspopup="menu"
              aria-label="成员操作"
              @click.stop="toggleActionMenu(member, $event)"
            >
              <span v-if="isMemberBusy(member.user_id)" class="trigger-spinner" aria-hidden="true"></span>
              <svg
                v-else
                class="triangle-icon"
                :class="{ 'is-open': isMemberMenuOpen(member.user_id) }"
                viewBox="0 0 12 12"
                width="10"
                height="10"
                aria-hidden="true"
              >
                <path
                  d="M2.2 3.8 L9.8 3.8 C10.35 3.8 10.65 4.44 10.3 4.86 L6.5 9.24 C6.24 9.54 5.76 9.54 5.5 9.24 L1.7 4.86 C1.35 4.44 1.65 3.8 2.2 3.8 Z"
                  fill="currentColor"
                />
              </svg>
            </button>
          </div>
        </div>

        <div v-if="filteredMembers.length === 0" class="empty-search">
          {{ emptyText }}
        </div>
      </div>
    </div>

    <template v-if="isManageMode && isBatchKickMode" #footer>
      <div class="dialog-footer">
        <button
          type="button"
          class="batch-remove-btn"
          :disabled="selectedIds.size === 0 || submitLoading"
          @click="emit('kick', Array.from(selectedIds))"
        >
          <span v-if="submitLoading" class="btn-loading-dots" aria-hidden="true">
            <span></span><span></span><span></span>
          </span>
          <span v-else class="btn-label">移除{{ selectedIds.size > 0 ? ` (${selectedIds.size})` : '' }}</span>
        </button>
      </div>
    </template>
  </CusModal>
</template>

<script setup lang="ts">
import { ref, computed, watch, onMounted, onUnmounted } from 'vue';
import { Search4, ShieldCheck, ShieldCross, UserRemove } from 'reicon-vue';
import { ImTypes } from '@shared/types';
import contextMenu, { contextMenuState, type MenuOption } from '@/src/components/ContextMenu';
import { useUserStore } from '@/src/store/user';
import { getGroupRoleWeight, sortGroupMembersByRole } from '@/src/utils/displayName';

type RoleFilter = 'all' | 'admin' | 'member';

let modalMenuUid = 0;
const menuNamespace = `group-member-action:${++modalMenuUid}:`;

const userStore = useUserStore();

const props = withDefaults(defineProps<{
  visible: boolean;
  members: ImTypes.GroupMember[];
  mode?: 'view' | 'manage';
  submitLoading?: boolean;
  pendingRoleUserId?: number | null;
  pendingKickUserId?: number | null;
}>(), {
  mode: 'view',
  submitLoading: false,
  pendingRoleUserId: null,
  pendingKickUserId: null,
});

const emit = defineEmits<{
  (e: 'close'): void;
  (e: 'kick', userIds: number[]): void;
  (e: 'set-role', payload: { userId: number; role: ImTypes.GroupRole }): void;
}>();

const isManageMode = computed(() => props.mode === 'manage');
const isBusy = computed(() => props.submitLoading || props.pendingRoleUserId !== null || props.pendingKickUserId !== null);
const modalTitle = computed(() =>
  isManageMode.value ? `管理群成员 (${props.members.length})` : `全部群成员 (${props.members.length})`
);

const myId = computed(() => userStore.getUserID());
const myRole = computed(() =>
  props.members.find(m => m.user_id === myId.value)?.role ?? ImTypes.GroupRole.GROUP_ROLE_MEMBER
);
const myWeight = computed(() => getGroupRoleWeight(myRole.value));
const isOwner = computed(() => myRole.value === ImTypes.GroupRole.GROUP_ROLE_OWNER);

const searchQuery = ref('');
const roleFilter = ref<RoleFilter>('all');
const isBatchKickMode = ref(false);
const selectedIds = ref<Set<number>>(new Set());

const getMemberMenuId = (userId: number) => `${menuNamespace}${userId}`;
const isMemberMenuOpen = (userId: number) => contextMenu.isOpen(getMemberMenuId(userId));

const closeOwnMenu = () => {
  if (contextMenuState.id.value?.startsWith(menuNamespace)) {
    contextMenu.close();
  }
};

const canKickMember = (member: ImTypes.GroupMember) => {
  return member.user_id !== myId.value && getGroupRoleWeight(member.role) > myWeight.value;
};

const canAssignRole = (member: ImTypes.GroupMember) => {
  return isOwner.value
    && member.user_id !== myId.value
    && member.role !== ImTypes.GroupRole.GROUP_ROLE_OWNER;
};

const isMemberBusy = (userId: number) => {
  return props.pendingRoleUserId === userId || props.pendingKickUserId === userId;
};

const getMemberName = (member: ImTypes.GroupMember) => {
  return member.nickname || userStore.getUser(member.user_id)?.user_name || String(member.user_id);
};

const toggleActionMenu = (member: ImTypes.GroupMember, event: MouseEvent) => {
  const trigger = event.currentTarget as HTMLElement | null;
  if (!trigger) return;

  const menuId = getMemberMenuId(member.user_id);
  const options: MenuOption[] = [];

  if (canAssignRole(member)) {
    const isAdmin = member.role === ImTypes.GroupRole.GROUP_ROLE_ADMIN;
    options.push({
      key: isAdmin ? 'demote' : 'promote',
      label: isAdmin ? '取消管理' : '设为管理',
      icon: isAdmin ? ShieldCross : ShieldCheck,
      onClick: () => {
        emit('set-role', {
          userId: member.user_id,
          role: isAdmin ? ImTypes.GroupRole.GROUP_ROLE_MEMBER : ImTypes.GroupRole.GROUP_ROLE_ADMIN,
        });
      },
    });
  }

  if (canKickMember(member)) {
    options.push({
      key: 'kick',
      label: '移除',
      icon: UserRemove,
      danger: true,
      dividerBefore: options.length > 0,
      onClick: () => {
        emit('kick', [member.user_id]);
      },
    });
  }

  if (options.length === 0) return;

  const rect = trigger.getBoundingClientRect();
  contextMenu.toggle(
    menuId,
    { x: rect.right, y: rect.bottom + 6, align: 'right' },
    options,
    { triggerEl: trigger },
  );
};

const sortedMembers = computed(() => sortGroupMembersByRole(props.members));
const kickableMembers = computed(() => sortedMembers.value.filter(canKickMember));

const filterTabs = computed(() => {
  let adminCount = 0;
  let memberCount = 0;
  for (const m of props.members) {
    if (m.role === ImTypes.GroupRole.GROUP_ROLE_ADMIN) adminCount++;
    else if (m.role === ImTypes.GroupRole.GROUP_ROLE_MEMBER) memberCount++;
  }
  return [
    { key: 'all' as const, label: '全部', count: props.members.length },
    { key: 'admin' as const, label: '管理员', count: adminCount },
    { key: 'member' as const, label: '普通成员', count: memberCount },
  ];
});

const baseMembers = computed(() => {
  if (!isManageMode.value || roleFilter.value === 'all') {
    return sortedMembers.value;
  }
  const targetRole = roleFilter.value === 'admin'
    ? ImTypes.GroupRole.GROUP_ROLE_ADMIN
    : ImTypes.GroupRole.GROUP_ROLE_MEMBER;
  return sortedMembers.value.filter(m => m.role === targetRole);
});

const filteredMembers = computed(() => {
  const query = searchQuery.value.trim().toLowerCase();
  if (!query) return baseMembers.value;
  return baseMembers.value.filter(member => {
    const name = getMemberName(member).toLowerCase();
    return name.includes(query) || member.user_id.toString().includes(query);
  });
});

const emptyText = computed(() => {
  if (searchQuery.value.trim()) {
    return '没有找到匹配的群成员';
  }
  if (isManageMode.value && roleFilter.value === 'admin') {
    return '暂无管理员';
  }
  if (isManageMode.value && roleFilter.value === 'member') {
    return '暂无普通成员';
  }
  return '暂无群成员';
});

const selectRoleFilter = (key: RoleFilter) => {
  closeOwnMenu();
  roleFilter.value = key;
};

const handleClose = () => {
  if (isBusy.value) return;
  closeOwnMenu();
  emit('close');
};

const toggleBatchKickMode = () => {
  closeOwnMenu();
  if (isBatchKickMode.value) {
    isBatchKickMode.value = false;
    selectedIds.value.clear();
  } else {
    isBatchKickMode.value = true;
    selectedIds.value.clear();
  }
};

const handleRowClick = (member: ImTypes.GroupMember) => {
  if (!isBatchKickMode.value || !canKickMember(member)) return;
  toggleSelect(member.user_id);
};

const toggleSelect = (userId: number) => {
  if (props.submitLoading) return;
  const target = props.members.find(m => m.user_id === userId);
  if (!target || !canKickMember(target)) return;
  if (selectedIds.value.has(userId)) {
    selectedIds.value.delete(userId);
  } else {
    selectedIds.value.add(userId);
  }
};

onMounted(() => {
  window.addEventListener('resize', closeOwnMenu);
});

onUnmounted(() => {
  window.removeEventListener('resize', closeOwnMenu);
  closeOwnMenu();
});

watch(() => props.visible, (newVal) => {
  closeOwnMenu();
  if (newVal) {
    searchQuery.value = '';
    roleFilter.value = 'all';
    isBatchKickMode.value = false;
    selectedIds.value.clear();
  }
});

watch(filteredMembers, (list) => {
  const currentId = contextMenuState.id.value;
  if (!currentId || !currentId.startsWith(menuNamespace)) return;
  const openUserId = Number(currentId.slice(menuNamespace.length));
  if (!list.some(m => m.user_id === openUserId)) {
    closeOwnMenu();
  }
});

watch(kickableMembers, (list) => {
  if (!isBatchKickMode.value) return;
  const validSet = new Set(list.map(m => m.user_id));
  for (const id of Array.from(selectedIds.value)) {
    if (!validSet.has(id)) {
      selectedIds.value.delete(id);
    }
  }
  if (list.length === 0) {
    isBatchKickMode.value = false;
  }
});
</script>

<style scoped lang="scss">
.members-modal-container {
  display: flex;
  flex-direction: column;
  height: var(--modal-members-height);
  overflow: hidden;
}

.toolbar {
  display: flex;
  align-items: stretch;
  gap: $spacing-compact;
  margin-bottom: $spacing-base;

  .search-box {
    flex: 1;
    min-width: 0;

    .search-icon {
      width: $icon-size-sm;
      height: $icon-size-sm;
      color: var(--text-placeholder);
      flex-shrink: 0;
    }

    .search-input {
      height: var(--dialog-button-height);
      box-sizing: border-box;
      background-color: var(--bg-body);

      &:focus-within {
        background-color: var(--surface-default);
      }
    }
  }

  .batch-toggle-btn {
    flex-shrink: 0;
    height: var(--dialog-button-height);
    padding: 0 $spacing-md;
    box-sizing: border-box;
    border-radius: var(--radius-md);
    border: 1px solid var(--border-color);
    background-color: var(--bg-body);
    color: var(--text-secondary);
    font-size: $font-size-compact;
    font-weight: $font-weight-medium;
    display: inline-flex;
    align-items: center;
    justify-content: center;
    cursor: pointer;
    transition: all var(--dialog-transition);

    &:hover:not(:disabled) {
      background-color: var(--bg-hover);
      color: var(--text-primary);
      border-color: var(--border-hover);
    }

    &.active {
      background-color: var(--color-primary-bg);
      color: var(--color-primary);
      border-color: var(--modal-selection-border);
    }

    &:disabled {
      opacity: 0.55;
      cursor: not-allowed;
    }
  }
}

.filter-bar {
  flex-wrap: wrap;
  display: flex;
  align-items: center;
  gap: $spacing-tight;
  margin-bottom: $spacing-compact;

  .filter-chip {
    display: inline-flex;
    align-items: center;
    gap: $spacing-xs;
    height: $modal-chip-height;
    padding: 0 $spacing-compact;
    border-radius: var(--radius-full);
    border: 1px solid transparent;
    background-color: var(--bg-body);
    color: var(--text-secondary);
    font-size: $font-size-sm;
    cursor: pointer;
    transition: all var(--dialog-transition);

    .chip-count {
      font-size: $font-size-xs;
      font-variant-numeric: tabular-nums;
      opacity: 0.78;
    }

    &:hover {
      background-color: var(--bg-hover);
      color: var(--text-primary);
    }

    &.active {
      background-color: var(--color-primary-bg);
      color: var(--color-primary);
      border-color: var(--modal-selection-border);
      font-weight: $font-weight-medium;
    }
  }
}

.member-list {
  flex: 1;
  overflow-y: auto;
  padding-right: $spacing-xs;

  .member-item {
    display: flex;
    align-items: center;
    gap: $spacing-base;
    padding: $spacing-compact $spacing-compact;
    border-radius: var(--radius-md);
    margin-bottom: $spacing-xs;
    transition: background-color var(--dialog-transition);

    &.selectable {
      cursor: pointer;
    }

    &.is-unselectable {
      opacity: 0.65;
    }

    &:hover,
    &.is-menu-open {
      background-color: var(--bg-hover);
    }

    .member-checkbox {
      flex-shrink: 0;

      :deep(.checkbox-label) {
        display: none;
      }
    }

    .member-avatar {
      flex-shrink: 0;
    }

    .member-info {
      flex: 1;
      min-width: 0;
      display: flex;
      flex-direction: column;
      gap: $spacing-xxs;

      .name-row {
        display: flex;
        align-items: center;
        gap: $spacing-tight;
        min-width: 0;

        .name {
          font-size: $font-size-base;
          font-weight: $font-weight-medium;
          color: var(--text-title);
          @include ellipsis;
        }
      }

      .user-id {
        font-size: $font-size-xs;
        color: var(--text-secondary);
      }
    }

    .role-badge {
      flex-shrink: 0;
      font-size: $font-size-xs;
      line-height: $line-height-normal;
      padding: 1px $spacing-tight;
      border-radius: var(--radius-sm);
      color: var(--button-solid-text);
      font-weight: $font-weight-medium;

      &.me {
        background-color: var(--member-self-bg);
      }

      &.owner {
        background-color: var(--member-owner-bg);
      }

      &.admin {
        background-color: var(--member-admin-bg);
      }
    }

    .member-actions {
      flex-shrink: 0;
      display: flex;
      align-items: center;

      .action-menu-trigger {
        width: $modal-icon-button-size;
        height: $modal-icon-button-size;
        padding: 0;
        border-radius: var(--radius-md);
        border: 1px solid var(--border-color);
        background-color: var(--bg-body);
        color: var(--text-secondary);
        display: inline-flex;
        align-items: center;
        justify-content: center;
        cursor: pointer;
        transition: background-color var(--dialog-transition), border-color var(--dialog-transition), color var(--dialog-transition);

        .triangle-icon {
          display: block;
          transition: transform var(--dialog-transition);

          &.is-open {
            transform: rotate(180deg);
          }
        }

        .trigger-spinner {
          width: $icon-size-xxs;
          height: $icon-size-xxs;
          border-radius: var(--radius-full);
          border: 2px solid var(--border-color);
          border-top-color: var(--color-primary);
          animation: trigger-spin $loading-cycle linear infinite;
        }

        &:hover:not(:disabled) {
          background-color: var(--surface-default);
          border-color: var(--border-hover);
          color: var(--text-primary);
        }

        &.is-open {
          background-color: var(--color-primary-bg);
          border-color: var(--modal-selection-border);
          color: var(--color-primary);
        }

        &:disabled {
          opacity: 0.6;
          cursor: not-allowed;
        }
      }
    }
  }
}

.empty-search {
  text-align: center;
  color: var(--text-placeholder);
  margin-top: $modal-empty-inset;
  font-size: $font-size-base;
}

.dialog-footer {
  display: flex;
  justify-content: center;
  width: 100%;

  .batch-remove-btn {
    width: 100%;
    height: var(--dialog-button-height);
    padding: 0 $spacing-md;
    border-radius: var(--radius-md);
    border: none;
    background-color: var(--button-danger-bg);
    color: var(--button-solid-text);
    font-size: $font-size-base;
    font-weight: $font-weight-medium;
    cursor: pointer;
    display: flex;
    align-items: center;
    justify-content: center;
    text-align: center;
    transition: filter var(--dialog-transition), opacity var(--dialog-transition);

    .btn-label {
      width: 100%;
      text-align: center;
    }

    &:hover:not(:disabled) {
      filter: var(--button-hover-filter);
    }

    &:active:not(:disabled) {
      filter: var(--button-active-filter);
    }

    &:disabled {
      opacity: 0.45;
      cursor: not-allowed;
    }

    .btn-loading-dots {
      display: inline-flex;
      align-items: center;
      justify-content: center;
      gap: $spacing-xs;

      span {
        width: $modal-spinner-dot;
        height: $modal-spinner-dot;
        border-radius: var(--radius-full);
        background-color: currentColor;
        animation: batch-pulse $pulse-cycle infinite;

        &:nth-child(2) {
          animation-delay: $pulse-delay;
        }

        &:nth-child(3) {
          animation-delay: 2 * $pulse-delay;
        }
      }
    }
  }
}

@keyframes batch-pulse {
  0%, 100% {
    opacity: 0.4;
  }
  50% {
    opacity: 1;
  }
}

@keyframes trigger-spin {
  to {
    transform: rotate(360deg);
  }
}
</style>
