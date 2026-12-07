import type { UpdateWhatsNewInfo } from '@shared/types';

/**
 * 发版时指定的更新方式，取自 latest.yml 的 vendor.updateMode，缺省或不认识的值按 prompt 处理。
 * 强制更新不在这里指定，由服务端的最低版本（etcd config/app.min_version）决定。
 */
export type ReleaseUpdateMode = 'prompt' | 'silent';

export interface InstallRecord {
    version: string;
    attempts: number;
    /** 是否由后台静默安装（autoInstallOnAppQuit）发起；缺失时兼容老版本记录并回退到构建模式 */
    silent?: boolean;
}

export interface ResolveWhatsNewInput {
    isPackaged: boolean;
    currentVersion: string;
    lastVersion: string | null;
    installRecord: InstallRecord | null;
    hasLoginHistory: boolean;
    rawReleaseNotes: string;
    buildUpdateMode: ReleaseUpdateMode;
}

export type WhatsNewResolution =
    | { action: 'none' }
    | { action: 'commit' }
    | { action: 'show'; info: UpdateWhatsNewInfo };

/** 比较 x.y.z，忽略预发布后缀；非法版本按 0.0.0 处理 */
export function compareVersions(a: string, b: string): number {
    const parse = (v: string) => (v.match(/^v?(\d+)\.(\d+)\.(\d+)/)?.slice(1) ?? ['0', '0', '0']).map(Number);
    const pa = parse(a);
    const pb = parse(b);
    for (let i = 0; i < 3; i++) {
        if (pa[i] !== pb[i]) return pa[i] - pb[i];
    }
    return 0;
}

/** 更新说明规整为纯文本：部分来源给的是 HTML，渲染层一律按文本展示，不走 v-html */
export function normalizeReleaseNotes(
    notes: string | Array<{ note?: string | null }> | null | undefined,
): string | undefined {
    if (!notes) return undefined;
    const text = typeof notes === 'string'
        ? notes
        : notes.map((n) => n.note ?? '').filter(Boolean).join('\n\n');
    const plain = text
        .replace(/\r\n?/g, '\n')
        .replace(/<br\s*\/?>/gi, '\n')
        .replace(/<\/(p|li|h\d)>/gi, '\n')
        .replace(/<[^>]+>/g, '')
        .replace(/\n{3,}/g, '\n\n')
        .trim();
    return plain || undefined;
}

/**
 * 判定本次启动是否应展示「更新完成」说明弹窗：
 * - 开发环境不自动弹窗也不写入版本号记录；
 * - 优先使用安装记录里的 silent 标记，缺失时回退到构建期 updateMode；
 * - 无感更新或没有可展示文本时静默落盘，不打扰用户。
 */
export function resolveStartupWhatsNew(input: ResolveWhatsNewInput): WhatsNewResolution {
    const {
        isPackaged,
        currentVersion,
        lastVersion,
        installRecord,
        hasLoginHistory,
        rawReleaseNotes,
        buildUpdateMode,
    } = input;

    if (!isPackaged) {
        return { action: 'none' };
    }

    const isInstalledFromRecord = !!installRecord && compareVersions(currentVersion, installRecord.version) >= 0;
    const wasSilent = isInstalledFromRecord && typeof installRecord.silent === 'boolean'
        ? installRecord.silent
        : buildUpdateMode === 'silent';
    const releaseNotes = normalizeReleaseNotes(rawReleaseNotes);

    if (lastVersion) {
        const cmp = compareVersions(currentVersion, lastVersion);
        if (cmp === 0) return { action: 'none' };
        if (cmp < 0 || wasSilent || !releaseNotes) return { action: 'commit' };
        return {
            action: 'show',
            info: {
                version: currentVersion,
                previousVersion: lastVersion,
                releaseNotes,
            },
        };
    }

    if ((!isInstalledFromRecord && !hasLoginHistory) || wasSilent || !releaseNotes) {
        return { action: 'commit' };
    }

    return {
        action: 'show',
        info: {
            version: currentVersion,
            releaseNotes,
        },
    };
}
