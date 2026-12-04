/**
 * 设置页与资源存储迁移相关类型
 */

export interface StorageInfo {
    /** 当前进程正在使用的存储根目录 */
    activePath: string;
    /** 已持久化配置的新存储根目录（若待重启生效，可能与 activePath 不同） */
    configuredPath: string;
    /** 是否已迁移并等待重启切换 */
    pendingRestart: boolean;
    /** 当前活跃目录的资源总字节数 */
    totalBytes: number;
    /** 当前活跃目录的文件数量 */
    fileCount: number;
}

export type StorageMigrationPhase = 'scanning' | 'copying' | 'finalizing' | 'done' | 'error';

export interface StorageMigrationProgress {
    phase: StorageMigrationPhase;
    sourcePath: string;
    targetPath: string;
    copiedFiles: number;
    totalFiles: number;
    copiedBytes: number;
    totalBytes: number;
    percent: number;
    currentFile: string;
}

export type StorageMigrationStatus = 'canceled' | 'same' | 'migrated' | 'reverted';

export interface StorageMigrationResult {
    status: StorageMigrationStatus;
    sourcePath: string;
    targetPath: string;
    copiedFiles: number;
    totalBytes: number;
}

/**
 * 待清理的旧目录文件清单（只清理迁移拷贝过的文件及其 WAL/SHM 伴随文件，避免误删用户自建文件）
 */
export interface PendingStorageCleanupItem {
    dir: string;
    /** 相对 dir 的文件列表 */
    files: string[];
    /** 相对 dir 的 .db 文件列表，用于顺带清理 -wal / -shm */
    dbFiles: string[];
}

/**
 * 存储路径迁移记录：用于在账号打开私有库时重写 chat_messages 内的 localPath/thumbnailUrl 前缀
 */
export interface StoragePathMigrationRecord {
    from: string;
    to: string;
    appliedUsers: number[];
}
