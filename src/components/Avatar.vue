<template>
    <div class="avatar" :class="{ 'disabled-click': props.disableClick }" @click="handleClick">
        <img :src="avatarSrc" alt="加载失败" class="avatar-img" decoding="async" @error="handleError">
    </div>
</template>

<script lang="ts" setup>
import defaultImg from '@/src/assets/avatar/default.png'
import defaultGroupImg from '@/src/assets/avatar/defaultg.png'

const props = withDefaults(
    defineProps<{
        type?: string
        uid: number
        radius?: string
        width?: string
        height?: string
        disableClick?: boolean
        overrideSrc?: string
    }>(),
    {
        type: 'user',
        radius: '50%',
        width: '40px',
        height: '40px',
        disableClick: false,
        overrideSrc: ''
    }
)

import { computed, onMounted } from 'vue'
import { userService, groupService } from '@/src/services'
import { openPhotoViewer } from '@/src/utils/window'
import { useUserStore } from '@/src/store/user';
import { useGroupStore } from '@/src/store/group';
import { toResourceUrl } from '@/src/utils/resourceUrl';
import { CacheOptionType } from '@shared/types';

const userStore = useUserStore();
const groupStore = useGroupStore();

const fallbackUrl = computed(() => (props.type === 'user' ? defaultImg : defaultGroupImg));

const remoteAvatarUrl = computed(() => {
    return props.type === 'user'
        ? (userStore.getUser(props.uid)?.avatar || '')
        : (groupStore.getGroup(props.uid)?.avatar || '');
});

const rawAvatarUrl = computed(() => props.overrideSrc || remoteAvatarUrl.value || fallbackUrl.value);

// 通过 imcache:// 协议渲染：命中本地缓存时秒出，否则由主进程 fallback 到网络图
// 传入 overrideSrc（如本地裁剪待提交预览的 blob: URL）时直接展示
const avatarSrc = computed(() => {
    if (props.overrideSrc) return props.overrideSrc;
    if (!remoteAvatarUrl.value) return fallbackUrl.value;
    return toResourceUrl(remoteAvatarUrl.value, {
        cacheType: CacheOptionType.AVATAR
    });
});

const handleError = (e: Event) => {
    const target = e.target as HTMLImageElement;
    target.src = fallbackUrl.value;
}

const handleClick = () => {
    if (props.disableClick) return;
    if (!rawAvatarUrl.value) return;
    openPhotoViewer([rawAvatarUrl.value], 0);
}

onMounted(async () => {
    if (props.type === 'user') {
        if (!userStore.getUser(props.uid)) {
            const users = await userService.fetchByIds([props.uid])
            if (users.length > 0) {
                userStore.setUser(users[0])
            }
        }
    } else {
        if (!groupStore.getGroup(props.uid)) {
            const groups = await groupService.fetchByIds([props.uid])
            if (groups.length > 0) {
                groupStore.setGroup(groups[0])
            }
        }
    }
})
</script>

<style lang="scss" scoped>
.avatar {
    display: flex;
    justify-content: center;
    align-items: center;
    width: v-bind(width);
    height: v-bind(height);
    cursor: pointer;

    &.disabled-click {
        cursor: default;
    }

    .avatar-img {
        width: 100%;
        height: 100%;
        border-radius: v-bind(radius);
        object-fit: cover;
        -webkit-app-region: no-drag;
        box-shadow: 0 2px 6px rgba(0, 0, 0, 0.25);
        transition: transform 0.1s;
    }

    &:not(.disabled-click) .avatar-img:hover {
        transform: scale(1.05);
    }
}
</style>