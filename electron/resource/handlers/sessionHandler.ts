import { ipcMain } from 'electron';
import { sessionStore } from '@/electron/db/sessionStore';
import { tokenManager } from '@/electron/resource/tokenManager';
import { startupWarmupManager } from '@/electron/resource/startupWarmupManager';
import { IpcChannels } from '@shared/types/ipc';
import type { ImTypes } from '@shared/types';

export function setupSessionHandlers(): void {
    /** 获取会话列表 */
    ipcMain.handle(IpcChannels.SESSION_GET_LIST, async () => {
        try {
            const data = await sessionStore.getAll();
            return { success: true, data };
        } catch (err: any) {
            console.error('[sessionHandler] SESSION_GET_LIST error:', err);
            return { success: false, error: String(err?.message ?? err) };
        }
    });

    /** 获取单个会话 */
    ipcMain.handle(IpcChannels.SESSION_GET, async (_event, sessionkey: string) => {
        try {
            const session = await sessionStore.get(sessionkey);
            return { success: true, data: session };
        } catch (err) {
            console.error('[sessionHandler] SESSION_GET error:', err);
            return { success: false, error: (err as Error).message };
        }
    });

    /** 批量保存/更新会话 (Upsert) */
    ipcMain.handle(IpcChannels.SESSION_SAVE_LIST, async (_event, sessionList: ImTypes.Session[]) => {
        try {
            await sessionStore.saveMany(sessionList);
            return { success: true };
        } catch (err: any) {
            console.error('[sessionHandler] SESSION_SAVE_LIST error:', err);
            return { success: false, error: String(err?.message ?? err) };
        }
    });

    /** 删除单个会话 */
    ipcMain.handle(IpcChannels.SESSION_DELETE, async (_event, sessionId: string) => {
        try {
            await sessionStore.delete(sessionId);
            return { success: true };
        } catch (err: any) {
            console.error('[sessionHandler] SESSION_DELETE error:', err);
            return { success: false, error: String(err?.message ?? err) };
        }
    });

    /** 一次性消费登录过渡期并行预读的启动快照 */
    ipcMain.handle(IpcChannels.SESSION_CONSUME_WARMUP, async () => {
        try {
            const userId = tokenManager.getCurrentUserID();
            const data = await startupWarmupManager.consumeSnapshot(userId);
            return { success: true, data };
        } catch (err: any) {
            console.error('[sessionHandler] SESSION_CONSUME_WARMUP error:', err);
            return { success: false, error: String(err?.message ?? err) };
        }
    });

    /** 记录当前账号最近打开的会话 key（供下次启动预热优先命中） */
    ipcMain.handle(IpcChannels.SESSION_SET_LAST_ACTIVE, async (_event, sessionKey: string) => {
        try {
            if (typeof sessionKey === 'string' && sessionKey.trim()) {
                await startupWarmupManager.saveLastActiveSessionKey(sessionKey);
            }
            return { success: true };
        } catch (err: any) {
            console.error('[sessionHandler] SESSION_SET_LAST_ACTIVE error:', err);
            return { success: false, error: String(err?.message ?? err) };
        }
    });
}
