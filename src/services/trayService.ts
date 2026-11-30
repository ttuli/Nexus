/**
 * 托盘菜单服务
 * 托盘右键菜单弹层与主进程之间的 IPC 收发，不含任何状态
 */
import { ipcService } from './ipcService'
import { IpcChannels } from '@shared/types'
import { TrayMenuAction, TrayMenuShowPayload, TrayMenuSize } from '@shared/types/window'

class TrayService {
    /**
     * 上报弹层测量尺寸，主进程据此把窗口摆到托盘图标旁并按内容裁到刚好大小
     */
    reportMenuSize(size: TrayMenuSize): void {
        ipcService.send(IpcChannels.TRAY_MENU_READY, size)
    }

    /**
     * 执行菜单项（打开主界面 / 设置 / 退出登录 / 退出），动作实现在主进程 TrayManager
     */
    runAction(action: TrayMenuAction): void {
        ipcService.send(IpcChannels.TRAY_MENU_ACTION, action)
    }

    /**
     * 收起菜单（点击空白处、Esc）；失焦收起由主进程窗口钩子处理
     */
    closeMenu(): void {
        ipcService.send(IpcChannels.TRAY_MENU_CLOSE)
    }

    /**
     * 监听"弹层已显示"，携带主进程分配的展示载荷，用于按需确认首帧并重播入场动画
     */
    onMenuShow(callback: (payload: TrayMenuShowPayload) => void): void {
        ipcService.on(IpcChannels.TRAY_MENU_SHOW, (_event, payload: TrayMenuShowPayload) => callback(payload))
    }

    /**
     * 监听"弹层即将收起"：在主进程真正 window.hide() 前立即复位为透明，让透明帧刷进 DWM
     */
    onMenuHide(callback: () => void): void {
        ipcService.on(IpcChannels.TRAY_MENU_HIDE, () => callback())
    }

    /**
     * 通知主进程透明首帧已提交给合成器，可以恢复窗口不透明度
     */
    notifyMenuPainted(seq: number): void {
        ipcService.send(IpcChannels.TRAY_MENU_PAINTED, seq)
    }

    offMenuShow(): void {
        ipcService.off(IpcChannels.TRAY_MENU_SHOW)
    }

    offMenuHide(): void {
        ipcService.off(IpcChannels.TRAY_MENU_HIDE)
    }
}

export const trayService = new TrayService()
export default trayService
