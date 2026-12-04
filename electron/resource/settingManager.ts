import { dialog, BrowserWindow, shell, app } from 'electron';
import * as fs from 'fs';
import path from 'path';
import { APP_CONSTANTS } from '@shared/config/constants';
import * as https from 'https';
import * as http from 'http';
import { storage } from '@/electron/utils/storage';
import { StorageKeys } from '@shared/config/storage';
import type {
    PendingStorageCleanupItem,
    StorageInfo,
    StorageMigrationProgress,
    StorageMigrationResult,
    StoragePathMigrationRecord,
} from '@shared/types/settings';
import { tokenManager } from './tokenManager';
import {
    assertDirectoryWritable,
    cleanupMigratedStorageSync,
    isSamePath,
    isSubPath,
    migrateStorageFiles,
    scanStorageDirectory,
    validateTargetDirectory,
} from './storageMigrator';

const MAX_PATH_MIGRATION_RECORDS = 10;

/**
 * 设置管理器
 * 负责应用设置的读写以及与本地文件系统相关的操作（路径选择、迁移清理、文件下载、文件定位等）
 */
class SettingManager {
    // 跟踪正在进行的下载请求以便取消
    private activeDownloads = new Map<string, http.ClientRequest>();
    private storagePath = '';
    private pendingStoragePath: string | null = null;
    private pendingDestRecord: PendingStorageCleanupItem | null = null;
    private isMigrating = false;
    private restartHandler: ((beforeRelaunch?: () => void) => void) | null = null;
    private checkpointHandler: (() => Promise<void>) | null = null;

    setRestartHandler(handler: (beforeRelaunch?: () => void) => void): void {
        this.restartHandler = handler;
    }

    setCheckpointHandler(handler: () => Promise<void>): void {
        this.checkpointHandler = handler;
    }

    init(): void {
        this.pendingStoragePath = null;
        this.pendingDestRecord = null;

        const customPath = storage.get<string>(StorageKeys.CUSTOM_RESOURCE_PATH);
        if (customPath && fs.existsSync(customPath)) {
            try {
                // 测试是否可写
                fs.accessSync(customPath, fs.constants.R_OK | fs.constants.W_OK);
                this.storagePath = customPath;
            } catch (err) {
                console.error('[SettingManager] Custom resource path has no read/write access, falling back to default:', err);
                this.storagePath = path.join(app.getPath('userData'), `${APP_CONSTANTS.ApplicationName}Resources`);
            }
        } else {
            // 回退默认路径：用户数据目录下
            this.storagePath = path.join(app.getPath('userData'), `${APP_CONSTANTS.ApplicationName}Resources`);
        }

        // 在打开数据库及文件缓存之前执行挂起的旧目录清理（适用于用户选择「稍后重启」）
        this.runPendingStorageCleanup();
    }

    /**
     * 执行挂起的旧存储目录文件清理。
     * @param targetProtectedPath 立即重启场景下传入即将切换的新目录；启动阶段留空则同时保护当前生效目录与配置目录。
     */
    runPendingStorageCleanup(targetProtectedPath?: string): void {
        const items = storage.get<PendingStorageCleanupItem[]>(StorageKeys.PENDING_STORAGE_CLEANUP) ?? [];
        if (!Array.isArray(items) || items.length === 0) return;

        const configuredPath = storage.get<string>(StorageKeys.CUSTOM_RESOURCE_PATH);
        const protectedPaths = targetProtectedPath
            ? [targetProtectedPath]
            : [this.storagePath, ...(configuredPath ? [configuredPath] : [])];

        const remaining: PendingStorageCleanupItem[] = [];
        for (const item of items) {
            try {
                const leftover = cleanupMigratedStorageSync(item, protectedPaths);
                if (leftover) {
                    remaining.push(leftover);
                }
            } catch (err) {
                console.error('[SettingManager] Cleanup old storage failed:', item?.dir, err);
                remaining.push(item);
            }
        }

        if (remaining.length === 0) {
            storage.delete(StorageKeys.PENDING_STORAGE_CLEANUP);
        } else {
            storage.set(StorageKeys.PENDING_STORAGE_CLEANUP, remaining);
        }
    }

