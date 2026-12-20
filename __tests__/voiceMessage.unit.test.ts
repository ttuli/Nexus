import { beforeEach, describe, expect, it, jest } from '@jest/globals';
import { createPinia, setActivePinia } from 'pinia';
import { ApiTypes, ImTypes } from '@shared/types';
import { VOICE_CONFIG } from '@shared/config/message';
import { decodeWaveform, encodeWaveform, formatVoiceTime } from '@/src/utils/voice';
import { buildAudioWsMessage } from '@/src/utils/messageBuilder';
import { convertWSMessageToIChatMessage, getLastContent } from '@/src/utils/messageConverter';
import { useSessionStore } from '@/src/store/session';
import { useMessageStore } from '@/src/store/message';
import { useChatPage } from '@/src/composables/useChatPage';
import { fileService } from '@/src/services/fileService';
import { messageService } from '@/src/services/messageService';
import { settingService } from '@/src/services/settingService';
import { websocketService } from '@/src/services/websocketService';
import { chatService } from '@/src/services/chatService';
import { getHistory } from '@/src/apis/message';

jest.mock('@shared/config/env', () => ({ getEnv: () => '' }));
jest.mock('element-plus', () => ({ ElMessage: { error: jest.fn() } }));
jest.mock('@/src/apis/message', () => ({ getHistory: jest.fn() }));
jest.mock('@/src/services/cacheService', () => ({}));
jest.mock('@/src/services/groupService', () => ({}));
jest.mock('@/src/services/sessionService', () => ({ sessionService: { saveMany: jest.fn() } }));
jest.mock('@/src/services/messageService', () => ({
    messageService: { saveMessage: jest.fn(), saveMessages: jest.fn(), deleteMessage: jest.fn() },
}));
jest.mock('@/src/services/settingService', () => ({ settingService: { saveMediaBuffer: jest.fn() } }));
jest.mock('@/src/services/websocketService', () => ({ websocketService: { send: jest.fn() } }));
jest.mock('@/src/services/fileService', () => ({
    fileService: { uploadFile: jest.fn(), checkLocalFileExists: jest.fn() },
}));
jest.mock('@/src/utils/resourceUrl', () => ({ toResourceUrl: (path: string) => path }));
jest.mock('@/src/utils/mediaUtils', () => ({}));
jest.mock('@/src/utils/messageForward', () => ({}));
jest.mock('@/src/composables/messageJump', () => ({}));
jest.mock('@/src/store/user', () => ({ useUserStore: () => ({ getUserID: () => 1 }) }));

const { MessageType, SessionType, MessageStatus } = ImTypes;
const ext = { [VOICE_CONFIG.waveformKey]: '09az' };
const url = 'https://example.invalid/chat/voice';
const metadata = { url, duration: 12, size: 135, format: VOICE_CONFIG.mimeType, ext };
const draft = {
    file: new File(['voice'], 'voice.webm', { type: VOICE_CONFIG.mimeType }),
    waveform: '09az', duration: 12.3,
};

beforeEach(() => {
    jest.clearAllMocks();
    setActivePinia(createPinia());
    const sessions = useSessionStore();
    sessions.sessionList = [{ session_key: '1_2', session_id: '17', type: SessionType.SESSION_TYPE_PRIVATE } as ImTypes.Session];
    sessions.currentSessionKey = '1_2';
    sessions.setVoiceDraft('1_2', draft);
});

