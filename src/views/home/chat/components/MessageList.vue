<template>
    <div class="message-list-wrapper">
        <!-- Message List -->
        <div class="message-area scroll-bar-thin" ref="messageListRef" @scroll.passive="handleScroll">
            <!-- 行不能和容器在同一次更新里新建：行的 ref 回调触发那一刻它还没插进文档，量出的高度是 0，
                 首屏「滚到底」会先停在离顶部很近的地方，顺带误触发一次往更早翻页。所以容器常驻、不随有无消息 v-if
                 （没有消息时高度为 0，不挤占空状态）；从空白页切到有缓存的会话时，消息区和消息同时出现，
                 等消息区挂载好（messageListRef 有值）再渲染行 -->
            <div :style="{ height: `${messages.length > 0 ? virtualizer.getTotalSize() : 0}px`, width: '100%', position: 'relative' }">
                <div
                    v-for="virtualRow in (messageListRef ? virtualizer.getVirtualItems() : [])"
                    :key="String(virtualRow.key)"
                    :ref="el => { if (el) virtualizer.measureElement(el as Element) }"
                    :data-index="virtualRow.index"
                    class="virtual-item"
                    :class="getMessageClass(messages[virtualRow.index])"
                    :style="{
                        position: 'absolute',
                        top: 0,
                        left: 0,
                        width: '100%',
                        transform: `translateY(${virtualRow.start}px)`
                    }"
                >
                    <!-- 时间分组的第一条：上方显示这一组的时间戳。放在动画包裹层外面，进场动画的位移和定位闪烁的底色都不带上它 -->
                    <div v-if="timeGroupStarts[virtualRow.index]" class="time-divider"
                        :class="{ 'before-system': isSystemOrRecalled(messages[virtualRow.index]) }">
                        <span class="time-divider-pill">{{ formatMessageTime(messages[virtualRow.index].sendTime, today) }}</span>
                    </div>
                    <!-- 动画包裹层：进场动画的 transform 必须与外层虚拟定位的 translateY 隔离 -->
                    <div class="bubble-anim">
                        <!-- 系统 / 群通知 / 已撤回消息气泡 -->
                        <SystemMessageBubble v-if="isSystemOrRecalled(messages[virtualRow.index])" :message="(messages[virtualRow.index] as any)" />
                        <!-- 普通用户聊天气泡 -->
                        <div
                            v-else
                            class="message-select-row"
                            :class="{
                                'is-selecting': selecting,
                                'is-selected': selecting && isMessageSelected(messages[virtualRow.index]),
                                'is-selectable': selecting && canSelectMessage(messages[virtualRow.index]),
                            }"
                            @click="handleRowClick($event, messages[virtualRow.index])"
                        >
                            <div v-if="selecting" class="select-checkbox-col">
                                <div
                                    class="select-checkbox"
                                    :class="{ checked: isMessageSelected(messages[virtualRow.index]) }"
                                >
                                    <Check v-if="isMessageSelected(messages[virtualRow.index])" class="check-icon" />
                                </div>
                            </div>
                            <div class="bubble-slot" :class="{ 'is-selecting': selecting }">
                                <MessageBubble
                                    :message="messages[virtualRow.index]"
                                    :is-self="isSelf(messages[virtualRow.index].fromUserId)"
                                    :group-id="currentGroupId"
                                    :selecting="selecting"
                                    @contextmenu="(e, msg) => emit('message-contextmenu', e, msg)"
                                    @resend="(msg) => emit('resend', msg)"
                                    @jump-quote="(quote) => emit('jump-quote', quote)"
                                    @open-forward="(msg) => emit('open-forward', msg)"
                                    @avatar-click="(payload) => emit('avatar-click', payload)"
                                    @avatar-contextmenu="(e, uid) => emit('avatar-contextmenu', e, uid)"
                                />
                            </div>
                        </div>
                    </div>
                </div>
            </div>
            <div v-if="messages.length === 0" class="empty-messages">
                开始聊天吧~
            </div>
        </div>

        <!-- 跳转定位 / 离开底部 / 底部有新消息时的快捷返回胶囊 -->
        <div v-if="hasNewer || (holdPosition && !isAtBottom) || unreadBelowCount > 0 || showBackToBottom"
            class="back-to-latest" :class="{ 'has-unread': unreadBelowCount > 0 }" @click="goLatest">
            <ArrowDown class="app-icon app-icon--xs back-icon" />
            <span>{{ backToLatestLabel }}</span>
        </div>
    </div>
</template>

