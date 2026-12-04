import { describe, it, expect, beforeEach, afterEach } from '@jest/globals';
import * as fs from 'fs';
import * as fsp from 'fs/promises';
import * as os from 'os';
import * as path from 'path';
import {
    cleanupMigratedStorageSync,
    isRootPath,
    isSamePath,
    isSubPath,
    migrateStorageFiles,
    normalizePathForCompare,
    rewritePathPrefix,
    scanStorageDirectory,
    validateTargetDirectory,
} from '../electron/resource/storageMigrator';
import type { StorageMigrationProgress } from '@shared/types/settings';

describe('storageMigrator path utilities', () => {
    it('normalizes trailing slashes and Windows case differences', () => {
        expect(normalizePathForCompare('D:\\Nexus\\Resources\\', 'win32')).toBe('d:\\nexus\\resources');
        expect(isSamePath('D:\\Nexus\\Resources\\', 'd:\\nexus\\resources', 'win32')).toBe(true);
        expect(isSamePath('/var/nexus/', '/var/nexus', 'linux')).toBe(true);
        expect(isSamePath('D:\\Nexus', 'D:\\Nexus2', 'win32')).toBe(false);
    });

    it('detects root paths and strict parent-child relationships', () => {
        expect(isRootPath('C:\\', 'win32')).toBe(true);
        expect(isRootPath('/', 'linux')).toBe(true);
        expect(isRootPath('C:\\Nexus', 'win32')).toBe(false);

        expect(isSubPath('D:\\Nexus', 'D:\\Nexus\\cache\\a.bin', 'win32')).toBe(true);
        expect(isSubPath('D:\\Nexus', 'd:\\nexus\\123\\files', 'win32')).toBe(true);
        expect(isSubPath('D:\\Nexus', 'D:\\Nexus', 'win32')).toBe(false);
        expect(isSubPath('D:\\Nexus', 'D:\\Nexus2\\a.bin', 'win32')).toBe(false);
    });

    it('validates target directory rules cleanly', () => {
        expect(validateTargetDirectory('D:\\Nexus\\Data', 'd:\\nexus\\data\\', 'win32')).toBe('same');
        expect(validateTargetDirectory('D:\\Nexus\\Data', 'E:\\NexusData', 'win32')).toBe('ok');

        expect(() => validateTargetDirectory('D:\\Nexus\\Data', 'E:\\', 'win32')).toThrow('根目录');
        expect(() => validateTargetDirectory('D:\\Nexus\\Data', 'D:\\Nexus\\Data\\sub', 'win32')).toThrow('内部');
        expect(() => validateTargetDirectory('D:\\Nexus\\Data', 'D:\\Nexus', 'win32')).toThrow('内部');
    });

    it('rewrites local path prefixes without matching sibling directories or URLs', () => {
        expect(
            rewritePathPrefix('C:\\OldData\\1001\\files\\Doc.pdf', 'c:\\olddata\\', 'D:\\NewData', 'win32')
        ).toBe('D:\\NewData\\1001\\files\\Doc.pdf');

        // 不能误伤同名 prefix 的兄弟目录
        expect(
            rewritePathPrefix('C:\\OldData2\\1001\\files\\Doc.pdf', 'C:\\OldData', 'D:\\NewData', 'win32')
        ).toBe('C:\\OldData2\\1001\\files\\Doc.pdf');

        // 自定义缓存协议或网络 URL 原样保留
        expect(
            rewritePathPrefix('localcache://cache/shared/abc.bin', 'C:\\OldData', 'D:\\NewData', 'win32')
        ).toBe('localcache://cache/shared/abc.bin');
    });
});

