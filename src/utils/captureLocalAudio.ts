import { CALL_CONFIG } from '@shared/config/constants';

/**
 * 采集本地语音轨：显式启用回声消除（AEC）、降噪（NS）、自动增益（AGC）与单声道 48kHz，
 * 并标注 contentHint = 'speech'，引导 Chromium/Opus 按语音场景处理。
 */
export async function captureLocalAudio(): Promise<MediaStream> {
    let stream: MediaStream;
    try {
        stream = await navigator.mediaDevices.getUserMedia({
            audio: { ...CALL_CONFIG.audioConstraints },
        });
    } catch (e) {
        // 极少数声卡驱动若拒绝采样率/声道约束，降级保留核心三项语音处理开关
        if ((e as DOMException)?.name === 'OverconstrainedError') {
            stream = await navigator.mediaDevices.getUserMedia({
                audio: {
                    echoCancellation: true,
                    noiseSuppression: true,
                    autoGainControl: true,
                },
            });
        } else {
            throw e;
        }
    }
    stream.getAudioTracks().forEach((track) => {
        if ('contentHint' in track) {
            track.contentHint = 'speech';
        }
    });
    return stream;
}
