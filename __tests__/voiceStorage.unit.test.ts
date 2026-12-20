import { expect, it, jest } from '@jest/globals';
import { DatabaseSync, type SQLInputValue } from 'node:sqlite';
import { messageStore } from '@/electron/db/messageStore';
import { ImTypes, type ILocalAudioMessage } from '@shared/types';

jest.mock('@shared/config/env', () => ({ getEnv: () => '' }));
jest.mock('@/electron/db/dbWorkerBridge', () => ({
    dbBridge: {
        execute: (_: string, sql: string, params: SQLInputValue[]) => db.prepare(sql).run(...params),
        get: (_: string, sql: string, params: SQLInputValue[]) => db.prepare(sql).get(...params),
        query: (_: string, sql: string, params: SQLInputValue[]) => db.prepare(sql).all(...params),
        transaction: (_: string, ops: { sql: string; params: SQLInputValue[] }[]) => {
            for (const { sql, params } of ops) db.prepare(sql).run(...params);
        },
    },
}));

let db: DatabaseSync;

it('单条写入、批量补拉保留本机录音和播放标记，不修改会话已读状态', async () => {
    db = new DatabaseSync(':memory:');
    try {
        db.exec(`
            CREATE TABLE deleted_messages (session_key TEXT, msg_id TEXT);
            CREATE TABLE chat_messages (
                pk TEXT PRIMARY KEY, session_id TEXT, session_key TEXT, msg_id TEXT, client_id TEXT,
                from_user_id INTEGER, send_time INTEGER, seq INTEGER, type INTEGER, status INTEGER,
                is_read INTEGER, data TEXT, updated_at INTEGER
            );
        `);
        const message: ILocalAudioMessage = {
            type: ImTypes.MessageType.CHAT_AUDIO, status: ImTypes.MessageStatus.MESSAGE_STATUS_DELIVERED,
            msgId: '39', sessionKey: '1_2', sessionId: '10', seq: '8', fromUserId: 2, sendTime: 100,
            duration: 4, url: 'https://example.invalid/audio', isRead: false,
        };
        await messageStore.saveMessage({ ...message, localPath: 'voice.bin' });
        await messageStore.markVoicePlayed('1_2', '39');
        await messageStore.saveMessage(message);
        await messageStore.saveMessages([message, { ...message, msgId: '40', seq: '9' }]);
        const rows = await messageStore.searchHistoryMessages('1_2', { limit: 5, category: 'audio' });
        expect(rows).toHaveLength(2);
        expect(rows[0]).toMatchObject({ msgId: '39', isPlayed: true, localPath: 'voice.bin', isRead: false });
        expect(rows[1]).not.toHaveProperty('isPlayed');
        expect(rows[1]).not.toHaveProperty('localPath');
    } finally {
        db.close();
    }
});
