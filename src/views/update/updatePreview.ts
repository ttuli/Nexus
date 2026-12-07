import type { UpdatePromptAction, UpdatePromptInfo, UpdateState, UpdateWhatsNewInfo } from '@shared/types'

export type UpdatePreviewPreset =
    | 'forced-checking'
    | 'forced-connecting'
    | 'forced-downloading'
    | 'optional-downloading'
    | 'downloaded'
    | 'installing'
    | 'error-check'
    | 'error-download'
    | 'install-failed'
    | 'reset'

type NonResetPreset = Exclude<UpdatePreviewPreset, 'reset'>

const SAMPLE_RELEASE_NOTES = [
    '【新增功能】',
    '- 支持黑名单单向/双向消息与音视频通话拦截提示',
    '- 强制更新界面支持阶段指示条与环境光状态联动',
    '',
    '【体验优化】',
    '- 优化群聊头像延迟上传与设置保存交互',
    '- 修复更新窗口拖拽区域误覆盖标题栏按钮的问题',
    '',
    '【问题修复】',
    '- 修复部分网络波动场景下更新重试按钮状态未刷新的问题',
].join('\n')

const FORCED_SERVER_MESSAGE = '当前客户端版本已停止维护，请立即升级至 v1.3.0 后继续使用。'

export const UPDATE_PREVIEW_PRESETS: Record<NonResetPreset, UpdateState> = {
    'forced-checking': {
        mode: 'forced',
        phase: 'checking',
        currentVersion: '1.2.0',
        serverMessage: FORCED_SERVER_MESSAGE,
        hasDownloadPage: true,
        hasInstaller: false,
    },
    'forced-connecting': {
        mode: 'forced',
        phase: 'downloading',
        currentVersion: '1.2.0',
        targetVersion: '1.3.0',
        releaseNotes: SAMPLE_RELEASE_NOTES,
        serverMessage: FORCED_SERVER_MESSAGE,
        progress: { percent: 0, transferred: 0, total: 0, bytesPerSecond: 0 },
        hasDownloadPage: true,
        hasInstaller: false,
    },
    'forced-downloading': {
        mode: 'forced',
        phase: 'downloading',
        currentVersion: '1.2.0',
        targetVersion: '1.3.0',
        releaseNotes: SAMPLE_RELEASE_NOTES,
        serverMessage: FORCED_SERVER_MESSAGE,
        progress: { percent: 68, transferred: 61_200_000, total: 90_000_000, bytesPerSecond: 4_850_000 },
        hasDownloadPage: true,
        hasInstaller: false,
    },
    'optional-downloading': {
        mode: 'optional',
        phase: 'downloading',
        currentVersion: '1.2.0',
        targetVersion: '1.3.0',
        releaseNotes: SAMPLE_RELEASE_NOTES,
        progress: { percent: 42, transferred: 37_800_000, total: 90_000_000, bytesPerSecond: 3_620_000 },
        hasDownloadPage: true,
        hasInstaller: false,
    },
    downloaded: {
        mode: 'optional',
        phase: 'downloaded',
        currentVersion: '1.2.0',
        targetVersion: '1.3.0',
        releaseNotes: SAMPLE_RELEASE_NOTES,
        hasDownloadPage: true,
        hasInstaller: true,
    },
    installing: {
        mode: 'forced',
        phase: 'installing',
        currentVersion: '1.2.0',
        targetVersion: '1.3.0',
        releaseNotes: SAMPLE_RELEASE_NOTES,
        serverMessage: FORCED_SERVER_MESSAGE,
        hasDownloadPage: true,
        hasInstaller: true,
    },
    'error-check': {
        mode: 'forced',
        phase: 'error',
        currentVersion: '1.2.0',
        serverMessage: FORCED_SERVER_MESSAGE,
        error: '检查更新失败：net::ERR_CONNECTION_TIMED_OUT (latest.yml)',
        hasDownloadPage: true,
        hasInstaller: false,
    },
    'error-download': {
        mode: 'optional',
        phase: 'error',
        currentVersion: '1.2.0',
        targetVersion: '1.3.0',
        releaseNotes: SAMPLE_RELEASE_NOTES,
        error: '下载失败：连接在传输 38.4 MB 后被重置（ECONNRESET）',
        hasDownloadPage: true,
        hasInstaller: false,
    },
    'install-failed': {
        mode: 'forced',
        phase: 'install-failed',
        currentVersion: '1.2.0',
        targetVersion: '1.3.0',
        releaseNotes: SAMPLE_RELEASE_NOTES,
        serverMessage: FORCED_SERVER_MESSAGE,
        error: '新版本已下载，但自动安装多次未能完成（可能被安全软件拦截），请手动运行安装包',
        hasDownloadPage: true,
        hasInstaller: true,
    },
}

