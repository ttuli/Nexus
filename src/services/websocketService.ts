import { ipcService } from './ipcService'
import { IpcChannels, IpcResponse, ImTypes, ConnectionState } from '@shared/types'



export interface WebSocketStateResponse extends IpcResponse {
    state: ConnectionState
    pendingCount: number
}

class WebSocketService {
    private currentState: ConnectionState = ConnectionState.UNRECOGNIZED
    private stateListeners = new Set<(state: ConnectionState) => void>()
    private stateSubscribed = false

    private ensureStateSubscription(): void {
        if (this.stateSubscribed) return
        this.stateSubscribed = true
        ipcService.on(IpcChannels.WS_STATE_CHANGE, (_e, state) => {
            const nextState = state as ConnectionState
            this.currentState = nextState
            // 复制快照遍历，防止回调内部取消订阅影响迭代
            for (const listener of [...this.stateListeners]) {
                listener(nextState)
            }
        })
    }

    /**
     * 连接 WebSocket
     */
    async connect(): Promise<IpcResponse> {
        return ipcService.invoke(IpcChannels.WS_CONNECT)
    }

    /**
     * 发送核心消息方法
     */
    async send(message: ImTypes.WSMessage, clientId = '', sessionId = ''): Promise<IpcResponse & { sent?: boolean, error?: string }> {
        return ipcService.invoke(IpcChannels.WS_SEND, message, clientId, sessionId)
    }

    /**
     * 发送通话信令：绕开 MessageQueue，断连即失败，不排队不补投。
     * 信令易失，补发一条过期的 offer / ICE 只会让对端困惑。
     */
    async sendSignal(message: ImTypes.WSMessage): Promise<IpcResponse & { sent?: boolean, error?: string }> {
        return ipcService.invoke(IpcChannels.WS_SEND_SIGNAL, message)
    }
    /**
     * 监听连接状态变化（支持多组件独立订阅），返回取消订阅函数
     */
    onStateChange(callback: (state: ConnectionState) => void): () => void {
        this.ensureStateSubscription()
        this.stateListeners.add(callback)
        if (this.currentState !== ConnectionState.UNRECOGNIZED) {
            callback(this.currentState)
        }
        return () => {
            this.stateListeners.delete(callback)
        }
    }

    /**
     * 移除所有连接状态变化监听
     */
    offStateChange() {
        this.stateListeners.clear()
        this.stateSubscribed = false
        ipcService.off(IpcChannels.WS_STATE_CHANGE)
    }
}

export const websocketService = new WebSocketService()
export default websocketService
