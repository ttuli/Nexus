import { jest, describe, it, expect, beforeEach, afterEach } from '@jest/globals';

jest.mock('electron', () => ({
  nativeImage: { createFromPath: jest.fn() },
  net: { fetch: jest.fn() },
  app: { getPath: jest.fn(() => '') },
}));

jest.mock('../electron/resource/tokenManager', () => ({
  tokenManager: {
    getCurrentUserID: jest.fn(() => 42),
  },
}));

jest.mock('../electron/resource/settingManager', () => ({
  settingManager: {
    getStoragePath: jest.fn(() => ''),
  },
}));

jest.mock('../electron/resource/fileManager', () => ({
  fileManager: {
    getAccessUrl: jest.fn(),
  },
}));

jest.mock('../share/config/env', () => ({
  getEnv: (key: string) => process.env[key],
}));

import * as fs from 'fs/promises';
import * as os from 'os';
import * as path from 'path';
import { net } from 'electron';
import { fileCacheManager } from '../electron/resource/fileCacheManager';
import { fileManager } from '../electron/resource/fileManager';
import { CacheOptionType } from '@shared/types/resourceCache';

describe('fileCacheManager', () => {
  let tmpDir: string;

  beforeEach(async () => {
    jest.clearAllMocks();
    tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'fileCacheManager-test-'));
    (fileCacheManager as any).cacheDir = tmpDir;
  });

  afterEach(async () => {
    await fs.rm(tmpDir, { recursive: true, force: true });
  });

  it('should generate deterministic shared local cache path', () => {
    const originalUrl = 'https://img.shetu66.com/2023/06/26/1687770031227597.png';
    const localPath = fileCacheManager.getLocalPath(originalUrl, true);
    const localPath2 = fileCacheManager.getLocalPath(originalUrl, true);

    expect(localPath.startsWith(path.join(tmpDir, 'shared', 'cache'))).toBe(true);
    expect(localPath.endsWith('.bin')).toBe(true);
    expect(localPath2).toBe(localPath);
  });

  it('should generate per-user private local cache path', () => {
    const originalUrl = 'https://example.com/private/file.png';
    const localPath = fileCacheManager.getLocalPath(originalUrl);

    expect(localPath.startsWith(path.join(tmpDir, '42', 'cache'))).toBe(true);
    expect(localPath.endsWith('.bin')).toBe(true);
  });

  it('should return cached response when file exists', async () => {
    const originalUrl = 'https://img.shetu66.com/2023/06/26/1687770031227597.png?sig=abc';
    const localPath = fileCacheManager.getLocalPath('1687770031227597.png', true);

    const mockContent = 'hello world';
    await fs.writeFile(localPath, mockContent);

    const result = await fileCacheManager.handleLocalCacheRequest(originalUrl, {
      cacheType: CacheOptionType.AVATAR,
    });

    expect(result).not.toBeNull();
    expect(result!.status).toBe(200);
    expect(result!.headers.get('Content-Type')).toBe('image/jpeg');
    expect(await result!.text()).toBe(mockContent);
    expect(net.fetch).not.toHaveBeenCalled();
  });

  it('should download and cache avatar on cache miss', async () => {
    const originalUrl = 'https://img.shetu66.com/2023/06/26/1687770031227597.png?sig=abc';
    jest.mocked(net.fetch).mockResolvedValue({
      arrayBuffer: async () => new TextEncoder().encode('downloaded').buffer,
    } as any);

    const result = await fileCacheManager.handleLocalCacheRequest(originalUrl, {
      cacheType: CacheOptionType.AVATAR,
    });

    expect(result).not.toBeNull();
    expect(result!.status).toBe(200);
    expect(await result!.text()).toBe('downloaded');
    expect(net.fetch).toHaveBeenCalledWith(originalUrl);
    expect(fileManager.getAccessUrl).not.toHaveBeenCalled();

    const cachedPath = fileCacheManager.getLocalPath('1687770031227597.png', true);
    const cachedContent = await fs.readFile(cachedPath, 'utf-8');
    expect(cachedContent).toBe('downloaded');
  });

  it('should return 404 when avatar download fails', async () => {
    const originalUrl = 'https://img.shetu66.com/2023/06/26/1687770031227597.png';
    jest.mocked(net.fetch).mockRejectedValue(new Error('net') as never);
    const errorSpy = jest.spyOn(console, 'error').mockImplementation(() => {});

    try {
      const result = await fileCacheManager.handleLocalCacheRequest(originalUrl, {
        cacheType: CacheOptionType.AVATAR,
      });

      expect(result).not.toBeNull();
      expect(result!.status).toBe(404);
    } finally {
      errorSpy.mockRestore();
    }
  });

  it('should reject relative local path with 403', async () => {
    const warnSpy = jest.spyOn(console, 'warn').mockImplementation(() => {});

    try {
      const result = await fileCacheManager.handleLocalCacheRequest('relative/file.txt', {
        cacheType: CacheOptionType.FILE,
      });

      expect(result).not.toBeNull();
      expect(result!.status).toBe(403);
    } finally {
      warnSpy.mockRestore();
    }
  });

  it('should serve local file inside cacheDir', async () => {
    const localFilePath = path.join(tmpDir, 'a.txt');
    await fs.writeFile(localFilePath, 'local file body');

    const result = await fileCacheManager.handleLocalCacheRequest(localFilePath, {
      cacheType: CacheOptionType.FILE,
    });

    expect(result).not.toBeNull();
    expect(result!.status).toBe(200);
    expect(await result!.text()).toBe('local file body');
  });

  it('should sniff image/gif, image/png and image/webp Content-Type for cached avatars', async () => {
    const cases = [
      { key: 'gif-avatar', bytes: Buffer.from('47494638396101000100', 'hex'), expected: 'image/gif' },
      { key: 'png-avatar', bytes: Buffer.from('89504e470d0a1a0a0000', 'hex'), expected: 'image/png' },
      { key: 'webp-avatar', bytes: Buffer.from('52494646100000005745425056503858', 'hex'), expected: 'image/webp' },
    ];

    for (const c of cases) {
      const url = `https://oss.example.com/avatar/${c.key}`;
      const localPath = fileCacheManager.getLocalPath(c.key, true);
      await fs.writeFile(localPath, c.bytes);

      const res = await fileCacheManager.handleLocalCacheRequest(url, {
        cacheType: CacheOptionType.AVATAR,
      });

      expect(res).not.toBeNull();
      expect(res!.status).toBe(200);
      expect(res!.headers.get('Content-Type')).toBe(c.expected);
    }
  });
});
