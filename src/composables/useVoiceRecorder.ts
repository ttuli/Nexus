import { computed, onBeforeUnmount, onDeactivated, ref, shallowRef, watch } from 'vue';
import { ElMessage } from 'element-plus';
import { VOICE_CONFIG } from '@shared/config/message';
import { useSessionStore } from '@/src/store/session';
import { useUserStore } from '@/src/store/user';
import { captureLocalAudio } from '@/src/utils/captureLocalAudio';
import { encodeWaveform } from '@/src/utils/voice';
import { acquireVoiceFocus, releaseRecording, stopVoice, voicePlayer } from './useVoicePlayer';

const { minSeconds, maxSeconds, mimeType, bitsPerSecond, sampleIntervalMs, liveSampleCount } = VOICE_CONFIG;

interface Take {
    key: string;
    owner: number;
    stream?: MediaStream;
    recorder?: MediaRecorder;
    context?: AudioContext;
    interval?: number;
    limit?: number;
    started?: number;
    levels: number[];
}

export function useVoiceRecorder(disabled: () => boolean) {
    const sessions = useSessionStore();
    const user = useUserStore();
    const draft = computed(() => sessions.voiceDrafts[sessions.currentSessionKey]);
    const phase = ref<'idle' | 'requesting' | 'recording' | 'finishing'>('idle');
    const elapsed = ref(0);
    const levels = shallowRef<number[]>([]);
    let take: Take | undefined;

    function release(current: Take) {
        window.clearInterval(current.interval);
        window.clearTimeout(current.limit);
        current.stream?.getTracks().forEach(track => track.stop());
        void current.context?.close();
        releaseRecording();
    }

    function stop(discard = false) {
        if (!take || phase.value === 'finishing') return;
        const current = take;
        if (discard || !current.recorder || current.started === undefined) {
            take = undefined;
            phase.value = 'idle';
        } else {
            phase.value = 'finishing';
            elapsed.value = Math.min(maxSeconds, (performance.now() - current.started) / 1000);
        }
        if (current.recorder?.state === 'recording') current.recorder.stop();
        release(current);
    }

    function finish(current: Take, chunks: Blob[]) {
        if (current !== take) return;
        if (phase.value !== 'finishing') stop();
        take = undefined;
        phase.value = 'idle';
        if (current.owner !== user.getUserID() || !sessions.getSession(current.key)) return;
        if (elapsed.value < minSeconds) {
            ElMessage.info('录音时间太短，请至少录制 ' + minSeconds + ' 秒');
            return;
        }
        if (!chunks.length) {
            ElMessage.error('未能获取录音，请重试');
            return;
        }
        const file = new File(chunks, 'voice-' + Date.now() + '.webm', { type: current.recorder?.mimeType || mimeType });
        sessions.setVoiceDraft(current.key, {
            file, duration: elapsed.value, waveform: encodeWaveform(current.levels),
        });
    }

    async function start() {
        if (disabled() || take || !sessions.currentSessionKey) return;
        if (!navigator.mediaDevices?.getUserMedia || !window.MediaRecorder?.isTypeSupported(mimeType)) {
            ElMessage.error('当前设备不支持语音录制');
            return;
        }
        const current: Take = {
            key: sessions.currentSessionKey, owner: user.getUserID(), levels: [],
        };
        take = current;
        phase.value = 'requesting';
        elapsed.value = 0;
        levels.value = [];
        try {
            const granted = await acquireVoiceFocus('record');
            if (take !== current) return;
            if (!granted) return stop(true);
            const stream = await captureLocalAudio();
            // 用户可能在系统权限对话框打开期间点击取消、切换会话或接听来电。
            if (take !== current) {
                stream.getTracks().forEach(track => track.stop());
                return;
            }
            current.stream = stream;
            const context = current.context = new AudioContext();
            const analyser = context.createAnalyser();
            context.createMediaStreamSource(stream).connect(analyser);
            const samples = new Float32Array(analyser.fftSize);
            const chunks: Blob[] = [];
            const recorder = current.recorder = new MediaRecorder(stream, { mimeType, audioBitsPerSecond: bitsPerSecond });
            recorder.ondataavailable = ({ data }) => {
                if (data.size) chunks.push(data);
            };
            recorder.onstop = () => finish(current, chunks);
            recorder.onerror = () => {
                if (take !== current) return;
                stop(true);
                ElMessage.error('录音失败，请检查麦克风后重试');
            };
            stream.getAudioTracks().forEach(track => {
                track.onended = () => {
                    if (take === current) stop();
                };
            });
            recorder.start();
            const started = current.started = performance.now();
            phase.value = 'recording';
            current.interval = window.setInterval(() => {
                elapsed.value = Math.min(maxSeconds, (performance.now() - started) / 1000);
                analyser.getFloatTimeDomainData(samples);
                let squareSum = 0;
                for (const sample of samples) squareSum += sample * sample;
                // 压缩动态范围，让轻声和正常语音都能显示清晰的起伏。
                const rms = Math.sqrt(squareSum / samples.length);
                current.levels.push(Math.min(1, Math.sqrt(rms * 5)));
                levels.value = current.levels.slice(-liveSampleCount);
            }, sampleIntervalMs);
            current.limit = window.setTimeout(() => stop(), maxSeconds * 1000);
        } catch (error) {
            if (take !== current) return;
            stop(true);
            const name = (error as DOMException)?.name;
            ElMessage.error(name === 'NotAllowedError' ? '请在系统设置中允许 Nexus 使用麦克风' :
                name === 'NotFoundError' ? '未找到麦克风，请连接后重试' : '无法开始录音，请检查麦克风是否被占用');
        }
    }

    function interrupt() {
        stop();
        stopVoice();
    }

    function discardDraft() {
        sessions.setVoiceDraft(sessions.currentSessionKey, null);
    }

    const handleEscape = (event: KeyboardEvent) => {
        if (event.key !== 'Escape' || !take) return;
        event.preventDefault();
        stop(true);
    };
    watch(phase, state => {
        if (state === 'idle') window.removeEventListener('keydown', handleEscape);
        else window.addEventListener('keydown', handleEscape);
    });
    // 在切换会话的同一轮同步取消，包括仍在等待系统麦克风授权的情况。
    watch(() => sessions.currentSessionKey, () => stop(true), { flush: 'sync' });
    watch(draft, (_, previous) => {
        if (previous && voicePlayer.active.value === previous.file) stopVoice();
        if (previous && voicePlayer.failed.value === previous.file) voicePlayer.failed.value = undefined;
    });
    watch(disabled, value => {
        if (value) interrupt();
    });
    onDeactivated(interrupt);
    onBeforeUnmount(() => {
        window.removeEventListener('keydown', handleEscape);
        interrupt();
    });
    return { draft, phase, elapsed, levels, start, stop, discardDraft };
}
