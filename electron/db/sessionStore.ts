import { dbBridge } from './dbWorkerBridge';
import type { ImTypes } from '@shared/types';
import { toSeq, seqToBigInt } from '@shared/utils/seq';

type StoredSession = ImTypes.Session & { is_in_list?: number; has_at_me?: number };

class SessionStore {
    /**
     * 获取所有会话列表
     */
    async getAll(): Promise<StoredSession[]> {
        // max_seq 为 Lamport 序号（int64），直接读取会丢精度，CAST 为 TEXT 后以 string 返回
        const rows = await dbBridge.query<any>(
            'user',
            'SELECT session_id, type, session_key, CAST(max_seq AS TEXT) AS max_seq, last_sender, last_content, last_message_time, unread_count, is_top, is_disturb, create_time, update_time, is_in_list, has_at_me FROM sessions'
        );
        return rows.map(r => ({
            session_id: r.session_id,
            type: r.type,
            session_key: r.session_key || '',
            max_seq: toSeq(r.max_seq),
            last_sender: r.last_sender,
            last_content: r.last_content,
            last_message_time: r.last_message_time,
            unread_count: r.unread_count,
            is_top: r.is_top,
            is_disturb: r.is_disturb,
            create_time: r.create_time,
            update_time: r.update_time,
            is_in_list: r.is_in_list ?? 0,
            has_at_me: r.has_at_me ?? 0,
        }));
    }

    /**
     * 获取单个会话
     */
    async get(keyOrId: string): Promise<StoredSession | null> {
        const row = await dbBridge.get<any>(
            'user',
            'SELECT session_id, type, session_key, CAST(max_seq AS TEXT) AS max_seq, last_sender, last_content, last_message_time, unread_count, is_top, is_disturb, create_time, update_time, is_in_list, has_at_me FROM sessions WHERE session_key = ? OR session_id = ?',
            [keyOrId, keyOrId]
        );
        if (!row) return null;
        return {
            session_id: row.session_id,
            type: row.type,
            session_key: row.session_key || '',
            max_seq: toSeq(row.max_seq),
            last_sender: row.last_sender,
            last_content: row.last_content,
            last_message_time: row.last_message_time,
            unread_count: row.unread_count,
            is_top: row.is_top,
            is_disturb: row.is_disturb,
            create_time: row.create_time,
            update_time: row.update_time,
            is_in_list: row.is_in_list ?? 0,
            has_at_me: row.has_at_me ?? 0,
        };
    }

    async save(session: StoredSession): Promise<void> {
        await dbBridge.execute(
            'user',
            `INSERT INTO sessions (
                session_id, type, session_key, max_seq, last_sender, last_content, 
                last_message_time, unread_count, is_top, is_disturb, create_time, update_time, is_in_list, has_at_me
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
            ON CONFLICT(session_key) DO UPDATE SET
                session_id = CASE WHEN EXCLUDED.session_id != '' THEN EXCLUDED.session_id ELSE sessions.session_id END,
                type = EXCLUDED.type,
                max_seq = CASE WHEN EXCLUDED.max_seq > sessions.max_seq THEN EXCLUDED.max_seq ELSE sessions.max_seq END,
                last_sender = CASE WHEN EXCLUDED.last_message_time >= sessions.last_message_time THEN EXCLUDED.last_sender ELSE sessions.last_sender END,
                last_content = CASE WHEN EXCLUDED.last_message_time >= sessions.last_message_time THEN EXCLUDED.last_content ELSE sessions.last_content END,
                last_message_time = CASE WHEN EXCLUDED.last_message_time >= sessions.last_message_time THEN EXCLUDED.last_message_time ELSE sessions.last_message_time END,
                unread_count = EXCLUDED.unread_count,
                is_top = EXCLUDED.is_top,
                is_disturb = EXCLUDED.is_disturb,
                update_time = EXCLUDED.update_time,
                is_in_list = EXCLUDED.is_in_list,
                has_at_me = EXCLUDED.has_at_me`,
            [
                session.session_id,
                session.type,
                session.session_key,
                seqToBigInt(session.max_seq),
                session.last_sender,
                session.last_content,
                session.last_message_time,
                session.unread_count,
                session.is_top,
                session.is_disturb,
                session.create_time,
                session.update_time,
                session.is_in_list ?? 0,
                session.has_at_me ? 1 : 0
            ]
        );
    }

    /**
     * 批量保存会话
     *
     * 注意：last_content / last_sender / last_message_time 受 last_message_time 单调门控
     * （EXCLUDED.last_message_time >= sessions.last_message_time 才更新），用于防止乱序旧
     * 摘要覆盖较新值。前提是调用方（renderer 内存层 updateSessionSummary/upsertSession）保证
     * last_message_time 单调不回退——否则同一条最后消息因时间源不一致回退时，这些字段会被门控挡住。
     */
    async saveMany(sessions: StoredSession[]): Promise<void> {
        if (!sessions.length) return;
        const ops = sessions.map(s => ({
            sql: `INSERT INTO sessions (
                session_id, type, session_key, max_seq, last_sender, last_content, 
                last_message_time, unread_count, is_top, is_disturb, create_time, update_time, is_in_list, has_at_me
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
            ON CONFLICT(session_key) DO UPDATE SET
                session_id = CASE WHEN EXCLUDED.session_id != '' THEN EXCLUDED.session_id ELSE sessions.session_id END,
                type = EXCLUDED.type,
                max_seq = CASE WHEN EXCLUDED.max_seq > sessions.max_seq THEN EXCLUDED.max_seq ELSE sessions.max_seq END,
                last_sender = CASE WHEN EXCLUDED.last_message_time >= sessions.last_message_time THEN EXCLUDED.last_sender ELSE sessions.last_sender END,
                last_content = CASE WHEN EXCLUDED.last_message_time >= sessions.last_message_time THEN EXCLUDED.last_content ELSE sessions.last_content END,
                last_message_time = CASE WHEN EXCLUDED.last_message_time >= sessions.last_message_time THEN EXCLUDED.last_message_time ELSE sessions.last_message_time END,
                unread_count = EXCLUDED.unread_count,
                is_top = EXCLUDED.is_top,
                is_disturb = EXCLUDED.is_disturb,
                update_time = EXCLUDED.update_time,
                is_in_list = EXCLUDED.is_in_list,
                has_at_me = EXCLUDED.has_at_me`,
            params: [
                s.session_id,
                s.type,
                s.session_key,
                seqToBigInt(s.max_seq),
                s.last_sender,
                s.last_content,
                s.last_message_time,
                s.unread_count,
                s.is_top,
                s.is_disturb,
                s.create_time,
                s.update_time,
                s.is_in_list ?? 0,
                s.has_at_me ? 1 : 0
            ] as unknown[]
        }));
        await dbBridge.transaction('user', ops);
    }

    /**
     * 删除单个会话
     */
    async delete(keyOrId: string): Promise<void> {
        await dbBridge.execute(
            'user',
            'DELETE FROM sessions WHERE session_key = ? OR session_id = ?',
            [keyOrId, keyOrId]
        );
    }

    /**
     * 清空会话表
     */
    async clear(): Promise<void> {
        await dbBridge.execute('user', 'DELETE FROM sessions', []);
    }
}

export const sessionStore = new SessionStore();
