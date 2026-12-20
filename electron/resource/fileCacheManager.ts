import * as fs from 'fs';
import * as path from 'path';
import * as crypto from 'crypto';
import { nativeImage, net, app } from 'electron';

import { tokenManager } from './tokenManager';
import { settingManager } from './settingManager';
import { APP_CONSTANTS } from '@shared/config/constants';
import { FILE_CACHE_CONFIG } from '@shared/config/storage';
import { CacheOptionType, CacheOption } from '@shared/types/resourceCache';
import { fileManager } from './fileManager';
import { ApiTypes } from '@shared/types';

/**
 * 本地文件缓存管理器
 * 负责将网络图片（头像等）下载并持久化到本地磁盘
 * 配合 imcache:// 自定义协议供前端渲染使用
 *
 * 协议格式：
 *   imcache://encode(网络URL)   -> 前端渲染时使用这个地址
 * 主进程拦截后：
 *   1. 如果本地有缓存文件，直接返回本地文件
 *   2. 否则触发后台下载，当次请求返回原 URL（兜底显示网络图片）
 */


type FetchOutcome =
    | { ok: true }
    | { ok: false; status: number };

class FileCacheManager {
    private cacheDir: string = '';
    private initialized = false;
    /** 同一缓存文件的在途下载去重，避免并发重复请求后端签名和并发写盘 */
    private pendingFetches = new Map<string, Promise<FetchOutcome>>();

    constructor() {

    }

    public init(): void {
        if (this.initialized) return;
        this.initialized = true;

        // 使用用户配置的（或默认的）大文件资源统一存储路径
        this.cacheDir = settingManager.getStoragePath()

        if (!fs.existsSync(this.cacheDir)) {
            fs.mkdirSync(this.cacheDir, { recursive: true });
        }
    }

