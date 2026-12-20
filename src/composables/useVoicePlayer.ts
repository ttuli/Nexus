import { isReactive, onBeforeUnmount, shallowRef, ref, watch, type Ref } from 'vue';
import { ElMessage } from 'element-plus';
import { VOICE_CONFIG } from '@shared/config/message';
import { CacheOptionType, ImTypes, IpcChannels } from '@shared/types';
import type { IChatMessage, ILocalAudioMessage } from '@shared/types/chatMessage';
import { ipcService } from '@/src/services/ipcService';
import { messageService } from '@/src/services/messageService';
import { toResourceUrl } from '@/src/utils/resourceUrl';
import type { VoiceDraft } from '@/src/utils/voice';

// 同一渲染进程只持有一个播放实例。虚拟列表回收气泡时不打断正在播放的消息。
type Source = ILocalAudioMessage | VoiceDraft;
export const voiceKey = (source: Source) => 'file' in source
    ? source.file
    : source.sessionKey + '/' + (source.clientId || source.msgId);
const active = shallowRef<File | string>();
const failed = shallowRef<File | string>();
const elapsed = ref(0);
const playing = ref(false);
const loading = ref(false);
const rateIndex = ref(0);
let audio: HTMLAudioElement | undefined;
let pending: AbortController | undefined;
let errorNotice: ReturnType<typeof ElMessage.error> | undefined;
let recording = false;

export async function acquireVoiceFocus(action: 'play' | 'record'): Promise<boolean> {
    if (recording) {
        ElMessage.info('请先停止录音');
        return false;
    }
    if (action === 'record') {
        stopVoice();
        recording = true;
    }
    const { data } = await ipcService.invoke<string>(IpcChannels.VOICE_FOCUS, action);
    if (data === 'ok') return true;
    ElMessage.warning(data === 'call' ? '通话期间无法使用语音消息' :
        data === 'recording' ? '请先停止录音' : '语音暂时不可用');
    return false;
}

export function releaseRecording() {
    recording = false;
    void ipcService.invoke(IpcChannels.VOICE_FOCUS, 'release');
}

export function stopVoice() {
    errorNotice?.close();
    errorNotice = undefined;
    pending?.abort();
    pending = undefined;
    active.value = undefined;
    playing.value = loading.value = false;
    elapsed.value = 0;
    if (!audio) return;
    const player = audio;
    audio = undefined;
    player.pause();
    URL.revokeObjectURL(player.src);
    player.removeAttribute('src');
    player.load();
}

async function* voiceFiles(source: Source, signal: AbortSignal): AsyncGenerator<Blob> {
    if ('file' in source) {
        yield source.file;
        return;
    }
    // 即使本地文件存在也可能损坏，解码失败后继续尝试网络副本。
    const remote = /^https?:\/\//i.test(source.url) ? source.url : '';
    for (const path of [source.localPath, remote]) {
        if (signal.aborted) return;
        if (!path) continue;
        try {
            const result = await fetch(toResourceUrl(path, { cacheType: CacheOptionType.AUDIO }), { signal });
            if (result.ok) {
                const data = await result.blob();
                if (data.size) yield data;
            }
        } catch {
            // 所有候选都失败后统一反馈，取消或切换播放不弹错误。
        }
    }
}

function playbackError() {
    failed.value = active.value;
    stopVoice();
    errorNotice = ElMessage.error(typeof failed.value === 'string'
        ? '本地和网络均无法加载语音，请重试'
        : '无法试听，请重新录制');
}

