/// <reference types="vite-plugin-electron/electron-env" />

declare namespace NodeJS {
  interface ProcessEnv {
    /**
     * The built directory structure
     *
     * ```tree
     * ├─┬─┬ dist
     * │ │ └── index.html
     * │ │
     * │ ├─┬ dist-electron
     * │ │ ├── main.js
     * │ │ └── preload.js
     * │
     * ```
     */
    APP_ROOT: string
    /** /dist/ or /public/ */
    VITE_PUBLIC: string
    /** Auth server URL */
    VITE_AUTH_SERVER: string
    /** User server URL */
    VITE_USER_SERVER: string
    /** Group server URL */
    VITE_GROUP_SERVER: string
    /** WebSocket server URL */
    VITE_WS_SERVER: string
  }
}

// Used in Renderer process, expose in `preload.ts`
interface Window {
  ipcRenderer: import('electron').IpcRenderer
  webUtils: {
    getPathForFile: (file: File) => string
  }
  windowEnv?: {
    backdropMaterial: string | null
  }
  process: {
    platform: NodeJS.Platform
    versions: NodeJS.ProcessVersions
    env: NodeJS.ProcessEnv
  }
}

// Vite ?raw 导入：将文本文件内容作为字符串内联到构建产物
declare module '*.sql?raw' {
  const content: string;
  export default content;
}

/** 构建期注入的当前版本更新说明（取自 release-notes/<version>.md） */
declare const __APP_RELEASE_NOTES__: string;
/** 构建期注入的发版更新方式（scripts/build.mjs 的 --update-mode） */
declare const __APP_BUILD_UPDATE_MODE__: 'prompt' | 'silent';
