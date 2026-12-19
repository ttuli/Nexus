/**
 * 全局聊天记录清空监听器（主窗口）
 * 处理设置窗口触发 MSG_CLEAR_ALL 后主进程推送的 MSG_ALL_CLEARED：
 * 清空主窗口内存中的消息列表、LRU 预热缓存并重置所有会话卡片摘要，回到未选中空白态。
 */

import { ipcService } from '../ipcService'
import { IpcChannels } from '@shared/types'
import { useMessageStore } from '@/src/store/message'
import { useSessionStore } from '@/src/store/session'
import { clearSessionWarmupState } from '@/src/composables/sessionWarmup'

export function initChatClearListener(): void {
    ipcService.on(IpcChannels.MSG_ALL_CLEARED, () => {
        clearSessionWarmupState()
        const messageStore = useMessageStore()
        const sessionStore = useSessionStore()
        messageStore.clearMessageCache()
        messageStore.resetMessageState()
        messageStore.clearJumpRequest()
        sessionStore.clearAllSessionSummaries()
    })
}