<script setup lang="ts">
import { ref, computed, watch, nextTick, onBeforeUnmount } from 'vue';
import {
    observeElementRect as defaultObserveElementRect,
    useVirtualizer,
    type Rect,
    type Virtualizer,
} from '@tanstack/vue-virtual';
import { storeToRefs } from 'pinia';
import { ArrowDown, Check } from 'reicon-vue';
import type { IChatMessage, ILocalForwardMessage, QuotePayload } from '@shared/types/chatMessage';
import { seqPositive } from '@shared/utils/seq';
import { useSessionStore } from '@/src/store/session';
import { useMessageStore } from '@/src/store/message';
import { useUserStore } from '@/src/store/user';
import { useChatPage } from '@/src/composables/useChatPage';
import { isSystemOrRecalled } from '@/src/composables/useMessageContextMenu';
import { loadNewerMessages, returnToLatest } from '@/src/composables/messageJump';
import { useToday } from '@/src/composables/useToday';
import { formatMessageTime, startsTimeGroup } from '@/src/utils/messageTime';
import { canSelectMessage, getMessageSelectionKey } from '@/src/utils/messageForward';
import { isGroupSession } from '@/src/utils/sessionUtils';
import MessageBubble from '@/src/views/home/chat/components/Bubble/MessageBubble.vue';
import SystemMessageBubble from '@/src/views/home/chat/components/Bubble/SystemMessageBubble.vue';

const props = withDefaults(defineProps<{
    /** 所属页面当前在 keep-alive 中是否处于激活态；隐藏时延迟执行跳转定位 */
    active?: boolean;
    /** 是否处于多选模式 */
    selecting?: boolean;
    /** 多选模式下当前已选中的消息 key 集合 */
    selectedKeys?: Set<string>;
}>(), {
    active: true,
    selecting: false,
    selectedKeys: undefined,
});

const emit = defineEmits<{
    (e: 'message-contextmenu', event: MouseEvent, message: IChatMessage): void;
    (e: 'resend', message: IChatMessage): void;
    (e: 'jump-quote', quote: QuotePayload): void;
    (e: 'open-forward', message: ILocalForwardMessage): void;
    (e: 'toggle-select', message: IChatMessage, shiftKey: boolean): void;
    (e: 'avatar-click', payload: { uid: number; rect: DOMRect }): void;
    (e: 'avatar-contextmenu', event: MouseEvent, uid: number): void;
}>();

const isMessageSelected = (msg: IChatMessage): boolean => {
    const key = getMessageSelectionKey(msg);
    return Boolean(key && props.selectedKeys?.has(key));
};

const handleRowClick = (event: MouseEvent, msg: IChatMessage) => {
    if (!props.selecting || !canSelectMessage(msg)) return;
    event.stopPropagation();
    emit('toggle-select', msg, event.shiftKey);
};

const sessionStore = useSessionStore();
const messageStore = useMessageStore();
const userStore = useUserStore();

const { currentSessionKey } = storeToRefs(sessionStore);
const { messages, isLoading, hasMore, hasNewer, jumpRequest } = storeToRefs(messageStore);
const { loadMore } = useChatPage();

const isSelf = (uid: number) => uid === userStore.userID;
const currentGroupId = computed(() =>
    currentSessionKey.value && isGroupSession(currentSessionKey.value)
        ? Number(currentSessionKey.value)
        : undefined,
);

// ─── 时间分组 ───────────────────────────────────────────────────────────────

/** 今天零点：时间戳的写法（今天 / 昨天 / 星期几）靠它来算，跨天后它变一次，屏幕上的时间戳随之重算 */
const today = useToday();

/**
 * 每条消息是否是所在时间分组的第一条（上方显示时间戳）。只看相邻两条的发送时间，与当前时间无关：
 * 新消息到了跟上一条比一次就定下来，跨天时分组不用重算
 */
const timeGroupStarts = computed(() => {
    const list = messages.value;
    return list.map((msg, index) => startsTimeGroup(msg.sendTime, list[index - 1]?.sendTime));
});

// Messages Layout and Virtualizer
const messageListRef = ref<HTMLElement | null>(null);
const messageKey = (msg: IChatMessage) => msg.clientId || msg.msgId;
let syncVirtualizerRect: (() => void) | null = null;

