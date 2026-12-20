import { afterEach, beforeEach, describe, expect, it, jest } from '@jest/globals';
import { createPinia, setActivePinia } from 'pinia';
import { effectScope } from 'vue';
import { VOICE_CONFIG } from '@shared/config/message';
import { ImTypes } from '@shared/types';
import { useSessionStore } from '@/src/store/session';
import { useVoiceRecorder } from '@/src/composables/useVoiceRecorder';
import { captureLocalAudio } from '@/src/utils/captureLocalAudio';
import { releaseRecording } from '@/src/composables/useVoicePlayer';

jest.mock('vue', () => ({
    ...jest.requireActual<typeof import('vue')>('vue'),
    onBeforeUnmount: jest.fn(), onDeactivated: jest.fn(),
}));
jest.mock('element-plus', () => ({ ElMessage: { error: jest.fn(), info: jest.fn() } }));
jest.mock('@/src/store/user', () => ({ useUserStore: () => ({ getUserID: () => 1 }) }));
jest.mock('@/src/utils/captureLocalAudio', () => ({ captureLocalAudio: jest.fn() }));
jest.mock('@/src/composables/useVoicePlayer', () => ({
    acquireVoiceFocus: async () => true, releaseRecording: jest.fn(), stopVoice: jest.fn(),
    voicePlayer: { active: {}, failed: {} },
}));

class Recorder {
    static isTypeSupported() { return true; }
    state = 'inactive';
    onstop?: () => void;
    ondataavailable?: (event: { data: Blob }) => void;
    start() { this.state = 'recording'; }
    stop() {
        this.state = 'inactive';
        // 与浏览器一致，停止和最终收到数据之间允许切换会话。
        queueMicrotask(() => {
            this.ondataavailable?.({ data: new Blob(['take']) });
            this.onstop?.();
        });
    }
}

const track = { stop: jest.fn() };
const stream = { getTracks: () => [track], getAudioTracks: () => [track] } as unknown as MediaStream;
let scope: ReturnType<typeof effectScope>;
let recorder: ReturnType<typeof useVoiceRecorder>;
const globals = {
    window: globalThis.window, AudioContext: globalThis.AudioContext, MediaRecorder: globalThis.MediaRecorder,
};
const media = Object.getOwnPropertyDescriptor(navigator, 'mediaDevices');

beforeEach(() => {
    jest.useFakeTimers();
    jest.clearAllMocks();
    setActivePinia(createPinia());
    const sessions = useSessionStore();
    sessions.currentSessionKey = '1_2';
    sessions.sessionList = [{ session_key: '1_2' } as ImTypes.Session];
    jest.mocked(captureLocalAudio).mockResolvedValue(stream);
    Object.defineProperty(navigator, 'mediaDevices', { configurable: true, value: { getUserMedia: jest.fn() } });
    Object.assign(globalThis, {
        MediaRecorder: Recorder,
        window: { MediaRecorder: Recorder, addEventListener: jest.fn(), removeEventListener: jest.fn(),
            clearInterval, clearTimeout, setTimeout, setInterval },
        AudioContext: class {
            createAnalyser() { return { fftSize: 4, getFloatTimeDomainData: (data: Float32Array) => data.fill(0.2) }; }
            createMediaStreamSource() { return { connect: jest.fn() }; }
            close() {}
        },
    });
    scope = effectScope();
    recorder = scope.run(() => useVoiceRecorder(() => false))!;
});

afterEach(() => {
    scope.stop();
    Object.assign(globalThis, globals);
    if (media) Object.defineProperty(navigator, 'mediaDevices', media);
    else Reflect.deleteProperty(navigator, 'mediaDevices');
    jest.useRealTimers();
});

describe('录音生命周期', () => {
    it('切换会话直接丢弃录音，迟到的 onstop 不创建草稿', async () => {
        await recorder.start();
        jest.advanceTimersByTime(1800);
        useSessionStore().currentSessionKey = '1_3';
        expect(track.stop).toHaveBeenCalledTimes(1);
        expect(releaseRecording).toHaveBeenCalledTimes(1);
        jest.runAllTicks();
        expect(recorder.phase.value).toBe('idle');
        expect(useSessionStore().voiceDrafts).toEqual({});
    });

    it('等待系统权限时切换会话，授权返回后立即释放迟到的音轨', async () => {
        let grant!: (stream: MediaStream) => void;
        jest.mocked(captureLocalAudio).mockImplementation(() => new Promise(resolve => { grant = resolve; }));
        const starting = recorder.start();
        await Promise.resolve();
        useSessionStore().currentSessionKey = '1_3';
        grant(stream);
        await starting;
        expect(track.stop).toHaveBeenCalledTimes(1);
        expect(recorder.phase.value).toBe('idle');
        expect(useSessionStore().voiceDrafts).toEqual({});
    });

    it('短录音被丢弃，到达上限只生成试听草稿，重录期间切换会话保留原草稿', async () => {
        await recorder.start();
        jest.advanceTimersByTime(400);
        recorder.stop();
        jest.runAllTicks();
        expect(recorder.draft.value).toBeUndefined();
        await recorder.start();
        jest.advanceTimersByTime(VOICE_CONFIG.maxSeconds * 1000);
        const draft = recorder.draft.value;
        expect(draft.duration).toBe(VOICE_CONFIG.maxSeconds);
        expect(draft.waveform).toHaveLength(VOICE_CONFIG.waveformLength);
        await recorder.start();
        jest.advanceTimersByTime(1500);
        useSessionStore().currentSessionKey = '1_3';
        jest.runAllTicks();
        expect(useSessionStore().voiceDrafts['1_2']).toBe(draft);
        expect(recorder.draft.value).toBeUndefined();
    });
});
