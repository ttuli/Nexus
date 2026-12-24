import { createPinia, setActivePinia } from 'pinia';
import { effectScope, nextTick } from 'vue';
import { useSessionStore, type LocalSession } from '@/src/store/session';
import { useUserStore } from '@/src/store/user';
import { useSessionOrder } from '@/src/composables/useSessionOrder';

function sessions(): LocalSession[] {
    return ['5', '4', '3', '2', '1'].map(key => ({
        session_key: key, session_id: 'id' + key, type: 1, is_in_list: 1,
        is_top: Number(key) <= 2 ? 2 : 1, is_disturb: 1, unread_count: 0,
        max_seq: '10', last_content: '', last_sender: 0, last_message_time: 10 - Number(key),
        create_time: 1, update_time: 1,
    }));
}

const order = () => useSessionStore().sessionList.map(chat => chat.session_key).join('');

beforeEach(() => {
    setActivePinia(createPinia());
    useSessionStore().hydrateFromStorage(sessions());
});

test('两个分区都可前后移动，拒绝跨区、重复和失效的目标', () => {
    const store = useSessionStore();
    expect(order()).toBe('12345');
    store.moveSession('1', '2', true);
    store.moveSession('5', '3', false);
    expect(order()).toBe('21534');
    store.moveSession('2', '3', false);
    store.moveSession('4', '1', true);
    store.moveSession('5', '5', true);
    store.moveSession('5', '6', false);
    expect(order()).toBe('21534');
    store.moveSession('5', '4', false);
    expect(order()).toBe('21354');
});

test('置顶会话不随消息移动，普通会话只前移收到或发出新消息的那一条', () => {
    const store = useSessionStore();
    store.moveSession('2', '1', false);
    store.moveSession('5', '3', false);
    store.upsertSession({ session_key: '1', update_time: 12, max_seq: '11' });
    store.updateSessionSummary('1', { last_message_time: 13, isNewMessage: true });
    store.upsertSession({ session_key: '4', update_time: 12, max_seq: '11' });
    expect(order()).toBe('21453');
    store.updateSessionSummary('3', { last_message_time: 13, isNewMessage: true });
    expect(order()).toBe('21345');
    store.upsertSession({ session_key: '5', update_time: 5, max_seq: '12' });
    expect(order()).toBe('21534');
});

test('重复同步、发送回执、点击、摘要补全和免打扰都保留排序', () => {
    const store = useSessionStore();
    store.moveSession('5', '3', false);
    store.upsertSession({ session_key: '3', update_time: 20, max_seq: '10' });
    store.upsertSession({ session_key: '4', max_seq: '11' });
    store.setCurrentSession('4');
    store.updateSessionSummary('4', { last_message_time: 22, last_content: '历史消息' });
    store.setSessionOptions('4', undefined, 2);
    store.syncServerSessionMeta('id3', { is_top: 1, unread_count: 2 });
    expect(order()).toBe('12534');
});

test('切换置顶、新建和删除只影响对应会话', () => {
    const store = useSessionStore();
    store.setSessionOptions('4', 2);
    expect(order()).toBe('41235');
    store.syncServerSessionMeta('id1', { is_top: 1 });
    expect(order()).toBe('42135');
    store.addOrPinToTop('2');
    store.addOrPinToTop('5');
    store.addOrPinToTop('6');
    store.removeSession('3');
    expect(order()).toBe('42651');
});

test('账号较晚就绪时仍能恢复顺序，切换账号和重新加载时相互隔离', async () => {
    const storage = new Map<string, string>();
    const original = Object.getOwnPropertyDescriptor(globalThis, 'localStorage');
    Object.defineProperty(globalThis, 'localStorage', {
        configurable: true,
        value: { getItem: (key: string) => storage.get(key), setItem: (key: string, val: string) => storage.set(key, val) },
    });
    const scope = effectScope();
    try {
        const store = useSessionStore();
        const user = useUserStore();
        scope.run(useSessionOrder);
        user.userID = 11;
        await nextTick();
        store.moveSession('2', '1', false);
        store.moveSession('5', '3', false);
        await nextTick();
        user.userID = 0;
        await nextTick();
        user.userID = 22;
        await nextTick();
        expect(storage.size).toBe(1);
        store.hydrateFromStorage(sessions());
        await nextTick();
        expect(order()).toBe('12345');
        store.moveSession('4', '3', false);
        await nextTick();
        user.userID = 0;
        store.hydrateFromStorage(sessions());
        await nextTick();
        user.userID = 11;
        await nextTick();
        expect(order()).toBe('21534');
        user.userID = 22;
        store.hydrateFromStorage(sessions());
        await nextTick();
        expect(order()).toBe('12435');
    } finally {
        scope.stop();
        if (original) Object.defineProperty(globalThis, 'localStorage', original);
        else Reflect.deleteProperty(globalThis, 'localStorage');
    }
});