const DEFAULT_CUSTOM_STATE: UpdateState = {
    mode: 'optional',
    phase: 'checking',
    currentVersion: '1.2.0',
    hasDownloadPage: true,
    hasInstaller: false,
}

export type SetUpdatePreviewFn = (
    presetOrState?: UpdatePreviewPreset | Partial<UpdateState> | null,
    overrides?: Partial<UpdateState>,
) => UpdateState | null | undefined

export type PreviewUpdatePromptFn = (overrides?: Partial<UpdatePromptInfo>) => Promise<UpdatePromptAction>
export type PreviewWhatsNewFn = (overrides?: Partial<UpdateWhatsNewInfo>) => Promise<void>

declare global {
    interface Window {
        __setUpdatePreview?: SetUpdatePreviewFn
        __previewUpdatePrompt?: PreviewUpdatePromptFn
        __previewWhatsNew?: PreviewWhatsNewFn
    }
}

/**
 * 仅在开发环境为更新窗口挂载控制台预览函数，方便快速切换并检查各个更新阶段界面。
 */
export function registerUpdateWindowPreview(
    applyState: (state: UpdateState | null) => void,
    getRealState: () => Promise<UpdateState | null>,
): () => void {
    const presetNames = Object.keys(UPDATE_PREVIEW_PRESETS) as NonResetPreset[]

    window.__setUpdatePreview = (presetOrState, overrides) => {
        if (presetOrState === undefined) {
            console.info(
                '[UpdatePreview] 可用预设:',
                [...presetNames, 'reset'].join(', '),
                '\n示例: __setUpdatePreview("forced-downloading") / __setUpdatePreview("downloaded", { targetVersion: "1.4.0" }) / __setUpdatePreview("reset")',
            )
            return undefined
        }

        if (presetOrState === null || presetOrState === 'reset') {
            applyState(null)
            void getRealState().then((real) => applyState(real))
            console.info('[UpdatePreview] 已重置为真实主进程状态')
            return null
        }

        if (typeof presetOrState === 'string') {
            if (!Object.prototype.hasOwnProperty.call(UPDATE_PREVIEW_PRESETS, presetOrState)) {
                console.warn(
                    `[UpdatePreview] 未知预设 "${presetOrState}"，可选值:`,
                    [...presetNames, 'reset'].join(', '),
                )
                return undefined
            }
            const next: UpdateState = {
                ...UPDATE_PREVIEW_PRESETS[presetOrState as NonResetPreset],
                ...overrides,
            }
            applyState(next)
            console.info(`[UpdatePreview] 已切换预设 "${presetOrState}"`, next)
            return next
        }

        const next: UpdateState = {
            ...DEFAULT_CUSTOM_STATE,
            ...presetOrState,
            ...overrides,
        }
        applyState(next)
        console.info('[UpdatePreview] 已应用自定义状态', next)
        return next
    }

    console.info(
        '[UpdatePreview] 开发预览已启用，输入 __setUpdatePreview() 查看可用预设；输入 __setUpdatePreview("forced-downloading") 可立即预览强制更新界面。',
    )

    return () => {
        delete window.__setUpdatePreview
    }
}

/**
 * 仅在开发环境为主窗口挂载控制台预览函数，直接弹出「发现新版本」询问框而不写入跳过标记或触发真实下载。
 */
export function registerUpdatePromptPreview(
    openDialog: (info: UpdatePromptInfo) => Promise<UpdatePromptAction>,
): () => void {
    window.__previewUpdatePrompt = async (overrides) => {
        const info: UpdatePromptInfo = {
            version: '1.3.0',
            currentVersion: '1.2.0',
            releaseNotes: SAMPLE_RELEASE_NOTES,
            ...overrides,
        }
        const action = await openDialog(info)
        console.info('[UpdatePrompt Preview] 用户选择:', action)
        return action
    }

    console.info('[UpdatePrompt Preview] 开发预览已启用，执行 __previewUpdatePrompt() 可预览更新询问弹窗。')

    return () => {
        delete window.__previewUpdatePrompt
    }
}

/**
 * 仅在开发环境为主窗口挂载控制台预览函数，直接弹出「更新完成」说明弹窗而不写入持久化版本记录。
 */
export function registerWhatsNewPreview(
    openDialog: (info: UpdateWhatsNewInfo) => Promise<void>,
): () => void {
    window.__previewWhatsNew = async (overrides) => {
        const info: UpdateWhatsNewInfo = {
            version: '1.3.2',
            previousVersion: '1.3.1',
            releaseNotes: SAMPLE_RELEASE_NOTES,
            ...overrides,
        }
        await openDialog(info)
        console.info('[WhatsNew Preview] 已关闭更新说明预览')
    }

    console.info('[WhatsNew Preview] 开发预览已启用，执行 __previewWhatsNew() 可预览更新完成弹窗。')

    return () => {
        delete window.__previewWhatsNew
    }
}
