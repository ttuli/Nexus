import { authManager } from './authManager';
import { tokenManager } from './tokenManager';
import { cacheManager } from './cacheManager';
import { startupWarmupManager } from './startupWarmupManager';
import { setupIpcHandlers } from './ipcHandlers';
import { wsManager, setupWsIpcHandlers, setupWsEventForwarding } from '@/electron/websocket';
import { closePrivateDB, closeAllDb, checkpointAllDb } from '@/electron/db';
import settingManager from './settingManager';
import { fileCacheManager } from './fileCacheManager';
import { windowManager } from '@/electron/windows/windowManager'
import { WindowKey } from '@shared/config/windowKeys';
import { isUpdateTakeover } from '@/electron/update/updateSignals';
import { app } from 'electron';

/**
 * 资源管理器（主入口）
 * 统一初始化和导出各模块
 */
class ResourceManager {
    private initialized: boolean = false;

    public init(): void {
        if (this.initialized) return;
        this.initialized = true;

        // 初始化各模块（cacheManager.init() 是 async，内部会启动 Worker 并打开 sharedDb）
        settingManager.init();
        settingManager.setCheckpointHandler(() => checkpointAllDb());
        settingManager.setRestartHandler((beforeRelaunch) => this.restart(beforeRelaunch));
        authManager.init();
        cacheManager.init().catch(err => {
            console.error('[ResourceManager] cacheManager.init() failed:', err);
        });
        fileCacheManager.init();

        // 初始化 WebSocket 模块
        wsManager.init();
        setupWsIpcHandlers();
        setupWsEventForwarding();

        // 设置 IPC 处理器
        setupIpcHandlers();
        // 首个窗口不在这里打开：要先等版本检查决定是登录窗还是更新窗口，见 main.ts
    }

    /** 打开登录窗（启动时版本检查通过后调用） */
    public showLogin(): void {
        windowManager.CreateWindow({
            key: WindowKey.Login,
        });
    }

    /**
     * 唤起当前界面（再次启动应用时由 second-instance 调用）。
     * 更新接管期间（强制更新或已点击开始的可选更新）只认更新窗口：旧窗口已拆除，
     * 不能再翻出来；更新窗口还没建好就等它自己弹出。
     * 否则主窗口优先（可能已关到托盘），没有主窗口说明还在登录阶段
     */
    public showCurrentWindow(): void {
        if (isUpdateTakeover()) {
            windowManager.showWindow(WindowKey.Update);
            return;
        }
        if (!windowManager.showWindow(WindowKey.Home)) {
            windowManager.showWindow(WindowKey.Login);
        }
    }

    public kickout(): void {
        // 更新接管期间，迟到的登出链路（刷新失败、身份失效提醒）不能再拆窗口、清 token
        if (isUpdateTakeover()) return;

        tokenManager.cleanout();
        startupWarmupManager.clear();
        // 清理纯内存缓存，保留磁盘缓存供下次加速
        cacheManager.clearMemory();
        
        wsManager.closeWs();
        windowManager.closeAllWindows().finally(() => {
            // 先让所有窗口完成销毁和退出清理工作，最后再安全关闭私有数据库连接
            closePrivateDB()
                .catch(err => console.error('[ResourceManager] closePrivateDB error:', err))
                .finally(() => {
                    windowManager.CreateWindow({
                        key: WindowKey.Login,
                    });
                });
        });
    }

    /**
     * 主动登出（托盘「退出登录」经主窗口确认后）。与 kickout 的区别：
     * - 本地记住的登录凭证保留，回到的登录窗与启动时一致（勾过「记住我」就能一键登录）；
     * - 窗口先关、WS 后断（同 destroy）：此时连接还是好的，通话窗收到 APP_QUIT 时还能把挂断信令发出去
     */
    public logout(): void {
        if (isUpdateTakeover()) return;

        windowManager.closeAllWindows().finally(() => {
            wsManager.closeWs();
            // 窗口都关完再重置凭证：关窗期间渲染层迟到的请求若触发刷新，不会把凭证又写回内存
            tokenManager.endSession();
            startupWarmupManager.clear();
            cacheManager.clearMemory();
            closePrivateDB()
                .catch(err => console.error('[ResourceManager] closePrivateDB error:', err))
                .finally(() => this.showLogin());
        });
    }

    // ==================== App Lifecycle ====================

    /**
     * @param onQuit 收尾完成后的退出动作，默认 app.quit()。
     *               更新安装传入 autoUpdater.quitAndInstall，保证落盘、断 WS、关库之后才交给安装程序
     */
    public destroy(onQuit: () => void = () => app.quit()): void {
        console.log('[ResourceManager] Destroying all resources...');
        startupWarmupManager.clear();
        // 先关闭所有窗口（等待退出清理及会话保存操作完成）
        windowManager.closeAllWindows().finally(() => {
            wsManager.closeWs();
            // 确保窗口全部销毁后，再安全关闭所有数据库连接
            closeAllDb().finally(onQuit);
        });
    }

    /**
     * 优雅关闭资源、执行重启前清理回调并重新拉起应用
     */
    public restart(beforeRelaunch?: () => void): void {
        this.destroy(() => {
            try {
                beforeRelaunch?.();
            } catch (err) {
                console.error('[ResourceManager] beforeRelaunch cleanup error:', err);
            }
            app.relaunch();
            app.exit(0);
        });
    }
}

export const resourceManager = new ResourceManager();

// 重新导出各模块
export { authManager } from './authManager';
export { tokenManager } from './tokenManager';
export { cacheManager } from './cacheManager';
export { userService } from './userManager';
export { friendService } from './friendManager';

