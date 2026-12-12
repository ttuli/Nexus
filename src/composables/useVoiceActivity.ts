import { onUnmounted, ref, watch, type Ref } from 'vue';
import { CALL_CONFIG } from '@shared/config/constants';

export interface UseVoiceActivityOptions {
    peerConnection: Ref<RTCPeerConnection | null>;
    localEnabled: Ref<boolean>;
    remoteEnabled: Ref<boolean>;
}

interface EnergySnapshot {
    energy: number;
    duration: number;
}

interface SpeakingTracker {
    lastActiveAt: number;
    prevEnergy: EnergySnapshot | null;
}

const {
    pollIntervalMs: POLL_INTERVAL_MS,
    startThreshold: START_THRESHOLD,
    stopThreshold: STOP_THRESHOLD,
    holdMs: HOLD_MS,
} = CALL_CONFIG.voiceActivity;

/**
 * 基于 RTCPeerConnection.getStats() 的被动说话状态检测。
 *
 * 绝不使用 Web Audio（AudioContext + createMediaStreamSource）挂载本地/远端通话流：
 * 在 Chromium / Electron（尤其是 Windows WASAPI + ChromeWideEchoCancellation 管线）下，
 * 将 WebRTC MediaStream 接入 AudioContext 容易干扰回声消除参考路径，引发持续回音、啸叫与音量被压低。
 * 直接读取 libwebrtc 内部计算的 media-source / inbound-rtp audioLevel 完全零侵入。
 */
export function useVoiceActivity(options: UseVoiceActivityOptions) {
    const isLocalSpeaking = ref(false);
    const isRemoteSpeaking = ref(false);

    const localTracker: SpeakingTracker = { lastActiveAt: 0, prevEnergy: null };
    const remoteTracker: SpeakingTracker = { lastActiveAt: 0, prevEnergy: null };

    let pollTimer: number | null = null;
    let pollToken = 0;

    function resetTracker(tracker: SpeakingTracker) {
        tracker.lastActiveAt = 0;
        tracker.prevEnergy = null;
    }

    function computeDeltaRms(
        tracker: SpeakingTracker,
        totalAudioEnergy: number,
        totalSamplesDuration: number,
    ): number | null {
        const prev = tracker.prevEnergy;
        tracker.prevEnergy = { energy: totalAudioEnergy, duration: totalSamplesDuration };
        if (!prev) return null;
        const deltaDuration = totalSamplesDuration - prev.duration;
        const deltaEnergy = totalAudioEnergy - prev.energy;
        if (deltaDuration <= 0 || deltaEnergy < 0) return null;
        return Math.sqrt(deltaEnergy / deltaDuration);
    }

    function evaluateLevel(
        tracker: SpeakingTracker,
        level: number | null,
        enabled: boolean,
        current: boolean,
        now: number,
    ): boolean {
        if (!enabled || level === null) {
            if (!enabled) resetTracker(tracker);
            return false;
        }
        if (level >= START_THRESHOLD) {
            tracker.lastActiveAt = now;
            return true;
        }
        if (current) {
            if (level >= STOP_THRESHOLD) {
                tracker.lastActiveAt = now;
                return true;
            }
            return now - tracker.lastActiveAt < HOLD_MS;
        }
        return false;
    }

    function stopPolling() {
        pollToken++;
        if (pollTimer !== null) {
            window.clearTimeout(pollTimer);
            pollTimer = null;
        }
    }

    async function sampleOnce(token: number) {
        const pc = options.peerConnection.value;
        const localOn = options.localEnabled.value;
        const remoteOn = options.remoteEnabled.value;

        if (!pc || (!localOn && !remoteOn) || pc.connectionState === 'closed') {
            isLocalSpeaking.value = false;
            isRemoteSpeaking.value = false;
            resetTracker(localTracker);
            resetTracker(remoteTracker);
            return;
        }

        try {
            const stats = await pc.getStats();
            if (token !== pollToken) return;

            let localLevel: number | null = null;
            let remoteLevel: number | null = null;

            stats.forEach((report: Record<string, any>) => {
                if (localOn && report.type === 'media-source' && report.kind === 'audio') {
                    if (typeof report.audioLevel === 'number') {
                        localLevel = report.audioLevel;
                    } else if (
                        typeof report.totalAudioEnergy === 'number'
                        && typeof report.totalSamplesDuration === 'number'
                    ) {
                        localLevel = computeDeltaRms(
                            localTracker,
                            report.totalAudioEnergy,
                            report.totalSamplesDuration,
                        );
                    }
                } else if (
                    remoteOn
                    && report.type === 'inbound-rtp'
                    && (report.kind === 'audio' || report.mediaType === 'audio')
                ) {
                    if (typeof report.audioLevel === 'number') {
                        remoteLevel = report.audioLevel;
                    } else if (
                        typeof report.totalAudioEnergy === 'number'
                        && typeof report.totalSamplesDuration === 'number'
                    ) {
                        remoteLevel = computeDeltaRms(
                            remoteTracker,
                            report.totalAudioEnergy,
                            report.totalSamplesDuration,
                        );
                    }
                }
            });

            if (remoteOn && remoteLevel === null) {
                const audioReceiver = pc.getReceivers().find((r) => r.track?.kind === 'audio');
                const ssrcLevel = audioReceiver?.getSynchronizationSources?.()[0]?.audioLevel;
                if (typeof ssrcLevel === 'number') {
                    remoteLevel = ssrcLevel;
                }
            }

            const now = performance.now();
            isLocalSpeaking.value = evaluateLevel(localTracker, localLevel, localOn, isLocalSpeaking.value, now);
            isRemoteSpeaking.value = evaluateLevel(remoteTracker, remoteLevel, remoteOn, isRemoteSpeaking.value, now);
        } catch {
            // PeerConnection 关闭瞬间的 getStats 异常直接忽略
        }

        if (token !== pollToken) return;
        pollTimer = window.setTimeout(() => {
            void sampleOnce(token);
        }, POLL_INTERVAL_MS);
    }

    function syncPolling() {
        stopPolling();
        const pc = options.peerConnection.value;
        const active = Boolean(pc && (options.localEnabled.value || options.remoteEnabled.value));
        if (!active) {
            isLocalSpeaking.value = false;
            isRemoteSpeaking.value = false;
            resetTracker(localTracker);
            resetTracker(remoteTracker);
            return;
        }
        const token = pollToken;
        void sampleOnce(token);
    }

    watch(
        [options.peerConnection, options.localEnabled, options.remoteEnabled],
        () => {
            if (!options.localEnabled.value) {
                resetTracker(localTracker);
                isLocalSpeaking.value = false;
            }
            if (!options.remoteEnabled.value) {
                resetTracker(remoteTracker);
                isRemoteSpeaking.value = false;
            }
            syncPolling();
        },
        { immediate: true },
    );

    onUnmounted(() => {
        stopPolling();
    });

    return {
        isLocalSpeaking,
        isRemoteSpeaking,
    };
}
