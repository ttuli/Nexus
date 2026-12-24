import { watch } from 'vue';
import { useSessionStore } from '@/src/store/session';
import { useUserStore } from '@/src/store/user';

/** 在主窗口维护顺序，切换到联系人页时也能记录新消息引起的移动。 */
export function useSessionOrder() {
    const sessionStore = useSessionStore();
    const userStore = useUserStore();

    // 启动快照和普通加载都会替换列表，账号信息可能比列表更晚到达。
    // 同一个列表只绑定一次账号，切换账号时等新列表加载，避免将旧顺序写入新账号。
    let ownerId = 0;
    watch([() => sessionStore.sessionList, () => userStore.userID], ([list, userId], [oldList], onCleanup) => {
        if (list !== oldList) ownerId = 0;
        if (!userId || (ownerId && userId !== ownerId)) return;
        ownerId = userId;
        const key = `sessionOrder_${userId}`;
        try {
            const saved: unknown = JSON.parse(localStorage.getItem(key) || 'null');
            if (Array.isArray(saved) && saved.every(item => typeof item === 'string')) {
                sessionStore.restoreSessionOrder(saved);
            }
        } catch (error) {
            console.warn('[SessionOrder] 读取会话顺序失败', error);
        }

        // 只订阅会话 key 的顺序，避免未读数、摘要等更新触发写入。
        const stopSaving = watch(() => JSON.stringify(list.map(chat => chat.session_key)), (order, previous) => {
            if (!previous && !list.length) return;
            try {
                localStorage.setItem(key, order);
            } catch (error) {
                console.warn('[SessionOrder] 保存会话顺序失败', error);
            }
        }, { immediate: true });
        onCleanup(stopSaving);
    }, { immediate: true });
}
