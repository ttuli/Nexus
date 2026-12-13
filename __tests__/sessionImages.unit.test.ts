import { ImTypes } from '@shared/types';
import type { IChatMessage, ILocalImageMessage, ILocalTextMessage } from '@shared/types/chatMessage';

jest.mock('@/src/services/fileService', () => ({
    fileService: {
        checkLocalFileExists: jest.fn(),
    },
}));

// resourceUrl.ts 含 Vite 专属 import.meta.env，在 Jest CommonJS 环境中按相同协议规则提供轻量替身
jest.mock('@/src/utils/resourceUrl', () => ({
    toResourceUrl: (pathOrUrl: string, opts: Record<string, unknown>) => {
        if (!pathOrUrl) return '';
        if (pathOrUrl.startsWith('localcache://')) return pathOrUrl;
        const encoded = Buffer.from(pathOrUrl, 'utf8').toString('base64url');
        const encodedOpts = Buffer.from(JSON.stringify(opts), 'utf8').toString('base64url');
        return `localcache://${encoded}?opts=${encodedOpts}`;
    },
}));

import { fileService } from '@/src/services/fileService';
import { collectMemoryImages } from '@/src/utils/sessionImages';

const mockCheckExists = fileService.checkLocalFileExists as jest.MockedFunction<typeof fileService.checkLocalFileExists>;

function makeImageMsg(overrides: Partial<ILocalImageMessage> = {}): ILocalImageMessage {
    return {
        msgId: '1',
        sessionId: 's_1',
        clientId: 'c1',
        sessionKey: 'u_2',
        fromUserId: 1,
        type: ImTypes.MessageType.CHAT_IMAGE,
        status: ImTypes.MessageStatus.MESSAGE_STATUS_SENT,
        sendTime: 1000,
        seq: '1',
        isRead: true,
        url: 'https://cdn.example.com/a.png',
        width: 800,
        height: 600,
        size: 1024,
        format: 'png',
        ...overrides,
    };
}

function makeTextMsg(msgId: string): ILocalTextMessage {
    return {
        msgId,
        sessionId: 's_1',
        clientId: `ct_${msgId}`,
        sessionKey: 'u_2',
        fromUserId: 1,
        type: ImTypes.MessageType.CHAT_TEXT,
        status: ImTypes.MessageStatus.MESSAGE_STATUS_SENT,
        sendTime: 1000,
        seq: msgId,
        isRead: true,
        content: 'hello',
    };
}

describe('collectMemoryImages', () => {
    beforeEach(() => {
        mockCheckExists.mockReset();
        mockCheckExists.mockResolvedValue(false);
    });

    it('collects only valid image messages in order and skips text, recalled, and sending items', async () => {
        const img1 = makeImageMsg({ msgId: '1', clientId: 'c1', url: 'https://cdn.example.com/1.png' });
        const recalled = makeImageMsg({
            msgId: '2',
            clientId: 'c2',
            url: 'https://cdn.example.com/recalled.png',
            status: ImTypes.MessageStatus.MESSAGE_STATUS_RECALLED,
        });
        const sending = makeImageMsg({
            msgId: '3',
            clientId: 'c3',
            url: 'https://cdn.example.com/sending.png',
            status: ImTypes.MessageStatus.MESSAGE_STATUS_SENDING,
            uploadProgress: 40,
        });
        const groupImg = makeImageMsg({
            msgId: '4',
            clientId: 'c4',
            type: ImTypes.MessageType.GROUP_IMAGE,
            url: 'https://cdn.example.com/4.png',
        });

        const messages: IChatMessage[] = [makeTextMsg('0'), img1, recalled, sending, groupImg];
        const res = await collectMemoryImages(messages, groupImg);

        expect(res.urls).toHaveLength(2);
        expect(res.index).toBe(1);
    });

    it('locates exact message index even when the same image URL is sent multiple times', async () => {
        const sameUrl = 'https://cdn.example.com/dup.png';
        const first = makeImageMsg({ msgId: '10', clientId: 'c10', url: sameUrl });
        const second = makeImageMsg({ msgId: '11', clientId: 'c11', url: sameUrl });
        const third = makeImageMsg({ msgId: '12', clientId: 'c12', url: sameUrl });

        const res = await collectMemoryImages([first, second, third], second);

        expect(res.urls).toHaveLength(3);
        expect(res.urls[0]).toBe(res.urls[1]);
        expect(res.index).toBe(1);
    });

    it('prefers existing localPath over remote url and falls back to remote url when missing', async () => {
        mockCheckExists.mockImplementation(async (p: string) => p === 'C:\\local\\exists.png');

        const localHit = makeImageMsg({
            msgId: '20',
            localPath: 'C:\\local\\exists.png',
            url: 'https://cdn.example.com/remote1.png',
        });
        const localMiss = makeImageMsg({
            msgId: '21',
            localPath: 'C:\\local\\deleted.png',
            url: 'https://cdn.example.com/remote2.png',
        });

        const res = await collectMemoryImages([localHit, localMiss], localHit);

        expect(res.urls).toHaveLength(2);
        expect(res.index).toBe(0);
        expect(res.urls[0]).not.toBe(res.urls[1]);
        // 解码验证第一条走了本地路径，第二条走了远端 URL
        const decodeHost = (u: string) => {
            const b64 = u.slice('localcache://'.length).split('?')[0].replace(/-/g, '+').replace(/_/g, '/');
            return Buffer.from(b64, 'base64').toString('utf8');
        };
        expect(decodeHost(res.urls[0])).toBe('C:\\local\\exists.png');
        expect(decodeHost(res.urls[1])).toBe('https://cdn.example.com/remote2.png');
    });

    it('falls back to opening only the target image when not present in messages', async () => {
        const orphan = makeImageMsg({ msgId: '99', clientId: 'c99', url: 'https://cdn.example.com/orphan.png' });
        const res = await collectMemoryImages([], orphan);

        expect(res.urls).toHaveLength(1);
        expect(res.index).toBe(0);
    });
});
