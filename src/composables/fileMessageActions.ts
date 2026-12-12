import { reactive, ref, toRaw } from 'vue';
import { ElMessage } from 'element-plus';
import { ImTypes } from '@shared/types';
import { APP_CONSTANTS as config } from '@shared/config/constants';
import type { IChatMessage, ILocalFileMessage } from '@shared/types/chatMessage';
import { fileService } from '@/src/services/fileService';
import { settingService } from '@/src/services/settingService';
import { messageService } from '@/src/services';

export interface FileDownloadState {
    phase: 'pressing' | 'downloading' | 'completed';
    progress: number;
    confirmPulse: boolean;
}

const downloadStates = reactive(new Map<string, FileDownloadState>());
const downloadAborts = new Map<string, () => void>();
const downloadTimers = new Map<string, ReturnType<typeof setTimeout>[]>();
const activeDownloadAttempts = new Map<string, symbol>();
/**
 * 本地路径变更版本号：历史消息窗口使用 shallowRef 存非响应式消息对象，
 * 原地修改 msg.localPath 不会触发 Vue 依赖追踪；组件经 getFileLocalPath 读取该版本号即可实时响应。
 */
const localPathRevision = ref(0);

function clearDownloadTimers(key: string): void {
    const timers = downloadTimers.get(key);
    if (!timers) return;
    timers.forEach(clearTimeout);
    downloadTimers.delete(key);
}

function pushDownloadTimer(key: string, timer: ReturnType<typeof setTimeout>): void {
    const timers = downloadTimers.get(key) ?? [];
    timers.push(timer);
    downloadTimers.set(key, timers);
}

/** 判断消息是否为文件消息 */
export function isFileMessage(msg: IChatMessage): msg is ILocalFileMessage {
    return msg.type === ImTypes.MessageType.CHAT_FILE || msg.type === ImTypes.MessageType.GROUP_FILE;
}

/** 获取文件消息在下载状态表中的唯一键 */
export function getFileMessageKey(msg: Pick<IChatMessage, 'clientId' | 'msgId'>): string {
    return msg.clientId || msg.msgId || '';
}

/** 判断文件消息是否处于上传中 */
export function isFileMessageUploading(msg: IChatMessage): boolean {
    if (!isFileMessage(msg)) return false;
    if (msg.status === ImTypes.MessageStatus.MESSAGE_STATUS_FAILED) return false;
    return msg.status === ImTypes.MessageStatus.MESSAGE_STATUS_SENDING && msg.uploadProgress !== 100;
}

/** 读取文件消息的本地路径并建立响应式依赖（兼容 shallowRef 列表中的纯对象） */
export function getFileLocalPath(msg: Pick<ILocalFileMessage, 'localPath'>): string {
    void localPathRevision.value;
    return msg.localPath || '';
}

/** 获取文件消息当前的响应式下载状态 */
export function getFileDownloadState(msg: Pick<IChatMessage, 'clientId' | 'msgId'>): FileDownloadState | undefined {
    const key = getFileMessageKey(msg);
    return key ? downloadStates.get(key) : undefined;
}

/** 判断文件消息是否处于下载中 */
export function isFileMessageDownloading(msg: IChatMessage): boolean {
    if (!isFileMessage(msg)) return false;
    const state = getFileDownloadState(msg);
    return state?.phase === 'pressing' || state?.phase === 'downloading';
}

/**
 * 判断文件消息是否已下载好（本地已有可用路径，且不在传输中/发送失败态）。
 * 气泡组件与右键菜单共用该口径。
 */
export function isFileMessageDownloaded(msg: IChatMessage): boolean {
    if (!isFileMessage(msg)) return false;
    if (!msg.localPath) return false;
    if (msg.status === ImTypes.MessageStatus.MESSAGE_STATUS_FAILED) return false;
    if (isFileMessageUploading(msg)) return false;
    if (isFileMessageDownloading(msg)) return false;
    return true;
}