async function play(source: Source, incoming: boolean, position = 0) {
    const key = voiceKey(source);
    if (recording) {
        ElMessage.info('请先停止录音');
        return;
    }
    if (active.value !== key) stopVoice();
    active.value = key;
    failed.value = undefined;
    loading.value = true;
    if (!audio) elapsed.value = position;
    const request = pending = new AbortController();
    const { signal } = request;
    const timeout = setTimeout(() => {
        if (!signal.aborted) playbackError();
    }, VOICE_CONFIG.loadTimeoutMs);
    signal.addEventListener('abort', () => clearTimeout(timeout), { once: true });
    try {
        const allowed = await acquireVoiceFocus('play');
        if (signal.aborted) return;
        if (!allowed) return stopVoice();
        if (audio) {
            await audio.play();
            return;
        }
        for await (const data of voiceFiles(source, signal)) {
            if (signal.aborted) return;
            const player = audio = new Audio();
            player.onplaying = () => {
                if (audio !== player) return;
                loading.value = false;
                playing.value = true;
            };
            player.ontimeupdate = () => {
                if (audio === player) elapsed.value = player.currentTime;
            };
            player.onended = () => {
                if (audio === player) stopVoice();
            };
            player.src = URL.createObjectURL(data);
            player.currentTime = elapsed.value;
            player.playbackRate = VOICE_CONFIG.playbackRates[rateIndex.value];
            try {
                await player.play();
            } catch {
                if (signal.aborted) return;
                URL.revokeObjectURL(player.src);
                audio = undefined;
                continue;
            }
            if (signal.aborted) return;
            player.onerror = () => {
                if (audio === player) playbackError();
            };
            if (incoming && 'msgId' in source && !source.isPlayed && source.msgId && source.sessionKey) {
                void messageService.markVoicePlayed(source.sessionKey, source.msgId);
            }
            return;
        }
        if (!signal.aborted) playbackError();
    } catch {
        if (!signal.aborted) playbackError();
    } finally {
        clearTimeout(timeout);
    }
}

function toggle(source: Source, incoming: boolean) {
    if (active.value === voiceKey(source)) {
        if (loading.value) return stopVoice();
        if (playing.value && audio) {
            audio.pause();
            playing.value = false;
            return;
        }
    }
    void play(source, incoming);
}

function seek(source: Source, incoming: boolean, position: number) {
    if (active.value !== voiceKey(source)) {
        void play(source, incoming, position);
    } else {
        if (audio) audio.currentTime = position;
        elapsed.value = position;
    }
}

function changeRate() {
    rateIndex.value = (rateIndex.value + 1) % VOICE_CONFIG.playbackRates.length;
    if (audio) audio.playbackRate = VOICE_CONFIG.playbackRates[rateIndex.value];
}

export const voicePlayer = { active, failed, elapsed, playing, loading, rateIndex, toggle, seek, changeRate };

/** 每个窗口只订阅一次。历史窗口的列表是 shallowRef，播放标记以替换列表的方式同步。 */
export function useVoiceSession(
    sessionKey: Ref<string>, messages: Ref<IChatMessage[]>,
    interruptRecording?: () => void, cachedMessages?: (key: string) => IChatMessage[] | undefined,
) {
    const interrupt = () => {
        stopVoice();
        interruptRecording?.();
    };
    const onVisibilityChange = () => {
        if (document.hidden) interrupt();
    };
    watch(sessionKey, stopVoice, { flush: 'sync' });
    watch(() => {
        const key = active.value;
        if (typeof key !== 'string') return true;
        return messages.value.some(m =>
            (m.type === ImTypes.MessageType.CHAT_AUDIO || m.type === ImTypes.MessageType.GROUP_AUDIO)
            && m.status !== ImTypes.MessageStatus.MESSAGE_STATUS_RECALLED && voiceKey(m) === key);
    }, present => {
        if (!present) stopVoice();
    });
    ipcService.on(IpcChannels.VOICE_INTERRUPT, interrupt);
    ipcService.on(IpcChannels.MSG_VOICE_PLAYED, (_, event: { sessionKey: string; msgId: string }) => {
        const current = sessionKey.value === event.sessionKey;
        const list = current ? messages.value : cachedMessages?.(event.sessionKey);
        const message = list?.find(m => m.msgId === event.msgId);
        if (message?.type === ImTypes.MessageType.CHAT_AUDIO || message?.type === ImTypes.MessageType.GROUP_AUDIO) {
            if (current && !isReactive(message)) {
                messages.value = messages.value.map(m => m === message ? { ...message, isPlayed: true } : m);
            } else {
                message.isPlayed = true;
            }
        }
    });
    document.addEventListener('visibilitychange', onVisibilityChange);
    onBeforeUnmount(() => {
        interrupt();
        document.removeEventListener('visibilitychange', onVisibilityChange);
        ipcService.off(IpcChannels.VOICE_INTERRUPT);
        ipcService.off(IpcChannels.MSG_VOICE_PLAYED);
    });
}
