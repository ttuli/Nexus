import * as fs from 'fs';
import * as path from 'path';
import type {
    PendingStorageCleanupItem,
    StorageMigrationProgress,
} from '@shared/types/settings';

const STREAM_COPY_THRESHOLD_BYTES = 2 * 1024 * 1024;
const STREAM_HIGH_WATER_MARK = 256 * 1024;
const DISK_SPACE_BUFFER_BYTES = 16 * 1024 * 1024;
const DEFAULT_PROGRESS_INTERVAL_MS = 60;
const WRITE_PROBE_PREFIX = '.nexus-write-probe-';

export interface ScannedFile {
    relPath: string;
    absPath: string;
    size: number;
}

export interface ScanStorageDirectoryOptions {
    /** 扫描时需要跳过的子目录绝对路径列表（如固定数据库目录） */
    excludeDirs?: string[];
}

export interface MigrateStorageFilesOptions {
    sourceDir: string;
    targetDir: string;
    excludeDirs?: string[];
    onProgress?: (progress: StorageMigrationProgress) => void;
    progressIntervalMs?: number;
}

export interface MigrateStorageFilesResult {
    copiedFiles: string[];
    copiedDbFiles: string[];
    totalBytes: number;
}

function getPathModule(platform: NodeJS.Platform) {
    return platform === 'win32' ? path.win32 : path.posix;
}

function trimTrailingSeparator(resolvedPath: string, pathMod: typeof path.win32 | typeof path.posix): string {
    const parsedRoot = pathMod.parse(resolvedPath).root;
    if (resolvedPath === parsedRoot) return resolvedPath;
    return resolvedPath.replace(/[\\/]+$/, '');
}

/**
 * 规范化路径用于等值与包含关系比较（Windows 忽略大小写并去除末尾分隔符）
 */
export function normalizePathForCompare(targetPath: string, platform: NodeJS.Platform = process.platform): string {
    if (!targetPath) return '';
    const pathMod = getPathModule(platform);
    const resolved = trimTrailingSeparator(pathMod.resolve(targetPath), pathMod);
    return platform === 'win32' ? resolved.toLowerCase() : resolved;
}

export function isSamePath(a: string, b: string, platform: NodeJS.Platform = process.platform): boolean {
    if (!a || !b) return false;
    return normalizePathForCompare(a, platform) === normalizePathForCompare(b, platform);
}

/**
 * 判断 childDir 是否严格位于 parentDir 内部
 */
export function isSubPath(parentDir: string, childDir: string, platform: NodeJS.Platform = process.platform): boolean {
    const normParent = normalizePathForCompare(parentDir, platform);
    const normChild = normalizePathForCompare(childDir, platform);
    if (!normParent || !normChild || normParent === normChild) return false;

    const pathMod = getPathModule(platform);
    const rel = pathMod.relative(normParent, normChild);
    return rel !== '' && !rel.startsWith('..') && !pathMod.isAbsolute(rel);
}

export function isRootPath(targetPath: string, platform: NodeJS.Platform = process.platform): boolean {
    if (!targetPath) return false;
    const pathMod = getPathModule(platform);
    const resolved = pathMod.resolve(targetPath);
    const root = pathMod.parse(resolved).root;
    return normalizePathForCompare(resolved, platform) === normalizePathForCompare(root, platform);
}

/**
 * 判断文件名是否属于 SQLite 数据库主文件、WAL/SHM 伴随文件或损坏归档文件。
 * 数据库已固定存放于应用安装目录下，不再纳入媒体资源缓存扫描与迁移。
 */
export function isSqliteDatabaseFile(fileName: string): boolean {
    const lower = fileName.toLowerCase();
    return (
        lower.endsWith('.db')
        || lower.endsWith('-wal')
        || lower.endsWith('-shm')
        || lower.includes('.db.orphan-')
    );
}

/**
 * 若 filePath 位于 fromDir 内部，将其目录前缀替换为 toDir 并保留子路径原始大小写；否则原样返回。
 */
