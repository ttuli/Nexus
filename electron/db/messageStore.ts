import { dbBridge } from './dbWorkerBridge';
import type { IChatMessage, LocalHistoryQuery } from '@shared/types/chatMessage';
import { MessageStatus, MessageType } from '@shared/types/proto';
import { DB_CONFIG } from '@shared/config/storage';
import { MESSAGE_FILTER_CONFIG } from '@shared/config/message';
import { toSeq, seqToBigInt, seqPositive } from '@shared/utils/seq';

// ── 表行类型 ──────────────────────────────────────────────────────────────────

interface MessageRow {
    pk: string;
    session_id: string;
    session_key: string;
    msg_id: string;
    client_id: string;
    from_user_id: number;
    send_time: number;
    // seq 列以 int64 存储（写入时绑定 BigInt）；直接读取会丢精度，
    // 仅可用于 = 0 之类的判零检查，精确值一律从 data JSON（string）取
    seq: number;
    type: number;
    status: number;
    is_read: number;
    data: string;
    updated_at: number;
}

// ── 辅助函数 ──────────────────────────────────────────────────────────────────

function buildPk(message: IChatMessage): string {
    if (message.msgId) return `msg:${message.sessionId}:${message.msgId}`;
    if (message.clientId) return `cid:${message.sessionId}:${message.clientId}`;
    return `tmp:${message.sessionId}:${Number(message.sendTime) || Date.now()}:${message.seq}:${Math.random().toString(36).slice(2, 10)}`;
}

function rowToMessage(row: MessageRow): IChatMessage {
    const msg = JSON.parse(row.data) as IChatMessage;
    // 兼容旧数据：历史行 data 内 seq 为 number，统一规整为 string
    msg.seq = toSeq(msg.seq);
    // 兼容旧版实时收到但已落库的消息残留 SENDING / SENT / UNSPECIFIED 状态
    if (
        msg.msgId
        && seqPositive(msg.seq)
        && (
            msg.status === MessageStatus.MESSAGE_STATUS_UNSPECIFIED
            || msg.status === MessageStatus.MESSAGE_STATUS_SENDING
            || msg.status === MessageStatus.MESSAGE_STATUS_SENT
        )
    ) {
        msg.status = MessageStatus.MESSAGE_STATUS_DELIVERED;
    }
    return msg;
}

const placeholders = (count: number) => Array(count).fill('?').join(', ');

/** 转义 LIKE 的通配符（配合 ESCAPE '\'），关键词里的 % 和 _ 按字面匹配 */
const escapeLike = (text: string) => text.replace(/[\\%_]/g, ch => `\\${ch}`);

class MessageStore {
    // ── 私有辅助 ─────────────────────────────────────────────────────────────

    /**
     * 通过 msgId 或 clientId 找到已存在的主键（用于 upsert 去重）
     * 注意：第一个参数是本地 session_key（不是服务端 session_id）
     */
    private async findExistingPk(sessionKey: string, msgId: string, clientId: string): Promise<string | null> {
        if (msgId) {
            const row = await dbBridge.get<Pick<MessageRow, 'pk'>>(
                'user',
                `SELECT pk FROM chat_messages WHERE session_key = ? AND msg_id = ? AND msg_id != '' LIMIT 1`,
                [sessionKey, msgId]
            );
            if (row) return row.pk;
        }
        if (clientId) {
            const row = await dbBridge.get<Pick<MessageRow, 'pk'>>(
                'user',
                `SELECT pk FROM chat_messages WHERE session_key = ? AND client_id = ? AND client_id != '' LIMIT 1`,
                [sessionKey, clientId]
            );
            if (row) return row.pk;
        }
        return null;
    }

    /**
     * 过滤掉已被用户删除的消息（墓碑命中）
     *
     * 删除是纯本地行为，服务端仍持有副本，历史回源时会再次下发。写入侧统一在此拦截，
     * 覆盖所有重新入库的路径（翻页补齐、离线同步等）。
     * 只有带 msgId 的消息需要检查——本地未确认消息不会从服务端回来。
     */
    private async filterDeleted<T extends { sessionKey?: string; msgId?: string }>(items: T[]): Promise<T[]> {
        const withMsgId = items.filter(m => m.msgId);
        if (!withMsgId.length) return items;

        const tombstoned = new Set<string>();
        const chunkSize = DB_CONFIG.sqliteInChunkSize;
        const msgIds = Array.from(new Set(withMsgId.map(m => m.msgId as string)));

        for (let i = 0; i < msgIds.length; i += chunkSize) {
            const chunk = msgIds.slice(i, i + chunkSize);
            const placeholders = chunk.map(() => '?').join(',');
            const rows = await dbBridge.query<{ session_key: string; msg_id: string }>(
                'user',
                `SELECT session_key, msg_id FROM deleted_messages WHERE msg_id IN (${placeholders})`,
                chunk
            );
            for (const row of rows) {
                tombstoned.add(`${row.session_key}:${row.msg_id}`);
            }
        }

        if (!tombstoned.size) return items;
        return items.filter(m => !(m.msgId && tombstoned.has(`${m.sessionKey}:${m.msgId}`)));
    }