    /**
     * 处理 localcache:// 协议的核心逻辑
     * 根据 pathOrUrl 类型分发到网络资源或本地文件两条处理链路
     *
     * @param pathOrUrl  原始路径或网络 URL（已解码）
     * @param opts       从 URL 中解析出的选项对象
     * @returns Response 对象或 null（null 表示调用方应继续兜底处理）
     */
    public async handleLocalCacheRequest(
        pathOrUrl: string,
        opts: CacheOption
    ): Promise<Response | null> {
        // 网络资源处理：有本地缓存直接返回，否则按签名拉取落盘后返回
        if (pathOrUrl.startsWith('http://') || pathOrUrl.startsWith('https://')) {
            const urlWithoutQuery = pathOrUrl.split('?')[0];
            const isShared = opts.cacheType === CacheOptionType.AVATAR;
            // 头像继续沿用 URL 末段作为稳定缓存键以保持历史共享缓存兼容；
            // 私有 OSS 资源提取完整 pathname 作为 fileKey（无子目录时与末段一致，有子目录时不丢前缀）
            const fileKey = isShared
                ? (urlWithoutQuery.substring(urlWithoutQuery.lastIndexOf('/') + 1) || pathOrUrl)
                : this.extractOssFileKey(pathOrUrl);
            let cacheKey = fileKey;
            let ossProcess = '';

            const width = opts.width || APP_CONSTANTS.maxImageWidth;
            const height = opts.height || APP_CONSTANTS.maxImageHeight;
            const quality = opts.quality || APP_CONSTANTS.imageCompressQuality;
            let ft: ApiTypes.file.FileType = ApiTypes.file.FileType.UNRECOGNIZED;

            switch (opts.cacheType) {
                case CacheOptionType.IMAGE_THUMB:
                    ossProcess = `image/resize,m_lfit,w_${width},h_${height}/quality,q_${quality}`;
                    cacheKey += `|${ossProcess}`;
                    ft = ApiTypes.file.FileType.FileTypeChatImage;
                    break;
                case CacheOptionType.VIDEO_THUMB:
                    ossProcess = `video/snapshot,t_0,f_jpg,w_${width},h_${height},m_fast`;
                    cacheKey += `|${ossProcess}`;
                    ft = ApiTypes.file.FileType.FileTypeChatFile;
                    break;
                case CacheOptionType.IMAGE:
                    ft = ApiTypes.file.FileType.FileTypeChatImage;
                    break;
                case CacheOptionType.VIDEO:
                case CacheOptionType.AUDIO:
                case CacheOptionType.FILE:
                    ft = ApiTypes.file.FileType.FileTypeChatFile;
                    break;
                case CacheOptionType.AVATAR:
                    ft = ApiTypes.file.FileType.FileTypeAvatar;
                    break;
                default:
            }

            const localPath = this.getLocalPath(cacheKey, isShared);
            const cachedBuffer = this.readValidCacheFile(localPath, opts.cacheType);
            if (cachedBuffer) {
                console.log('[FileCacheManager] Cache hit:', pathOrUrl, '->', localPath);
                // 必须使用 fs.readFileSync！因为在 protocol.handle 内部，Electron 出于安全限制，
                // 拦截并拒绝了对 file:// 协议的 net.fetch 请求，会直接返回 403 Forbidden！
                const contentType = this.resolveContentType(cachedBuffer, opts.cacheType);
                return new Response(cachedBuffer, {
                    status: 200,
                    headers: {
                        'Content-Type': contentType,
                        'Cache-Control': FILE_CACHE_CONFIG.httpCacheControl,
                    }
                });
            }

            // 本地无有效缓存则触发下载（同路径并发去重 + 瞬时错误自动重试）
            const outcome = await this.fetchWithDedup(localPath, () =>
                this.doFetch(pathOrUrl, fileKey, ossProcess, localPath, ft)
            );

            if (outcome.ok) {
                const downloadedBuffer = this.readValidCacheFile(localPath, opts.cacheType);
                if (downloadedBuffer) {
                    const contentType = this.resolveContentType(downloadedBuffer, opts.cacheType);
                    return new Response(downloadedBuffer, {
                        status: 200,
                        headers: {
                            'Content-Type': contentType,
                            'Cache-Control': FILE_CACHE_CONFIG.httpCacheControl,
                        }
                    });
                }
            }

            const errorStatus = outcome.ok ? 404 : outcome.status;
            return new Response(null, {
                status: errorStatus,
                headers: { 'Cache-Control': 'no-store' },
            });
        }

        // 本地文件处理：支持带缩放和不带缩放两种模式
        let width = opts.width || 0;
        let height = opts.height || 0;
        let quality = opts.quality || APP_CONSTANTS.imageCompressQuality;
        let cacheKey = pathOrUrl;

        switch (opts.cacheType) {
            case CacheOptionType.IMAGE_THUMB:
                if (width > 0 && height > 0) {
                    cacheKey += `|image_w_${width}_h_${height}_q_${quality}`
                }
                break;
            case CacheOptionType.VIDEO_THUMB:
                cacheKey += `|video_snapshoot_w_${width}_h_${height}_q_${quality}`
                break;
            default:
        }
        return this.doFetchLocal(cacheKey, opts.cacheType);
    }

    /**
     * 获取某个资源对应的本地缓存文件路径
     *
     * 目录结构：
     *   共享资源（头像等公开数据）: cacheDir/shared/cache/{sha256hash}.bin
     *   私有资源（聊天文件等）    : cacheDir/{userId}/cache/{sha256hash}.bin
     *
     * @param url      原始 URL 或 cacheKey，用于生成唯一哈希
     * @param isShared 是否为多账户共享资源（默认 false）
     */
    public getLocalPath(url: string, isShared: boolean = false): string {
        const hash = crypto.createHash('sha256').update(url).digest('hex');

        let dir: string;
        if (isShared) {
            // 公共资源（头像、他人名片等）：所有账户共享同一份缓存
            dir = path.join(this.cacheDir, 'shared', 'cache');
        } else {
            // 私有资源（聊天图片、文件等）：按登录账户隔离
            const userId = tokenManager.getCurrentUserID() || 'anonymous';
            dir = path.join(this.cacheDir, String(userId), 'cache');
        }

        if (!fs.existsSync(dir)) {
            fs.mkdirSync(dir, { recursive: true });
        }

        return path.join(dir, `${hash}.bin`);
    }

