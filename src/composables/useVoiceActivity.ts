import { onUnmounted, ref, watch, type Ref } from 'vue';

export interface UseVoiceActivityOptions {
    localStream: Ref<MediaStream | null>;
    remoteStream: Ref<MediaStream | null>;
    localStreamVersion: Ref<number>;
    localEnabled: Ref<boolean>;
    remoteEnabled: Ref<boolean>;
}

interface AnalyserSlot {
    source: MediaStreamAudioSourceNode;
    analyser: AnalyserNode;
    buffer: Uint8Array<ArrayBuffer>;
    lastActiveAt: number;
}

const POLL_INTERVAL_MS = 80;
const START_THRESHOLD = 0.02;
const STOP_THRESHOLD = 0.012;
const HOLD_MS = 320;

/**
 * 基于 Web Audio AnalyserNode 的实时音量/说话状态检测。
 * 仅用于驱动通话双方头像右上角的跳动波形提示，绝不将 AnalyserNode 接到 destination，
 * 避免本地回声或绕过远端 `<audio>` 的静音控制。
 */
export function useVoiceActivity(options: UseVoiceActivityOptions) {
    const isLocalSpeaking = ref(false);
    const isRemoteSpeaking = ref(false);

    let audioCtx: AudioContext | null = null;
    let pollTimer: number | null = null;
    let localSlot: AnalyserSlot | null = null;
    let remoteSlot: AnalyserSlot | null = null;

    function ensureAudioContext(): AudioContext | null {
        if (typeof window === 'undefined') return null;
        if (!audioCtx) {
            const Ctor = window.AudioContext || (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
            if (!Ctor) return null;
            try {
                audioCtx = new Ctor();
            } catch {
                return null;
            }
        }
        if (audioCtx.state === 'suspended') {
            void audioCtx.resume().catch(() => {});
        }
        return audioCtx;
    }

    function disposeSlot(slot: AnalyserSlot | null): null {
        if (!slot) return null;
        try {
            slot.source.disconnect();
        } catch {
            // ignore
        }
        try {
            slot.analyser.disconnect();
        } catch {
            // ignore
        }
        return null;
    }

    function createSlot(stream: MediaStream | null): AnalyserSlot | null {
        if (!stream || stream.getAudioTracks().length === 0) return null;
        const ctx = ensureAudioContext();
        if (!ctx) return null;
        try {
            const source = ctx.createMediaStreamSource(stream);
            const analyser = ctx.createAnalyser();
            analyser.fftSize = 256;
            analyser.smoothingTimeConstant = 0.45;
            source.connect(analyser);
            return {
                source,
                analyser,
                buffer: new Uint8Array(analyser.fftSize),
                lastActiveAt: 0,
            };
        } catch {
            return null;
        }
    }

    function computeRms(slot: AnalyserSlot): number {
        slot.analyser.getByteTimeDomainData(slot.buffer);
        let sum = 0;
        const len = slot.buffer.length;
        for (let i = 0; i < len; i++) {
            const normalized = (slot.buffer[i] - 128) / 128;
            sum += normalized * normalized;
        }
        return Math.sqrt(sum / len);
    }

    function evaluateSlot(slot: AnalyserSlot | null, enabled: boolean, current: boolean, now: number): boolean {
        if (!slot || !enabled) {
            if (slot) slot.lastActiveAt = 0;
            return false;
        }
        const rms = computeRms(slot);
        if (rms >= START_THRESHOLD) {
            slot.lastActiveAt = now;
            return true;
        }
        if (current) {
            if (rms >= STOP_THRESHOLD) {
                slot.lastActiveAt = now;
                return true;
            }
            return now - slot.lastActiveAt < HOLD_MS;
        }
        return false;
    }

    function stopPolling() {
        if (pollTimer !== null) {
            window.clearInterval(pollTimer);
            pollTimer = null;
        }
    }

    function syncPolling() {
        if (!localSlot && !remoteSlot) {
            stopPolling();
            isLocalSpeaking.value = false;
            isRemoteSpeaking.value = false;
            return;
        }
        if (pollTimer !== null) return;
        pollTimer = window.setInterval(() => {
            const now = performance.now();
            isLocalSpeaking.value = evaluateSlot(localSlot, options.localEnabled.value, isLocalSpeaking.value, now);
            isRemoteSpeaking.value = evaluateSlot(remoteSlot, options.remoteEnabled.value, isRemoteSpeaking.value, now);
        }, POLL_INTERVAL_MS);
    }

    watch(
        [options.localStream, options.localStreamVersion],
        ([stream]) => {
            localSlot = disposeSlot(localSlot);
            localSlot = createSlot(stream);
            if (!localSlot) isLocalSpeaking.value = false;
            syncPolling();
        },
        { immediate: true },
    );

    watch(
        options.remoteStream,
        (stream) => {
            remoteSlot = disposeSlot(remoteSlot);
            remoteSlot = createSlot(stream);
            if (!remoteSlot) isRemoteSpeaking.value = false;
            syncPolling();
        },
        { immediate: true },
    );

    watch(options.localEnabled, (enabled) => {
        if (!enabled) {
            if (localSlot) localSlot.lastActiveAt = 0;
            isLocalSpeaking.value = false;
        }
    });

    watch(options.remoteEnabled, (enabled) => {
        if (!enabled) {
            if (remoteSlot) remoteSlot.lastActiveAt = 0;
            isRemoteSpeaking.value = false;
        }
    });

    onUnmounted(() => {
        stopPolling();
        localSlot = disposeSlot(localSlot);
        remoteSlot = disposeSlot(remoteSlot);
        if (audioCtx) {
            void audioCtx.close().catch(() => {});
            audioCtx = null;
        }
    });

    return {
        isLocalSpeaking,
        isRemoteSpeaking,
    };
}
