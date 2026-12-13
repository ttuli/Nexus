import { protocol } from 'electron'
import { fileCacheManager } from '@/electron/resource/fileCacheManager'
import { LOCAL_CACHE_SCHEME } from '@shared/config/constants'

export function setupProtocolHandler() {

    protocol.handle(LOCAL_CACHE_SCHEME, async (request) => {
        try {
            const withoutScheme = request.url.replace(`${LOCAL_CACHE_SCHEME}://`, '');
            const [rawEncodedPart, queryString] = withoutScheme.split('?');
            const encodedPart = rawEncodedPart.replace(/\/+$/, '');

            // 1. 解码出原始路径或 URL
            const encodedPath = encodedPart.replace(/-/g, '+').replace(/_/g, '/');
            const pathOrUrl = decodeURIComponent(atob(encodedPath).split('').map((c) =>
                '%' + c.charCodeAt(0).toString(16).padStart(2, '0')).join(''));

            // 2. 解码打包的 opts 参数
            const params = new URLSearchParams(queryString || '');
            const optsBase64 = params.get('opts')?.replace(/\/+$/, '');
            let opts: any = {};
            if (optsBase64) {
                try {
                    const encodedOpts = optsBase64.replace(/-/g, '+').replace(/_/g, '/');
                    const jsonStr = decodeURIComponent(atob(encodedOpts).split('').map((c) =>
                        '%' + c.charCodeAt(0).toString(16).padStart(2, '0')).join(''));
                    opts = JSON.parse(jsonStr);
                } catch (err) {
                    console.error('[Protocol] Failed to parse opts:', err);
                }
            }

            // 3. 将核心处理逻辑委托给 fileCacheManager
            const response = await fileCacheManager.handleLocalCacheRequest(pathOrUrl, opts);
            if (response) {
                // 配合 registerSchemesAsPrivileged({ corsEnabled: true })，允许开发(http://)与生产(file://)跨源 fetch 读取响应体
                response.headers.set('Access-Control-Allow-Origin', '*');
                return response;
            }
        } catch (e) {
            console.error('[Protocol] localcache handler error:', e);
            return new Response(null, { status: 500 });
        }
        return new Response(null, { status: 500 });
    });
}