    /**
     * 把内存中的图片或录音写进当前账户的私有缓存，返回本地绝对路径。
     *
     * 用于渲染进程就地生成的媒体（录音、视频首帧封面等）。
     * 走 getLocalPath 落盘意味着：
     *   1. 文件名是 {sha256}.bin，资源管理器不会渲染缩略图预览
     *   2. 按 userId 分目录，与其它聊天缓存的隔离约定一致
     *   3. 调用方给的名字只参与哈希、不拼进路径，天然免疫路径穿越
     */
    public saveMediaBuffer(buffer: Uint8Array, fileName?: string): string {
        // 每次调用都要落一个新文件，因此 cacheKey 必须唯一（内容相同也不复用）
        const cacheKey = `generated:${fileName || ''}:${Date.now()}:${crypto.randomBytes(8).toString('hex')}`;
        const localPath = this.getLocalPath(cacheKey);
        fs.writeFileSync(localPath, buffer);
        return localPath;
    }

    /**
     * 从远端 OSS URL 中提取完整对象 key（去掉域名、前导斜杠与查询参数）。
     * 当桶根目录下无子目录时结果与末段文件名一致；若未来配置了 dir 前缀也能完整保留。
     */
    private extractOssFileKey(rawUrl: string): string {
        try {
            const pathname = new URL(rawUrl).pathname.replace(/^\/+/, '');
            if (pathname) return pathname;
        } catch {
            // URL 构造失败时回退按字符串提取
        }
        const urlWithoutQuery = rawUrl.split('?')[0];
        return urlWithoutQuery.substring(urlWithoutQuery.lastIndexOf('/') + 1) || rawUrl;
    }

    /**
     * 读取并校验本地缓存文件：
     * - 忽略空文件；
     * - 对图片/头像/音视频缓存过滤历史误落盘的 OSS XML 错误响应（如 403/404 `<Error>`），发现损坏自动删除触发重拉。
     */
    private readValidCacheFile(localPath: string, cacheType?: CacheOptionType) {
        if (!fs.existsSync(localPath)) return null;
        try {
            const buffer = fs.readFileSync(localPath);
            if (buffer.length === 0 || this.isCorruptedMediaPayload(buffer, cacheType)) {
                console.warn('[FileCacheManager] Removing corrupted cache file:', localPath);
                try {
                    fs.unlinkSync(localPath);
                } catch {
                    // 忽略删除异常
                }
                return null;
            }
            return buffer;
        } catch (err) {
            console.warn('[FileCacheManager] Failed to read cache file:', localPath, err);
            return null;
        }
    }

    private isCorruptedMediaPayload(buffer: Buffer, cacheType?: CacheOptionType): boolean {
        const isMediaType =
            cacheType === CacheOptionType.AVATAR ||
            cacheType === CacheOptionType.IMAGE ||
            cacheType === CacheOptionType.IMAGE_THUMB ||
            cacheType === CacheOptionType.AUDIO ||
            cacheType === CacheOptionType.VIDEO ||
            cacheType === CacheOptionType.VIDEO_THUMB;
        if (!isMediaType) return false;

        // 仅检查前 64 字节，过滤 OSS 错误 XML（<?xml / <Error>）
        const head = buffer.subarray(0, 64).toString('utf8').trimStart();
        return head.startsWith('<?xml') || head.startsWith('<Error>');
    }

    private fetchWithDedup(localPath: string, task: () => Promise<FetchOutcome>): Promise<FetchOutcome> {
        const inflight = this.pendingFetches.get(localPath);
        if (inflight) return inflight;

        const promise = task().finally(() => {
            this.pendingFetches.delete(localPath);
        });
        this.pendingFetches.set(localPath, promise);
        return promise;
    }

    private writeFileAtomic(targetPath: string, buffer: Buffer): void {
        const tmpPath = `${targetPath}.${process.pid}.${Date.now()}.${crypto.randomBytes(4).toString('hex')}.tmp`;
        try {
            fs.writeFileSync(tmpPath, buffer);
            fs.renameSync(tmpPath, targetPath);
        } catch (err) {
            try {
                if (fs.existsSync(tmpPath)) fs.unlinkSync(tmpPath);
            } catch {
                // 忽略临时文件清理异常
            }
            throw err;
        }
    }

    private isRetryableHttpStatus(status: number): boolean {
        return status >= 500 || status === 408 || status === 429;
    }

    private sleep(ms: number): Promise<void> {
        return new Promise((resolve) => setTimeout(resolve, ms));
    }

