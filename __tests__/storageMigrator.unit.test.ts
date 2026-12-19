import { describe, it, expect, beforeEach, afterEach } from '@jest/globals';
import * as fs from 'fs';
import * as fsp from 'fs/promises';
import * as os from 'os';
import * as path from 'path';
import {
    cleanupMigratedStorageSync,
    isDirectoryWritableSync,
    isRootPath,
    isSamePath,
    isSqliteDatabaseFile,
    isSubPath,
    migrateLegacyDatabasesSync,
    migrateStorageFiles,
    normalizePathForCompare,
    rewritePathPrefix,
    scanDatabaseDirectoryBytes,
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

    it('identifies SQLite database and companion files accurately', () => {
        expect(isSqliteDatabaseFile('shared.db')).toBe(true);
        expect(isSqliteDatabaseFile('10001.db-wal')).toBe(true);
        expect(isSqliteDatabaseFile('10001.db-shm')).toBe(true);
        expect(isSqliteDatabaseFile('10001.db.orphan-1700000')).toBe(true);
        expect(isSqliteDatabaseFile('video.mp4')).toBe(false);
        expect(isSqliteDatabaseFile('a1.bin')).toBe(false);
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

describe('migrateStorageFiles, migrateLegacyDatabasesSync & cleanupMigratedStorageSync', () => {
    let tmpRoot: string;
    let srcDir: string;
    let destDir: string;
    let dbDir: string;

    beforeEach(async () => {
        tmpRoot = await fsp.mkdtemp(path.join(os.tmpdir(), 'nexus-storage-migrator-'));
        srcDir = path.join(tmpRoot, 'src');
        destDir = path.join(tmpRoot, 'dest');
        dbDir = path.join(tmpRoot, 'db');
        await fsp.mkdir(srcDir, { recursive: true });
        await fsp.mkdir(destDir, { recursive: true });
    });

    afterEach(async () => {
        await fsp.rm(tmpRoot, { recursive: true, force: true });
    });

    it('checks writable directory synchronously via probe file', () => {
        const writableTarget = path.join(tmpRoot, 'install-dir', 'db');
        expect(isDirectoryWritableSync(writableTarget)).toBe(true);
        expect(fs.existsSync(writableTarget)).toBe(true);
        // 探针文件已被清理，不留残余
        expect(fs.readdirSync(writableTarget)).toEqual([]);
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

    it('copies regular and large (>2MB) media files while strictly skipping SQLite .db/-wal/-shm files', async () => {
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

        // 即使源目录下遗留有 .db / -wal / -shm，资源迁移也必须跳过不统计、不复制
        const dbSrc = path.join(srcDir, 'shared.db');
        await fsp.writeFile(dbSrc, 'sqlite-bytes');
        await fsp.writeFile(`${dbSrc}-wal`, 'wal-frames');
        await fsp.writeFile(`${dbSrc}-shm`, 'shm-index');
        await fsp.writeFile(path.join(userDir, '10001.db'), 'user-db-bytes');

        const events: StorageMigrationProgress[] = [];
        const res = await migrateStorageFiles({
            sourceDir: srcDir,
            targetDir: destDir,
            progressIntervalMs: 0,
            onProgress: (p) => events.push(p),
        });

        expect(res.copiedFiles.length).toBe(2);
        expect(res.copiedDbFiles).toEqual([]);
        expect(res.totalBytes).toBe(smallContent.length + largeSize);

        // 媒体与缓存文件已完整拷贝，但数据库文件未被复制到资源目录
        expect(await fsp.readFile(path.join(destDir, 'shared', 'cache', 'a1.bin'))).toEqual(smallContent);
        expect((await fsp.stat(path.join(destDir, '10001', 'files', 'video.mp4'))).size).toBe(largeSize);
        expect(fs.existsSync(path.join(destDir, 'shared.db'))).toBe(false);
        expect(fs.existsSync(path.join(destDir, '10001', '10001.db'))).toBe(false);

        const phases = events.map((e) => e.phase);
        expect(phases[0]).toBe('scanning');
        expect(phases).toContain('copying');
        expect(phases).toContain('finalizing');
        expect(phases[phases.length - 1]).toBe('done');
        expect(events[events.length - 1].percent).toBe(100);
    });

    it('migrates legacy shared.db and {userId}.db out of resource folder into fixed db folder and scans DB bytes', async () => {
        const userWithMedia = path.join(srcDir, '10001');
        const userMediaCache = path.join(userWithMedia, 'cache');
        const userDbOnly = path.join(srcDir, '10002');
        await fsp.mkdir(userMediaCache, { recursive: true });
        await fsp.mkdir(userDbOnly, { recursive: true });

        await fsp.writeFile(path.join(srcDir, 'shared.db'), 'shared-sqlite-data');
        await fsp.writeFile(path.join(srcDir, 'shared.db-wal'), ''); // 空 wal 应被顺手清理
        await fsp.writeFile(path.join(srcDir, 'shared.db-shm'), 'shm');

        await fsp.writeFile(path.join(userWithMedia, '10001.db'), 'user-10001-messages');
        await fsp.writeFile(path.join(userWithMedia, '10001.db-wal'), 'pending-wal');
        await fsp.writeFile(path.join(userMediaCache, 'img.bin'), 'cached-image');

        await fsp.writeFile(path.join(userDbOnly, '10002.db'), 'user-10002-messages');

        const count = migrateLegacyDatabasesSync(srcDir, dbDir, 'shared.db');
        expect(count).toBe(3);

        // 数据库与非空 WAL 已迁入固定 dbDir
        expect(await fsp.readFile(path.join(dbDir, 'shared.db'), 'utf8')).toBe('shared-sqlite-data');
        expect(fs.existsSync(path.join(dbDir, 'shared.db-wal'))).toBe(false);
        expect(await fsp.readFile(path.join(dbDir, '10001', '10001.db'), 'utf8')).toBe('user-10001-messages');
        expect(await fsp.readFile(path.join(dbDir, '10001', '10001.db-wal'), 'utf8')).toBe('pending-wal');
        expect(await fsp.readFile(path.join(dbDir, '10002', '10002.db'), 'utf8')).toBe('user-10002-messages');

        // 原资源目录中的数据库文件已移走，仅含 DB 的空用户目录已裁剪，但有媒体缓存的目录完好保留
        expect(fs.existsSync(path.join(srcDir, 'shared.db'))).toBe(false);
        expect(fs.existsSync(path.join(userWithMedia, '10001.db'))).toBe(false);
        expect(fs.existsSync(path.join(userMediaCache, 'img.bin'))).toBe(true);
        expect(fs.existsSync(userDbOnly)).toBe(false);

        // 统计 dbDir 总占用字节数（含 .db 与非空 -wal）
        const dbBytes = await scanDatabaseDirectoryBytes(dbDir);
        const expectedBytes =
            Buffer.byteLength('shared-sqlite-data')
            + Buffer.byteLength('user-10001-messages')
            + Buffer.byteLength('pending-wal')
            + Buffer.byteLength('user-10002-messages');
        expect(dbBytes).toBe(expectedBytes);

        // 若目标库已存在，二次迁移绝不覆盖目标库最新数据
        await fsp.writeFile(path.join(srcDir, 'shared.db'), 'stale-legacy-copy');
        expect(migrateLegacyDatabasesSync(srcDir, dbDir, 'shared.db')).toBe(0);
        expect(await fsp.readFile(path.join(dbDir, 'shared.db'), 'utf8')).toBe('shared-sqlite-data');
    });

    it('rolls back newly created destination files on mid-copy failure without removing pre-existing files', async () => {
        await fsp.writeFile(path.join(srcDir, 'a-first.txt'), 'hello');
        const secondPath = path.join(srcDir, 'z-second.txt');
        await fsp.writeFile(secondPath, 'world');

        // 目标目录预先有一个无关文件，失败回滚不能动它
        const preExisting = path.join(destDir, 'user-note.txt');
        await fsp.writeFile(preExisting, 'keep-me');

        const events: StorageMigrationProgress[] = [];
        await expect(
            migrateStorageFiles({
                sourceDir: srcDir,
                targetDir: destDir,
                progressIntervalMs: 0,
                onProgress: (p) => {
                    events.push(p);
                    // 在扫描结束进入首个文件拷贝后删掉第二个源文件以模拟中途 I/O 失败
                    if (p.phase === 'copying' && fs.existsSync(secondPath)) {
                        fs.unlinkSync(secondPath);
                    }
                },
            })
        ).rejects.toThrow();

        expect(fs.existsSync(preExisting)).toBe(true);
        expect(fs.existsSync(path.join(destDir, 'a-first.txt'))).toBe(false);
        expect(events[events.length - 1].phase).toBe('error');
    });

    it('cleans up only migrated resource files and empty directories while preserving unrelated files, db files, and protected dirs', async () => {
        const subDir = path.join(srcDir, '1001', 'cache');
        await fsp.mkdir(subDir, { recursive: true });
        await fsp.writeFile(path.join(subDir, 'c1.bin'), 'cache-1');
        await fsp.writeFile(path.join(srcDir, 'shared.db'), 'db-data');

        // 在旧目录下模拟一个用户自建的无关文件，清理时绝不能误删
        const customSubDir = path.join(srcDir, '1001', 'my-notes');
        await fsp.mkdir(customSubDir, { recursive: true });
        const unrelatedFile = path.join(customSubDir, 'personal.txt');
        await fsp.writeFile(unrelatedFile, 'important');

        const scan = await scanStorageDirectory(srcDir);
        const files = scan.files.map((f) => f.relPath);
        expect(files).toContain(path.join('1001', 'cache', 'c1.bin'));
        expect(files).toContain(path.join('1001', 'my-notes', 'personal.txt'));
        expect(files).not.toContain('shared.db');

        // 即使旧版挂起清理清单里带有 shared.db，也只清理资源文件 c1.bin，绝不误删 .db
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
        expect(fs.existsSync(path.join(srcDir, 'shared.db'))).toBe(true);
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
