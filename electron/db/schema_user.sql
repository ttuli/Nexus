-- ============================================================
-- 用户私有数据库 schema（{userId}.db）
-- 存放与登录账户强绑定的私有数据，不同账户完全隔离
-- ============================================================

-- 通用 KV 缓存表（存储账户私有数据：好友列表、已加入的群列表等）
CREATE TABLE IF NOT EXISTS resource_cache (
    type       TEXT    NOT NULL,
    id         INTEGER NOT NULL,
    data       TEXT    NOT NULL,
    expires_at INTEGER NOT NULL,
    PRIMARY KEY (type, id)
);
CREATE INDEX IF NOT EXISTS idx_resource_expires ON resource_cache(expires_at);


-- ============================================================
-- 消息主表
-- 设计原则：
--   data 列存全量 JSON（IChatMessage），读取时直接 JSON.parse 还原。
--   其余列只提炼查询/索引必需的基础字段，写入时同步更新。
-- ============================================================
CREATE TABLE IF NOT EXISTS chat_messages (
    -- ── 主键 ──────────────────────────────────────────────────
    -- 格式：msg:{sessionId}:{msgId}  /  cid:{sessionId}:{clientId}  /  tmp:...\
    pk           TEXT    NOT NULL PRIMARY KEY,

    -- ── 索引/查询字段（来自 ILocalMessageBase）────────────────
    session_id   TEXT    NOT NULL DEFAULT '',    -- 服务端会话 ID（服务器分配）
    session_key  TEXT    NOT NULL DEFAULT '',    -- 本地会话 Key（前端本地唯一标识，如 private_123_456）
    msg_id       TEXT    NOT NULL DEFAULT '',    -- 服务端消息 ID（int64 → string）
    client_id    TEXT    NOT NULL DEFAULT '',    -- 客户端消息 ID（乐观更新标识）
    from_user_id INTEGER NOT NULL DEFAULT 0,     -- 发送者 UID
    send_time    INTEGER NOT NULL,               -- 发送时间（Unix ms），用于分页排序
    seq          INTEGER NOT NULL DEFAULT 0,     -- 消息序号（增量同步游标）
    type         INTEGER NOT NULL,               -- MessageType 枚举值
    status       INTEGER NOT NULL DEFAULT 0,     -- MessageStatus 枚举值
    is_read      INTEGER NOT NULL DEFAULT 0,     -- 0=未读, 1=已读

    -- ── 全量消息数据 ──────────────────────────────────────────
    data         TEXT    NOT NULL,               -- JSON.stringify(IChatMessage)

    -- ── 本地元数据 ────────────────────────────────────────────
    updated_at   INTEGER NOT NULL DEFAULT (strftime('%s', 'now') * 1000)
);

-- ============================================================
-- 索引
-- ============================================================

-- 核心查询：按会话 session_key 分页（send_time DESC）——前端最常用
CREATE INDEX IF NOT EXISTS idx_messages_sessionkey_time
    ON chat_messages (session_key, send_time)
    WHERE session_key != '';

-- 无 WHERE 条件版本：参数化查询 session_key = ? 时 SQLite 推不出 session_key != ''，
-- 首页加载与 getLatestMessage 的 ORDER BY send_time DESC 依赖此索引避免临时排序
CREATE INDEX IF NOT EXISTS idx_messages_sessionkey_sendtime
    ON chat_messages (session_key, send_time);

-- 兼容旧服务端 session_id 查询
CREATE INDEX IF NOT EXISTS idx_messages_session_time
    ON chat_messages (session_id, send_time)
    WHERE session_id != '';

-- 去重查询：通过 session_key + msg_id 快速定位（主路径）
CREATE INDEX IF NOT EXISTS idx_messages_sessionkey_msgid
    ON chat_messages (session_key, msg_id)
    WHERE msg_id != '';

-- 去重查询：通过 session_key + client_id 快速定位（乐观更新回填）
CREATE INDEX IF NOT EXISTS idx_messages_sessionkey_clientid
    ON chat_messages (session_key, client_id)
    WHERE client_id != '';

-- 按会话 + seq 分页：历史消息窗口的检索（可带类型 / 关键词筛选）顺着索引倒着扫，凑满一页即停。
-- 不加 WHERE：查询写的是 session_key = ?，部分索引的条件 session_key != '' 推不出来，用不上
CREATE INDEX IF NOT EXISTS idx_messages_sessionkey_seq
    ON chat_messages (session_key, seq);




-- ============================================================
-- 会话表（存储会话列表）
-- ============================================================
CREATE TABLE IF NOT EXISTS sessions (
    session_id        TEXT,
    type              INTEGER NOT NULL,
    session_key       TEXT PRIMARY KEY,
    max_seq           INTEGER NOT NULL DEFAULT 0,
    last_sender       INTEGER NOT NULL DEFAULT 0,
    last_content      TEXT NOT NULL DEFAULT '',
    last_message_time INTEGER NOT NULL DEFAULT 0,
    unread_count      INTEGER NOT NULL DEFAULT 0,
    is_top            INTEGER NOT NULL DEFAULT 1,
    is_disturb        INTEGER NOT NULL DEFAULT 1,
    create_time       INTEGER NOT NULL DEFAULT 0,
    update_time       INTEGER NOT NULL DEFAULT 0,
    is_in_list        INTEGER NOT NULL DEFAULT 0,
    has_at_me         INTEGER NOT NULL DEFAULT 0
);

CREATE INDEX IF NOT EXISTS idx_sessions_sessionid 
    ON sessions(session_id) 
    WHERE session_id != '';


-- ============================================================
-- 已删除消息墓碑表
--
-- 「删除」是纯本地操作（服务端无删除接口），但删掉行之后本地这一页会变短，
-- chatService.getHistoryMessages 会判定窗口不完整而回源 API 重新落库，
-- 被删的消息就又回来了。故记下已删除的 msg_id，在写入侧拦掉。
--
-- 只记录拿到过服务端 msg_id 的消息：未确认的本地消息（仅有 client_id）
-- 服务端没有副本，删掉就不会再回来，无需墓碑。
-- ============================================================
CREATE TABLE IF NOT EXISTS deleted_messages (
    session_key TEXT    NOT NULL,
    msg_id      TEXT    NOT NULL,
    deleted_at  INTEGER NOT NULL,
    PRIMARY KEY (session_key, msg_id)
);
