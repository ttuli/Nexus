import { afterEach, beforeEach, describe, expect, it, jest } from '@jest/globals';
import { ElMessage } from 'element-plus';
import { ImTypes, type ILocalAudioMessage } from '@shared/types';
import { VOICE_CONFIG } from '@shared/config/message';
import { messageService } from '@/src/services/messageService';
import { stopVoice, voiceKey, voicePlayer } from '@/src/composables/useVoicePlayer';

jest.mock('element-plus', () => ({ ElMessage: { error: jest.fn(), info: jest.fn() } }));
jest.mock('@/src/services/ipcService', () => ({ ipcService: { invoke: async () => ({ data: 'ok' }) } }));
jest.mock('@/src/services/messageService', () => ({ messageService: { markVoicePlayed: jest.fn() } }));
jest.mock('@/src/utils/resourceUrl', () => ({ toResourceUrl: (path: string) => path }));

const message: ILocalAudioMessage = {
    type: ImTypes.MessageType.CHAT_AUDIO,
    sessionKey: '1_2', sessionId: '17', msgId: '89', seq: '3',
    fromUserId: 2, sendTime: 123, isRead: true,
    status: ImTypes.MessageStatus.MESSAGE_STATUS_DELIVERED,
    localPath: 'missing.bin', url: 'https://example.invalid/audio', duration: 6,
};
const settle = () => new Promise(resolve => setImmediate(resolve));
const originalAudio = globalThis.Audio;

class TestAudio {
    onplaying?: () => void;
    async play() { this.onplaying?.(); }
    pause() {}
    load() {}
    removeAttribute() {}
}

beforeEach(() => {
    jest.clearAllMocks();
    globalThis.Audio = TestAudio as unknown as typeof Audio;
    jest.spyOn(URL, 'createObjectURL').mockReturnValue('blob:test');
    jest.spyOn(URL, 'revokeObjectURL').mockImplementation(() => {});
});

afterEach(() => {
    stopVoice();
    globalThis.Audio = originalAudio;
    jest.useRealTimers();
    jest.restoreAllMocks();
});

describe('语音播放', () => {
    it('本地和网络都失效时退出加载、给出失败反馈，不标记为已播放，重试成功才标记', async () => {
        const close = jest.fn<() => void>();
        jest.mocked(ElMessage.error).mockReturnValueOnce({ close });
        const fetch = jest.spyOn(globalThis, 'fetch')
            .mockResolvedValueOnce(new Response(null, { status: 404 }))
            .mockRejectedValueOnce(new Error('offline'))
            .mockResolvedValueOnce(new Response(null, { status: 404 }))
            .mockResolvedValueOnce(new Response('voice'));
        voicePlayer.toggle(message, true);
        await settle();
        expect(fetch.mock.calls.map(call => call[0])).toEqual([message.localPath, message.url]);
        expect(voicePlayer.loading.value).toBe(false);
        expect(voicePlayer.failed.value).toBe(voiceKey(message));
        expect(ElMessage.error).toHaveBeenCalledTimes(1);
        expect(messageService.markVoicePlayed).not.toHaveBeenCalled();

        voicePlayer.toggle(message, true);
        await settle();
        expect(voicePlayer.failed.value).toBeUndefined();
        expect(close).toHaveBeenCalledTimes(1);
        expect(voicePlayer.playing.value).toBe(true);
        expect(messageService.markVoicePlayed).toHaveBeenCalledWith('1_2', '89');
    });

    it('本地解码错误时继续加载网络副本', async () => {
        const fetch = jest.spyOn(globalThis, 'fetch').mockImplementation(async () => new Response('data'));
        jest.spyOn(TestAudio.prototype, 'play').mockRejectedValueOnce(new Error('corrupt'));
        voicePlayer.toggle(message, false);
        await settle();
        expect(fetch).toHaveBeenCalledTimes(2);
        expect(voicePlayer.playing.value).toBe(true);
        expect(URL.revokeObjectURL).toHaveBeenCalledTimes(1);
        expect(ElMessage.error).not.toHaveBeenCalled();
    });

    it('切换会话后迟到的资源不得播放或误报失败', async () => {
        let finish!: (response: Response) => void;
        jest.spyOn(globalThis, 'fetch').mockImplementation(() => new Promise(resolve => { finish = resolve; }));
        voicePlayer.toggle(message, true);
        await settle();
        stopVoice();
        finish(new Response('audio'));
        await settle();
        expect(URL.createObjectURL).not.toHaveBeenCalled();
        expect(ElMessage.error).not.toHaveBeenCalled();
        expect(messageService.markVoicePlayed).not.toHaveBeenCalled();
    });

    it('网络一直无响应时超时反馈，不会卡在加载中', async () => {
        jest.useFakeTimers();
        jest.spyOn(globalThis, 'fetch').mockImplementation(() => new Promise(() => {}));
        voicePlayer.toggle(message, true);
        await jest.advanceTimersByTimeAsync(VOICE_CONFIG.loadTimeoutMs);
        expect(voicePlayer.loading.value).toBe(false);
        expect(ElMessage.error).toHaveBeenCalledTimes(1);
    });
});