// Virtualizer setup for dynamic height chat bubbles
const virtualizer = useVirtualizer(computed(() => ({
    count: messages.value.length,
    getScrollElement: () => messageListRef.value,
    estimateSize: () => 80,
    overscan: 6,
    paddingStart: 20,
    paddingEnd: 20,
    getItemKey: (index: number) => {
        const msg = messages.value[index];
        return msg ? messageKey(msg) : index;
    },
    observeElementRect: (instance: Virtualizer<HTMLElement, Element>, cb: (rect: Rect) => void) => {
        const element = instance.scrollElement;
        if (!element) {
            syncVirtualizerRect = null;
            return;
        }
        syncVirtualizerRect = () => {
            if (element.isConnected && element.offsetHeight > 0) {
                cb({
                    width: Math.round(element.offsetWidth),
                    height: Math.round(element.offsetHeight),
                });
            }
        };
        const unsub = defaultObserveElementRect(instance, (rect) => {
            // keep-alive 离屏时 ResizeObserver 会回报 {0, 0}，屏蔽之避免清空 virtualizer.scrollRect
            if (!element.isConnected || (rect.width === 0 && rect.height === 0)) {
                return;
            }
            cb(rect);
        });
        return () => {
            syncVirtualizerRect = null;
            unsub?.();
        };
    },
})));

// ─── 列表前面插入消息时保持视口不动（往更早翻页、后台补齐） ────────────────────

/** 主动滚动（滚到底、定位）或换会话时自增，让还没做完的位置补偿作废，免得把滚好的位置又拉回去 */
let anchorGeneration = 0;
/** 正在替浏览器提前补发一次 scroll 事件给虚拟列表（见 restoreAfterPrepend）：这一次不是用户在滚，不走翻页等逻辑 */
let syncingVirtualizer = false;
/** keep-alive 切走前保存的滚动位置快照，用于切回后恢复 */
let savedScrollTop = 0;
let savedAtBottom = true;

const syncVirtualizerOffset = (el: HTMLElement) => {
    syncingVirtualizer = true;
    lastScrollTop = el.scrollTop;
    savedScrollTop = el.scrollTop;
    el.dispatchEvent(new Event('scroll'));
    syncingVirtualizer = false;
};

/**
 * 列表变长时，在 DOM 更新前（读到的还是旧的行）记下锚点：视口里第一条仍在新列表里的消息，以及它那一行的底边离视口顶部的距离。
 * 它前面没有插入消息时返回 null，不用补偿。
 * 记底边而不是顶边：行高的变化（时间戳出现 / 消失）都发生在行的顶部，气泡相对底边的位置不变
 */
const findPrependAnchor = (el: HTMLElement, prev: IChatMessage[], next: IChatMessage[]) => {
    if (next.length <= prev.length) return null;
    // 纯尾部追加（收到/发出新消息、往下翻页）：列表头部与原末条均未偏移，无需读取 DOM 也不用建 Map
    if (prev.length > 0) {
        const sameHead = messageKey(next[0]) === messageKey(prev[0]);
        const samePrevTail = messageKey(next[prev.length - 1]) === messageKey(prev[prev.length - 1]);
        if (sameHead && samePrevTail) return null;
    }

    const viewTop = el.getBoundingClientRect().top;
    const delta = next.length - prev.length;
    let nextIndexes: Map<string, number> | null = null;
    const rows = [...el.querySelectorAll<HTMLElement>('.virtual-item')]
        .map(row => ({ row, index: Number(row.dataset.index) }))
        .sort((a, b) => a.index - b.index);
    for (const { row, index } of rows) {
        const key = prev[index] && messageKey(prev[index]);
        if (!key) continue;
        // 正常头部前插时旧条目的新索引就是 index + delta，优先 O(1) 命中，仅非纯前插才按需建 Map
        let nextIndex: number | undefined;
        const shifted = next[index + delta];
        if (shifted && messageKey(shifted) === key) {
            nextIndex = index + delta;
        } else {
            nextIndexes ??= new Map(next.map((msg, i) => [messageKey(msg), i]));
            nextIndex = nextIndexes.get(key);
        }
        const bottom = row.getBoundingClientRect().bottom - viewTop;
        if (bottom <= 0 || nextIndex === undefined) continue;
        return nextIndex > index ? { key, bottom } : null;
    }
    return null;
};

/**
 * DOM 更新后把锚点放回原来的位置。分两步，都在这一帧绘制之前完成：
 * 1. 按虚拟列表当前认为的行高（刚插入的行大多还是估算值）先定位一次；
 * 2. 让虚拟列表立刻按新位置渲染出锚点附近的行，仅把实测高度有变化的行批量写回，再定位一次。
 *
 * 批量写回高度期间临时屏蔽虚拟列表自身的逐项 scrollTop 调整，避免每调一次 resizeItem 就写一次 scrollTop。
 */
