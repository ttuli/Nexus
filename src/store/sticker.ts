import { shallowRef, watch } from 'vue';
import { defineStore } from 'pinia';
import { STICKER_CONFIG } from '@shared/config/sticker';
import type { StickerItem } from '@shared/types/sticker';
import { useUserStore } from './user';
import { stickerPacks } from '@/src/services/stickerService';

const keyOf = (item: StickerItem) => `${item.packId}/${item.id}`;
const available = new Map(stickerPacks.flatMap(pack => pack.stickers.map(item => [keyOf(item), item] as const)));

export const useStickerStore = defineStore('sticker', () => {
    const user = useUserStore();
    const recent = shallowRef<StickerItem[]>([]);
    const storageKey = () => STICKER_CONFIG.recentKeyPrefix + user.userID;

    watch(() => user.userID, uid => {
        recent.value = [];
        if (!uid) return;
        try {
            const keys: unknown = JSON.parse(localStorage.getItem(storageKey()) || '[]');
            if (!Array.isArray(keys)) return;
            recent.value = [...new Set(keys)]
                .map(key => available.get(key))
                .filter((item): item is StickerItem => !!item)
                .slice(0, STICKER_CONFIG.recentLimit);
        } catch {
            // 本地记录损坏时仍能使用所有内置贴纸。
        }
    }, { immediate: true, flush: 'sync' });

    function remember(item: StickerItem) {
        if (!user.userID) return;
        recent.value = [item, ...recent.value.filter(entry => keyOf(entry) !== keyOf(item))]
            .slice(0, STICKER_CONFIG.recentLimit);
        try {
            localStorage.setItem(storageKey(), JSON.stringify(recent.value.map(keyOf)));
        } catch {
            // 存储空间不足时保留本次会话的记录。
        }
    }
    return { recent, remember };
});