/** 开始下载文件消息，并在模块级状态表中维护实时进度与完成动效 */
export async function startFileMessageDownload(msg: ILocalFileMessage): Promise<void> {
    if (!msg.url) {
        ElMessage.error('文件地址无效');
        return;
    }

    const key = getFileMessageKey(msg);
    if (!key) return;

    const existing = downloadStates.get(key);
    if (existing && (existing.phase === 'pressing' || existing.phase === 'downloading')) {
        return;
    }

    clearDownloadTimers(key);
    const attempt = Symbol('file-download');
    activeDownloadAttempts.set(key, attempt);

    const state = reactive<FileDownloadState>({
        phase: 'pressing',
        progress: 0,
        confirmPulse: false,
    });
    downloadStates.set(key, state);

    const pressTimer = setTimeout(() => {
        if (activeDownloadAttempts.get(key) === attempt && state.phase === 'pressing') {
            state.phase = 'downloading';
        }
    }, 120);
    pushDownloadTimer(key, pressTimer);

    try {
        const { promise, abort } = await fileService.downloadFile(
            msg.url,
            msg.fileName,
            (percent) => {
                if (activeDownloadAttempts.get(key) !== attempt) return;
                state.progress = Math.max(0, Math.min(100, Math.round(percent)));
                if (state.phase === 'pressing' && percent > 0) {
                    state.phase = 'downloading';
                }
            }
        );

        if (activeDownloadAttempts.get(key) !== attempt) {
            abort();
            return;
        }
        downloadAborts.set(key, abort);

        const localPath = await promise;
        if (activeDownloadAttempts.get(key) !== attempt) {
            return;
        }

        msg.localPath = localPath;
        localPathRevision.value++;
        void messageService.saveMessage(toRaw(msg));

        activeDownloadAttempts.delete(key);
        downloadAborts.delete(key);
        clearDownloadTimers(key);

        state.progress = 100;
        state.phase = 'completed';
        state.confirmPulse = true;

        const pulseTimer = setTimeout(() => {
            if (downloadStates.get(key) === state) {
                state.confirmPulse = false;
            }
        }, 350);
        const resetTimer = setTimeout(() => {
            if (downloadStates.get(key) === state) {
                downloadStates.delete(key);
                clearDownloadTimers(key);
            }
        }, 1400);
        pushDownloadTimer(key, pulseTimer);
        pushDownloadTimer(key, resetTimer);
    } catch (e: any) {
        if (activeDownloadAttempts.get(key) !== attempt) {
            return;
        }
        activeDownloadAttempts.delete(key);
        downloadAborts.delete(key);
        clearDownloadTimers(key);
        downloadStates.delete(key);

        console.error('[FileBubble] Download failed:', e);
        if (e?.message !== config.ERR_DOWNLOAD_CANCELLED) {
            ElMessage.error('下载失败：' + (e?.message || ''));
        }
    }
}

/** 取消正在进行的文件下载 */
export function cancelFileMessageDownload(msg: ILocalFileMessage): void {
    const key = getFileMessageKey(msg);
    if (!key) return;

    const state = downloadStates.get(key);
    if (!state || (state.phase !== 'pressing' && state.phase !== 'downloading')) {
        return;
    }

    activeDownloadAttempts.delete(key);
    downloadAborts.get(key)?.();
    downloadAborts.delete(key);
    clearDownloadTimers(key);
    downloadStates.delete(key);
    ElMessage.success('已取消下载');
}

/** 校验本地文件是否存在；不存在时清空 localPath 并落库，将消息状态更新为未下载 */
async function ensureLocalFileExists(msg: ILocalFileMessage): Promise<boolean> {
    const exists = !!msg.localPath && await fileService.checkLocalFileExists(msg.localPath);
    if (!exists) {
        msg.localPath = '';
        localPathRevision.value++;
        void messageService.saveMessage(toRaw(msg));
        ElMessage.warning('本地文件不存在或已转移');
        return false;
    }
    return true;
}

/** 使用系统默认程序打开已下载的文件消息 */
export async function openLocalFileMessage(msg: ILocalFileMessage): Promise<void> {
    if (!(await ensureLocalFileExists(msg))) return;

    const res = await settingService.openFile(msg.localPath!);
    if (!res.success) {
        ElMessage.error(res.error ? `打开文件失败：${res.error}` : '无法打开文件');
    }
}

/** 在系统文件管理器中定位并打开文件所在文件夹 */
export async function openLocalFileFolder(msg: ILocalFileMessage): Promise<void> {
    if (!(await ensureLocalFileExists(msg))) return;

    const ok = await settingService.showInFolder(msg.localPath!);
    if (!ok) {
        ElMessage.error('打开文件夹失败');
    }
}
