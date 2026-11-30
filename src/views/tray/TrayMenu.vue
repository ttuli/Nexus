<template>
    <!-- 窗口是透明的：卡片以外的留白只用来画投影，点到那里等同点空白处收起 -->
    <div class="tray-menu" :style="{ padding: `${TRAY_MENU_CONFIG.shadowPadding}px` }" @click.self="close"
        @contextmenu.prevent>
        <div ref="cardRef" class="tray-menu__card" :class="{ 'is-entering': entering }">
            <div class="tray-menu__header">
                <img class="app-logo" :src="logo" alt="" @error="handleLogoError" />
                <span class="app-name">{{ APP_CONSTANTS.ApplicationName }}</span>
            </div>

            <div class="tray-menu__divider"></div>

            <div class="tray-menu__list">
                <button v-for="item in menuItems" :key="item.action" class="tray-menu__item"
                    :class="{ 'is-danger': item.danger }" @click="select(item.action)">
                    <component :is="item.icon" class="app-icon app-icon--sm item-icon" />
                    <span class="item-label">{{ item.label }}</span>
                </button>
            </div>
        </div>
    </div>
</template>

<script setup lang="ts">
import { markRaw, nextTick, onMounted, onUnmounted, ref, type Component } from 'vue';
import { Home, Setting, Logout, PowerOff } from 'reicon-vue';
import { trayService } from '@/src/services';
import { APP_CONSTANTS, APP_ICON, TRAY_MENU_CONFIG } from '@shared/config/constants';
import { publicUrl } from '@/src/utils/resourceUrl';
import { TrayMenuAction, TrayMenuShowPayload } from '@shared/types/window';

interface TrayMenuItem {
    action: TrayMenuAction;
    label: string;
    icon: Component;
    /** 危险项（退出）：hover 走告警色 */
    danger?: boolean;
}

const menuItems: TrayMenuItem[] = [
    { action: TrayMenuAction.ShowHome, label: '打开主界面', icon: markRaw(Home) },
    { action: TrayMenuAction.OpenSettings, label: '设置', icon: markRaw(Setting) },
    { action: TrayMenuAction.Logout, label: '注销', icon: markRaw(Logout) },
    { action: TrayMenuAction.Quit, label: `退出`, icon: markRaw(PowerOff), danger: true },
];

const logo = ref(publicUrl(APP_ICON.normal));
const cardRef = ref<HTMLElement | null>(null);
/**
 * 入场动画开关。窗口是复用的（只 hide 不销毁），卡片需在收起及每次展示首帧重置为透明，
 * 配合主进程 setOpacity(0) + TRAY_MENU_PAINTED 握手，把 Windows DWM 残留旧帧彻底遮蔽后再播入场动画。
 */
const entering = ref(false);
let showRaf1: number | null = null;
let showRaf2: number | null = null;
let showPaintTimer: number | null = null;
/** 递增令牌，防止 await nextTick() 期间收到隐藏或新一轮显示导致旧协程继续执行 */
let showToken = 0;

const cancelPendingShow = () => {
    if (showRaf1 !== null) {
        cancelAnimationFrame(showRaf1);
        showRaf1 = null;
    }
    if (showRaf2 !== null) {
        cancelAnimationFrame(showRaf2);
        showRaf2 = null;
    }
    if (showPaintTimer !== null) {
        clearTimeout(showPaintTimer);
        showPaintTimer = null;
    }
};

const handleLogoError = () => {
    logo.value = 'data:image/svg+xml;utf8,<svg xmlns="http://www.w3.org/2000/svg" width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="%231890ff" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z"/></svg>';
};

/**
 * 把卡片实际占的尺寸报给主进程，窗口按它裁到刚好大小再贴着托盘图标弹出。
 * 卡片外还有一圈用于投影的透明留白，须一并算进窗口尺寸，否则投影会被窗口边缘切掉。
 */
const reportSize = () => {
    const el = cardRef.value;
    if (!el) return;
    const { width, height } = el.getBoundingClientRect();
    const padding = TRAY_MENU_CONFIG.shadowPadding * 2;
    trayService.reportMenuSize({
        width: Math.ceil(width) + padding,
        height: Math.ceil(height) + padding,
    });
};

const select = (action: TrayMenuAction) => {
    trayService.runAction(action);
};

const close = () => {
    trayService.closeMenu();
};

const handleKeydown = (event: KeyboardEvent) => {
    if (event.key === 'Escape') close();
};

/**
 * 收到主进程即将收起通知，或窗口进入 hidden 态时立即把卡片退回透明。
 * 主进程会在真正的 window.hide() 前留出 hideFlushMs 缓冲期，让此次 opacity: 0 真正刷进 DWM。
 */
const handleMenuHide = () => {
    showToken++;
    cancelPendingShow();
    entering.value = false;
};

const handleVisibilityChange = () => {
    if (document.visibilityState === 'hidden') {
        handleMenuHide();
    }
};

/**
 * 收到主进程展示指令后复位到透明首帧并重播入场动画；
 * 仅在极速重开（上次收起未刷完透明帧）时按 needPaintAck 走双 rAF + DWM 落盘延时并回执。
 */
