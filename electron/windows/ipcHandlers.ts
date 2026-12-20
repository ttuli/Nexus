import { ipcMain, BrowserWindow, IpcMainEvent, IpcMainInvokeEvent } from 'electron';
import {
    IpcChannels,
    TrayMenuAction,
    TrayMenuSize,
} from '@shared/types';
import { WindowKey } from '@shared/config/windowKeys';
import { CreateWindowRequest } from './windowAttribute';
import { callWindowController } from './callWindowController';
// 只取类型：windowManager 反过来要导入本文件，值导入会成环
import type WindowManager from './windowManager';

/**
 * 取出发来消息的窗口，已销毁或取不到则返回 null（send 与 invoke 两种事件都收）
 */
function getSenderWindow(manager: WindowManager, event: IpcMainEvent | IpcMainInvokeEvent): BrowserWindow | null {
    const sender = BrowserWindow.fromWebContents(event.sender);
    return sender && manager.isValidWindow(sender) ? sender : null;
}

/**
 * 设置窗口相关 IPC 处理器
 */
export function setupWindowIpcHandlers(manager: WindowManager): void {
    // 只有主窗口可以录音。播放互斥由主进程仲裁，避免历史窗口的声音录进消息。
    let recorder: Electron.WebContents | undefined;
    const releaseRecorder = () => {
        recorder?.removeListener('did-start-loading', releaseRecorder);
        recorder?.removeListener('render-process-gone', releaseRecorder);
        recorder = undefined;
    };
    ipcMain.handle(IpcChannels.VOICE_FOCUS, ({ sender }, action: 'record' | 'play' | 'release') => {
        if (action === 'release') {
            if (sender === recorder) releaseRecorder();
            return 'ok';
        }
        if (manager.getWindow(WindowKey.Call)) return 'call';
        if (recorder && !recorder.isDestroyed() && recorder !== sender) return 'recording';
        if (action === 'record') {
            if (manager.getWindow(WindowKey.Home)?.webContents !== sender) return 'denied';
            releaseRecorder();
            recorder = sender;
            // 刷新页面或渲染进程退出时不会收到主动释放请求。
            sender.once('did-start-loading', releaseRecorder);
            sender.once('render-process-gone', releaseRecorder);
        }
        for (const key of [WindowKey.Home, WindowKey.History]) {
            const target = manager.getWindow(key);
            if (target && target.webContents !== sender) manager.sendMessage(key, IpcChannels.VOICE_INTERRUPT);
        }
        return 'ok';
    });

    // 创建新窗口
    ipcMain.on(IpcChannels.WINDOW_NEW, (_e: IpcMainEvent, config: CreateWindowRequest) => {
        manager.CreateWindow(config);
    });

    // 最小化窗口
    ipcMain.on(IpcChannels.WINDOW_MINIMIZE, (event: IpcMainEvent) => {
        try {
            getSenderWindow(manager, event)?.minimize();
        } catch (error) {
            console.error('Failed to minimize window:', error);
        }
    });

    // 最大化/还原窗口
    ipcMain.on(IpcChannels.WINDOW_MAXIMIZE, (event: IpcMainEvent) => {
        try {
            const sender = getSenderWindow(manager, event);
            if (!sender) return;
            if (sender.isMaximized()) {
                sender.unmaximize();
            } else {
                sender.maximize();
            }
        } catch (error) {
            console.error('Failed to maximize/unmaximize window:', error);
        }
    });

    // 关闭窗口
    ipcMain.on(IpcChannels.WINDOW_CLOSE, (event: IpcMainEvent) => {
        try {
            getSenderWindow(manager, event)?.close();
        } catch (error) {
            console.error('Failed to close window:', error);
        }
    });

    // 隐藏窗口（最小化到托盘）
    ipcMain.on(IpcChannels.WINDOW_HIDE, (event: IpcMainEvent) => {
        try {
            getSenderWindow(manager, event)?.hide();
        } catch (error) {
            console.error('Failed to hide window:', error);
        }
    });

    // 显示窗口
    ipcMain.on(IpcChannels.WINDOW_SHOW, (_event: IpcMainEvent, key: WindowKey) => {
        manager.showWindow(key);
    });

    // 向指定窗口发送消息
    ipcMain.on(IpcChannels.WINDOW_SEND_TO, (_event: IpcMainEvent, { key, channel, data }: { key: WindowKey; channel: string; data?: any }) => {
        manager.sendMessage(key, channel, data);
    });

    // 广播消息到所有窗口
    ipcMain.on(IpcChannels.WINDOW_PUBLISH, (_event: IpcMainEvent, { channel, data }: { channel: string; data?: any }) => {
        manager.broadcastMessage(channel, data);
    });

    // 窗口 ready 信号（统一处理所有窗口）
    ipcMain.on(IpcChannels.WINDOW_READY, (event: IpcMainEvent) => {
        manager.notifyWindowReady(event.sender.id);
    });

    // 独立入口窗口挂载时拉取本次打开的初始 data
    ipcMain.handle(IpcChannels.WINDOW_GET_DATA, (event: IpcMainInvokeEvent) => {
        return manager.getWindowData(event.sender.id) ?? null;
    });

    // 检查窗口是否焦点状态 (invoke)
    ipcMain.handle(IpcChannels.WINDOW_IS_FOCUSED, (event) => {
        try {
            return getSenderWindow(manager, event)?.isFocused() ?? false;
        } catch (error) {
            console.error('Failed to get window focused state:', error);
            return false;
        }
    });

    // 任务栏闪烁
    ipcMain.on(IpcChannels.WINDOW_FLASH_FRAME, (event) => {
        try {
            const sender = getSenderWindow(manager, event);
            // 仅在窗口未聚焦时闪烁
            if (sender && !sender.isFocused()) {
                sender.flashFrame(true);
            }
        } catch (error) {
            console.error('Failed to handle flash frame request:', error);
        }
    });

    // 托盘菜单：渲染层量完尺寸上报
    ipcMain.on(IpcChannels.TRAY_MENU_READY, (_event: IpcMainEvent, size: TrayMenuSize) => {
        manager.handleTrayMenuReady(size);
    });

    // 托盘菜单：渲染层透明首帧已提交，主进程恢复窗口不透明度
    ipcMain.on(IpcChannels.TRAY_MENU_PAINTED, (_event: IpcMainEvent, seq: number) => {
        manager.handleTrayMenuPainted(seq);
    });

    // 托盘菜单：执行菜单项
    ipcMain.on(IpcChannels.TRAY_MENU_ACTION, (_event: IpcMainEvent, action: TrayMenuAction) => {
        manager.runTrayMenuAction(action);
    });

    // 托盘菜单：收起
    ipcMain.on(IpcChannels.TRAY_MENU_CLOSE, () => {
        manager.hideTrayMenu();
    });

    // 通话悬浮窗：展开前确保位于屏幕工作区内（仅平移不改尺寸）
    ipcMain.handle(IpcChannels.CALL_WINDOW_ENSURE_VISIBLE, (event) => {
        const sender = getSenderWindow(manager, event);
        if (!sender) return false;
        callWindowController.ensureExpandedVisible(sender);
        return true;
    });

    // 通话悬浮窗：切换透明区域鼠标穿透
    ipcMain.on(IpcChannels.CALL_WINDOW_SET_IGNORE_MOUSE, (event: IpcMainEvent, ignore: boolean) => {
        const sender = getSenderWindow(manager, event);
        if (!sender) return;
        callWindowController.setIgnoreMouse(sender, Boolean(ignore));
    });

    // 通话悬浮窗：手动拖拽
    ipcMain.on(IpcChannels.CALL_WINDOW_DRAG_START, (event: IpcMainEvent) => {
        const sender = getSenderWindow(manager, event);
        if (!sender) return;
        callWindowController.startDrag(sender);
    });

    ipcMain.on(IpcChannels.CALL_WINDOW_DRAG_MOVE, (event: IpcMainEvent) => {
        const sender = getSenderWindow(manager, event);
        if (!sender) return;
        callWindowController.moveDrag(sender);
    });

    ipcMain.on(IpcChannels.CALL_WINDOW_DRAG_END, (event: IpcMainEvent) => {
        callWindowController.endDrag(event.sender.id);
    });
}