    private async doFetch(
        url: string,
        fileKey: string,
        ossProcess: string,
        localPath: string,
        ft: ApiTypes.file.FileType
    ): Promise<FetchOutcome> {
        const maxRetries = FILE_CACHE_CONFIG.networkFetchMaxRetries;
        const baseDelayMs = FILE_CACHE_CONFIG.networkFetchRetryBaseDelayMs;
        let lastStatus = 503;

        for (let attempt = 0; attempt <= maxRetries; attempt++) {
            try {
                let accessUrl = '';
                if (ft === ApiTypes.file.FileType.FileTypeAvatar) {
                    accessUrl = url;
                } else {
                    const res = await fileManager.getAccessUrl({
                        file_key: fileKey,
                        oss_process: ossProcess,
                        method: ApiTypes.file.GetMethod.MethodGet,
                        file_type: ft
                    });
                    accessUrl = res.data?.access_url || '';
                    if (!accessUrl) {
                        const resCode = typeof res.code === 'number' ? res.code : 0;
                        console.warn(
                            `[FileCacheManager] doFetch: empty access_url (attempt ${attempt + 1}/${maxRetries + 1}, code=${resCode}) for`,
                            url
                        );
                        if (resCode >= 400 && resCode < 500 && !this.isRetryableHttpStatus(resCode)) {
                            return { ok: false, status: resCode };
                        }
                        lastStatus = resCode >= 500 && resCode < 600 ? resCode : 503;
                        if (attempt < maxRetries) {
                            await this.sleep(baseDelayMs * (attempt + 1));
                            continue;
                        }
                        return { ok: false, status: lastStatus };
                    }
                }

                const response = await net.fetch(accessUrl);
                const httpStatus = typeof (response as { status?: unknown })?.status === 'number'
                    ? (response as { status: number }).status
                    : undefined;
                if ((response as { ok?: unknown })?.ok === false || (httpStatus !== undefined && httpStatus >= 400)) {
                    const status = httpStatus ?? 502;
                    console.warn(
                        `[FileCacheManager] doFetch upstream HTTP ${status} (attempt ${attempt + 1}/${maxRetries + 1}) for`,
                        url
                    );
                    if (!this.isRetryableHttpStatus(status)) {
                        return { ok: false, status };
                    }
                    lastStatus = status;
                    if (attempt < maxRetries) {
                        await this.sleep(baseDelayMs * (attempt + 1));
                        continue;
                    }
                    return { ok: false, status: lastStatus };
                }

                const buffer = Buffer.from(await response.arrayBuffer());
                if (buffer.length === 0) {
                    console.warn(
                        `[FileCacheManager] doFetch empty body (attempt ${attempt + 1}/${maxRetries + 1}) for`,
                        url
                    );
                    lastStatus = 502;
                    if (attempt < maxRetries) {
                        await this.sleep(baseDelayMs * (attempt + 1));
                        continue;
                    }
                    return { ok: false, status: lastStatus };
                }

                this.writeFileAtomic(localPath, buffer);
                console.log('[FileCacheManager] Cached:', url, '->', localPath);
                return { ok: true };
            } catch (err) {
                const statusCode = typeof (err as { statusCode?: unknown })?.statusCode === 'number'
                    ? (err as { statusCode: number }).statusCode
                    : undefined;
                console.error(
                    `[FileCacheManager] doFetch error (attempt ${attempt + 1}/${maxRetries + 1}):`,
                    url,
                    err
                );
                if (statusCode !== undefined && statusCode >= 400 && statusCode < 500 && !this.isRetryableHttpStatus(statusCode)) {
                    return { ok: false, status: statusCode };
                }
                lastStatus = statusCode !== undefined && statusCode >= 500 && statusCode < 600 ? statusCode : 503;
                if (attempt < maxRetries) {
                    await this.sleep(baseDelayMs * (attempt + 1));
                    continue;
                }
            }
        }

        return { ok: false, status: lastStatus };
    }

