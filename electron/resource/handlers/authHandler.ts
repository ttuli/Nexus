import { ipcMain } from 'electron';
import { authManager } from '@/electron/resource/authManager';
import { tokenManager } from '@/electron/resource/tokenManager';
import { cacheManager } from '@/electron/resource/cacheManager';
import { userService } from '@/electron/resource/userManager';
import { startupWarmupManager } from '@/electron/resource/startupWarmupManager';
import { IpcChannels } from '@shared/types/ipc';
/**
 * Auth 相关 IPC 处理器
 */
export function setupAuthHandlers(): void {
    ipcMain.handle(IpcChannels.AUTH_LOGIN, async (_event, data: { account: string; password: string; remember: boolean }) => {
        try {
            const result = await authManager.doLogin(data.account, data.password, data.remember);
            if (result.success && result.userId) {
                // 先等用户私有库打开完成再返回登录成功：既保证 Home 窗口后续查询一定落在已打开的库上，
                // 又能立刻启动后台并行预读，与 Home 窗口冷启动重叠执行
                try {
                    await cacheManager.onLogin(result.userId);
                    startupWarmupManager.startWarmup(result.userId);
                    userService.cacheLoginAccount(result.userId, data.account).then(() => {
                        tokenManager.operateLocalRefreshToken(data.remember);
                    }).catch(() => {
                        tokenManager.operateLocalRefreshToken(false);
                    });
                } catch (err) {
                    console.error('[authHandler] cacheManager.onLogin failed:', err);
                    tokenManager.operateLocalRefreshToken(false);
                }
            }
            return result;
        } catch (error) {
            console.error('Login failed:', error);
            return { success: false, error: (error as Error).message };
        }
    });

    ipcMain.handle(IpcChannels.RESOURCE_GET_DEVICE_INFO, async () => {
        const { deviceId, platform } = authManager.getDeviceInfo();
        return { success: true, deviceId, platform };
    });
}