    /**
     * 获取当前资源存储根路径
     */
    getStoragePath(): string {
        return this.storagePath;
    }

    /**
     * 获取当前存储目录详情（路径、待重启状态与占用统计）
     */
    async getStorageInfo(): Promise<StorageInfo> {
        const activePath = this.storagePath;
        const configuredPath = this.pendingStoragePath
            || storage.get<string>(StorageKeys.CUSTOM_RESOURCE_PATH)
            || activePath;
        const pendingRestart = !isSamePath(activePath, configuredPath);
        const stats = await scanStorageDirectory(activePath);

        return {
            activePath,
            configuredPath,
            pendingRestart,
            totalBytes: stats.totalBytes,
            fileCount: stats.fileCount,
        };
    }

    /**
     * 弹出目录选择对话框并将当前存储目录下的文件迁移到新位置
     */
    async selectStoragePath(
        browserWindow: BrowserWindow,
        onProgress?: (progress: StorageMigrationProgress) => void
    ): Promise<StorageMigrationResult> {
        if (this.isMigrating) {
            throw new Error('正在迁移存储目录，请等待当前迁移完成');
        }

        const currentConfiguredPath = this.pendingStoragePath || this.storagePath;
        const result = await dialog.showOpenDialog(browserWindow, {
            title: '选择资源存储路径',
            defaultPath: currentConfiguredPath,
            properties: ['openDirectory', 'createDirectory'],
            message: '请选择一个新的文件夹作为资源存储路径',
        });

        if (result.canceled || result.filePaths.length === 0) {
            return {
                status: 'canceled',
                sourcePath: this.storagePath,
                targetPath: '',
                copiedFiles: 0,
                totalBytes: 0,
            };
        }

        const selectedPath = path.resolve(result.filePaths[0]);

        // 选中的位置与当前配置位置完全一致，直接成功无需迁移
        if (isSamePath(selectedPath, currentConfiguredPath)) {
            return {
                status: 'same',
                sourcePath: this.storagePath,
                targetPath: currentConfiguredPath,
                copiedFiles: 0,
                totalBytes: 0,
            };
        }

        // 若此前刚迁移到 B 且尚未重启，用户又改回正在使用的源目录 A，则撤销挂起状态并清理临时拷贝
        if (this.pendingStoragePath && isSamePath(selectedPath, this.storagePath)) {
            const revertedFrom = this.pendingStoragePath;
            if (this.pendingDestRecord) {
                cleanupMigratedStorageSync(this.pendingDestRecord, [this.storagePath]);
            }
            storage.set(StorageKeys.CUSTOM_RESOURCE_PATH, this.storagePath);

            const cleanupList = storage.get<PendingStorageCleanupItem[]>(StorageKeys.PENDING_STORAGE_CLEANUP) ?? [];
            const filteredCleanup = cleanupList.filter((item) => !isSamePath(item.dir, this.storagePath));
            if (filteredCleanup.length === 0) {
                storage.delete(StorageKeys.PENDING_STORAGE_CLEANUP);
            } else {
                storage.set(StorageKeys.PENDING_STORAGE_CLEANUP, filteredCleanup);
            }

            const migrations = storage.get<StoragePathMigrationRecord[]>(StorageKeys.STORAGE_PATH_MIGRATIONS) ?? [];
            const filteredMigrations = migrations.filter(
                (m) => !(isSamePath(m.from, this.storagePath) && isSamePath(m.to, revertedFrom) && (m.appliedUsers?.length ?? 0) === 0)
            );
            if (filteredMigrations.length === 0) {
                storage.delete(StorageKeys.STORAGE_PATH_MIGRATIONS);
            } else {
                storage.set(StorageKeys.STORAGE_PATH_MIGRATIONS, filteredMigrations);
            }

            this.pendingStoragePath = null;
            this.pendingDestRecord = null;

            return {
                status: 'reverted',
                sourcePath: this.storagePath,
                targetPath: this.storagePath,
                copiedFiles: 0,
                totalBytes: 0,
            };
        }

        validateTargetDirectory(this.storagePath, selectedPath);
        if (
            this.pendingStoragePath
            && (isSubPath(this.pendingStoragePath, selectedPath) || isSubPath(selectedPath, this.pendingStoragePath))
        ) {
            throw new Error('所选目录与待生效的目标存储目录存在包含关系，请先重启或选择其他目录');
        }

        await assertDirectoryWritable(selectedPath);

        this.isMigrating = true;
        try {
            const migrateResult = await migrateStorageFiles({
                sourceDir: this.storagePath,
                targetDir: selectedPath,
                checkpointDb: this.checkpointHandler ?? undefined,
                onProgress,
            });

            // 若用户之前迁往 B 尚未重启，现在改迁往 C，先顺手清理上次尚未启用的 B 目录拷贝
            if (this.pendingDestRecord) {
                cleanupMigratedStorageSync(this.pendingDestRecord, [this.storagePath, selectedPath]);
            }

            storage.set(StorageKeys.CUSTOM_RESOURCE_PATH, selectedPath);

            // 记录旧目录待清理清单（立即重启或下次启动都会按清单清理，避免误删用户已有文件）
            const existingCleanup = storage.get<PendingStorageCleanupItem[]>(StorageKeys.PENDING_STORAGE_CLEANUP) ?? [];
            const nextCleanup: PendingStorageCleanupItem[] = [
                ...existingCleanup.filter((item) => !isSamePath(item.dir, this.storagePath)),
                {
                    dir: this.storagePath,
                    files: migrateResult.copiedFiles,
                    dbFiles: migrateResult.copiedDbFiles,
                },
            ];
            storage.set(StorageKeys.PENDING_STORAGE_CLEANUP, nextCleanup);

            // 记录本地路径重写规则，账号下次打开私有库时更新 chat_messages 中的 localPath/thumbnailUrl
            const existingMigrations = storage.get<StoragePathMigrationRecord[]>(StorageKeys.STORAGE_PATH_MIGRATIONS) ?? [];
            const nextMigrations: StoragePathMigrationRecord[] = [
                ...existingMigrations.filter(
                    (m) => !(isSamePath(m.from, this.storagePath) && (m.appliedUsers?.length ?? 0) === 0)
                ),
                {
                    from: this.storagePath,
                    to: selectedPath,
                    appliedUsers: [],
                },
            ].slice(-MAX_PATH_MIGRATION_RECORDS);
            storage.set(StorageKeys.STORAGE_PATH_MIGRATIONS, nextMigrations);

            this.pendingStoragePath = selectedPath;
            this.pendingDestRecord = {
                dir: selectedPath,
                files: migrateResult.copiedFiles,
                dbFiles: migrateResult.copiedDbFiles,
            };

            return {
                status: 'migrated',
                sourcePath: this.storagePath,
                targetPath: selectedPath,
                copiedFiles: migrateResult.copiedFiles.length,
                totalBytes: migrateResult.totalBytes,
            };
        } finally {
            this.isMigrating = false;
        }
    }

