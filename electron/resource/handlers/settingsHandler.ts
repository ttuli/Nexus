import { ipcMain, BrowserWindow } from 'electron';
import { IpcChannels } from '@shared/types';
import { settingManager } from '@/electron/resource/settingManager';
import { fileCacheManager } from '@/electron/resource/fileCacheManager';
import { messageStore } from '@/electron/db/messageStore';

export function setupSettingsHandlers(): void {
    // 获取当前存储路径
    ipcMain.handle(IpcChannels.SETTINGS_GET_STORAGE_PATH, () => {
        try {
            return { success: true, data: settingManager.getStoragePath() };
        } catch (error: any) {
            return { success: false, error: error.message };
        }
    });

    // 获取当前存储目录详情（含大小、文件数、是否待重启）
    ipcMain.handle(IpcChannels.SETTINGS_GET_STORAGE_INFO, async () => {
        try {
            const info = await settingManager.getStorageInfo();
            return { success: true, data: info };
        } catch (error: any) {
            console.error('[SettingsHandler] Get storage info error:', error);
            return { success: false, error: error.message };
        }
    });

    // 获取固定的聊天数据库目录详情（路径、磁盘占用与本地消息条数）
    ipcMain.handle(IpcChannels.SETTINGS_GET_CHAT_DB_INFO, async () => {
        try {
            const messageCount = await messageStore.getMessageCount();
            const info = await settingManager.getChatDatabaseInfo(messageCount);
            return { success: true, data: info };
        } catch (error: any) {
            console.error('[SettingsHandler] Get chat db info error:', error);
            return { success: false, error: error.message };
        }
    });

    // 保存渲染进程生成的图片或录音到当前用户私有缓存
    ipcMain.handle(IpcChannels.SYSTEM_SAVE_MEDIA_BUFFER, (_event, { buffer, fileName }: { buffer: Uint8Array, fileName?: string }) => {
        try {
            return { success: true, data: fileCacheManager.saveMediaBuffer(buffer, fileName) };
        } catch (error: any) {
            console.error('[SettingsHandler] Save media buffer error:', error);
            return { success: false, error: error.message };
        }
    });

    // 选择并迁移到新的存储路径
    ipcMain.handle(IpcChannels.SETTINGS_SELECT_STORAGE_PATH, async (event) => {
        try {
            const browserWindow = BrowserWindow.fromWebContents(event.sender)!;
            const result = await settingManager.selectStoragePath(browserWindow, (progress) => {
                if (!event.sender.isDestroyed()) {
                    event.sender.send(IpcChannels.SETTINGS_STORAGE_MIGRATE_PROGRESS, progress);
                }
            });
            return { success: true, data: result };
        } catch (error: any) {
            console.error('[SettingsHandler] Select storage path error:', error);
            return { success: false, error: error.message };
        }
    });

    // 立即重启应用（先关库再删旧目录，最后 relaunch）
    ipcMain.handle(IpcChannels.SETTINGS_RESTART_APP, () => {
        try {
            settingManager.restartForStorageMigration();
            return { success: true };
        } catch (error: any) {
            console.error('[SettingsHandler] Restart app error:', error);
            return { success: false, error: error.message };
        }
    });

    // 使用系统默认程序打开本地文件
    ipcMain.handle(IpcChannels.SYSTEM_OPEN_FILE, async (_event, filePath: string) => {
        try {
            await settingManager.openFile(filePath);
            return { success: true };
        } catch (error: any) {
            console.error('[SettingsHandler] Open file error:', error);
            return { success: false, error: error.message };
        }
    });

    // 在资源管理器中显示文件
    ipcMain.handle(IpcChannels.SYSTEM_SHOW_IN_FOLDER, (_event, filePath: string) => {
        try {
            settingManager.showInFolder(filePath);
            return { success: true };
        } catch (error: any) {
            console.error('[SettingsHandler] Show in folder error:', error);
            return { success: false, error: error.message };
        }
    });

    // 检查文件是否存在
    ipcMain.handle(IpcChannels.SYSTEM_FILE_EXISTS, (_event, filePath: string) => {
        try {
            return { success: true, data: settingManager.fileExists(filePath) };
        } catch (error: any) {
            return { success: false, error: error.message };
        }
    });

    // 下载文件到本地
    ipcMain.handle(IpcChannels.SYSTEM_DOWNLOAD_FILE, async (_event, { url, fileName, onProgressChannel, downloadId }: {
        url: string;
        fileName: string;
        onProgressChannel?: string;
        downloadId?: string;
    }) => {
        try {
            const onProgress = onProgressChannel
                ? (percent: number) => {
                    if (!_event.sender.isDestroyed()) {
                        _event.sender.send(onProgressChannel, percent);
                    }
                }
                : undefined;

            const savePath = await settingManager.downloadFile(url, fileName, onProgress, downloadId);
            return { success: true, data: savePath };
        } catch (error: any) {
            console.error('[SettingsHandler] Download file error:', error);
            return { success: false, error: error.message };
        }
    });

    // 取消下载
    ipcMain.handle(IpcChannels.SYSTEM_CANCEL_DOWNLOAD, (_event, downloadId: string) => {
        try {
            settingManager.cancelDownload(downloadId);
            return { success: true };
        } catch (error: any) {
            console.error('[SettingsHandler] Cancel download error:', error);
            return { success: false, error: error.message };
        }
    });
}