describe('语音消息', () => {
    it('波形有界、保留峰值，缺失或异常数据回退为等高进度条', () => {
        const data = Array(1500).fill(0);
        data[749] = 1;
        const encoded = encodeWaveform(data);
        expect(encoded).toHaveLength(VOICE_CONFIG.waveformLength);
        expect(Math.max(...decodeWaveform(encoded))).toBe(1);
        expect(decodeWaveform('???')).toEqual(decodeWaveform());
        expect(decodeWaveform('0'.repeat(1000))).toEqual(decodeWaveform());
        expect(formatVoiceTime(60)).toBe('1:00');
    });

    it.each([
        ['1_2', SessionType.SESSION_TYPE_PRIVATE, MessageType.CHAT_AUDIO],
        ['2', SessionType.SESSION_TYPE_GROUP, MessageType.GROUP_AUDIO],
    ] as const)('会话 %s 的 WS 编解码保留波形和时长', (key, sessionType, type) => {
        const { msg, localMsg } = buildAudioWsMessage(metadata, '17', key, sessionType, 1);
        expect(msg.type).toBe(type);
        expect(msg.route_target).toEqual([2]);
        expect(getLastContent(localMsg)).toBe('[语音]');
        const incoming = convertWSMessageToIChatMessage({ ...msg, msg_id: '81', msg_seq: '31' });
        expect(incoming).toMatchObject({ ...metadata, sessionKey: key, type, msgId: '81', clientId: localMsg.clientId });
    });

    it('离线补拉按服务端 extra 字段还原音频元数据', async () => {
        jest.mocked(getHistory).mockResolvedValue({
            data: { list: [{
                msg_type: MessageType.CHAT_AUDIO, msg_id: '81', session_id: '17', seq: '31',
                media_url: url, extra: JSON.stringify({ 20: 12, 1: 135, 3: VOICE_CONFIG.mimeType, ext }),
            }] },
        } as Awaited<ReturnType<typeof getHistory>>);
        const result = await chatService.fetchMessagesSince('1_2', '0', 1);
        expect(result.messages[0]).toMatchObject({ ...metadata, sessionKey: '1_2' });
    });

    it('缓存失败保留草稿，不产生消息或上传', async () => {
        jest.mocked(settingService.saveMediaBuffer).mockRejectedValueOnce(new Error('no space'));
        const log = jest.spyOn(console, 'error').mockImplementation(() => {});
        try {
            await useChatPage().sendAudioMessage(draft);
            expect(useSessionStore().voiceDrafts['1_2']).toBe(draft);
            expect(useMessageStore().messages).toHaveLength(0);
            expect(fileService.uploadFile).not.toHaveBeenCalled();
        } finally { log.mockRestore(); }
    });

    it('上传失败后从本地重传，WS 失败后复用 OSS 地址，始终只有一个气泡', async () => {
        const page = useChatPage();
        const log = jest.spyOn(console, 'error').mockImplementation(() => {});
        const fetchLocal = jest.spyOn(globalThis, 'fetch').mockResolvedValue(new Response('voice'));
        jest.mocked(settingService.saveMediaBuffer).mockResolvedValue('voice.bin');
        jest.mocked(fileService.checkLocalFileExists).mockResolvedValue(true);
        jest.mocked(fileService.uploadFile)
            .mockImplementationOnce(() => ({ promise: Promise.reject(new Error('offline')), abort: jest.fn() }))
            .mockImplementationOnce(() => ({ promise: Promise.resolve(url), abort: jest.fn() }));
        jest.mocked(websocketService.send).mockResolvedValue({ success: false });
        try {
            await Promise.all([page.sendAudioMessage(draft), page.sendAudioMessage(draft)]);
            expect(settingService.saveMediaBuffer).toHaveBeenCalledTimes(1);
            expect(useSessionStore().voiceDrafts['1_2']).toBeUndefined();
            const [bubble] = useMessageStore().messages;
            expect(bubble).toMatchObject({
                type: MessageType.CHAT_AUDIO, ext, duration: 12, localPath: 'voice.bin',
                status: MessageStatus.MESSAGE_STATUS_FAILED,
            });
            expect(fileService.uploadFile).toHaveBeenCalledWith(draft.file, ApiTypes.file.FileType.FileTypeChatFile, expect.any(Function));
            const initial = bubble.clientId;
            await page.resendMessage(bubble);
            expect(bubble.clientId).not.toBe(initial);
            expect(bubble).toMatchObject({ url, status: MessageStatus.MESSAGE_STATUS_FAILED });
            await page.resendMessage(bubble);
            expect(fetchLocal).toHaveBeenCalledTimes(1);
            expect(fileService.uploadFile).toHaveBeenCalledTimes(2);
            expect(websocketService.send).toHaveBeenCalledTimes(2);
            expect(messageService.saveMessage).toHaveBeenCalledTimes(3);
            expect(useMessageStore().messages).toHaveLength(1);
            const sent = jest.mocked(websocketService.send).mock.calls[1][0];
            expect(convertWSMessageToIChatMessage(sent)).toMatchObject({ url, ext, duration: 12 });
        } finally {
            log.mockRestore();
            fetchLocal.mockRestore();
        }
    });
});
