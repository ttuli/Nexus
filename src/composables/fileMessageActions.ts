import { ElMessage } from 'element-plus';
import { ImTypes } from '@shared/types';
import type { IChatMessage, ILocalFileMessage } from '@shared/types/chatMessage';
import { fileService } from '@/src/services/fileService';
import { settingService } from '@/src/services/settingService';
import { messageService } from '@/src/services';

/**
 * 判断文件消息是否已下载好（本地已有可用路径，且不在上传中/发送失败态）。
 * 气泡操作栏与右键菜单共用该口径。
 */
export function isFileMessageDownloaded(msg: IChatMessage): msg is ILocalFileMessage {
    if (msg.type !== ImTypes.MessageType.CHAT_FILE && msg.type !== ImTypes.MessageType.GROUP_FILE) {
        return false;
    }
    const fileMsg = msg as ILocalFileMessage;
    if (!fileMsg.localPath) return false;
    if (fileMsg.status === ImTypes.MessageStatus.MESSAGE_STATUS_FAILED) return false;
    if (fileMsg.status === ImTypes.MessageStatus.MESSAGE_STATUS_SENDING && fileMsg.uploadProgress !== 100) {
        return false;
    }
    return true;
}

/** 校验本地文件是否存在；不存在时清空 localPath 并落库，将消息状态更新为未下载 */
async function ensureLocalFileExists(msg: ILocalFileMessage): Promise<boolean> {
    const exists = !!msg.localPath && await fileService.checkLocalFileExists(msg.localPath);
    if (!exists) {
        msg.localPath = '';
        void messageService.saveMessage(msg);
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
