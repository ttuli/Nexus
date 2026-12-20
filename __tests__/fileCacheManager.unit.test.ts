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
import { APP_CONSTANTS } from '@shared/config/constants';
import { CacheOptionType } from '@shared/types/resourceCache';
import { ApiTypes } from '@shared/types';

describe('fileCacheManager', () => {
  let tmpDir: string;

  beforeEach(async () => {
    jest.clearAllMocks();
    tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'fileCacheManager-test-'));
    (fileCacheManager as any).cacheDir = tmpDir;
    (fileCacheManager as any).pendingFetches.clear();
    jest.spyOn(fileCacheManager as any, 'sleep').mockResolvedValue(undefined);
  });

  afterEach(async () => {
    jest.restoreAllMocks();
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

  it('should return 503 with no-store when avatar download fails after retries', async () => {
    const originalUrl = 'https://img.shetu66.com/2023/06/26/1687770031227597.png';
    jest.mocked(net.fetch).mockRejectedValue(new Error('net') as never);
    const errorSpy = jest.spyOn(console, 'error').mockImplementation(() => {});

    try {
      const result = await fileCacheManager.handleLocalCacheRequest(originalUrl, {
        cacheType: CacheOptionType.AVATAR,
      });

      expect(result).not.toBeNull();
      expect(result!.status).toBe(503);
      expect(result!.headers.get('Cache-Control')).toBe('no-store');
      expect(net.fetch).toHaveBeenCalledTimes(3);
    } finally {
      errorSpy.mockRestore();
    }
  });

  it('should retry chat image getAccessUrl on transient 503 and cache on recovery', async () => {
    const originalUrl = 'https://imchat-chatimage.oss-cn-guangzhou.aliyuncs.com/700d142f275e1a61b2cf4ee2bd0817b6';
    const pngBytes = Buffer.from('89504e470d0a1a0a0000', 'hex');
    const err503 = Object.assign(new Error('Service Unavailable'), { statusCode: 503 });

    jest.mocked(fileManager.getAccessUrl)
      .mockRejectedValueOnce(err503 as never)
      .mockResolvedValueOnce({
        code: 200,
        message: 'ok',
        data: { access_url: 'https://signed.example.com/700d142f?sig=1' },
      } as any);
    jest.mocked(net.fetch).mockResolvedValue({
      ok: true,
      status: 200,
      arrayBuffer: async () => pngBytes.buffer.slice(pngBytes.byteOffset, pngBytes.byteOffset + pngBytes.byteLength),
    } as any);

    const errorSpy = jest.spyOn(console, 'error').mockImplementation(() => {});
    try {
      const result = await fileCacheManager.handleLocalCacheRequest(originalUrl, {
        cacheType: CacheOptionType.IMAGE_THUMB,
        width: 280,
        height: 128,
      });

      expect(result).not.toBeNull();
      expect(result!.status).toBe(200);
      expect(result!.headers.get('Content-Type')).toBe('image/png');
      expect(fileManager.getAccessUrl).toHaveBeenCalledTimes(2);
      expect(fileManager.getAccessUrl).toHaveBeenCalledWith(expect.objectContaining({
        file_key: '700d142f275e1a61b2cf4ee2bd0817b6',
        oss_process: `image/resize,m_lfit,w_280,h_128/quality,q_${APP_CONSTANTS.imageCompressQuality}`,
      }));
    } finally {
      errorSpy.mockRestore();
    }
  });

  it('录音本地缓存和 OSS 下载均能从无扩展名资源识别 WebM，下载后可离线读取', async () => {
    const webm = Uint8Array.from([0x1a, 0x45, 0xdf, 0xa3, 1, 2, 3]);
    const localPath = fileCacheManager.saveMediaBuffer(webm, 'voice.webm');
    const options = { cacheType: CacheOptionType.AUDIO };
    const local = await fileCacheManager.handleLocalCacheRequest(localPath, options);
    expect(local?.headers.get('Content-Type')).toBe('audio/webm');
    expect(new Uint8Array(await local!.arrayBuffer())).toEqual(webm);

    jest.mocked(fileManager.getAccessUrl).mockResolvedValue({
      code: 200, message: 'ok', data: { access_url: 'https://signed.invalid/chat/audio' },
    } as any);
    jest.mocked(net.fetch).mockResolvedValue(new Response(webm));
    const remote = 'https://oss.invalid/chat/audio';
    for (let i = 0; i < 2; i++) {
      const response = await fileCacheManager.handleLocalCacheRequest(remote, options);
      expect(response?.headers.get('Content-Type')).toBe('audio/webm');
    }
    expect(fileManager.getAccessUrl).toHaveBeenCalledWith(expect.objectContaining({
      file_key: 'chat/audio', file_type: ApiTypes.file.FileType.FileTypeChatFile,
    }));
    expect(net.fetch).toHaveBeenCalledTimes(1);
  });

  it('should preserve full OSS pathname as file_key and avoid caching non-ok 404 XML responses', async () => {
    const originalUrl = 'https://imchat-chatimage.oss-cn-guangzhou.aliyuncs.com/chat/sub/abc123';
    jest.mocked(fileManager.getAccessUrl).mockResolvedValue({
      code: 200,
      message: 'ok',
      data: { access_url: 'https://signed.example.com/chat/sub/abc123?sig=1' },
    } as any);
    jest.mocked(net.fetch).mockResolvedValue({
      ok: false,
      status: 404,
      arrayBuffer: async () => new TextEncoder().encode('<Error><Code>NoSuchKey</Code></Error>').buffer,
    } as any);

    const warnSpy = jest.spyOn(console, 'warn').mockImplementation(() => {});
    try {
      const result = await fileCacheManager.handleLocalCacheRequest(originalUrl, {
        cacheType: CacheOptionType.IMAGE,
      });

      expect(result).not.toBeNull();
      expect(result!.status).toBe(404);
      expect(result!.headers.get('Cache-Control')).toBe('no-store');
      expect(fileManager.getAccessUrl).toHaveBeenCalledTimes(1);
      expect(fileManager.getAccessUrl).toHaveBeenCalledWith(expect.objectContaining({
        file_key: 'chat/sub/abc123',
      }));

      const cachePath = fileCacheManager.getLocalPath('chat/sub/abc123', false);
      await expect(fs.access(cachePath)).rejects.toThrow();
    } finally {
      warnSpy.mockRestore();
    }
  });

  it('should self-heal corrupted XML cache files and deduplicate concurrent network fetches', async () => {
    const originalUrl = 'https://imchat-chatimage.oss-cn-guangzhou.aliyuncs.com/healed_img';
    const localPath = fileCacheManager.getLocalPath('healed_img', false);
    await fs.writeFile(localPath, '<?xml version="1.0"?><Error><Code>AccessDenied</Code></Error>');

    const jpegBytes = Buffer.from('ffd8ffe000104a464946', 'hex');
    jest.mocked(fileManager.getAccessUrl).mockResolvedValue({
      code: 200,
      message: 'ok',
      data: { access_url: 'https://signed.example.com/healed_img?sig=ok' },
    } as any);
    jest.mocked(net.fetch).mockImplementation(async () => ({
      ok: true,
      status: 200,
      arrayBuffer: async () => jpegBytes.buffer.slice(jpegBytes.byteOffset, jpegBytes.byteOffset + jpegBytes.byteLength),
    } as any));

    const warnSpy = jest.spyOn(console, 'warn').mockImplementation(() => {});
    try {
      const [r1, r2] = await Promise.all([
        fileCacheManager.handleLocalCacheRequest(originalUrl, { cacheType: CacheOptionType.IMAGE }),
        fileCacheManager.handleLocalCacheRequest(originalUrl, { cacheType: CacheOptionType.IMAGE }),
      ]);

      expect(r1!.status).toBe(200);
      expect(r2!.status).toBe(200);
      expect(r1!.headers.get('Content-Type')).toBe('image/jpeg');
      expect(fileManager.getAccessUrl).toHaveBeenCalledTimes(1);
      expect(net.fetch).toHaveBeenCalledTimes(1);
    } finally {
      warnSpy.mockRestore();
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