const restoreAfterPrepend = (anchor: { key: string; bottom: number }) => {
    const gen = ++anchorGeneration;
    nextTick(async () => {
        const el = messageListRef.value;
        const index = messages.value.findIndex(msg => messageKey(msg) === anchor.key);
        if (!el || index < 0 || gen !== anchorGeneration) return;
        const list = virtualizer.value;
        const placeAnchor = () => {
            // measurementsCache 要等下次重算才带上刚登记的高度：先调 getVirtualItems() 让它重算，再取锚点的位置
            list.getVirtualItems();
            const item = list.measurementsCache[index];
            if (item) {
                el.scrollTop = item.end - anchor.bottom;
                lastScrollTop = el.scrollTop;
                savedScrollTop = el.scrollTop;
            }
        };

        placeAnchor();
        // 浏览器要到下一帧才派发 scroll 事件，在那之前虚拟列表不知道位置变了：替它补发一次
        syncVirtualizerOffset(el);
        await nextTick();
        if (gen !== anchorGeneration || messageListRef.value !== el) return;

        // 单次遍历集中读完 offsetHeight，且只登记高度确实发生变化的条目，避免逐项回流与无效重算
        const changedRows: Array<{ index: number; height: number }> = [];
        for (const row of el.querySelectorAll<HTMLElement>('.virtual-item')) {
            const idx = Number(row.dataset.index);
            const height = row.offsetHeight;
            if (list.measurementsCache[idx]?.size !== height) {
                changedRows.push({ index: idx, height });
            }
        }
        if (changedRows.length === 0) return;

        const prevAdjust = list.shouldAdjustScrollPositionOnItemSizeChange;
        list.shouldAdjustScrollPositionOnItemSizeChange = () => false;
        try {
            changedRows.forEach(row => list.resizeItem(row.index, row.height));
        } finally {
            list.shouldAdjustScrollPositionOnItemSizeChange = prevAdjust;
        }
        placeAnchor();
    });
};

// ─── 跳转定位（历史消息窗口双击某条消息）的视图状态 ─────────────────────────

/** 离底部超过该距离时显示「回到底部」悬浮按钮 */
const SHOW_BACK_TO_BOTTOM_PX = 180;
/** 离顶部小于这个距离就开始向上预加载更早的历史消息（提前于撞顶触发，减少停顿感） */
const LOAD_OLDER_PX = 480;
/** 离底部小于这个距离算「在底部」 */
const AT_BOTTOM_PX = 24;
/** 跳转窗口里离底部小于这个距离时，往更新的方向翻一页 */
const LOAD_NEWER_PX = 100;
/** 定位到的消息闪烁的时长，与 msg-flash 动画一致 */
const FLASH_MS = 1600;
/** 滚动状态合帧处理句柄与上次 scrollTop（用于判定是否向上滚动） */
let scrollRafId: number | null = null;
let lastScrollTop = 0;

const cancelPendingScrollCheck = () => {
    if (scrollRafId !== null) {
        cancelAnimationFrame(scrollRafId);
        scrollRafId = null;
    }
};

/**
 * 正在看定位到的消息：别人的新消息不把视图拉到底部。
 * 自己滚回底部、点「回到最新」、自己发消息、切换会话时解除
 */
const holdPosition = ref(false);
/** 当前是否停在列表底部（「回到最新」按钮显隐用） */
const isAtBottom = ref(true);
/** 向上翻看旧消息期间收到的未读新消息条数 */
const unreadBelowCount = ref(0);
/** 离底部较远时显示「回到底部」 */
const showBackToBottom = ref(false);

const backToLatestLabel = computed(() => {
    if (unreadBelowCount.value > 0) {
        const count = unreadBelowCount.value > 99 ? '99+' : unreadBelowCount.value;
        return `${count} 条新消息`;
    }
    return hasNewer.value || holdPosition.value ? '回到最新' : '回到底部';
});
/** 正在闪烁的消息 */
const flashMsgId = ref('');
let flashTimer: ReturnType<typeof setTimeout> | undefined;
/** 每次定位自增：让还在进行的「滚到底部」逐帧重试作废，免得把定位好的位置又拉到底 */
let scrollGeneration = 0;

// Animations for newly added messages
const newAnimMessageIds = ref(new Set<string>());
const seenMessageIds = new Set<string>();
const animTimers = new Map<string, ReturnType<typeof setTimeout>>();
let lastMessageId = '';
// 会话切换标记：缓存恢复时 messages 从旧会话数组直接替换为新会话数组（不经过空态），
// 消息 watcher 无法仅凭新旧数组区分"切换会话"与"追加新消息"，靠该标记识别
let sessionJustSwitched = false;