    /** 按常见图片文件头魔数嗅探真实 MIME（缓存文件以 .bin 落盘，避免动图/PNG 被误标为 image/jpeg） */
    private detectImageMimeType(buffer: Buffer): string | null {
        if (buffer.length >= 6) {
            // GIF87a / GIF89a
            if (
                buffer[0] === 0x47 &&
                buffer[1] === 0x49 &&
                buffer[2] === 0x46 &&
                buffer[3] === 0x38 &&
                (buffer[4] === 0x37 || buffer[4] === 0x39) &&
                buffer[5] === 0x61
            ) {
                return 'image/gif';
            }
        }
        if (buffer.length >= 8) {
            // PNG / APNG
            if (
                buffer[0] === 0x89 &&
                buffer[1] === 0x50 &&
                buffer[2] === 0x4e &&
                buffer[3] === 0x47 &&
                buffer[4] === 0x0d &&
                buffer[5] === 0x0a &&
                buffer[6] === 0x1a &&
                buffer[7] === 0x0a
            ) {
                return 'image/png';
            }
        }
        if (buffer.length >= 12) {
            // WebP: RIFF....WEBP
            if (
                buffer[0] === 0x52 &&
                buffer[1] === 0x49 &&
                buffer[2] === 0x46 &&
                buffer[3] === 0x46 &&
                buffer[8] === 0x57 &&
                buffer[9] === 0x45 &&
                buffer[10] === 0x42 &&
                buffer[11] === 0x50
            ) {
                return 'image/webp';
            }
            // AVIF: ....ftypavif / ftypavis
            if (
                buffer[4] === 0x66 &&
                buffer[5] === 0x74 &&
                buffer[6] === 0x79 &&
                buffer[7] === 0x70 &&
                buffer[8] === 0x61 &&
                buffer[9] === 0x76 &&
                buffer[10] === 0x69 &&
                (buffer[11] === 0x66 || buffer[11] === 0x73)
            ) {
                return 'image/avif';
            }
        }
        if (buffer.length >= 3 && buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff) {
            return 'image/jpeg';
        }
        if (buffer.length >= 2 && buffer[0] === 0x42 && buffer[1] === 0x4d) {
            return 'image/bmp';
        }
        return null;
    }

    private resolveContentType(buffer: Buffer, cacheType?: CacheOptionType, filePath?: string): string {
        // OSS 对象名、私有缓存 .bin 都无原始扩展名。只在音频分支识别容器，避免影响视频。
        if (cacheType === CacheOptionType.AUDIO) {
            if (buffer.length >= 4 && buffer.readUInt32BE(0) === 0x1a45dfa3) return 'audio/webm';
            if (buffer.toString('ascii', 0, 4) === 'OggS') return 'audio/ogg';
            if (buffer.toString('ascii', 8, 12) === 'WAVE') return 'audio/wav';
            if (buffer.toString('ascii', 4, 8) === 'ftyp') return 'audio/mp4';
        }
        const shouldSniffImage =
            cacheType === undefined ||
            cacheType === CacheOptionType.AVATAR ||
            cacheType === CacheOptionType.IMAGE ||
            cacheType === CacheOptionType.IMAGE_THUMB;
        if (shouldSniffImage) {
            const sniffed = this.detectImageMimeType(buffer);
            if (sniffed) return sniffed;
        }
        return (
            (cacheType && FILE_CACHE_CONFIG.cacheTypeMimeMap[cacheType]) ||
            (filePath && FILE_CACHE_CONFIG.extensionMimeMap[path.extname(filePath).toLowerCase()]) ||
            'application/octet-stream'
        );
    }

    private getFileResponse(filePath: string, cacheType?: CacheOptionType): Response {
        try {
            const buffer = fs.readFileSync(filePath);
            const contentType = this.resolveContentType(buffer, cacheType, filePath);

            return new Response(buffer, {
                status: 200,
                headers: {
                    'Content-Type': contentType,
                    'Cache-Control': FILE_CACHE_CONFIG.httpCacheControl,
                }
            });
        } catch (e) {
            console.error('[FileCacheManager] getFileResponse error:', filePath, e);
            return new Response(null, { status: 500 });
        }
    }

