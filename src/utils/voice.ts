import { VOICE_CONFIG } from '@shared/config/message';

export interface VoiceDraft {
    file: File;
    duration: number;
    waveform: string;
}

export function formatVoiceTime(seconds: number): string {
    const value = Number.isFinite(seconds) ? Math.max(0, Math.floor(seconds)) : 0;
    return Math.floor(value / 60) + ':' + String(value % 60).padStart(2, '0');
}

/** 将整段录音等分取峰值，振幅 0～1 量化为单个 base36 字符。 */
export function encodeWaveform(levels: number[]): string {
    const count = Math.min(levels.length, VOICE_CONFIG.waveformLength);
    let result = '';
    for (let i = 0; i < count; i++) {
        const start = Math.floor(i * levels.length / count);
        const end = Math.floor((i + 1) * levels.length / count);
        const peak = Math.max(0, ...levels.slice(start, end));
        result += Math.round(Math.min(1, peak) * 35).toString(36);
    }
    return result;
}

/** 没有波形的旧消息保留一条可定位的等高进度条。 */
export function decodeWaveform(encoded?: string): number[] {
    if (!encoded || encoded.length > VOICE_CONFIG.waveformLength || !/^[0-9a-z]+$/.test(encoded)) {
        return Array(VOICE_CONFIG.waveformLength).fill(0.25);
    }
    return Array.from(encoded, digit => parseInt(digit, 36) / 35);
}