const clearAnimTimers = () => {
    animTimers.forEach(timer => clearTimeout(timer));
    animTimers.clear();
};

const scrollToBottom = () => {
    // 要滚到底了：还没做完的位置补偿作废
    anchorGeneration++;
    unreadBelowCount.value = 0;
    showBackToBottom.value = false;
    savedAtBottom = true;
    if (!props.active) return;
    const gen = scrollGeneration;
    nextTick(() => {
        if (!props.active || !virtualizer.value || messages.value.length === 0 || gen !== scrollGeneration) return;
        const scrollOnce = () => {
            if (!props.active || !virtualizer.value || messages.value.length === 0) return;
            virtualizer.value.scrollToIndex(messages.value.length - 1, { align: 'end' });
            const el = messageListRef.value;
            if (el?.isConnected) {
                syncVirtualizerOffset(el);
            }
        };
        scrollOnce();
        // 首次加载时条目高度只有 estimateSize 估算值，scrollToIndex 按估算偏移
        // 定位会落在偏上的位置；渲染后 measureElement 回填实测高度，这里连续
        // 几帧重试直到收敛到真正的底部（已测量过的会话第一帧即命中，重试无感）
        let attempts = 0;
        const settle = () => {
            // 期间发生了跳转定位或页面失活：不再往底部拉
            if (!props.active || attempts++ >= 3 || gen !== scrollGeneration) return;
            scrollOnce();
            requestAnimationFrame(settle);
        };
        requestAnimationFrame(settle);
    });
};

// Watch chat change to reset seen messages, animation set, and scroll state
// 注意：本 watcher 必须先于下方 messages watcher 注册（同一 flush 内按注册序执行），
// sessionJustSwitched 才能在 messages watcher 读取前置位
watch(currentSessionKey, () => {
    clearAnimTimers();
    clearTimeout(flashTimer);
    seenMessageIds.clear();
    newAnimMessageIds.value.clear();
    lastMessageId = '';
    sessionJustSwitched = true;
    holdPosition.value = false;
    isAtBottom.value = true;
    unreadBelowCount.value = 0;
    showBackToBottom.value = false;
    flashMsgId.value = '';
    anchorGeneration++;
    lastScrollTop = 0;
    savedScrollTop = 0;
    savedAtBottom = true;
    cancelPendingScrollCheck();
});

watch(() => [...messages.value], (newMsgs, oldMsgs) => {
    const isSessionSwitch = sessionJustSwitched;
    sessionJustSwitched = false;

    if (!newMsgs || newMsgs.length === 0) {
        clearAnimTimers();
        seenMessageIds.clear();
        newAnimMessageIds.value.clear();
        lastMessageId = '';
        return;
    }

    // 列表前面插入了消息（往更早翻页、后台补齐）：视口里正在看的内容保持不动。本 watcher 在组件更新前执行，DOM 还是旧的。
    // 要先于下面可能的「滚到底」登记，滚到底会让这次补偿作废；切换会话、有待执行的定位时，滚到哪由它们各自决定
    const listEl = messageListRef.value;
    if (listEl && !isSessionSwitch && oldMsgs?.length && !jumpRequest.value) {
        const anchor = findPrependAnchor(listEl, oldMsgs, newMsgs);
        if (anchor) restoreAfterPrepend(anchor);
    }

    const isInitialOrSwitch = isSessionSwitch || !oldMsgs || oldMsgs.length === 0;

    // Check if we should scroll to bottom (last message changed)
    const newLastMsg = newMsgs[newMsgs.length - 1];
    const newLastMsgId = messageKey(newLastMsg);
    if (newLastMsgId !== lastMessageId) {
        lastMessageId = newLastMsgId;
        // 自己刚发出的消息（还没拿到 seq）一律回到底部；否则：
        // - 有待执行的定位 / 跳转窗口 / 正在看定位到的消息 不滚；
        // - 首次进入或切换会话时滚到底部；
        // - 用户已在历史消息处上翻浏览（!isAtBottom）时不强拉到底，累计下方新消息计数提示用户。
        const freshSelfSend = isSelf(newLastMsg.fromUserId) && !seqPositive(newLastMsg.seq);
        if (freshSelfSend) {
            holdPosition.value = false;
            scrollToBottom();
        } else if (!jumpRequest.value && !hasNewer.value && !holdPosition.value) {
            if (isInitialOrSwitch || isAtBottom.value) {
                scrollToBottom();
            } else {
                const appendedCount = Math.max(1, newMsgs.length - (oldMsgs?.length || 0));
                unreadBelowCount.value += appendedCount;
            }
        }
    }

    // 首次加载或会话切换（含缓存恢复）：全部标记已读，不播放进场动画。
    // 否则恢复的列表比旧会话长时，尾部差量会被误判为"新消息"而重播动画
    if (isSessionSwitch || !oldMsgs || oldMsgs.length === 0) {
        newMsgs.forEach(m => {
            const id = messageKey(m);
            if (id) seenMessageIds.add(id);
        });
        return;
    }

    const oldLength = oldMsgs.length;
    const newLength = newMsgs.length;

    if (newLength > oldLength) {
        const isPrepend = messageKey(newMsgs[newMsgs.length - 1]) === messageKey(oldMsgs[oldMsgs.length - 1]);

        if (isPrepend) {
            // Prepended (historical messages): add them to seen so they don't animate
            for (let i = 0; i < newLength - oldLength; i++) {
                const id = messageKey(newMsgs[i]);
                if (id) seenMessageIds.add(id);
            }
        } else {
            // Appended (new sent/received messages): animate them
            for (let i = oldLength; i < newLength; i++) {
                const id = messageKey(newMsgs[i]);
                if (id && !seenMessageIds.has(id)) {
                    newAnimMessageIds.value.add(id);
                    seenMessageIds.add(id);
                    clearTimeout(animTimers.get(id));
                    animTimers.set(id, setTimeout(() => {
                        animTimers.delete(id);
                        newAnimMessageIds.value.delete(id);
                    }, 1000));
                }
            }
        }
    }
}, { immediate: true });

