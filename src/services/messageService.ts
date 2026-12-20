/**
 * 消息持久化服务 (Message Database Service)
 * 封装所有与 SQLite（通过 IPC）的消息读写操作
 * 不涉及状态管理，不依赖 Pinia Store
 */
import { IChatMessage, LocalHistoryQuery } from '@shared/types/chatMessage';
import { IpcChannels } from '@shared/types/ipc';
import { ipcService } from './ipcService';
import { toRaw } from 'vue';

class MessageService {
    async markVoicePlayed(sessionKey: string, msgId: string): Promise<void> {
        const result = await ipcService.invoke(IpcChannels.MSG_VOICE_PLAYED, sessionKey, msgId);
        if (!result.success) console.warn('[MessageService] markVoicePlayed failed:', result.error);
    }

    /**
     * 保存单条消息到 SQLite (纯数据库写入，无 UI/Store 副作用)
     */
    async saveMessage(message: IChatMessage): Promise<void> {
        const res = await ipcService.invoke(IpcChannels.MSG_SAVE, JSON.parse(JSON.stringify(toRaw(message))));
        if (!res.success) throw new Error(res.error ?? `IPC call failed: ${IpcChannels.MSG_SAVE}`);
    }

    /**
     * 批量保存消息（upsert many）
     */
    async saveMessages(messages: IChatMessage[]): Promise<void> {
        if (messages.length === 0) return;
        const res = await ipcService.invoke(IpcChannels.MSG_SAVE_MANY, messages.map(m => JSON.parse(JSON.stringify(toRaw(m)))));
        if (!res.success) {
            console.error('[MessageService] saveMessages failed:', res.error);
        }
    }

    /**
     * 按 clientId / msgId 更新本地 SQLite 中的消息状态（无需完整消息对象，
     * status 列与 data JSON 由主进程同步更新）。用于撤回等只持有 msgId 的场景。
     * @param sessionKey 会话标识（非空即可，DB 定位实际按 msgId/clientId 全局查找）
     */
    async updateMessageStatus(sessionKey: string, clientId: string, status: number, msgId?: string, seq?: string): Promise<void> {
        const res = await ipcService.invoke(IpcChannels.MSG_UPDATE_STATUS, sessionKey, clientId, status, msgId, seq);
        if (!res.success) {
            console.error('[MessageService] updateMessageStatus failed:', res.error);
        }
    }

    /**
     * 从本地 SQLite 拉取历史消息
     * @param sessionKey  会话 session_key（本地标识，如 private_123_456）
     * @param beforeSeq   排他性上界（Lamport seq 字符串）：只返回 seq < beforeSeq 的消息；
     *                    undefined 表示从最新开始（无上界）
     * @param limit       最多返回条数
     */
    async getLocalHistoryMessages(sessionKey: string, beforeSeq: string | undefined, limit: number): Promise<IChatMessage[]> {
        const res = await ipcService.invoke<IChatMessage[]>(
            IpcChannels.MSG_GET_HISTORY,
            sessionKey,
            beforeSeq,
            limit,
        );
        if (res.success && Array.isArray(res.data)) {
            return res.data;
        }
        return [];
    }

    /**
     * 从本地 SQLite 取 afterSeq 之后最早的一页（主窗口跳转定位后往下翻）
     * @returns 按 seq 升序；读库失败时返回空数组（与 getLocalHistoryMessages 一致）
     */
    async getLocalMessagesAfter(sessionKey: string, afterSeq: string, limit: number): Promise<IChatMessage[]> {
        const res = await ipcService.invoke<IChatMessage[]>(IpcChannels.MSG_GET_NEWER, sessionKey, afterSeq, limit);
        if (res.success && Array.isArray(res.data)) return res.data;
        if (!res.success) console.error('[MessageService] getLocalMessagesAfter failed:', res.error);
        return [];
    }

    /**
     * 检索本地历史消息（历史消息窗口用）：只读本地 SQLite，可按类型、关键词筛选
     * @returns 按 seq 升序（末条最新）；不足 limit 条说明没有更早的了
     * @throws 读库失败时抛出，由调用方显示「加载失败」
     */
    async searchLocalHistory(sessionKey: string, query: LocalHistoryQuery): Promise<IChatMessage[]> {
        const res = await ipcService.invoke<IChatMessage[]>(IpcChannels.MSG_SEARCH_HISTORY, sessionKey, { ...query });
        if (!res.success) throw new Error(res.error ?? `IPC call failed: ${IpcChannels.MSG_SEARCH_HISTORY}`);
        return Array.isArray(res.data) ? res.data : [];
    }

    /**
     * 删除单条本地消息（并记墓碑，防止历史回源把它拉回来）
     * @returns 是否真的删掉了一行
     */
    async deleteMessage(sessionKey: string, msgId: string, clientId: string): Promise<boolean> {
        const res = await ipcService.invoke<boolean>(IpcChannels.MSG_DELETE, sessionKey, msgId, clientId);
        if (!res.success) {
            console.error('[MessageService] deleteMessage failed:', res.error);
            return false;
        }
        return res.data === true;
    }

    /**
     * 读取会话最新一条本地消息（删除后重算会话预览用）
     */
    async getLatestMessage(sessionKey: string): Promise<IChatMessage | null> {
        const res = await ipcService.invoke<IChatMessage | null>(IpcChannels.MSG_GET_LATEST, sessionKey);
        if (!res.success) {
            console.error('[MessageService] getLatestMessage failed:', res.error);
            return null;
        }
        return res.data ?? null;
    }

    /**
     * 批量只读查询多个会话的最新一页本地消息（用于离线同步后补热 / mousedown 预热）
     */
    async getLocalLatestMessagesBatch(sessionKeys: string[], limit: number): Promise<Record<string, IChatMessage[]>> {
        if (sessionKeys.length === 0 || limit <= 0) return {};
        try {
            const res = await ipcService.invoke<Record<string, IChatMessage[]>>(
                IpcChannels.MSG_GET_LATEST_BATCH,
                sessionKeys,
                limit,
            );
            if (res.success && res.data && typeof res.data === 'object') {
                return res.data;
            }
            if (!res.success) {
                console.error('[MessageService] getLocalLatestMessagesBatch failed:', res.error);
            }
            return {};
        } catch (e) {
            console.error('[MessageService] getLocalLatestMessagesBatch error:', e);
            return {};
        }
    }

    /**
     * 清除指定会话的全部本地消息记录
     */
    async clearMessagesBySessionId(sessionId: string): Promise<void> {
        const res = await ipcService.invoke(IpcChannels.MSG_CLEAR_SESSION, sessionId);
        if (!res.success) {
            console.error('[MessageService] clearMessagesBySessionId failed:', res.error);
        }
    }

    /**
     * 清空当前登录账号的全部本地聊天消息缓存并重置会话摘要（保留会话列表本身）
     */
    async clearAllMessages(): Promise<{ success: boolean; error?: string }> {
        const res = await ipcService.invoke(IpcChannels.MSG_CLEAR_ALL);
        return {
            success: res?.success === true,
            error: res?.error,
        };
    }

}

export const messageService = new MessageService();
export default messageService;
