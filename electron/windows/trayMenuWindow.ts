import { BrowserWindow, screen } from 'electron';
import { WindowKey } from '@shared/config/windowKeys';
import { IpcChannels, TrayMenuShowPayload, TrayMenuSize } from '@shared/types';
import { TRAY_MENU_CONFIG } from '@shared/config/window';
import { CreateWindowRequest } from './windowAttribute';

/**
 * 弹层用到的窗口能力。
 * 只声明这两个方法而不直接依赖 windowManager 单例，避免与 WindowManager 形成循环引用
 * ——WindowManager 结构上已满足该接口，构造时把 this 传进来即可。
 */
export interface TrayMenuWindowHost {
    getWindow(key: WindowKey): BrowserWindow | null;
    CreateWindow(config: CreateWindowRequest): void;
}

/**
 * 托盘右键菜单弹层控制器
 *
 * 生命周期：随托盘静默预创建（窗口配置 show: false，页面加载完也不显示）→ 渲染层量完尺寸经
 * TRAY_MENU_READY 上报，主进程把还隐藏着的窗口裁到内容大小 → 右键时只做定位 + show →
 * 失焦 / 点菜单项 / Esc 后 hide。窗口全程只隐藏不销毁，直到 closeAllWindows 统一收走（退出、登出）。
 */
export class TrayMenuWindow {
    private host: TrayMenuWindowHost;
    /** 托盘图标在屏幕上的矩形（DIP），弹层以此为锚点摆放 */
    private anchor: Electron.Rectangle | null = null;
    /** 渲染层上报的弹层尺寸，缓存后供再次弹出时直接定位 */
    private size: TrayMenuSize | null = null;
    /** 右键来得比渲染层上报尺寸还早时挂起，等尺寸到位立刻弹出 */
    private pendingShow = false;
    /** 挂起状态的兜底计时器：尺寸迟迟不来也要把菜单弹出来 */
    private fallbackTimer: NodeJS.Timeout | null = null;
    /** 单调递增的展示序号，用于丢弃过期的 TRAY_MENU_PAINTED 回执与兜底定时器 */
    private showSeq = 0;
    /** 等待渲染层透明首帧回执的兜底定时器 */
    private revealTimer: NodeJS.Timeout | null = null;
    /** 是否正处于“视觉已隐身、等待透明帧刷入 DWM 后再真正 hide”的收起缓冲期 */
    private isHiding = false;
    /** 延迟执行真正 window.hide() 的计时器 */
    private hideTimer: NodeJS.Timeout | null = null;
    /** DWM 备份表面是否已确认是 100% 透明（初始预创建为 true，展示后变 false，收起刷透明完成变 true） */
    private isSurfaceClean = true;

    constructor(host: TrayMenuWindowHost) {
        this.host = host;
    }

    /**
     * 预创建弹层窗口：随托盘一起静默建好并加载完页面。
     * 之后右键只剩“定位 + show”，既没有现建现加载的延迟，也不会看到页面挂载过程。
     */
    public prepare(): void {
        if (this.host.getWindow(WindowKey.TrayMenu)) return;
        this.host.CreateWindow({ key: WindowKey.TrayMenu });
    }

    /**
     * 在托盘图标附近弹出菜单
     */
    public show(anchor: Electron.Rectangle): void {
        this.anchor = anchor;

        // 正常情况下窗口已由 prepare 备好；这里兜底预创建失败或窗口被销毁的情况
        this.prepare();
        const window = this.host.getWindow(WindowKey.TrayMenu);
        if (!window) return;

        // 尺寸还没上报（刚补建 / 渲染层异常）：挂起等 TRAY_MENU_READY，
        // 同时留一个兜底计时器，避免上报丢了就右键无反应
        if (!this.size) {
            this.pendingShow = true;
            this.startFallback();
            return;
        }

        this.present(window, this.size);
    }

    /**
     * 收起弹层（点击菜单项、点击空白、Esc、失焦均统一走这里）。
     * 先立即隐身 + 鼠标穿透 + 失焦（用户感知 0ms 收起），趁窗口尚未 hide() 时让渲染层把透明帧
     * 刷进 Windows DWM SwapChain，再延迟真正 window.hide()，从源头杜绝下次弹出残留旧帧。
     */
    public hide(): void {
        const window = this.host.getWindow(WindowKey.TrayMenu);
        if (!window || !window.isVisible() || this.isHiding) return;

        this.showSeq++;
        this.clearRevealTimer();
        this.isHiding = true;

        window.setOpacity(0);
        window.setIgnoreMouseEvents(true);
        if (window.isFocused()) {
            window.blur();
        }
        window.webContents.send(IpcChannels.TRAY_MENU_HIDE);

        this.clearHideTimer();
        this.hideTimer = setTimeout(() => {
            this.hideTimer = null;
            if (!this.isHiding) return;
            this.isHiding = false;
            this.isSurfaceClean = true;
            const win = this.host.getWindow(WindowKey.TrayMenu);
            if (win && win.isVisible()) {
                win.hide();
            }
        }, TRAY_MENU_CONFIG.hideFlushMs);
    }

    /**
     * 渲染层上报测量尺寸
     */
    public handleReady(size: TrayMenuSize): void {
        const window = this.host.getWindow(WindowKey.TrayMenu);
        if (!window || !size?.width || !size?.height) return;
        this.size = size;

        if (this.pendingShow) {
            // 预创建还没完成用户就右键了：尺寸一到位立刻补上这次弹出
            this.present(window, size);
        } else {
            // 静默预创建阶段：先把窗口裁到内容大小，右键时只剩定位
            window.setBounds({ width: size.width, height: size.height });
        }
    }

