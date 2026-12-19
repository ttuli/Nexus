<template>
  <CusModal
    :visible="visible"
    :title="modalTitle"
    :width="isManageMode ? '500px' : '460px'"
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

          <Avatar :uid="member.user_id" width="36px" height="36px" disable-click class="member-avatar" />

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
  height: 52vh;
  max-height: 520px;
  overflow: hidden;
}

.toolbar {
  display: flex;
  align-items: stretch;
  gap: 10px;
  margin-bottom: 12px;

  .search-box {
    flex: 1;
    min-width: 0;

    .search-icon {
      width: 15px;
      height: 15px;
      color: var(--text-placeholder, #86909c);
      flex-shrink: 0;
    }

    .search-input {
      height: 38px;
      box-sizing: border-box;
      background-color: var(--bg-body, #f8fafc);

      &:focus-within {
        background-color: var(--surface-default, #ffffff);
      }
    }
  }

  .batch-toggle-btn {
    flex-shrink: 0;
    height: 38px;
    padding: 0 14px;
    box-sizing: border-box;
    border-radius: var(--radius-md, 8px);
    border: 1px solid var(--border-color, #e2e8f0);
    background-color: var(--bg-body, #f8fafc);
    color: var(--text-secondary, #64748b);
    font-size: 13px;
    font-weight: 500;
    display: inline-flex;
    align-items: center;
    justify-content: center;
    cursor: pointer;
    transition: all 0.18s ease;

    &:hover:not(:disabled) {
      background-color: var(--bg-hover, #f2f3f5);
      color: var(--text-primary, #1d2129);
      border-color: var(--border-hover, #cbd5e1);
    }

    &.active {
      background-color: var(--color-primary-bg);
      color: var(--color-primary);
      border-color: rgba(var(--color-primary-rgb), 0.35);
    }

    &:disabled {
      opacity: 0.55;
      cursor: not-allowed;
    }
  }
}

.filter-bar {
  display: flex;
  align-items: center;
  gap: 6px;
  margin-bottom: 10px;

  .filter-chip {
    display: inline-flex;
    align-items: center;
    gap: 5px;
    height: 26px;
    padding: 0 10px;
    border-radius: 999px;
    border: 1px solid transparent;
    background-color: var(--bg-body, #f8fafc);
    color: var(--text-secondary, #64748b);
    font-size: 12px;
    cursor: pointer;
    transition: all 0.16s ease;

    .chip-count {
      font-size: 11px;
      font-variant-numeric: tabular-nums;
      opacity: 0.78;
    }

    &:hover {
      background-color: var(--bg-hover, #f2f3f5);
      color: var(--text-primary, #1d2129);
    }

    &.active {
      background-color: var(--color-primary-bg);
      color: var(--color-primary);
      border-color: rgba(var(--color-primary-rgb), 0.25);
      font-weight: 500;
    }
  }
}

.member-list {
  flex: 1;
  overflow-y: auto;
  padding-right: 4px;

  .member-item {
    display: flex;
    align-items: center;
    gap: 11px;
    padding: 9px 10px;
    border-radius: 9px;
    margin-bottom: 4px;
    transition: background-color 0.18s ease;

    &.selectable {
      cursor: pointer;
    }

    &.is-unselectable {
      opacity: 0.65;
    }

    &:hover,
    &.is-menu-open {
      background-color: var(--bg-hover, #f2f3f5);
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
      gap: 2px;

      .name-row {
        display: flex;
        align-items: center;
        gap: 6px;
        min-width: 0;

        .name {
          font-size: 13.5px;
          font-weight: 500;
          color: var(--text-title, #1d2129);
          @include ellipsis;
        }
      }

      .user-id {
        font-size: 11px;
        color: var(--text-secondary, #86909c);
      }
    }

    .role-badge {
      flex-shrink: 0;
      font-size: 10.5px;
      line-height: 1.4;
      padding: 1px 6px;
      border-radius: 4px;
      color: #ffffff;
      font-weight: 500;

      &.me {
        background-color: #10b981;
      }

      &.owner {
        background-color: $color-owner;
      }

      &.admin {
        background-color: $color-admin;
      }
    }

    .member-actions {
      flex-shrink: 0;
      display: flex;
      align-items: center;

      .action-menu-trigger {
        width: 28px;
        height: 28px;
        padding: 0;
        border-radius: 7px;
        border: 1px solid var(--border-color, #e2e8f0);
        background-color: var(--bg-body, #f8fafc);
        color: var(--text-secondary, #64748b);
        display: inline-flex;
        align-items: center;
        justify-content: center;
        cursor: pointer;
        transition: background-color 0.18s ease, border-color 0.18s ease, color 0.18s ease;

        .triangle-icon {
          display: block;
          transition: transform 0.22s cubic-bezier(0.4, 0, 0.2, 1);

          &.is-open {
            transform: rotate(180deg);
          }
        }

        .trigger-spinner {
          width: 12px;
          height: 12px;
          border-radius: 50%;
          border: 2px solid var(--border-color, #cbd5e1);
          border-top-color: var(--color-primary);
          animation: trigger-spin 0.7s linear infinite;
        }

        &:hover:not(:disabled) {
          background-color: var(--surface-default, #ffffff);
          border-color: var(--border-hover, #cbd5e1);
          color: var(--text-primary, #1d2129);
        }

        &.is-open {
          background-color: var(--color-primary-bg);
          border-color: rgba(var(--color-primary-rgb), 0.45);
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
  color: var(--text-placeholder, #86909c);
  margin-top: 40px;
  font-size: 13.5px;
}

.dialog-footer {
  display: flex;
  justify-content: center;
  width: 100%;

  .batch-remove-btn {
    width: 100%;
    height: 38px;
    padding: 0 16px;
    border-radius: var(--radius-md, 8px);
    border: none;
    background-color: $color-error;
    color: #ffffff;
    font-size: 14px;
    font-weight: 500;
    cursor: pointer;
    display: flex;
    align-items: center;
    justify-content: center;
    text-align: center;
    transition: filter 0.18s ease, opacity 0.18s ease, transform 0.15s ease;

    .btn-label {
      width: 100%;
      text-align: center;
    }

    &:hover:not(:disabled) {
      filter: brightness(0.92);
    }

    &:active:not(:disabled) {
      transform: scale(0.99);
    }

    &:disabled {
      opacity: 0.45;
      cursor: not-allowed;
    }

    .btn-loading-dots {
      display: inline-flex;
      align-items: center;
      justify-content: center;
      gap: 4px;

      span {
        width: 6px;
        height: 6px;
        border-radius: 50%;
        background-color: currentColor;
        animation: batch-pulse 1.4s infinite;

        &:nth-child(2) {
          animation-delay: 0.2s;
        }

        &:nth-child(3) {
          animation-delay: 0.4s;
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