const getMessageClass = (msg: IChatMessage) => {
    if (!msg) return {};
    const isSelfMsg = isSelf(msg.fromUserId);
    const id = messageKey(msg);
    return {
        'is-self': isSelfMsg,
        'is-new': id ? newAnimMessageIds.value.has(id) : false,
        'is-flash': !!msg.msgId && msg.msgId === flashMsgId.value,
    };
};

/** 定位到的消息闪两下；同一条消息连续定位时先摘掉 class，下一帧再加上，动画才会重播 */
const flashMessage = (msgId: string) => {
    clearTimeout(flashTimer);
    flashMsgId.value = '';
    requestAnimationFrame(() => {
        flashMsgId.value = msgId;
        flashTimer = setTimeout(() => { flashMsgId.value = ''; }, FLASH_MS);
    });
};

// 定位请求（messageJump 在目标已在列表里、或跳转窗口加载好后发出）：滚到目标居中并闪烁。
// immediate：本组件可能在请求发出之后才挂载
watch(jumpRequest, (request) => {
    if (request) handleJumpRequest(request);
}, { immediate: true });

function restoreScrollOnActivate() {
    const gen = ++scrollGeneration;
    nextTick(() => {
        if (!props.active || gen !== scrollGeneration) return;
        const el = messageListRef.value;
        if (!el || !el.isConnected) return;

        syncVirtualizerRect?.();

        if (messages.value.length === 0) return;

        if (savedAtBottom && !holdPosition.value && !hasNewer.value) {
            scrollToBottom();
            syncVirtualizerOffset(el);
            return;
        }

        const restorePosition = () => {
            if (!props.active || gen !== scrollGeneration || !el.isConnected) return;
            syncVirtualizerRect?.();
            const maxScrollTop = Math.max(0, el.scrollHeight - el.clientHeight);
            el.scrollTop = Math.min(Math.max(0, savedScrollTop), maxScrollTop);
            syncVirtualizerOffset(el);
            for (const row of el.querySelectorAll<HTMLElement>('.virtual-item')) {
                virtualizer.value.measureElement(row);
            }
            const distanceToBottom = el.scrollHeight - el.scrollTop - el.clientHeight;
            const atBottom = distanceToBottom < AT_BOTTOM_PX;
            isAtBottom.value = atBottom;
            savedAtBottom = atBottom;
            showBackToBottom.value = distanceToBottom > SHOW_BACK_TO_BOTTOM_PX;
            if (atBottom) {
                unreadBelowCount.value = 0;
            }
        };

        restorePosition();
        requestAnimationFrame(restorePosition);
    });
}

