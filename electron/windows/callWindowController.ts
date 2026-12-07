import { BrowserWindow, screen } from 'electron';
import {
    EXPANDED_WIN_HEIGHT,
    EXPANDED_WIN_WIDTH,
    computeClampedExpandedBounds,
} from './callWindowGeometry';

interface DragState {
    webContentsId: number;
    startCursorX: number;
    startCursorY: number;
    startWinX: number;
    startWinY: number;
}

/**
 * 通话悬浮窗的几何与手动拖拽控制器：
 * 窗体始终保持固定透明尺寸（EXPANDED_WIN_WIDTH × EXPANDED_WIN_HEIGHT），不触发 Electron/DWM resize，
 * 收起态通过 setIgnoreMouseEvents(true, { forward: true }) 穿透透明留白区域；
 * 移动过程固定传标准逻辑宽高，避免 Windows 分数 DPI 下 setBounds 反复取整缩水。
 */
export class CallWindowController {
    private dragState: DragState | null = null;

    public ensureExpandedVisible(win: BrowserWindow): void {
        const cur = win.getBounds();
        const workArea = screen.getDisplayMatching(cur).workArea;
        const target = computeClampedExpandedBounds(cur, workArea);
        if (target.x !== cur.x || target.y !== cur.y) {
            win.setBounds(target);
        }
    }

    public setIgnoreMouse(win: BrowserWindow, ignore: boolean): void {
        if (ignore) {
            win.setIgnoreMouseEvents(true, { forward: true });
        } else {
            win.setIgnoreMouseEvents(false);
        }
    }

    public startDrag(win: BrowserWindow): void {
        const cursor = screen.getCursorScreenPoint();
        const winBounds = win.getBounds();
        this.dragState = {
            webContentsId: win.webContents.id,
            startCursorX: cursor.x,
            startCursorY: cursor.y,
            startWinX: winBounds.x,
            startWinY: winBounds.y,
        };
    }

    public moveDrag(win: BrowserWindow): void {
        if (!this.dragState || this.dragState.webContentsId !== win.webContents.id) return;
        const cursor = screen.getCursorScreenPoint();
        win.setBounds({
            x: Math.round(this.dragState.startWinX + cursor.x - this.dragState.startCursorX),
            y: Math.round(this.dragState.startWinY + cursor.y - this.dragState.startCursorY),
            width: EXPANDED_WIN_WIDTH,
            height: EXPANDED_WIN_HEIGHT,
        });
    }

    public endDrag(webContentsId: number): void {
        if (this.dragState && this.dragState.webContentsId === webContentsId) {
            this.dragState = null;
        }
    }
}

export const callWindowController = new CallWindowController();
