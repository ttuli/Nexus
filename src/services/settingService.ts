/**
 * 设置服务
 * 封装客户端设置相关的 IPC 调用（存储路径、文件系统操作等）
 */
import { ipcService, type IpcResponse } from './ipcService';
import { IpcChannels } from '@shared/types/ipc';
import type {
    ChatDatabaseInfo,
    StorageInfo,
    StorageMigrationProgress,
    StorageMigrationResult,
} from '@shared/types/settings';

class SettingService {
    /**
     * 获取用户配置的资源存储根目录路径
     * 对应设置页「资源存储路径」选项
     */
    async getStoragePath(): Promise<string> {
        const res = await ipcService.invoke<string>(IpcChannels.SETTINGS_GET_STORAGE_PATH);
        if (res?.success && res.data) {
            return res.data;
        }
        throw new Error(`[SettingService] 获取存储路径失败: ${res?.error ?? 'unknown'}`);
    }

    /**
     * 获取当前存储目录详情（路径、待重启状态、文件数量与总大小）
     */
    async getStorageInfo(): Promise<StorageInfo> {
        const res = await ipcService.invoke<StorageInfo>(IpcChannels.SETTINGS_GET_STORAGE_INFO);
        if (res?.success && res.data) {
            return res.data;
        }
        throw new Error(res?.error ?? '获取存储信息失败');
    }

    /**
     * 获取固定聊天数据库目录详情（数据库路径、磁盘占用与本地已缓存消息条数）
     */
    async getChatDatabaseInfo(): Promise<ChatDatabaseInfo> {
        const res = await ipcService.invoke<ChatDatabaseInfo>(IpcChannels.SETTINGS_GET_CHAT_DB_INFO);
        if (res?.success && res.data) {
            return res.data;
        }
        throw new Error(res?.error ?? '获取聊天数据库信息失败');
    }

    /**
     * 打开目录选择器并将资源迁移到所选位置
     */
    async selectStoragePath(): Promise<IpcResponse<StorageMigrationResult>> {
        return ipcService.invoke<StorageMigrationResult>(IpcChannels.SETTINGS_SELECT_STORAGE_PATH);
    }

    /**
     * 监听存储目录迁移进度推送
     */
    onStorageMigrateProgress(callback: (progress: StorageMigrationProgress) => void): void {
        ipcService.off(IpcChannels.SETTINGS_STORAGE_MIGRATE_PROGRESS);
        ipcService.on(IpcChannels.SETTINGS_STORAGE_MIGRATE_PROGRESS, (_event, progress: StorageMigrationProgress) => {
            callback(progress);
        });
    }

    /**
     * 移除存储目录迁移进度监听
     */
    offStorageMigrateProgress(): void {
        ipcService.off(IpcChannels.SETTINGS_STORAGE_MIGRATE_PROGRESS);
    }

    /**
     * 立即重启应用（用于生效新的存储路径并清理旧目录文件）
     */
    async restartApp(): Promise<{ success: boolean; error?: string }> {
        const res = await ipcService.invoke(IpcChannels.SETTINGS_RESTART_APP);
        return {
            success: res?.success === true,
            error: res?.error,
        };
    }

    /**
     * 使用系统默认程序打开本地文件
     * 对应 Electron shell.openPath
     */
    async openFile(localPath: string): Promise<{ success: boolean; error?: string }> {
        const res = await ipcService.invoke(IpcChannels.SYSTEM_OPEN_FILE, localPath);
        return {
            success: res?.success === true,
            error: res?.error,
        };
    }

    /**
     * 在系统文件管理器中定位并高亮指定文件
     * 对应 Electron shell.showItemInFolder
     * @param localPath 本地文件绝对路径
     * @returns 成功返回 true，文件不存在或失败返回 false
     */
    async showInFolder(localPath: string): Promise<boolean> {
        const res = await ipcService.invoke(IpcChannels.SYSTEM_SHOW_IN_FOLDER, localPath);
        return res?.success === true;
    }


    /**
     * 将二进制图片数据(Uint8Array)保存为本地文件
     * @param buffer 图片的二进制数据
     * @param fileName 可选的文件名
     * @returns 保存的本地绝对路径
     */
    async saveImageBuffer(buffer: Uint8Array, fileName?: string): Promise<string> {
        const res = await ipcService.invoke<string>(IpcChannels.SYSTEM_SAVE_IMAGE_BUFFER, { buffer, fileName });
        if (res?.success && res.data) {
            return res.data;
        }
        throw new Error(`[SettingService] 保存二进制图片失败: ${res?.error ?? 'unknown'}`);
    }
}

export const settingService = new SettingService();
export default settingService;