    // ── 公开 API ──────────────────────────────────────────────────────────────

    /**
     * 保存单条消息（upsert）
     * 优先通过 msgId / clientId 查找已有记录复用同一 pk，避免重复写入
     */
    async saveMessage(message: IChatMessage): Promise<void> {
        // 使用本地明确的 sessionKey
        const sessionKey = message?.sessionKey;
        if (!sessionKey) return;
        // 用户已删除的消息不再写回（服务端回源会重新下发同一条）
        if ((await this.filterDeleted([message])).length === 0) return;
        // session_id 优先用消息里的值，若无则与 session_key 相同
        const sessionId = message.sessionId || '';
        const msgId = message.msgId || '';
        const clientId = message.clientId || '';

        const existingPk = await this.findExistingPk(sessionKey, msgId, clientId);
        const pk = existingPk ?? buildPk({ ...message, sessionId: sessionKey });

        await dbBridge.execute(
            'user',
            `INSERT OR REPLACE INTO chat_messages
                (pk, session_id, session_key, msg_id, client_id, from_user_id, send_time, seq, type, status, is_read, data, updated_at)
             VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
            [
                pk,
                sessionId,
                sessionKey,
                msgId,
                clientId,
                Number(message.fromUserId) || 0,
                Number(message.sendTime) || Date.now(),
                seqToBigInt(message.seq),
                Number(message.type),
                Number(message.status) || 0,
                message.isRead ? 1 : 0,
                JSON.stringify({ ...message, sessionId, sessionKey, seq: toSeq(message.seq) }),
                Date.now(),
            ]
        );
    }

    /**
     * 批量保存消息（原子事务，保证原子性）
     */
    async saveMessages(messages: IChatMessage[]): Promise<void> {
        if (!messages.length) return;

        // 剔除已被用户删除的消息，避免历史回源把它们重新写回来
        messages = await this.filterDeleted(messages);
        if (!messages.length) return;

        // 直接使用消息自带的 sessionKey
        const resolvedList = messages.map(m => {
            const convKey = m?.sessionKey;
            if (!convKey) return null;
            return { message: m, convKey };
        });
        const validList = resolvedList.filter((item): item is { message: IChatMessage; convKey: string } => item !== null);
        if (!validList.length) return;

        // 提取所有非空的 msgId 和 clientId，使用 Set 去重
        const msgIds = Array.from(new Set(validList.map(m => m.message.msgId).filter(Boolean))) as string[];
        const clientIds = Array.from(new Set(validList.map(m => m.message.clientId).filter(Boolean))) as string[];

        const existingPkMap = new Map<string, string>();
        const chunkSize = DB_CONFIG.sqliteInChunkSize;

        // 批量查询存在的 msgId。
        // 注意：map 键必须与下方查找侧同域——统一用本地 session_key（convKey）。
        // 曾因此处误用 session_id（雪花列）建键导致查找永不命中、REPLACE 走
        // buildPk 的随机临时主键，把重复拉取的整页消息复制成多行。
        for (let i = 0; i < msgIds.length; i += chunkSize) {
            const chunk = msgIds.slice(i, i + chunkSize);
            const placeholders = chunk.map(() => '?').join(',');
            const rows = await dbBridge.query<{ pk: string, session_key: string, msg_id: string }>(
                'user',
                `SELECT pk, session_key, msg_id FROM chat_messages WHERE msg_id IN (${placeholders})`,
                chunk
            );
            for (const row of rows) {
                existingPkMap.set(`${row.session_key}:msg:${row.msg_id}`, row.pk);
            }
        }

        // 批量查询存在的 clientId
        for (let i = 0; i < clientIds.length; i += chunkSize) {
            const chunk = clientIds.slice(i, i + chunkSize);
            const placeholders = chunk.map(() => '?').join(',');
            const rows = await dbBridge.query<{ pk: string, session_key: string, client_id: string }>(
                'user',
                `SELECT pk, session_key, client_id FROM chat_messages WHERE client_id IN (${placeholders})`,
                chunk
            );
            for (const row of rows) {
                existingPkMap.set(`${row.session_key}:cli:${row.client_id}`, row.pk);
            }
        }

        const ops: Array<{ sql: string; params: unknown[] }> = [];

        for (const item of validList) {
            const { message, convKey } = item;
            const msgId = message.msgId || '';
            const clientId = message.clientId || '';
            // convKey 是本地 session_key；session_id 取消息原始值（空则保持空）
            const sessionId = message.sessionId || '';

            // 从 map 中快速匹配 existingPk
            let existingPk: string | null = null;
            if (msgId) {
                existingPk = existingPkMap.get(`${convKey}:msg:${msgId}`) || null;
            }
            if (!existingPk && clientId) {
                existingPk = existingPkMap.get(`${convKey}:cli:${clientId}`) || null;
            }

            const pk = existingPk ?? buildPk({ ...message, sessionId: convKey });

            ops.push({
                sql: `INSERT OR REPLACE INTO chat_messages
                    (pk, session_id, session_key, msg_id, client_id, from_user_id, send_time, seq, type, status, is_read, data, updated_at)
                  VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
                params: [
                    pk,
                    sessionId,
                    convKey,
                    msgId,
                    clientId,
                    Number(message.fromUserId) || 0,
                    Number(message.sendTime) || Date.now(),
                    seqToBigInt(message.seq),
                    Number(message.type),
                    Number(message.status) || 0,
                    message.isRead ? 1 : 0,
                    JSON.stringify({ ...message, sessionId, sessionKey: convKey, seq: toSeq(message.seq) }),
                    Date.now(),
                ],
            });
        }

        if (ops.length > 0) {
            await dbBridge.transaction('user', ops);
        }
    }

    /**
     * 更新消息状态（优先用 clientId 定位，其次 msgId）
     */
    async updateMessageStatus(
        sessionId: string,
        clientId: string,
        status: MessageStatus,
        msgId?: string,
        seq?: string
    ): Promise<void> {
        if (!sessionId || (!clientId && !msgId)) return;

        // 1. 先通过 clientId 或 msgId 定位已有的行和它当前对应的 session_id
        let row: { pk: string; session_id: string } | null = null;
        if (msgId) {
            row = await dbBridge.get<{ pk: string; session_id: string }>(
                'user',
                `SELECT pk, session_id FROM chat_messages WHERE msg_id = ? AND msg_id != '' LIMIT 1`,
                [msgId]
            );
        }
        if (!row && clientId) {
            row = await dbBridge.get<{ pk: string; session_id: string }>(
                'user',
                `SELECT pk, session_id FROM chat_messages WHERE client_id = ? AND client_id != '' LIMIT 1`,
                [clientId]
            );
        }

        if (!row) return;

        // 彻底移除 SQL 迁移逻辑，仅更新当前消息的状态和 seq
        const whereClause = clientId ? "WHERE client_id = ? AND client_id != ''" : "WHERE msg_id = ? AND msg_id != ''";
        const whereParam = clientId || msgId || '';
        
        if (seq !== undefined && seqPositive(seq)) {
            // seq 列绑 BigInt 精确存 int64；data JSON 内以 string 存，避免 JSON.parse 丢精度
            await dbBridge.execute(
                'user',
                `UPDATE chat_messages
                 SET status = ?, seq = ?, msg_id = COALESCE(NULLIF(msg_id, ''), ?), data = json_set(data, '$.status', ?, '$.seq', ?, '$.msgId', COALESCE(NULLIF(json_extract(data, '$.msgId'), ''), ?)), updated_at = ?
                 ${whereClause}`,
                [Number(status), seqToBigInt(seq), msgId || '', Number(status), toSeq(seq), msgId || '', Date.now(), whereParam]
            );
        } else {
            await dbBridge.execute(
                'user',
                `UPDATE chat_messages 
                 SET status = ?, msg_id = COALESCE(NULLIF(msg_id, ''), ?), data = json_set(data, '$.status', ?, '$.msgId', COALESCE(NULLIF(json_extract(data, '$.msgId'), ''), ?)), updated_at = ? 
                 ${whereClause}`,
                [Number(status), msgId || '', Number(status), msgId || '', Date.now(), whereParam]
            );
        }
    }

    /**
     * 更新消息本地文件路径（媒体下载/发送缓存）
     */
    async updateMessageLocalPath(
        sessionKey: string,
        clientId: string,
        msgId: string,
        localPath: string
    ): Promise<void> {
        if (!sessionKey || (!clientId && !msgId)) return;

        const pk = await this.findExistingPk(sessionKey, msgId || '', clientId);
        if (!pk) return;

        await dbBridge.execute(
            'user',
            `UPDATE chat_messages SET data = json_set(data, '$.localPath', ?), updated_at = ? WHERE pk = ?`,
            [localPath, Date.now(), pk]
        );
    }

    /**
     * 获取会话历史消息（分页，倒序 seq 游标）
     *
     * @param sessionKey 会话 Key（前端本地标识，如 private_123_456）
     * @param beforeSeq  排他性上界（Lamport seq 字符串）：只返回 seq > 0 且 seq < beforeSeq 的已确认消息；
     *                   undefined / '' / '0' 表示首页（无上界，含 seq=0 的未确认消息）
     * @param pageSize   每页条数
     * @returns          按 send_time 升序排列的消息（含已标记为失败的未确认消息）
     */
    async getLocalHistoryMessages(sessionKey: string, beforeSeq: string | undefined, pageSize: number): Promise<IChatMessage[]> {
        if (!sessionKey || pageSize <= 0) return [];

        const isFirstPage = !beforeSeq || !seqPositive(beforeSeq);
        // seq 比较在 SQLite 内以 int64 精确进行（参数绑定 BigInt）
        const seqCondition = isFirstPage ? `1 = 1` : `seq > 0 AND seq < ?`;
        // 翻页游标本身按 seq < beforeSeq 截断，直接 ORDER BY seq DESC 命中 (session_key, seq) 索引免临时排序；
        // 首页含 seq = 0 的未确认/失败消息，仍按 send_time DESC 保持时间序
        const orderBy = isFirstPage ? 'send_time DESC' : 'seq DESC';
        const params: unknown[] = isFirstPage
            ? [sessionKey, pageSize]
            : [sessionKey, seqToBigInt(beforeSeq), pageSize];

        let rows = await dbBridge.query<MessageRow>(
            'user',
            `SELECT * FROM chat_messages
             WHERE session_key = ? AND (${seqCondition})
             ORDER BY ${orderBy}
             LIMIT ?`,
            params
        );

        // 逻辑：加载历史时仍未获得服务端 ACK (seq === 0)，且不是正在发送状态，视为失败
        // 本地生成的系统/通知提示（seq === 0）不参与发送态判定
        const failedStatus = MessageStatus.MESSAGE_STATUS_FAILED;
        const toFail = rows.filter(r =>
            r.seq === 0
            && r.type !== MessageType.GROUP_OP_NOTIFICATION
            && r.type !== MessageType.MSG_OP_RECALL
            && r.status !== failedStatus
            && r.status !== MessageStatus.MESSAGE_STATUS_SENDING
        );

        if (toFail.length > 0) {
            const now = Date.now();
            const chunkSize = DB_CONFIG.sqliteInChunkSize;
            for (let i = 0; i < toFail.length; i += chunkSize) {
                const chunk = toFail.slice(i, i + chunkSize);
                const placeholders = chunk.map(() => '?').join(',');
                await dbBridge.execute(
                    'user',
                    `UPDATE chat_messages
                     SET status = ?,
                         data = json_set(data, '$.status', ?),
                         updated_at = ?
                     WHERE pk IN (${placeholders})`,
                    [failedStatus, failedStatus, now, ...chunk.map(r => r.pk)]
                );
            }
            // 同步更新内存中的行，避免重新读取 DB
            for (const row of toFail) {
                row.status = failedStatus;
                try {
                    const data = JSON.parse(row.data) as Record<string, unknown>;
                    data.status = failedStatus;
                    row.data = JSON.stringify(data);
                } catch (e) {
                    console.error('[messageStore] getLocalHistoryMessages parse error:', e);
                }
            }
        }

        // DESC 查出最新→最旧，翻转为升序返回给前端
        return rows.reverse().map(rowToMessage);
    }

    /**
     * 纯只读获取会话最新一页本地消息（无写库副作用，不改写未确认消息状态）。
     * 用于运行期离线同步后补热与交互期 mousedown 预热，避免误将在途发送消息标为失败。
     */
    async getLocalLatestMessagesReadOnly(sessionKey: string, pageSize: number): Promise<IChatMessage[]> {
        if (!sessionKey || pageSize <= 0) return [];
        const rows = await dbBridge.query<MessageRow>(
            'user',
            `SELECT * FROM chat_messages
             WHERE session_key = ?
             ORDER BY send_time DESC
             LIMIT ?`,
            [sessionKey, Math.floor(pageSize)]
        );
        return rows.reverse().map(rowToMessage);
    }

    /**
     * 批量读取多个会话的最新一页本地消息（按 sessionKey 去重）。
     * @param options.readOnly true（默认）走纯只读查询；false 复用首页加载逻辑（冷启动顺带收敛异常退出残留的未确认消息）
     */
    async getLocalLatestMessagesBatch(
        sessionKeys: string[],
        pageSize: number,
        options?: { readOnly?: boolean }
    ): Promise<Record<string, IChatMessage[]>> {
        if (!sessionKeys.length || pageSize <= 0) return {};
        const uniqueKeys = Array.from(new Set(sessionKeys.filter(Boolean)));
        if (!uniqueKeys.length) return {};

        const readOnly = options?.readOnly !== false;
        const entries = await Promise.all(
            uniqueKeys.map(async (key): Promise<[string, IChatMessage[]]> => {
                const list = readOnly
                    ? await this.getLocalLatestMessagesReadOnly(key, pageSize)
                    : await this.getLocalHistoryMessages(key, undefined, pageSize);
                return [key, list];
            })
        );
        return Object.fromEntries(entries);
    }

    /**
     * 往更新的方向取一页（主窗口跳转定位后往下翻）：seq > afterSeq 中最早的 pageSize 条
     *
     * 与 getLocalHistoryMessages 同口径，不过滤类型与状态（聊天窗口要显示撤回提示、群通知）；
     * 未确认的消息（seq = 0）天然不在范围内。只读。
     *
     * @returns 按 seq 升序
     */
    async getLocalMessagesAfter(sessionKey: string, afterSeq: string, pageSize: number): Promise<IChatMessage[]> {
        if (!sessionKey || !seqPositive(afterSeq) || pageSize <= 0) return [];
        const rows = await dbBridge.query<MessageRow>(
            'user',
            `SELECT * FROM chat_messages
             WHERE session_key = ? AND seq > ?
             ORDER BY seq ASC
             LIMIT ?`,
            [sessionKey, seqToBigInt(afterSeq), Math.floor(pageSize)]
        );
        return rows.map(rowToMessage);
    }

    /**
     * 历史消息窗口检索本地消息：按 seq 从新到旧分页，可按类型、关键词筛选
     *
     * 与 getLocalHistoryMessages 的区别：
     * - 只返回服务端已确认（seq > 0）的聊天消息：不含被撤回的原消息，也不含通知类消息（撤回通知、群操作通知）；
     * - 筛选都在 SQL 里做，每页都是凑满的可显示消息，不足 limit 条即说明没有更早的了；
     * - 只读，不会顺带把未确认的消息标成发送失败。
     *
     * 两个方向都能翻：给 beforeSeq 取它之前最新的一页，给 afterSeq 取它之后最早的一页（历史窗口滑动窗口往回滚时用）。
     *
     * @returns 按 seq 升序（末条最新）
     */
    async searchHistoryMessages(sessionKey: string, query: LocalHistoryQuery): Promise<IChatMessage[]> {
        const { beforeSeq, afterSeq, limit, category, keyword } = query;
        if (!sessionKey || !(limit > 0)) return [];
        const newer = !!afterSeq && seqPositive(afterSeq);

        const { historyCategoryTypes, keywordContentTypes, keywordFileNameTypes, notificationTypes } = MESSAGE_FILTER_CONFIG;

        const conditions = [
            'session_key = ?',
            'seq > 0',
            'status != ?',
            `type NOT IN (${placeholders(notificationTypes.length)})`,
        ];
        const params: unknown[] = [sessionKey, MessageStatus.MESSAGE_STATUS_RECALLED, ...notificationTypes];

        // seq 比较在 SQLite 内以 int64 精确进行（参数绑定 BigInt）
        if (newer) {
            conditions.push('seq > ?');
            params.push(seqToBigInt(afterSeq));
        } else if (beforeSeq && seqPositive(beforeSeq)) {
            conditions.push('seq < ?');
            params.push(seqToBigInt(beforeSeq));
        }

        const types = category ? historyCategoryTypes[category] : undefined;
        if (types) {
            conditions.push(`type IN (${placeholders(types.length)})`);
            params.push(...types);
        }

        const word = keyword?.trim();
        if (word) {
            const pattern = `%${escapeLike(word)}%`;
            conditions.push(
                `((type IN (${placeholders(keywordContentTypes.length)}) AND json_extract(data, '$.content') LIKE ? ESCAPE '\\')`
                + ` OR (type IN (${placeholders(keywordFileNameTypes.length)}) AND json_extract(data, '$.fileName') LIKE ? ESCAPE '\\'))`
            );
            params.push(...keywordContentTypes, pattern, ...keywordFileNameTypes, pattern);
        }

        // 走 (session_key, seq) 索引顺着翻页方向扫，凑满一页就停
        const rows = await dbBridge.query<MessageRow>(
            'user',
            `SELECT * FROM chat_messages
             WHERE ${conditions.join(' AND ')}
             ORDER BY seq ${newer ? 'ASC' : 'DESC'}
             LIMIT ?`,
            [...params, Math.floor(limit)]
        );
        if (!newer) rows.reverse();
        return rows.map(rowToMessage);
    }

    /**
     * 删除单条消息（本地删除，服务端无对应接口）
     *
     * 同一事务内删行 + 记墓碑，避免删成功但墓碑没落下导致消息被回源拉回。
     *
     * @returns 是否真的删掉了一行（未找到返回 false）
     */
    async deleteMessage(sessionKey: string, msgId: string, clientId: string): Promise<boolean> {
        if (!sessionKey || (!msgId && !clientId)) return false;

        const pk = await this.findExistingPk(sessionKey, msgId || '', clientId || '');
        if (!pk) return false;

        const ops: Array<{ sql: string; params: unknown[] }> = [
            { sql: 'DELETE FROM chat_messages WHERE pk = ?', params: [pk] },
        ];
        // 仅对已确认消息记墓碑：未确认消息服务端没有副本，删了不会回来
        if (msgId) {
            ops.push({
                sql: 'INSERT OR IGNORE INTO deleted_messages (session_key, msg_id, deleted_at) VALUES (?, ?, ?)',
                params: [sessionKey, msgId, Date.now()],
            });
        }
        await dbBridge.transaction('user', ops);
        return true;
    }

    /**
     * 读取某会话最新一条消息（删除后重算会话预览用）
     */
    async getLatestMessage(sessionKey: string): Promise<IChatMessage | null> {
        if (!sessionKey) return null;
        const row = await dbBridge.get<MessageRow>(
            'user',
            `SELECT * FROM chat_messages WHERE session_key = ? ORDER BY send_time DESC LIMIT 1`,
            [sessionKey]
        );
        return row ? rowToMessage(row) : null;
    }

    /**
     * 清空某会话的所有消息
     */
    async clearMessagesBySessionId(sessionKey: string): Promise<void> {
        if (!sessionKey) return;
        // 优先按 session_key 删（含失败消息），同时用 OR 覆盖服务端 session_id 的旧数据
        await dbBridge.execute(
            'user',
            `DELETE FROM chat_messages WHERE session_key = ? OR session_id = ?`,
            [sessionKey, sessionKey]
        );
    }

    /**
     * 统计当前登录账号本地已缓存的聊天消息总条数（未打开用户库时安全返回 0）
     */
    async getMessageCount(): Promise<number> {
        try {
            const row = await dbBridge.get<{ cnt: number }>(
                'user',
                'SELECT count(*) AS cnt FROM chat_messages'
            );
            return Number(row?.cnt) || 0;
        } catch {
            return 0;
        }
    }

    /**
     * 清空当前登录账号的全部本地聊天消息缓存，并同步重置所有会话的最后消息摘要与未读标记（保留会话列表与置顶/免打扰设置）。
     * 事务提交后执行 VACUUM + WAL TRUNCATE 立即回收数据库文件磁盘空间。
     */
    async clearAllMessages(): Promise<void> {
        await dbBridge.transaction('user', [
            { sql: 'DELETE FROM chat_messages' },
            {
                sql: `UPDATE sessions
                      SET last_content = '',
                          last_sender = 0,
                          last_message_time = 0,
                          unread_count = 0,
                          has_at_me = 0`,
            },
        ]);
        try {
            await dbBridge.vacuumUserDb();
        } catch (err) {
            console.warn('[messageStore] vacuumUserDb after clearAllMessages warning:', err);
        }
    }
}

export const messageStore = new MessageStore();