    /**
     * 立即重启应用并清理旧位置资源文件（需在关闭数据库之后调用 cleanup，避免 Windows 下文件句柄占用）
     */
    restartForStorageMigration(): void {
        if (this.isMigrating) {
            throw new Error('文件迁移尚未完成，暂时无法重启');
        }
        const nextPath = this.pendingStoragePath
            || storage.get<string>(StorageKeys.CUSTOM_RESOURCE_PATH)
            || this.storagePath;
        const doCleanup = () => this.runPendingStorageCleanup(nextPath);

        if (this.restartHandler) {
            this.restartHandler(doCleanup);
            return;
        }

        doCleanup();
        app.relaunch();
        app.exit(0);
    }

    /**
     * 使用系统默认程序打开本地文件
     * @throws 文件不存在或系统打开失败时抛出异常
     */
    async openFile(filePath: string): Promise<void> {
        if (!filePath) throw new Error('File path is required');
        if (!fs.existsSync(filePath)) throw new Error('File not found');
        const errorMsg = await shell.openPath(filePath);
        if (errorMsg) {
            throw new Error(errorMsg);
        }
    }

    /**
     * 在系统文件管理器中定位并高亮指定文件
     * @throws 文件不存在时抛出异常
     */
    showInFolder(filePath: string): void {
        if (!filePath) throw new Error('File path is required');
        if (!fs.existsSync(filePath)) throw new Error('File not found');
        shell.showItemInFolder(filePath);
    }