export function rewritePathPrefix(
    filePath: string,
    fromDir: string,
    toDir: string,
    platform: NodeJS.Platform = process.platform
): string {
    if (!filePath || !fromDir || !toDir) return filePath;
    // URL（如 localcache://、https://）不参与本地目录前缀替换
    if (/^[a-zA-Z][a-zA-Z\d+\-.]*:\/\//.test(filePath)) return filePath;
    if (!isSubPath(fromDir, filePath, platform)) return filePath;

    const pathMod = getPathModule(platform);
    const resolvedFrom = trimTrailingSeparator(pathMod.resolve(fromDir), pathMod);
    const resolvedFile = pathMod.resolve(filePath);
    const parsedFromRoot = pathMod.parse(resolvedFrom).root;
    const prefixLen = resolvedFrom === parsedFromRoot ? resolvedFrom.length : resolvedFrom.length + 1;
    const rel = resolvedFile.slice(prefixLen);
    return pathMod.join(toDir, rel);
}

/**
 * 校验迁移目标目录：同路径返回 'same'，允许迁移返回 'ok'，不合法直接抛中文提示。
 */
export function validateTargetDirectory(
    sourceDir: string,
    targetDir: string,
    platform: NodeJS.Platform = process.platform
): 'same' | 'ok' {
    if (isSamePath(sourceDir, targetDir, platform)) {
        return 'same';
    }
    if (isRootPath(targetDir, platform)) {
        throw new Error('不能选择磁盘根目录作为资源存储路径，请选择一个具体文件夹');
    }
    if (isSubPath(sourceDir, targetDir, platform)) {
        throw new Error('目标目录不能位于当前存储目录内部，请重新选择');
    }
    if (isSubPath(targetDir, sourceDir, platform)) {
        throw new Error('当前存储目录位于所选目录内部，请重新选择');
    }
    return 'ok';
}

/**
 * 同步探测目录是否可创建且具备真实读写权限（用于启动期快速判定安装目录 db 子文件夹是否可写）
 */
export function isDirectoryWritableSync(dirPath: string): boolean {
    if (!dirPath) return false;
    const probePath = path.join(dirPath, `${WRITE_PROBE_PREFIX}${process.pid}-${Date.now()}`);
    try {
        fs.mkdirSync(dirPath, { recursive: true });
        fs.accessSync(dirPath, fs.constants.R_OK | fs.constants.W_OK);
        fs.writeFileSync(probePath, 'ok');
        fs.unlinkSync(probePath);
        return true;
    } catch {
        try {
            if (fs.existsSync(probePath)) fs.unlinkSync(probePath);
        } catch {
            // 忽略探针清理错误
        }
        return false;
    }
}

/**
 * 校验目录存在且具备真实读写权限（额外执行一次临时文件写入探测，防止 Windows ACL 误判）
 */
export async function assertDirectoryWritable(dirPath: string): Promise<void> {
    try {
        await fs.promises.mkdir(dirPath, { recursive: true });
        await fs.promises.access(dirPath, fs.constants.R_OK | fs.constants.W_OK);
        const probePath = path.join(dirPath, `${WRITE_PROBE_PREFIX}${process.pid}-${Date.now()}`);
        await fs.promises.writeFile(probePath, 'ok');
        await fs.promises.unlink(probePath);
    } catch {
        throw new Error('所选目录没有读写权限，请重新选择');
    }
}

/**
 * 检查目标目录所在磁盘是否有足够可用空间
 */
export async function assertEnoughDiskSpace(targetDir: string, requiredBytes: number): Promise<void> {
    if (requiredBytes <= 0 || typeof fs.promises.statfs !== 'function') return;
    try {
        const stats = await fs.promises.statfs(targetDir);
        const availableBytes = Number(stats.bavail) * Number(stats.bsize);
        if (Number.isFinite(availableBytes) && availableBytes < requiredBytes + DISK_SPACE_BUFFER_BYTES) {
            throw new Error('目标磁盘可用空间不足，请清理空间或选择其他磁盘');
        }
    } catch (err: any) {
        if (err?.message?.includes('可用空间不足')) {
            throw err;
        }
        // 部分虚拟文件系统/旧平台不支持 statfs，忽略检查继续
    }
}

/**
 * 递归扫描资源存储目录（仅统计图片、视频、接收文件等媒体资源缓存，跳过符号链接、写探针及 SQLite 数据库文件）
 */
export async function scanStorageDirectory(
    dirPath: string,
    options?: ScanStorageDirectoryOptions
): Promise<{ files: ScannedFile[]; totalBytes: number; fileCount: number }> {
    if (!dirPath || !fs.existsSync(dirPath)) {
        return { files: [], totalBytes: 0, fileCount: 0 };
    }

    const excludeDirs = (options?.excludeDirs ?? []).filter(Boolean);
    const files: ScannedFile[] = [];
    let totalBytes = 0;

    async function walk(currentDir: string, relPrefix: string): Promise<void> {
        const entries = await fs.promises.readdir(currentDir, { withFileTypes: true });
        for (const entry of entries) {
            if (entry.isSymbolicLink()) continue;

            const name = entry.name;
            if (name.startsWith(WRITE_PROBE_PREFIX)) continue;

            const absPath = path.join(currentDir, name);
            const relPath = relPrefix ? path.join(relPrefix, name) : name;

            if (entry.isDirectory()) {
                if (excludeDirs.some((ex) => isSamePath(absPath, ex))) continue;
                await walk(absPath, relPath);
                continue;
            }
            if (!entry.isFile()) continue;

            // 数据库文件已剥离至独立固定目录，不计入资源缓存统计或迁移
            if (isSqliteDatabaseFile(name)) continue;

            const stat = await fs.promises.stat(absPath);
            files.push({
                relPath,
                absPath,
                size: stat.size,
            });
            totalBytes += stat.size;
        }
    }

    await walk(dirPath, '');
    return { files, totalBytes, fileCount: files.length };
}

/**
 * 统计固定数据库目录下的数据库文件总占用字节数（含 .db 主文件及活跃 -wal 日志）
 */
export async function scanDatabaseDirectoryBytes(dbDir: string): Promise<number> {
    if (!dbDir || !fs.existsSync(dbDir)) return 0;

    let totalBytes = 0;
    async function walk(currentDir: string): Promise<void> {
        const entries = await fs.promises.readdir(currentDir, { withFileTypes: true });
        for (const entry of entries) {
            if (entry.isSymbolicLink()) continue;
            const name = entry.name;
            if (name.startsWith(WRITE_PROBE_PREFIX)) continue;

            const absPath = path.join(currentDir, name);
            if (entry.isDirectory()) {
                await walk(absPath);
                continue;
            }
            if (!entry.isFile()) continue;

            const lower = name.toLowerCase();
            if (lower.endsWith('.db') || lower.endsWith('-wal')) {
                const stat = await fs.promises.stat(absPath);
                totalBytes += stat.size;
            }
        }
    }

    await walk(dbDir);
    return totalBytes;
}

function moveFileCrossDeviceSync(src: string, dest: string): void {
    const destParent = path.dirname(dest);
    if (!fs.existsSync(destParent)) {
        fs.mkdirSync(destParent, { recursive: true });
    }
    try {
        fs.renameSync(src, dest);
    } catch (err: any) {
        if (err?.code !== 'EXDEV') throw err;
        const tempDest = `${dest}.migrating-${process.pid}-${Date.now()}`;
        try {
            fs.copyFileSync(src, tempDest);
            fs.renameSync(tempDest, dest);
            fs.unlinkSync(src);
        } catch (copyErr) {
            try {
                if (fs.existsSync(tempDest)) fs.unlinkSync(tempDest);
            } catch {
                // 忽略临时文件清理异常
            }
            throw copyErr;
        }
    }
}

function migrateSingleDbGroupSync(srcDbPath: string, destDbPath: string): boolean {
    if (!fs.existsSync(srcDbPath)) return false;
    // 目标位置已有同名数据库时不覆盖，保护新目录已落盘数据
    if (fs.existsSync(destDbPath)) return false;

    moveFileCrossDeviceSync(srcDbPath, destDbPath);

    for (const suffix of ['-wal', '-shm']) {
        const srcCompanion = `${srcDbPath}${suffix}`;
        const destCompanion = `${destDbPath}${suffix}`;
        if (!fs.existsSync(srcCompanion)) continue;
        try {
            const stat = fs.statSync(srcCompanion);
            // 仅搬运非空 -wal，确保上次异常退出尚未 checkpoint 的日志页不丢失；空伴随文件与 -shm 直接清理
            if (suffix === '-wal' && stat.size > 0 && !fs.existsSync(destCompanion)) {
                moveFileCrossDeviceSync(srcCompanion, destCompanion);
            } else {
                fs.unlinkSync(srcCompanion);
            }
        } catch {
            // 忽略伴随文件处理异常
        }
    }

    return true;
}

/**
 * 启动期旧库平滑迁移（在打开任何 SQLite 连接前同步调用）：
 * 将旧版混放在资源目录（sourceResourceDir）下的 shared.db 及各账号 {userId}/{userId}.db
 * 自动迁入独立固定的数据库目录（targetDbDir），不影响同目录下的图片/视频/文件缓存。
 *
 * @returns 本次成功迁移的 .db 主文件数量
 */
export function migrateLegacyDatabasesSync(
    sourceResourceDir: string,
    targetDbDir: string,
    sharedDbFileName: string = 'shared.db'
): number {
    if (
        !sourceResourceDir
        || !targetDbDir
        || isSamePath(sourceResourceDir, targetDbDir)
        || !fs.existsSync(sourceResourceDir)
    ) {
        return 0;
    }

    let migratedCount = 0;

    try {
        if (!fs.existsSync(targetDbDir)) {
            fs.mkdirSync(targetDbDir, { recursive: true });
        }

        // 1. 迁移跨账号共享库 shared.db
        const srcShared = path.join(sourceResourceDir, sharedDbFileName);
        const destShared = path.join(targetDbDir, sharedDbFileName);
        if (migrateSingleDbGroupSync(srcShared, destShared)) {
            migratedCount += 1;
        }

        // 2. 迁移各账号私有库 {userId}/{userId}.db
        const entries = fs.readdirSync(sourceResourceDir, { withFileTypes: true });
        for (const entry of entries) {
            if (!entry.isDirectory() || entry.isSymbolicLink()) continue;
            if (!/^\d+$/.test(entry.name)) continue;

            const userId = entry.name;
            const srcUserDir = path.join(sourceResourceDir, userId);
            const srcUserDb = path.join(srcUserDir, `${userId}.db`);
            const destUserDb = path.join(targetDbDir, userId, `${userId}.db`);

            if (migrateSingleDbGroupSync(srcUserDb, destUserDb)) {
                migratedCount += 1;
                try {
                    // 若该账号原目录下无任何缓存/下载文件，顺手清理空目录
                    fs.rmdirSync(srcUserDir);
                } catch {
                    // 含有 cache/files 等资源子目录时自然保留
                }
            }
        }
    } catch (err) {
        console.error('[storageMigrator] migrateLegacyDatabasesSync error:', err);
    }

    return migratedCount;
}

async function copyFileStreamWithProgress(
    src: string,
    dest: string,
    onChunk: (bytes: number) => void
): Promise<void> {
    await new Promise<void>((resolve, reject) => {
        const readStream = fs.createReadStream(src, { highWaterMark: STREAM_HIGH_WATER_MARK });
        const writeStream = fs.createWriteStream(dest);
        let settled = false;

        const fail = (err: unknown) => {
            if (settled) return;
            settled = true;
            readStream.destroy();
            writeStream.destroy();
            reject(err);
        };

        readStream.on('data', (chunk: string | Buffer) => {
            onChunk(typeof chunk === 'string' ? Buffer.byteLength(chunk) : chunk.length);
        });
        readStream.on('error', fail);
        writeStream.on('error', fail);
        writeStream.on('finish', () => {
            if (settled) return;
            settled = true;
            resolve();
        });

        readStream.pipe(writeStream);
    });
}

function rollbackCopiedFiles(createdFiles: string[], createdDirs: string[]): void {
    for (let i = createdFiles.length - 1; i >= 0; i--) {
        try {
            if (fs.existsSync(createdFiles[i])) {
                fs.unlinkSync(createdFiles[i]);
            }
        } catch {
            // 忽略回滚清理错误
        }
    }
    const sortedDirs = [...createdDirs].sort((a, b) => b.length - a.length);
    for (const dir of sortedDirs) {
        try {
            fs.rmdirSync(dir);
        } catch {
            // 目录非空时保留已有内容
        }
    }
}

async function ensureDestDir(
    destDir: string,
    createdDirs: string[]
): Promise<void> {
    if (fs.existsSync(destDir)) return;
    const firstCreated = await fs.promises.mkdir(destDir, { recursive: true });
    if (firstCreated) {
        // 记录从 firstCreated 到 destDir 的每一级新建目录，回滚时自深到浅清理
        let cursor = destDir;
        while (cursor && normalizePathForCompare(cursor) !== normalizePathForCompare(path.dirname(cursor))) {
            createdDirs.push(cursor);
            if (isSamePath(cursor, firstCreated)) break;
            cursor = path.dirname(cursor);
        }
    }
}

/**
 * 将 sourceDir 下的所有媒体资源与下载文件拷贝到 targetDir，并实时汇报进度（不含 SQLite 数据库文件）。
 * 任一步骤失败会安全回滚本次新写入的目标文件，不会影响源目录或目标目录原有文件。
 */
export async function migrateStorageFiles(
    options: MigrateStorageFilesOptions
): Promise<MigrateStorageFilesResult> {
    const {
        sourceDir,
        targetDir,
        excludeDirs,
        onProgress,
        progressIntervalMs = DEFAULT_PROGRESS_INTERVAL_MS,
    } = options;

    const emit = (progress: StorageMigrationProgress) => {
        onProgress?.(progress);
    };

    emit({
        phase: 'scanning',
        sourcePath: sourceDir,
        targetPath: targetDir,
        copiedFiles: 0,
        totalFiles: 0,
        copiedBytes: 0,
        totalBytes: 0,
        percent: 0,
        currentFile: '',
    });

    const scan = await scanStorageDirectory(sourceDir, { excludeDirs });
    await assertEnoughDiskSpace(targetDir, scan.totalBytes);

    let copiedFilesCount = 0;
    let copiedBytes = 0;
    const totalBytes = scan.totalBytes;
    const totalFiles = scan.fileCount;
    let lastProgressAt = 0;

    const copiedRelFiles: string[] = [];
    const createdDestFiles: string[] = [];
    const createdDestDirs: string[] = [];

    const emitCopying = (currentFile: string, force = false) => {
        const now = Date.now();
        if (!force && now - lastProgressAt < progressIntervalMs) return;
        lastProgressAt = now;

        const rawPercent = totalBytes > 0
            ? Math.floor((copiedBytes / totalBytes) * 100)
            : (totalFiles > 0 ? Math.floor((copiedFilesCount / totalFiles) * 100) : 0);

        emit({
            phase: 'copying',
            sourcePath: sourceDir,
            targetPath: targetDir,
            copiedFiles: copiedFilesCount,
            totalFiles,
            copiedBytes: Math.min(copiedBytes, totalBytes),
            totalBytes,
            percent: Math.min(99, Math.max(0, rawPercent)),
            currentFile,
        });
    };

    try {
        for (const file of scan.files) {
            const destPath = path.join(targetDir, file.relPath);
            await ensureDestDir(path.dirname(destPath), createdDestDirs);

            const existedBefore = fs.existsSync(destPath);
            emitCopying(file.relPath);

            if (!existedBefore) {
                createdDestFiles.push(destPath);
            }

            if (file.size > STREAM_COPY_THRESHOLD_BYTES) {
                let deltaAccum = 0;
                await copyFileStreamWithProgress(file.absPath, destPath, (chunkBytes) => {
                    copiedBytes += chunkBytes;
                    deltaAccum += chunkBytes;
                    if (deltaAccum >= STREAM_HIGH_WATER_MARK) {
                        deltaAccum = 0;
                        emitCopying(file.relPath);
                    }
                });
            } else {
                await fs.promises.copyFile(file.absPath, destPath);
                copiedBytes += file.size;
            }

            copiedFilesCount += 1;
            copiedRelFiles.push(file.relPath);
            emitCopying(file.relPath);
        }

        emit({
            phase: 'finalizing',
            sourcePath: sourceDir,
            targetPath: targetDir,
            copiedFiles: copiedFilesCount,
            totalFiles,
            copiedBytes: Math.min(copiedBytes, totalBytes),
            totalBytes,
            percent: totalFiles > 0 ? Math.min(99, Math.max(90, Math.floor((copiedBytes / Math.max(totalBytes, 1)) * 100))) : 95,
            currentFile: '',
        });

        emit({
            phase: 'done',
            sourcePath: sourceDir,
            targetPath: targetDir,
            copiedFiles: copiedFilesCount,
            totalFiles,
            copiedBytes: totalBytes,
            totalBytes,
            percent: 100,
            currentFile: '',
        });

        return {
            copiedFiles: copiedRelFiles,
            copiedDbFiles: [],
            totalBytes,
        };
    } catch (err) {
        rollbackCopiedFiles(createdDestFiles, createdDestDirs);
        emit({
            phase: 'error',
            sourcePath: sourceDir,
            targetPath: targetDir,
            copiedFiles: copiedFilesCount,
            totalFiles,
            copiedBytes,
            totalBytes,
            percent: 0,
            currentFile: '',
        });
        throw err;
    }
}

/**
 * 同步清理已迁移到新目录的旧目录文件（仅删除迁移清单内文件，随后裁剪空目录）。
 * 若个别文件因被外部占用导致删除失败，返回剩余未删除项以便下次启动继续清理；全部清理完成则返回 null。
 */
export function cleanupMigratedStorageSync(
    item: PendingStorageCleanupItem,
    protectedPaths: string[],
    platform: NodeJS.Platform = process.platform
): PendingStorageCleanupItem | null {
    if (!item?.dir || !fs.existsSync(item.dir)) {
        return null;
    }

    const validProtected = protectedPaths.filter(Boolean);
    for (const protectedPath of validProtected) {
        if (
            isSamePath(item.dir, protectedPath, platform)
            || isSubPath(item.dir, protectedPath, platform)
            || isSubPath(protectedPath, item.dir, platform)
        ) {
            // 安全保护：待清理目录与受保护目录重叠时直接跳过
            return null;
        }
    }

    const dbSet = new Set(item.dbFiles ?? []);
    const remainingFiles: string[] = [];
    const remainingDbFiles: string[] = [];
    const touchedDirs = new Set<string>();

    const collectParentsUpToRoot = (fileAbsPath: string) => {
        let dir = path.dirname(fileAbsPath);
        while (dir && !isSamePath(dir, item.dir, platform) && isSubPath(item.dir, dir, platform)) {
            touchedDirs.add(dir);
            dir = path.dirname(dir);
        }
    };

    const tryUnlinkRel = (relPath: string): boolean => {
        const fullPath = path.join(item.dir, relPath);
        if (!isSubPath(item.dir, fullPath, platform)) {
            return true;
        }
        collectParentsUpToRoot(fullPath);
        if (!fs.existsSync(fullPath)) {
            return true;
        }
        try {
            fs.unlinkSync(fullPath);
            return true;
        } catch (err: any) {
            if (err?.code === 'ENOENT') return true;
            return false;
        }
    };

    for (const relPath of item.files ?? []) {
        // 安全保护：绝不在资源清理流程中删除任何 SQLite 数据库文件
        if (isSqliteDatabaseFile(path.basename(relPath))) continue;

        const deleted = tryUnlinkRel(relPath);
        if (!deleted) {
            remainingFiles.push(relPath);
            if (dbSet.has(relPath)) {
                remainingDbFiles.push(relPath);
            }
        }
    }

    // 自最深层子目录开始裁剪空目录（rmdirSync 仅在空目录时成功，自然保护非空或用户自建文件）
    const sortedDirs = [...touchedDirs].sort((a, b) => b.length - a.length);
    for (const dir of sortedDirs) {
        try {
            fs.rmdirSync(dir);
        } catch {
            // 目录非空或占用，跳过
        }
    }

    try {
        fs.rmdirSync(item.dir);
    } catch {
        // 旧根目录非空（可能存在用户自建文件或未删除文件），安全保留
    }

    if (remainingFiles.length === 0) {
        return null;
    }

    return {
        dir: item.dir,
        files: remainingFiles,
        dbFiles: remainingDbFiles,
    };
}