    /**
     * 渲染层已提交透明首帧：校验序号有效且窗口仍处于可见态后恢复不透明度，由 CSS 接手入场动画
     */
    public handlePainted(seq: number): void {
        if (seq !== this.showSeq || this.isHiding) return;
        this.clearRevealTimer();
        const window = this.host.getWindow(WindowKey.TrayMenu);
        if (window && window.isVisible()) {
            window.setOpacity(1);
        }
    }

    /**
     * 清空缓存状态。窗口随 closeAllWindows 销毁后必须调用，下次登录会重新预创建。
     */
    public reset(): void {
        this.showSeq++;
        this.clearFallback();
        this.clearRevealTimer();
        this.clearHideTimer();
        this.pendingShow = false;
        this.isHiding = false;
        this.isSurfaceClean = true;
        this.anchor = null;
        this.size = null;
    }

    /**
     * 定位并显示弹层
     */
    private present(window: BrowserWindow, size: TrayMenuSize | null): void {
        this.clearFallback();
        this.clearRevealTimer();
        this.clearHideTimer();
        this.pendingShow = false;
        const wasHiding = this.isHiding;
        this.isHiding = false;
        const seq = ++this.showSeq;

        const surfaceAlreadyClean = this.isSurfaceClean;
        this.isSurfaceClean = false;

        // 恢复鼠标交互（hide 缓冲期为了 0ms 点击穿透曾开启忽略鼠标事件）
        window.setIgnoreMouseEvents(false);

        if (surfaceAlreadyClean) {
            // DWM 表面已是 100% 透明（首次弹出，或上次收起已完成 hideFlushMs 刷透明）：
            // 直接以 opacity=1 定位并 show，与首次弹出完全一致，无旧帧残留且零额外延迟
            window.setOpacity(1);
            this.place(window, size);
            window.show();

            // show() 本身已带焦点，只在没拿到时补一次：多余的 focus() 会在 Windows 上
            // 触发一次额外的窗口激活。但焦点必须有——拿不到就等不到 blur，菜单收不回去。
            if (!window.isFocused()) {
                window.focus();
            }

            const payload: TrayMenuShowPayload = { seq, needPaintAck: false };
            window.webContents.send(IpcChannels.TRAY_MENU_SHOW, payload);
            return;
        }

        // 极速重开路径（上次收起还在 100ms 刷透明缓冲期内，或窗口本来仍处于可见态）：
        // 保持 opacity=0 遮蔽，等渲染层透明帧完成 GPU/DWM 合成回执后再恢复 opacity=1
        window.setOpacity(0);
        this.place(window, size);
        if (!wasHiding || !window.isVisible()) {
            window.show();
        }

        if (!window.isFocused()) {
            window.focus();
        }

        const payload: TrayMenuShowPayload = { seq, needPaintAck: true };
        window.webContents.send(IpcChannels.TRAY_MENU_SHOW, payload);
        this.revealTimer = setTimeout(() => {
            this.handlePainted(seq);
        }, TRAY_MENU_CONFIG.revealFallbackMs);
    }

    /** 挂起弹出的兜底：到点仍没等到尺寸上报，就按窗口当前的占位尺寸先弹出来 */
    private startFallback(): void {
        if (this.fallbackTimer) return;
        this.fallbackTimer = setTimeout(() => {
            this.fallbackTimer = null;
            if (!this.pendingShow) return;
            const window = this.host.getWindow(WindowKey.TrayMenu);
            if (window) {
                console.warn('[TrayMenuWindow] Size not reported in time, showing with placeholder size');
                this.present(window, null);
            }
        }, TRAY_MENU_CONFIG.readyFallbackMs);
    }

    private clearFallback(): void {
        if (this.fallbackTimer) {
            clearTimeout(this.fallbackTimer);
            this.fallbackTimer = null;
        }
    }

    private clearRevealTimer(): void {
        if (this.revealTimer) {
            clearTimeout(this.revealTimer);
            this.revealTimer = null;
        }
    }

    private clearHideTimer(): void {
        if (this.hideTimer) {
            clearTimeout(this.hideTimer);
            this.hideTimer = null;
        }
    }

    /**
     * 按托盘图标锚点摆放弹层：
     * 图标在屏幕下半部分（任务栏在底部）时菜单向上弹，否则向下弹，最后收敛进工作区避免被边缘裁掉。
     */
    private place(window: BrowserWindow, size: TrayMenuSize | null): void {
        const anchor = this.anchor;
        if (!anchor) return;

        const current = window.getBounds();
        const width = size?.width || current.width;
        const height = size?.height || current.height;

        // 多屏时按锚点所在显示器取工作区（工作区已排除任务栏）
        const display = screen.getDisplayMatching({
            x: anchor.x,
            y: anchor.y,
            width: Math.max(anchor.width, 1),
            height: Math.max(anchor.height, 1),
        });
        const area = display.workArea;

        let x = Math.round(anchor.x + anchor.width / 2 - width / 2);
        let y = anchor.y + anchor.height / 2 > area.y + area.height / 2
            ? Math.round(anchor.y - height - TRAY_MENU_CONFIG.gap)
            : Math.round(anchor.y + anchor.height + TRAY_MENU_CONFIG.gap);

        const margin = TRAY_MENU_CONFIG.screenMargin;
        x = Math.min(Math.max(x, area.x + margin), area.x + area.width - width - margin);
        y = Math.min(Math.max(y, area.y + margin), area.y + area.height - height - margin);

        window.setBounds({ x, y, width, height });
    }
}