    /**
     * 检查本地文件是否存在
     */
    fileExists(filePath: string): boolean {
        if (!filePath) return false;
        return fs.existsSync(filePath);
    }

    /**
     * 下载文件到本地 files 目录，自动处理同名冲突
     * @param url        带签名的下载地址
     * @param fileName   期望的文件名（含扩展名）
     * @param onProgress 进度回调，参数为 0-100 的整数
     * @param downloadId 可选的下载ID，用于取消下载
     * @returns 最终保存的绝对路径
     */
    async downloadFile(
        url: string,
        fileName: string,
        onProgress?: (percent: number) => void,
        downloadId?: string
    ): Promise<string> {
        if (!url || !fileName) throw new Error('url and fileName are required');

        const basePath = this.storagePath;
        const userId = tokenManager.getCurrentUserID();
        const dir = path.join(basePath, (userId ? userId.toString() : 'shared'), 'files');

        // 确保目录存在
        if (!fs.existsSync(dir)) {
            fs.mkdirSync(dir, { recursive: true });
        }

        // 同名冲突处理：foo.mp4 → foo (1).mp4 → foo (2).mp4 ...
        const ext = path.extname(fileName);
        const base = path.basename(fileName, ext);
        let savePath = path.join(dir, fileName);
        let counter = 1;
        while (fs.existsSync(savePath)) {
            savePath = path.join(dir, `${base} (${counter++})${ext}`);
        }

        // 使用 Node.js 原生 https/http 下载
        const protocol = url.startsWith('https') ? https : http;
        await new Promise<void>((resolve, reject) => {
            const file = fs.createWriteStream(savePath);
            const request = protocol.get(url, (response: any) => {
                const totalLength = parseInt(response.headers['content-length'] || '0', 10);
                let downloaded = 0;
                let lastProgressEmitAt = Date.now();
                let lastReportedPercent = -1;

                response.on('data', (chunk: Buffer) => {
                    downloaded += chunk.length;
                    if (onProgress && totalLength > 0) {
                        const now = Date.now();
                        if (now - lastProgressEmitAt >= APP_CONSTANTS.downloadProgressIntervalMs) {
                            const percent = Math.round((downloaded / totalLength) * 100);
                            lastProgressEmitAt = now;
                            if (percent !== lastReportedPercent) {
                                lastReportedPercent = percent;
                                onProgress(percent);
                            }
                        }
                    }
                });

                response.pipe(file);
                file.on('finish', () => {
                    if (onProgress && totalLength > 0 && lastReportedPercent < 100) {
                        onProgress(100);
                    }
                    file.close();
                    if (downloadId) this.activeDownloads.delete(downloadId);
                    resolve();
                });
                file.on('error', (err: Error) => {
                    if (downloadId) this.activeDownloads.delete(downloadId);
                    fs.unlink(savePath, () => { });
                    reject(err);
                });
            }).on('error', (err: Error) => {
                if (downloadId) this.activeDownloads.delete(downloadId);
                fs.unlink(savePath, () => { });
                reject(err);
            });

            if (downloadId) {
                this.activeDownloads.set(downloadId, request as http.ClientRequest);
            }
        });

        return savePath;
    }

    /**
     * 取消正在进行的下载
     * @param downloadId 下载ID
     */
    cancelDownload(downloadId: string): void {
        const request = this.activeDownloads.get(downloadId);
        if (request) {
            request.destroy(new Error(APP_CONSTANTS.ERR_DOWNLOAD_CANCELLED));
            this.activeDownloads.delete(downloadId);
            console.log(`[SettingManager] Download ${downloadId} cancelled.`);
        }
    }
}

export const settingManager = new SettingManager();
export default settingManager;
