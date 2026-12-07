import { computed, ref, toValue, watch, type MaybeRefOrGetter } from 'vue';
import { CacheOptionType } from '@shared/types';
import { toResourceUrl } from '@/src/utils/resourceUrl';
import defaultUserCover from '@/src/assets/background/default.jpg';

export const DEFAULT_USER_COVER = defaultUserCover;

/**
 * 统一的用户个人资料背景图展示状态与缓存 URL 转换。
 * 已配置自定义背景图时走共享本地磁盘缓存（localcache://），未配置或加载失败时回退到默认封面。
 */
export function useUserCover(backgroundUrl: MaybeRefOrGetter<string | undefined>) {
    const remoteCoverUrl = computed(() => (toValue(backgroundUrl) || '').trim());
    const coverLoadFailed = ref(false);

    watch(remoteCoverUrl, () => {
        coverLoadFailed.value = false;
    });

    const coverSrc = computed(() => {
        if (!remoteCoverUrl.value || coverLoadFailed.value) {
            return DEFAULT_USER_COVER;
        }
        return toResourceUrl(remoteCoverUrl.value, {
            cacheType: CacheOptionType.AVATAR,
        });
    });

    const hasCustomCover = computed(() => Boolean(remoteCoverUrl.value) && !coverLoadFailed.value);

    const handleCoverError = () => {
        coverLoadFailed.value = true;
    };

    return {
        coverSrc,
        remoteCoverUrl,
        hasCustomCover,
        handleCoverError,
    };
}