describe('migrateStorageFiles & cleanupMigratedStorageSync', () => {
    let tmpRoot: string;
    let srcDir: string;
    let destDir: string;

    beforeEach(async () => {
        tmpRoot = await fsp.mkdtemp(path.join(os.tmpdir(), 'nexus-storage-migrator-'));
        srcDir = path.join(tmpRoot, 'src');
        destDir = path.join(tmpRoot, 'dest');
        await fsp.mkdir(srcDir, { recursive: true });
        await fsp.mkdir(destDir, { recursive: true });
    });

    afterEach(async () => {
        await fsp.rm(tmpRoot, { recursive: true, force: true });
    });

    it('handles empty or non-existent source directories gracefully', async () => {
        const missingDir = path.join(tmpRoot, 'missing');
        const events: StorageMigrationProgress[] = [];

        const res = await migrateStorageFiles({
            sourceDir: missingDir,
            targetDir: destDir,
            onProgress: (p) => events.push(p),
            progressIntervalMs: 0,
        });

        expect(res.copiedFiles).toEqual([]);
        expect(res.copiedDbFiles).toEqual([]);
        expect(res.totalBytes).toBe(0);
        expect(events[0].phase).toBe('scanning');
        expect(events[events.length - 1].phase).toBe('done');
        expect(events[events.length - 1].percent).toBe(100);
    });

    it('copies regular, large (>2MB), and db files with progress and WAL checkpoint handling', async () => {
        const subCache = path.join(srcDir, 'shared', 'cache');
        const userDir = path.join(srcDir, '10001');
        const filesDir = path.join(userDir, 'files');
        await fsp.mkdir(subCache, { recursive: true });
        await fsp.mkdir(filesDir, { recursive: true });

        const smallContent = Buffer.from('avatar-binary-content');
        await fsp.writeFile(path.join(subCache, 'a1.bin'), smallContent);

        // 大于 2MB 的文件走流式拷贝分支
        const largeSize = 2.5 * 1024 * 1024;
        const largeBuf = Buffer.alloc(largeSize, 0x5a);
        await fsp.writeFile(path.join(filesDir, 'video.mp4'), largeBuf);

        // 模拟 SQLite DB 及其 -wal / -shm 文件（同时目标端放一个过期 -wal/-shm 测试清理）
        const dbSrc = path.join(srcDir, 'shared.db');
        await fsp.writeFile(dbSrc, 'sqlite-initial');
        await fsp.writeFile(`${dbSrc}-wal`, 'wal-frames');
        await fsp.writeFile(`${dbSrc}-shm`, 'shm-index');

        const staleDestWal = path.join(destDir, 'shared.db-wal');
        const staleDestShm = path.join(destDir, 'shared.db-shm');
        await fsp.writeFile(staleDestWal, 'stale-wal');
        await fsp.writeFile(staleDestShm, 'stale-shm');

        const events: StorageMigrationProgress[] = [];
        let checkpointCalled = false;

        const res = await migrateStorageFiles({
            sourceDir: srcDir,
            targetDir: destDir,
            progressIntervalMs: 0,
            checkpointDb: async () => {
                checkpointCalled = true;
                // 模拟 wal_checkpoint(TRUNCATE)：把数据合入主库并清空 -wal
                await fsp.writeFile(dbSrc, 'sqlite-checkpointed-content');
                await fsp.writeFile(`${dbSrc}-wal`, '');
            },
            onProgress: (p) => events.push(p),
        });

        expect(checkpointCalled).toBe(true);
        expect(res.copiedFiles.length).toBe(3);
        expect(res.copiedDbFiles).toEqual(['shared.db']);

        // 验证拷贝内容完整性
        expect(await fsp.readFile(path.join(destDir, 'shared', 'cache', 'a1.bin'))).toEqual(smallContent);
        expect((await fsp.stat(path.join(destDir, '10001', 'files', 'video.mp4'))).size).toBe(largeSize);
        expect(await fsp.readFile(path.join(destDir, 'shared.db'), 'utf8')).toBe('sqlite-checkpointed-content');

        // 目标端过期的 -wal / -shm 应已被清理
        expect(fs.existsSync(staleDestWal)).toBe(false);
        expect(fs.existsSync(staleDestShm)).toBe(false);

        // 验证进度阶段与最终百分比
        const phases = events.map((e) => e.phase);
        expect(phases[0]).toBe('scanning');
        expect(phases).toContain('copying');
        expect(phases).toContain('finalizing');
        expect(phases[phases.length - 1]).toBe('done');
        expect(events[events.length - 1].percent).toBe(100);
    });

    it('rolls back newly created destination files on mid-copy failure without removing pre-existing files', async () => {
        await fsp.writeFile(path.join(srcDir, 'ok.txt'), 'hello');
        await fsp.writeFile(path.join(srcDir, 'shared.db'), 'db-bytes');

        // 目标目录预先有一个无关文件，失败回滚不能动它
        const preExisting = path.join(destDir, 'user-note.txt');
        await fsp.writeFile(preExisting, 'keep-me');

        const events: StorageMigrationProgress[] = [];
        await expect(
            migrateStorageFiles({
                sourceDir: srcDir,
                targetDir: destDir,
                progressIntervalMs: 0,
                checkpointDb: async () => {
                    throw new Error('simulated checkpoint failure');
                },
                onProgress: (p) => events.push(p),
            })
        ).rejects.toThrow('simulated checkpoint failure');

        expect(fs.existsSync(preExisting)).toBe(true);
        expect(fs.existsSync(path.join(destDir, 'ok.txt'))).toBe(false);
        expect(events[events.length - 1].phase).toBe('error');
    });

    it('cleans up only migrated files and empty directories while preserving unrelated files and protected dirs', async () => {
        const subDir = path.join(srcDir, '1001', 'cache');
        await fsp.mkdir(subDir, { recursive: true });
        await fsp.writeFile(path.join(subDir, 'c1.bin'), 'cache-1');
        await fsp.writeFile(path.join(srcDir, 'shared.db'), 'db-data');
        await fsp.writeFile(path.join(srcDir, 'shared.db-wal'), 'wal-data');
        await fsp.writeFile(path.join(srcDir, 'shared.db-shm'), 'shm-data');

        // 在旧目录下模拟一个用户自建的无关文件，清理时绝不能误删
        const customSubDir = path.join(srcDir, '1001', 'my-notes');
        await fsp.mkdir(customSubDir, { recursive: true });
        const unrelatedFile = path.join(customSubDir, 'personal.txt');
        await fsp.writeFile(unrelatedFile, 'important');

        const scan = await scanStorageDirectory(srcDir);
        const files = scan.files.map((f) => f.relPath);
        expect(files).toContain(path.join('1001', 'cache', 'c1.bin'));
        expect(files).toContain(path.join('1001', 'my-notes', 'personal.txt'));

        // 只清理迁移清单中的 c1.bin 与 shared.db（不包含 personal.txt）
        const leftover = cleanupMigratedStorageSync(
            {
                dir: srcDir,
                files: [path.join('1001', 'cache', 'c1.bin'), 'shared.db'],
                dbFiles: ['shared.db'],
            },
            [destDir]
        );

        expect(leftover).toBeNull();
        expect(fs.existsSync(path.join(subDir, 'c1.bin'))).toBe(false);
        expect(fs.existsSync(subDir)).toBe(false); // 已变空的 cache 子目录被裁剪
        expect(fs.existsSync(path.join(srcDir, 'shared.db'))).toBe(false);
        expect(fs.existsSync(path.join(srcDir, 'shared.db-wal'))).toBe(false);
        expect(fs.existsSync(path.join(srcDir, 'shared.db-shm'))).toBe(false);
        expect(fs.existsSync(unrelatedFile)).toBe(true);

        // 安全保护：如果待清理目录处于受保护目录列表中，跳过清理
        await fsp.writeFile(path.join(srcDir, 'protected.txt'), 'stay');
        const skipped = cleanupMigratedStorageSync(
            { dir: srcDir, files: ['protected.txt'], dbFiles: [] },
            [srcDir]
        );
        expect(skipped).toBeNull();
        expect(fs.existsSync(path.join(srcDir, 'protected.txt'))).toBe(true);
    });
});
