import { createApp } from 'vue';
import { IpcChannels } from '@shared/types/ipc';
import PhotoViewer from '@/src/views/viewer/PhotoViewer.vue';

const app = createApp(PhotoViewer);
app.mount('#app');

// 独立入口不经过 App.vue，需自行响应应用退出信号，确保主进程 closeAllWindows 不会等待超时
window.ipcRenderer.once(IpcChannels.APP_QUIT, () => {
    app.unmount();
    window.ipcRenderer.removeAllListeners(IpcChannels.WINDOW_STATE);
    window.ipcRenderer.removeAllListeners(IpcChannels.WINDOW_DATA);
    window.close();
});
