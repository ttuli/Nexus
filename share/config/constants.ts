import { getEnv } from './env';
import { TRAY_MENU_CONFIG, CALL_WINDOW_LAYOUT } from './window';

export { getEnv, TRAY_MENU_CONFIG, CALL_WINDOW_LAYOUT };

export const LOCAL_CACHE_SCHEME = 'localcache';

/**
 * ICE 服务器配置项。
 */
export interface IceServerConfig {
    urls: string | string[];
    username?: string;
    credential?: string;
}

/** WebRTC 通话相关配置 */
export const CALL_CONFIG = {
    /**
     * ICE 服务器兜底配置：**只有 STUN，没有 TURN**。
     *
     * 正常路径是 `callService.getIceServers()` 向后端拉取含 TURN 短时凭证的配置
     * （`GET /message/turnCredential`）。这里仅用于拉取失败时降级。
     *
     * 降级意味着双方都在对称 NAT 后面时通话建不起来（约占 10~20%），
     * 但好过让 TURN 的一次抖动把所有通话都打死。
     *
     * 不要在这里放静态 TURN 账号密码：TURN 是通用流量中继，
     * 密码进了客户端就等于公开，会被拿去白嫖带宽。
     */
    fallbackIceServers: [
        { urls: getEnv('VITE_STUN_SERVER') || 'stun:stun.l.google.com:19302' },
    ] as IceServerConfig[],

    /** 通话结束后停留多久再关窗，留时间让用户看清结束原因 */
    endedCloseDelayMs: 1200,

    /** 拒接 / 忙线 / 未接通等非正常结束停留时间，确保收起态自动展开后底部气泡提示清晰可见 */
    rejectedCloseDelayMs: 2200,

    /** 本端失败（麦克风不可用、连接不上）时停留更久，失败原因比结束原因长 */
    errorCloseDelayMs: 3000,

    /**
     * 接听后等待媒体连通的上限。
     * 两端候选都没交换成功时 ICE 会一直停在 checking、永远不报 failed，没有这个上限界面会无限「正在连接」。
     * 走 TURN 中继正常 1~3 秒可通，20 秒已足够宽松。
     */
    connectTimeoutMs: 20_000,

    /**
     * 语音通话麦克风采集约束：
     * 显式开启回声消除（AEC）、降噪（NS）、自动增益（AGC）并请求单声道 48kHz（Opus 原生采样率），
     * 避免默认 `{ audio: true }` 在部分双麦阵列 / 立体声驱动下回声消除退化或啸叫。
     */
    audioConstraints: {
        echoCancellation: true,
        noiseSuppression: true,
        autoGainControl: true,
        channelCount: 1,
        sampleRate: 48000,
    },

    /** 语音活跃度检测（基于 RTCPeerConnection.getStats 的被动采样，避免创建 AudioContext 干扰 AEC） */
    voiceActivity: {
        /** 统计轮询间隔（毫秒） */
        pollIntervalMs: 100,
        /** 触发「正在说话」的线性音量阈值（0~1） */
        startThreshold: 0.018,
        /** 维持「正在说话」的滞回下限阈值（0~1） */
        stopThreshold: 0.01,
        /** 说话停顿后的保持时长（毫秒），避免波形频繁闪烁 */
        holdMs: 320,
    },

    /** 来电铃声配置 */
    ringtone: {
        /** 被叫来电铃声路径（相对 public/，渲染层经 publicUrl() 解析） */
        path: 'audio/phonering.wav',
        /** 被叫来电铃声音量（0~1） */
        incomingVolume: 0.8,
    },
};

/**
 * 应用图标，路径相对 public/ 目录。
 * 主进程拼 VITE_PUBLIC 得到文件路径，渲染层经 publicUrl() 得到 URL。
 * 旧版图标（icon_1）存档在仓库根目录的 archive/icon/ 下：不放 public/，免得被打进安装包。
 * index.html 的 favicon、electron-builder.json5 的 win.icon 读不到这里，换图标时要一起改。
 */
export const APP_ICON = {
    /** 窗口、托盘、Logo 等处的常规图标 */
    normal: 'icon/icon.png',
    /** 去色版，空白页占位用 */
    decolor: 'icon/icon-decolor.png',
} as const;

// 存放主进程和渲染进程通用的不变常量
export const APP_CONSTANTS = {
    ApplicationName: 'Nexus',

    /** HTTP 请求超时时间（毫秒），主进程 mainRequest 与渲染进程 axios 实例共用。
     *  注：文件上传走独立 XHR 直传 OSS，不受此限制 */
    httpTimeoutMs: 10000,

    /** 文件上传默认基础超时时间（毫秒） */
    uploadTimeoutMs: 60000,

    /** 文件下载进度上报节流间隔（毫秒） */
    downloadProgressIntervalMs: 500,
    /** Auth 服务器地址 */
    get authServer() { return getEnv('VITE_AUTH_SERVER') || 'http://localhost:8022'; },

    /** User 服务器地址 */
    get userServer() { return getEnv('VITE_USER_SERVER') || 'http://localhost:8021'; },

    /** Group 服务器地址 */
    get groupServer() { return getEnv('VITE_GROUP_SERVER') || 'http://localhost:8022'; },

    /** Message 服务器地址 */
    get messageServer() { return getEnv('VITE_MESSAGE_SERVER') || 'http://localhost:8024'; },

    /** File 服务器地址 */
    get fileServer() { return getEnv('VITE_FILE_SERVER') || 'http://localhost:8023'; },

    /**
     * 官网下载页。自动更新走不通（更新源不可达、自动安装失败）时给用户的兜底出口；
     * 未配置则不显示「前往官网下载」。
     * 填服务端的下载入口 /release/download（跳转到最新安装包）：这个值打包时写死，不能填带版本号的 OSS 直链。
     * 注：更新源（latest.yml 所在目录）不在这里配，见 electron-builder.json5 的 publish。
     */
    get downloadPageUrl() { return getEnv('VITE_DOWNLOAD_PAGE_URL') || ''; },

    /** 最大图片宽度 */
    maxImageWidth: 280,
    maxImageHeight: 380,

    // 头像裁剪上传、视频首帧封面截取、OSS 远端缩略图画质参数
    imageCompressQuality: 90,

    /** 下载取消错误信息 */
    ERR_DOWNLOAD_CANCELLED: 'Download cancelled by user',
};

/** 头像裁剪与上传配置 */
export const AVATAR_CONFIG = {
    /** 静态头像裁剪导出尺寸（宽=高，像素） */
    outputSizePx: 200,
    /** 静态头像允许选择的原图体积上限（MB） */
    maxStaticSizeMB: 5,
    /** 动态头像（GIF / 动态 WebP / APNG）原图直传的体积上限（MB），避免过大动图影响列表渲染与带宽 */
    maxAnimatedSizeMB: 2,
} as const;

/** 个人背景图裁剪与上传配置 */
export const COVER_CONFIG = {
    /** 静态背景图裁剪导出宽度（像素，与 8:3 横幅比例一致） */
    outputWidthPx: 960,
    /** 静态背景图裁剪导出高度（像素，与 8:3 横幅比例一致） */
    outputHeightPx: 360,
    /** 静态背景图允许选择的原图体积上限（MB） */
    maxStaticSizeMB: 10,
    /** 动态背景图（GIF / 动态 WebP / APNG）原图直传的体积上限（MB），避免过大动图影响渲染与带宽 */
    maxAnimatedSizeMB: 5,
} as const;