watch(() => props.active, (active) => {
    if (active) {
        if (jumpRequest.value) {
            nextTick(() => {
                syncVirtualizerRect?.();
                if (jumpRequest.value) {
                    handleJumpRequest(jumpRequest.value);
                }
            });
            return;
        }
        restoreScrollOnActivate();
    } else {
        cancelPendingScrollCheck();
        scrollGeneration++;
        anchorGeneration++;
        const fallbackOffset = virtualizer.value.scrollOffset ?? 0;
        if (!savedAtBottom && savedScrollTop === 0 && fallbackOffset > 0) {
            savedScrollTop = fallbackOffset;
        }
    }
});

onBeforeUnmount(() => {
    scrollGeneration++;
    anchorGeneration++;
    syncVirtualizerRect = null;
    clearAnimTimers();
    clearTimeout(flashTimer);
    cancelPendingScrollCheck();
});

function handleJumpRequest(request: { msgId: string }) {
    if (!props.active) return;
    messageStore.clearJumpRequest();
    scrollGeneration++;
    anchorGeneration++;
    holdPosition.value = true;
    nextTick(() => {
        const index = messages.value.findIndex(m => m.msgId === request.msgId);
        if (index < 0) return;
        // 动态高度下 scrollToIndex 会随实测高度逐帧校正，直到稳定
        virtualizer.value.scrollToIndex(index, { align: 'center' });
        flashMessage(request.msgId);
    });
}

/** 「回到最新 / 回到底部」：跳转窗口要重新加载最新一页（加载完由 messages watcher 滚到底），否则直接滚到底 */
const goLatest = async () => {
    holdPosition.value = false;
    unreadBelowCount.value = 0;
    showBackToBottom.value = false;
    if (hasNewer.value) {
        await returnToLatest();
    } else {
        scrollToBottom();
    }
};

const evaluateScroll = () => {
    scrollRafId = null;
    const el = messageListRef.value;
    if (!el || !el.isConnected || !props.active || syncingVirtualizer) return;

    const scrollTop = el.scrollTop;
    const scrollingUp = scrollTop <= lastScrollTop;
    lastScrollTop = scrollTop;

    const distanceToBottom = el.scrollHeight - scrollTop - el.clientHeight;
    isAtBottom.value = distanceToBottom < AT_BOTTOM_PX;
    savedScrollTop = scrollTop;
    savedAtBottom = isAtBottom.value;
    showBackToBottom.value = distanceToBottom > SHOW_BACK_TO_BOTTOM_PX;
    if (isAtBottom.value) {
        unreadBelowCount.value = 0;
    }
    // 跳转窗口：接近底部时往更新的方向翻一页（追加在下方，视口里的内容不动，不用补偿）
    if (hasNewer.value && distanceToBottom < LOAD_NEWER_PX && !isLoading.value) {
        void loadNewerMessages();
    }
    // 自己滚回了最新的底部：解除定位锁定，之后的新消息照常跟到底
    if (!hasNewer.value && isAtBottom.value) holdPosition.value = false;

    // 仅向上滚动进入预加载阈值时才向上翻页，避免 scrollToBottom() 从顶部起跳时误触发 loadMore()
    if (scrollingUp && scrollTop < LOAD_OLDER_PX && !isLoading.value && hasMore.value) {
        void loadMore();
    }
};

const handleScroll = () => {
    if (syncingVirtualizer || !props.active) return;
    const el = messageListRef.value;
    if (el?.isConnected) {
        savedScrollTop = el.scrollTop;
    }
    if (scrollRafId !== null) return;
    scrollRafId = requestAnimationFrame(evaluateScroll);
};
</script>