const handleMenuShow = async ({ seq, needPaintAck }: TrayMenuShowPayload) => {
    const token = ++showToken;
    cancelPendingShow();
    entering.value = false;
    await nextTick();
    if (token !== showToken) return;

    // 强制回流，确保每次弹出 CSS 动画都从 0% 重新播放
    void cardRef.value?.offsetWidth;

    if (!needPaintAck) {
        entering.value = true;
        return;
    }

    // 极速重开兜底：双 rAF 后再留出 rapidReopenRevealDelayMs 给 GPU/DWM 落盘透明帧，
    // 防止 240Hz 高刷屏下双 rAF 仅 6~10ms 就提前恢复 opacity=1
    showRaf1 = requestAnimationFrame(() => {
        showRaf1 = null;
        if (token !== showToken) return;
        showRaf2 = requestAnimationFrame(() => {
            showRaf2 = null;
            if (token !== showToken) return;
            showPaintTimer = window.setTimeout(() => {
                showPaintTimer = null;
                if (token !== showToken) return;
                trayService.notifyMenuPainted(seq);
                entering.value = true;
            }, TRAY_MENU_CONFIG.rapidReopenRevealDelayMs);
        });
    });
};

onMounted(async () => {
    // 本窗口是静默预创建的（配置 show: false），不发 WINDOW_READY；
    // 上报尺寸即代表"已备好"，主进程收到后把窗口裁到内容大小，等右键再定位显示
    await nextTick();
    reportSize();
    window.addEventListener('keydown', handleKeydown);
    document.addEventListener('visibilitychange', handleVisibilityChange);
    trayService.onMenuHide(handleMenuHide);
    trayService.onMenuShow((payload) => {
        void handleMenuShow(payload);
    });
});

onUnmounted(() => {
    showToken++;
    cancelPendingShow();
    window.removeEventListener('keydown', handleKeydown);
    document.removeEventListener('visibilitychange', handleVisibilityChange);
    trayService.offMenuShow();
    trayService.offMenuHide();
});
</script>

<style scoped lang="scss">
.tray-menu {
    width: 100%;
    height: 100%;
    box-sizing: border-box;
    display: flex;
    align-items: flex-start;
    background: transparent;
    // 父级 App.vue 给容器整体开了 drag，弹层必须显式关掉，否则菜单项点不动
    -webkit-app-region: no-drag;
    user-select: none;
}

.tray-menu__card {
    width: 120px;
    box-sizing: border-box;
    display: flex;
    flex-direction: column;
    padding: 6px;
    background: $bg-card;
    border: 1px solid $color-border;
    border-radius: var(--radius-lg, 12px);
    box-shadow: var(--shadow-md);
    transition: background-color $transition-base, border-color $transition-base;
    // 默认透明：配合主进程 setOpacity(0) + TRAY_MENU_PAINTED 握手遮蔽 DWM 残留旧帧
    opacity: 0;

    &.is-entering {
        opacity: 1;
        animation: tray-menu-enter 140ms cubic-bezier(0.16, 1, 0.3, 1);
    }
}

// 菜单通常弹在托盘图标上方，所以从略靠下的位置往上浮
@keyframes tray-menu-enter {
    from {
        opacity: 0;
        transform: translateY(6px);
    }

    to {
        opacity: 1;
        transform: translateY(0);
    }
}

@media (prefers-reduced-motion: reduce) {
    .tray-menu__card.is-entering {
        animation: none;
    }
}

.tray-menu__header {
    display: flex;
    align-items: center;
    gap: 8px;
    padding: 4px 6px 6px;

    .app-logo {
        width: 20px;
        height: 20px;
        border-radius: 6px;
        object-fit: contain;
        flex-shrink: 0;
    }

    .app-name {
        flex: 1;
        min-width: 0;
        font-size: $font-size-sm;
        font-weight: $font-weight-semibold;
        color: $color-text-title;
        @include ellipsis;
    }
}

.tray-menu__divider {
    height: 1px;
    margin: 0 2px 4px;
    background-color: $color-border-divider;
}

.tray-menu__list {
    display: flex;
    flex-direction: column;
    gap: 2px;
}

.tray-menu__item {
    display: flex;
    align-items: center;
    width: 100%;
    padding: 7px 8px;
    border: none;
    outline: none;
    background: transparent;
    border-radius: var(--radius-md, 8px);
    color: $color-text-primary;
    font-family: inherit;
    font-size: 13px;
    font-weight: 450;
    text-align: left;
    cursor: pointer;
    transition: background-color 0.2s ease, color 0.2s ease;

    .item-icon {
        margin-right: 8px;
        color: $color-text-secondary;
    }

    .item-label {
        flex: 1;
        min-width: 0;
        @include ellipsis;
    }

    &:hover {
        background-color: $bg-hover;
        color: $color-primary;

        .item-icon {
            color: $color-primary;
        }
    }

    &:active {
        background-color: $bg-active;
    }

    &.is-danger:hover {
        background-color: rgba(255, 77, 79, 0.12);
        color: $color-error;

        .item-icon {
            color: $color-error;
        }
    }
}
</style>
