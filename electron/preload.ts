import { ipcRenderer, contextBridge, webUtils } from 'electron'
import { IpcChannels } from '@shared/types/ipc'
import { WINDOW_DEFAULTS } from '@shared/config/window'

// 获取所有允许的 IPC 通道作为白名单
const validChannels = Object.values(IpcChannels)

// 验证通道是否在白名单中
function validateChannel(channel: string) {
  if (channel.startsWith('file-download-progress-')) {
    return
  }
  if (!validChannels.includes(channel as any)) {
    console.error(`[IPC Security] Access denied for channel: ${channel}`)
    throw new Error(`[IPC Security] Blocked unauthorized IPC channel: ${channel}`)
  }
}

// --------- Expose some API to the Renderer process ---------
contextBridge.exposeInMainWorld('ipcRenderer', {
  on(...args: Parameters<typeof ipcRenderer.on>) {
    const [channel, listener] = args
    validateChannel(channel)
    return ipcRenderer.on(channel, (event, ...listenerArgs) => listener(event, ...listenerArgs))
  },
  once(...args: Parameters<typeof ipcRenderer.once>) {
    const [channel, listener] = args
    validateChannel(channel)
    return ipcRenderer.once(channel, (event, ...listenerArgs) => listener(event, ...listenerArgs))
  },
  off(...args: Parameters<typeof ipcRenderer.off>) {
    const [channel] = args
    validateChannel(channel)
    return ipcRenderer.off(...args)
  },
  send(...args: Parameters<typeof ipcRenderer.send>) {
    const [channel] = args
    validateChannel(channel)
    return ipcRenderer.send(...args)
  },
  invoke(...args: Parameters<typeof ipcRenderer.invoke>) {
    const [channel] = args
    validateChannel(channel)
    return ipcRenderer.invoke(...args)
  },
  removeAllListeners(...args: Parameters<typeof ipcRenderer.removeAllListeners>) {
    const [channel] = args
    if (channel) {
      validateChannel(channel as string)
    }
    return ipcRenderer.removeAllListeners(...args)
  },
})

// Expose webUtils for getting local file paths from File objects
contextBridge.exposeInMainWorld('webUtils', {
  getPathForFile: (file: File) => webUtils.getPathForFile(file),
})

// 主进程通过 additionalArguments 透传当前窗口实际生效的原生背景材质（如 Win11 22H2+ 的 acrylic）；
// Windows 10 等不支持原生毛玻璃的环境不传该参数，渲染层自动回退为纯色侧边栏。
const backdropArg = process.argv.find((arg) => arg.startsWith(WINDOW_DEFAULTS.backdropArgPrefix))
const backdropMaterial = backdropArg ? backdropArg.slice(WINDOW_DEFAULTS.backdropArgPrefix.length) : null

contextBridge.exposeInMainWorld('windowEnv', {
  backdropMaterial,
})