<style scoped lang="scss">
.message-list-wrapper {
    position: relative;
    flex: 1;
    min-height: 0;
    display: flex;
    flex-direction: column;

    .message-area {
        -webkit-app-region: no-drag;
        flex: 1;
        min-height: 0;
        overflow-y: auto;
        padding: 0 20px;
        background-color: transparent; // Use transparent to blend with app background
        // 列表前面插入消息时自己按锚点补回滚动位置（见 restoreAfterPrepend），不让浏览器的滚动锚定再调一次
        overflow-anchor: none;

        .empty-messages {
            height: 100%;
            display: flex;
            align-items: center;
            justify-content: center;
            color: $color-text-placeholder;
            font-size: 14px;
        }

        @keyframes msg-slide-in-left {
            from {
                opacity: 0;
                transform: translateX(-20px);
            }
            to {
                opacity: 1;
                transform: translateX(0);
            }
        }

        @keyframes msg-slide-in-right {
            from {
                opacity: 0;
                transform: translateX(20px);
            }
            to {
                opacity: 1;
                transform: translateX(0);
            }
        }

        @keyframes msg-fade-in {
            from {
                opacity: 0;
            }
            to {
                opacity: 1;
            }
        }

        .virtual-item {
            will-change: transform;

            // 时间分组的时间戳：居中的一行小字，离上一条 20px（上一行自带的下边距）、离本条 16px
            .time-divider {
                padding-bottom: 16px;
                font-size: 12px;
                line-height: 18px;
                text-align: center;
                color: var(--chat-time-color);
                user-select: none;

                .time-divider-pill {
                    display: inline-block;
                    padding: var(--chat-time-padding, 0);
                    border-radius: 10px;
                    background: var(--chat-time-bg, transparent);
                }

                // 后面是系统提示时，提示自带 16px 的上边距，不再另加
                &.before-system {
                    padding-bottom: 0;
                }
            }

            // 新消息另起一组时，时间戳跟着淡入（气泡的进场动画在 .bubble-anim 上，带不到它）
            &.is-new .time-divider {
                animation: msg-fade-in 0.3s ease-out;
            }

            // 进场动画放在内层 .bubble-anim 上：外层 .virtual-item 的 transform
            // 承载虚拟列表定位的 translateY，若直接在其上跑 transform 关键帧动画，
            // 动画会覆盖内联 translateY，导致新消息在列表顶部播完动画才跳回原位
            &.is-new .bubble-anim {
                animation: msg-slide-in-left 0.3s ease-out forwards;
            }

            &.is-new.is-self .bubble-anim {
                animation: msg-slide-in-right 0.3s ease-out forwards;
            }

            // 跳转定位到的消息：整行底色亮两下再淡出（时长与 FLASH_MS 一致）
            &.is-flash .bubble-anim {
                border-radius: 8px;
                animation: msg-flash 1.6s ease-in-out;
            }

            .message-select-row {
                display: flex;
                align-items: flex-start;
                width: 100%;
                border-radius: 8px;
                transition: background-color 0.15s ease;

                &.is-selectable {
                    cursor: pointer;

                    &:hover {
                        background-color: color-mix(in srgb, var(--color-primary) 5%, transparent);
                    }
                }

                &.is-selected {
                    background-color: color-mix(in srgb, var(--color-primary) 10%, transparent);

                    &:hover {
                        background-color: color-mix(in srgb, var(--color-primary) 13%, transparent);
                    }
                }

                .select-checkbox-col {
                    flex-shrink: 0;
                    padding: 10px 4px 0 6px;
                    display: flex;
                    align-items: center;
                    justify-content: center;
                }

                .select-checkbox {
                    width: 18px;
                    height: 18px;
                    border-radius: 50%;
                    border: 1.5px solid var(--border-color, #c9cdd4);
                    background-color: var(--surface-default, #ffffff);
                    display: flex;
                    align-items: center;
                    justify-content: center;
                    transition: all 0.15s ease;
                    box-sizing: border-box;

                    &.checked {
                        background-color: $color-primary;
                        border-color: $color-primary;
                    }

                    .check-icon {
                        width: 11px;
                        height: 11px;
                        color: #ffffff;

                        :deep(svg) {
                            width: 100%;
                            height: 100%;
                        }
                    }
                }

                .bubble-slot {
                    flex: 1;
                    min-width: 0;

                    &.is-selecting {
                        pointer-events: none;
                        user-select: none;
                    }
                }
            }
        }

        @keyframes msg-flash {
            0%, 40%, 100% {
                background-color: transparent;
            }

            15%, 60% {
                background-color: color-mix(in srgb, var(--color-primary) 16%, transparent);
            }
        }
    }

    .back-to-latest {
        -webkit-app-region: no-drag;
        position: absolute;
        right: 24px;
        bottom: 12px;
        z-index: 12;
        display: inline-flex;
        align-items: center;
        gap: 5px;
        padding: 6px 13px;
        border: 1px solid $color-border;
        border-radius: 16px;
        background-color: $bg-card;
        box-shadow: 0 2px 10px rgba(0, 0, 0, 0.1);
        font-size: 12px;
        font-weight: 500;
        color: $color-primary;
        cursor: pointer;
        user-select: none;
        transition: background-color 0.15s ease, transform 0.15s ease;

        .back-icon {
            width: 13px;
            height: 13px;
            flex-shrink: 0;
        }

        &:hover {
            background-color: $bg-hover;
        }

        &.has-unread {
            background-color: $color-primary;
            border-color: $color-primary;
            color: #ffffff;
            box-shadow: 0 4px 12px rgba(var(--color-primary-rgb, 24, 144, 255), 0.32);

            &:hover {
                filter: brightness(1.06);
                background-color: $color-primary;
            }
        }
    }
}
</style>