    private isPathSafe(filePath: string): boolean {
        if (!filePath || !path.isAbsolute(filePath)) {
            return false;
        }

        const resolvedPath = path.resolve(filePath).toLowerCase();

        // 1. 允许位于 App 资源存储根目录（缓存目录）的所有文件
        const cacheDir = this.cacheDir.toLowerCase();
        if (resolvedPath.startsWith(cacheDir)) {
            return true;
        }

        // 2. 如果在缓存目录外，禁止访问关键系统目录
        const systemRoot = (process.env.SystemRoot || 'C:\\Windows').toLowerCase();
        const winDir = (process.env.windir || 'C:\\Windows').toLowerCase();
        const programFiles = (process.env.ProgramFiles || 'C:\\Program Files').toLowerCase();
        const programFilesX86 = (process.env['ProgramFiles(x86)'] || 'C:\\Program Files (x86)').toLowerCase();

        if (resolvedPath.startsWith(systemRoot) ||
            resolvedPath.startsWith(winDir) ||
            resolvedPath.startsWith(programFiles) ||
            resolvedPath.startsWith(programFilesX86)) {
            return false;
        }

        // 禁止访问其他 App 的 AppData（排除自身）
        const selfUserData = app.getPath('userData').toLowerCase();
        if ((resolvedPath.includes('\\appdata\\roaming\\') || resolvedPath.includes('\\appdata\\local\\')) &&
            !resolvedPath.startsWith(selfUserData)) {
            return false;
        }

        return true;
    }

    private async doFetchLocal(cacheKey: string, cacheType?: CacheOptionType): Promise<Response> {
        // cacheKey 格式：
        //   filePath                                          （无处理）
        //   filePath|image_w_{w}_h_{h}_q_{q}                 （图片缩略图）
        //   filePath|video_snapshoot_w_{w}_h_{h}_q_{q}       （视频缩略图）
        const [filePath, paramsStr] = cacheKey.split('|');
        if (!this.isPathSafe(filePath)) {
            console.warn('[FileCacheManager] Blocked unsafe file path request:', filePath);
            return new Response(null, { status: 403, headers: { 'Cache-Control': 'no-store' } });
        }

        if (!fs.existsSync(filePath)) {
            return new Response(null, { status: 404, headers: { 'Cache-Control': 'no-store' } });
        }

        // 无附加参数：直接返回原文件
        if (!paramsStr) {
            return this.getFileResponse(filePath, cacheType);
        }

        // IMAGE_THUMB：image_w_${width}_h_${height}_q_${quality}
        if (paramsStr.startsWith('image_')) {
            const wMatch = paramsStr.match(/w_(\d+)/);
            const hMatch = paramsStr.match(/h_(\d+)/);
            const qMatch = paramsStr.match(/q_(\d+)/);
            const width = wMatch ? parseInt(wMatch[1], 10) : 0;
            const height = hMatch ? parseInt(hMatch[1], 10) : 0;
            const quality = qMatch ? parseInt(qMatch[1], 10) : APP_CONSTANTS.imageCompressQuality;

            // 命中缓存则直接返回
            const cachePath = this.getLocalPath(cacheKey);
            if (fs.existsSync(cachePath)) {
                return this.getFileResponse(cachePath, cacheType);
            }

            try {
                const img = nativeImage.createFromPath(filePath);
                if (img.isEmpty()) {
                    return new Response(null, { status: 404, headers: { 'Cache-Control': 'no-store' } });
                }
                const size = img.getSize();

                // 等比缩放，不放大
                let targetWidth = size.width;
                if (width > 0 && height > 0 && size.height > 0) {
                    const ratio = Math.min(width / size.width, height / size.height, 1);
                    targetWidth = Math.round(size.width * ratio);
                } else if (width > 0) {
                    targetWidth = Math.min(width, size.width);
                }

                const resized = img.resize({ width: targetWidth });
                const buffer = resized.toJPEG(quality);
                fs.writeFileSync(cachePath, buffer);

                return new Response(Buffer.from(buffer), {
                    headers: {
                        'Content-Type': 'image/jpeg',
                        'Cache-Control': FILE_CACHE_CONFIG.httpCacheControl,
                    }
                });
            } catch (e) {
                console.error('[FileCacheManager] doFetchLocal image resize error:', filePath, e);
                return new Response(null, { status: 500 });
            }
        }

        // VIDEO_THUMB：video_snapshoot_w_${width}_h_${height}_q_${quality}
        // 本地视频截帧暂不支持（需引入 ffmpeg），直接返回原文件兜底
        if (paramsStr.startsWith('video_snapshoot')) {
            console.warn('[FileCacheManager] Local video thumbnail not supported, returning raw file:', filePath);
            return this.getFileResponse(filePath, cacheType);
        }

        // 未知参数，兜底返回原文件
        return this.getFileResponse(filePath, cacheType);
    }
}

export const fileCacheManager = new FileCacheManager();
