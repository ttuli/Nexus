import { ipcMain } from 'electron';
import { tokenManager } from '@/electron/resource/tokenManager';
import { windowManager } from '@/electron/windows/windowManager';
import { WindowKey } from '@shared/config/windowKeys';
import { IpcChannels } from '@shared/types/ipc';
import { cacheManager } from '../cacheManager';
import { startupWarmupManager } from '../startupWarmupManager';

/**
 * Token 相关 IPC 处理器
 */
export function setupTokenHandlers(): void {
    ipcMain.handle(IpcChannels.RESOURCE_GET_ALL_INFO, async () => {
        return {
            success: true,
            token: tokenManager.getToken(),
            refreshToken: tokenManager.getRefreshToken(),
        };
    });

    ipcMain.handle(IpcChannels.AUTH_ABLE_TO_AUTO_LOGIN, async () => {
        return (tokenManager.getRefreshToken() !== '');
    });

    ipcMain.handle(IpcChannels.RESOURCE_REQUEST_TOKEN_REFRESH, async () => {
        const result = await tokenManager.requestTokenRefresh();
        if (result.success) {
            const userId = tokenManager.getCurrentUserID();
            await cacheManager.onLogin(userId);
            // 仅在登录过渡期（Home 窗口尚未创建）触发启动预读；主窗口运行期 401 刷新不重复预热
            if (!windowManager.getWindow(WindowKey.Home)) {
                startupWarmupManager.startWarmup(userId);
            }
        } else if (!result.upgradeRequired) {
            // 版本过低不是身份失效：refresh token 要留着，更新完重启后靠它自动登录
            tokenManager.operateLocalRefreshToken(false);
        }
        // token 必须回传：渲染进程 request.ts 的 401 重试依赖它重放原请求，
        // 缺失会被判定为刷新失败而触发登出
        return {
            success: result.success,
            error: result.error,
            token: result.token,
            upgradeRequired: result.upgradeRequired,
        };
    });
}
