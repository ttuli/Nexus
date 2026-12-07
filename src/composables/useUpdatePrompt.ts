/**
 * 主窗口更新弹窗编排（仅主窗口挂载：登录成功后才提示，登录窗只处理强制更新）
 *
 * 1. 更新完成后首次启动：拉取当前版本更新说明 → 弹出「更新完成」弹窗 → 用户确认后落盘版本号；
 * 2. 可选更新提示：拉取 + 监听主进程发现的可选更新 → 弹提示 → 回传用户选择。
 * 两者串行互斥，避免在主窗口首次挂载时同时叠弹。
 */
import { onMounted, onUnmounted } from 'vue'
import UpdatePromptDialog from '@/src/components/UpdatePromptDialog'
import { updateService } from '@/src/services'
import type { UpdatePromptAction, UpdatePromptInfo, UpdateWhatsNewInfo } from '@shared/types'

export function useUpdatePrompt(): void {
    // 主进程推送与挂载时补拉可能同时送达同一条提示，同一版本只弹一次
    let shownVersion = ''
    let dialogOpen = false
    let queuedPrompt: UpdatePromptInfo | null = null
    let cleanupPreview: (() => void) | null = null
    let cleanupWhatsNewPreview: (() => void) | null = null
    let isUnmounted = false

    const openPromptDialog = (info: UpdatePromptInfo): Promise<UpdatePromptAction> => {
        return UpdatePromptDialog.open({
            mode: 'prompt',
            version: info.version,
            currentVersion: info.currentVersion,
            releaseNotes: info.releaseNotes,
        })
    }

    const openWhatsNewDialog = async (info: UpdateWhatsNewInfo): Promise<void> => {
        await UpdatePromptDialog.open({
            mode: 'whats-new',
            version: info.version,
            previousVersion: info.previousVersion,
            releaseNotes: info.releaseNotes,
        })
    }

    const showPrompt = async (info: UpdatePromptInfo) => {
        if (shownVersion === info.version) return
        if (dialogOpen) {
            queuedPrompt = info
            return
        }
        shownVersion = info.version
        dialogOpen = true

        try {
            const action = await openPromptDialog(info)
            if (!isUnmounted) {
                updateService.respondPrompt(action)
            }
        } finally {
            dialogOpen = false
        }
    }

    onMounted(async () => {
        // 先挂监听再补拉：检查可能恰好在两者之间完成
        updateService.onPrompt((info) => void showPrompt(info))

        if (import.meta.env.DEV) {
            void import('@/src/views/update/updatePreview').then(({ registerUpdatePromptPreview, registerWhatsNewPreview }) => {
                if (isUnmounted) return
                cleanupPreview = registerUpdatePromptPreview(openPromptDialog)
                cleanupWhatsNewPreview = registerWhatsNewPreview(openWhatsNewDialog)
            })
        }

        const whatsNew = await updateService.getWhatsNew()
        if (whatsNew && !isUnmounted) {
            dialogOpen = true
            try {
                await openWhatsNewDialog(whatsNew)
                if (!isUnmounted) {
                    updateService.ackWhatsNew()
                }
            } finally {
                dialogOpen = false
            }
        }

        if (isUnmounted) return
        const pending = queuedPrompt ?? await updateService.getPrompt()
        queuedPrompt = null
        if (pending && !isUnmounted) void showPrompt(pending)
    })

    onUnmounted(() => {
        isUnmounted = true
        cleanupPreview?.()
        cleanupPreview = null
        cleanupWhatsNewPreview?.()
        cleanupWhatsNewPreview = null
        updateService.offPrompt()
    })
}
