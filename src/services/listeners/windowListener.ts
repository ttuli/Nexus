/**
 * 窗口状态监听器
 * 处理 WINDOW_STATE IPC 频道
 * 负责响应窗口聚焦/失焦等状态变化
 */

import { ipcService } from '../ipcService'
import { IpcChannels } from '@shared/types'
import { useSessionStore } from '@/src/store/session'
import { applyThemeToDom, isValidTheme } from '@/src/composables/useTheme'

export function initWindowListener(): void {
    ipcService.on(IpcChannels.WINDOW_STATE, (_event, state) => {
        const sessionStore = useSessionStore()
        switch (state) {
            case 'focused':
                sessionStore.clearUnread(sessionStore.currentSessionKey)
                break
            default:
                break
        }
    })

    ipcService.on(IpcChannels.THEME_SYNC, (_event, theme) => {
        if (isValidTheme(theme)) {
            applyThemeToDom(theme)
        }
    })
}
