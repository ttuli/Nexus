/**
 * IPC 通信类型定义
 */

// IPC 响应通用类型
export interface IpcResponse<T = any> {
    success: boolean
    data?: T
    error?: string
}

// Token 相关响应
export interface TokenResponse {
    success: boolean
    token?: string
    error?: string
}

export interface RefreshTokenResponse {
    success: boolean
    refreshToken?: string
}

// 设备信息
export interface DeviceInfo {
    deviceId: string
    platform: string
    os?: string
    version?: string
}

// 资源更新通知
export interface ResourceUpdatePayload<T = any> {
    type: ResourceType
    items: T[]
}

// 资源类型（从 resourceCache.ts 导入或重新定义）
import { ResourceType } from './resourceCache'
export { ResourceType }

// IPC 通道定义
export const IpcChannels = {
    // 认证相关
    AUTH_LOGIN: 'auth:login',
    AUTH_ABLE_TO_AUTO_LOGIN: 'able-to-auto-login',

    // 资源相关
    RESOURCE_GET: 'resource:get',
    RESOURCE_UPDATE: 'resource:update',
    RESOURCE_GET_ALL_INFO: 'resource:get-all-info',
    RESOURCE_GET_REFRESH_TOKEN: 'resource:get-refreshToken',
    RESOURCE_REQUEST_TOKEN_REFRESH: 'resource:request-token-refresh',
    RESOURCE_GET_DEVICE_INFO: 'resource:get-device-info',

    // 用户相关
    USER_FETCH_BY_PHONE: 'user:fetch-by-phone',
    USER_FETCH_BY_NAME: 'user:fetch-by-name',
    USER_CACHE_LOGIN_ACCOUNT: 'user:cache-login-account',
    USER_GET_LOGIN_HISTORY: 'user:get-login-history',

    // 好友相关
    FRIEND_FETCH_LIST: 'friend:fetch-list',
    FRIEND_FETCH_PENDING: 'friend:fetch-pending',

    // 群组相关
    GROUP_FETCH_USER_GROUPS: 'group:fetch-user-groups',
    GROUP_FETCH_BY_NAME: 'group:fetch-by-name',
    GROUP_FETCH_MEMBERS: 'group:fetch-members',
    GROUP_FETCH_PENDING_APPLIES: 'group:fetch-pending-applies',
    GROUP_SYNC_MEMBERS: 'group:sync-members',

    // WebSocket 相关
    WS_CONNECT: 'ws:connect',
    WS_DISCONNECT: 'ws:disconnect',
    WS_SEND: 'ws:send',
    /** 通话信令直发：绕开 MessageQueue 的去重/重试，不排队不补投 */
    WS_SEND_SIGNAL: 'ws:send-signal',
    WS_GET_STATE: 'ws:get-state',
    WS_STATE_CHANGE: 'ws:state-change',
    WS_MESSAGE: 'ws:message',
    WS_MESSAGE_ACK: 'ws:message-ack',
    WS_MESSAGE_PERSIST_ACK: 'ws:message-persist-ack',
    WS_NOTIFICATION: 'ws:notification',
    WS_OFFLINE_NOTIFY: 'ws:offline-notify',
    /** 通话信令下行（800-809）：广播到所有窗口，主窗口负责拉起通话窗，通话窗自行消费 SDP/ICE */
    WS_CALL_SIGNAL: 'ws:call-signal',

    // 窗口相关
    WINDOW_NEW: 'window:new-window',
    WINDOW_MINIMIZE: 'window:minimize',
    WINDOW_MAXIMIZE: 'window:maximize',
    WINDOW_CLOSE: 'window:close',
    WINDOW_HIDE: 'window:hide',
    WINDOW_SHOW: 'window:show',
    WINDOW_STATE: 'window:state',
    WINDOW_PUBLISH: 'window:publish',
    WINDOW_SEND_TO: 'window:send-to',
    WINDOW_READY: 'window:ready',
    WINDOW_LOAD_ERROR: 'window:load-error',
    WINDOW_IS_FOCUSED: 'window:is-focused',
    WINDOW_FLASH_FRAME: 'window:flash-frame',
    /** 主进程 → 渲染层：只开一个的窗口已打开时再次被打开，推送本次的 data（字段同首次打开时的 URL query），由页面原地切换内容 */
    WINDOW_DATA: 'window:data',
    /** 渲染层 → 主进程（invoke）：独立入口窗口挂载时拉取本次打开的初始 data，避免大列表塞进 URL query */
    WINDOW_GET_DATA: 'window:get-data',
    /** 历史消息窗口 →（经 WINDOW_SEND_TO 转发）→ 主窗口：定位到某条消息并闪烁，载荷为 MessageJumpTarget */
    CHAT_JUMP_TO_MESSAGE: 'chat:jump-to-message',

    // 托盘相关
    /** 托盘菜单渲染层上报测量到的弹层尺寸，主进程据此定位窗口 */
    TRAY_MENU_READY: 'tray:menu-ready',
    /** 弹层已显示，通知渲染层播放入场动画（窗口复用，DOM 不重建，必须显式触发） */
    TRAY_MENU_SHOW: 'tray:menu-show',
    /** 渲染层已把透明首帧提交给合成器，通知主进程恢复窗口不透明度（遮蔽 Windows DWM 残留旧帧，避免二次弹出闪动） */
    TRAY_MENU_PAINTED: 'tray:menu-painted',
    /** 主进程 → 渲染层：弹层即将收起，趁窗口尚未 hide() 时把卡片重置为透明帧刷入 DWM */
    TRAY_MENU_HIDE: 'tray:menu-hide',
    /** 托盘菜单项被点击，携带 TrayMenuAction */
    TRAY_MENU_ACTION: 'tray:menu-action',
    /** 托盘菜单请求收起（点击空白处、Esc） */
    TRAY_MENU_CLOSE: 'tray:menu-close',

    // 通话悬浮窗相关
    /** 展开前确保窗口完整落在当前显示器工作区内（仅平移不改尺寸） */
    CALL_WINDOW_ENSURE_VISIBLE: 'call:window-ensure-visible',
    /** 切换透明区域鼠标穿透（收起态卡片外穿透到下层窗口，保留 forward 监听回弹） */
    CALL_WINDOW_SET_IGNORE_MOUSE: 'call:window-set-ignore-mouse',
    /** 开始拖拽通话悬浮窗 */
    CALL_WINDOW_DRAG_START: 'call:window-drag-start',
    /** 拖拽移动通话悬浮窗 */
    CALL_WINDOW_DRAG_MOVE: 'call:window-drag-move',
    /** 结束拖拽通话悬浮窗 */
    CALL_WINDOW_DRAG_END: 'call:window-drag-end',

    // 应用相关
    APP_QUIT: 'app-quit',
    LOGOUT: 'logout',
    LOGOUT_REMIND: 'logout-remind',
    /** 主进程 → 主窗口：托盘点了「退出登录」，弹框让用户确认 */
    LOGOUT_CONFIRM: 'logout-confirm',
    /** 主窗口 → 主进程：用户确认主动登出（保留「记住我」的登录凭证，区别于被踢的 LOGOUT） */
    USER_LOGOUT: 'user-logout',
    QUIT: 'quit',


    // 路由相关
    ROUTE_NAVIGATE: 'route:navigate',

    // 设置相关
    SETTINGS_GET_STORAGE_PATH: 'settings:get-storage-path',
    SETTINGS_GET_STORAGE_INFO: 'settings:get-storage-info',
    SETTINGS_GET_CHAT_DB_INFO: 'settings:get-chat-db-info',
    SETTINGS_SELECT_STORAGE_PATH: 'settings:select-storage-path',
    SETTINGS_STORAGE_MIGRATE_PROGRESS: 'settings:storage-migrate-progress',
    SETTINGS_RESTART_APP: 'settings:restart-app',

    // 系统操作相关
    SYSTEM_OPEN_FILE: 'system:open-file',
    SYSTEM_SHOW_IN_FOLDER: 'system:show-in-folder',
    SYSTEM_FILE_EXISTS: 'system:file-exists',
    SYSTEM_DOWNLOAD_FILE: 'system:download-file',
    SYSTEM_CANCEL_DOWNLOAD: 'system:cancel-download',
    SYSTEM_SAVE_MEDIA_BUFFER: 'system:save-media-buffer',
    /** 聊天和历史窗口共享语音播放权，通话优先于录音与播放。 */
    VOICE_FOCUS: 'voice:focus',
    VOICE_INTERRUPT: 'voice:interrupt',

    // 消息存储相关（主进程 SQLite ↔ 渲染进程 IPC）
    MSG_VOICE_PLAYED: 'msg:voice-played',
    MSG_SAVE: 'msg:save',
    MSG_SAVE_MANY: 'msg:save-many',
    MSG_UPDATE_STATUS: 'msg:update-status',
    MSG_UPDATE_LOCAL_PATH: 'msg:update-local-path',
    MSG_GET_HISTORY: 'msg:get-history',
    /** 主窗口跳转定位后往更新的方向翻页：取某个 seq 之后最早的一页 */
    MSG_GET_NEWER: 'msg:get-newer',
    /** 历史消息窗口检索本地消息（按类型 / 关键词筛选，只读） */
    MSG_SEARCH_HISTORY: 'msg:search-history',
    /** 主进程 → 历史消息窗口：这些消息已撤回并落库（载荷为 msgId 数组），从列表里移除 */
    MSG_RECALLED: 'msg:recalled',
    MSG_CLEAR_SESSION: 'msg:clear-session',
    /** 清空当前登录账号的全部本地聊天消息并重置会话摘要（设置页触发） */
    MSG_CLEAR_ALL: 'msg:clear-all',
    /** 主进程 → 主窗口 / 历史消息窗口：全部本地聊天消息已清空，同步清理内存状态 */
    MSG_ALL_CLEARED: 'msg:all-cleared',
    MSG_DELETE: 'msg:delete',
    MSG_GET_LATEST: 'msg:get-latest',
    /** 批量只读查询多个会话的最新一页本地消息（用于离线同步后补热 / 交互期按需预热） */
    MSG_GET_LATEST_BATCH: 'msg:get-latest-batch',

    // 会话列表存储相关
    SESSION_GET: 'session:get',
    SESSION_GET_LIST: 'session:get-list',
    SESSION_SAVE_LIST: 'session:save-list',
    SESSION_DELETE: 'session:delete',
    /** 一次性消费主进程在登录过渡期并行预读的启动快照（sessions + Top K 消息 + 首屏本地缓存） */
    SESSION_CONSUME_WARMUP: 'session:consume-warmup',
    /** 记录当前账号最近打开的会话 key，供下次启动预热优先命中 */
    SESSION_SET_LAST_ACTIVE: 'session:set-last-active',

    // 主题相关
    THEME_SYNC: 'theme:sync',

    // 应用更新相关
    /** 拉取待提示的可选更新（窗口挂载晚于启动检查完成时，靠它补上错过的推送） */
    UPDATE_GET_PROMPT: 'update:get-prompt',
    /** 主进程推送：发现可选更新，由主窗口弹提示框（登录成功后才提示） */
    UPDATE_PROMPT: 'update:prompt',
    /** 用户对更新提示框的选择，携带 UpdatePromptAction */
    UPDATE_PROMPT_RESPOND: 'update:prompt-respond',
    /** 更新窗口拉取当前状态 */
    UPDATE_GET_STATE: 'update:get-state',
    /** 主进程推送：更新状态变化（含下载进度），只发给更新窗口 */
    UPDATE_STATE: 'update:state',
    /** 重新检查并下载 */
    UPDATE_RETRY: 'update:retry',
    /** 退出并安装已下载的新版本 */
    UPDATE_INSTALL: 'update:install',
    /** 关闭更新窗口：可选更新即放弃本次下载，强制更新即退出应用 */
    UPDATE_CLOSE: 'update:close',
    /** 用系统浏览器打开官网下载页 */
    UPDATE_OPEN_DOWNLOAD_PAGE: 'update:open-download-page',
    /** 在资源管理器中定位已下载的安装包（自动安装失败时让用户手动运行） */
    UPDATE_SHOW_INSTALLER: 'update:show-installer',
    /** 设置页手动检查更新，返回 UpdateCheckResult；不受「跳过此版本」影响 */
    UPDATE_CHECK: 'update:check',
    /** 设置页「立即更新」：打开更新窗口下载最近一次检查发现的新版本 */
    UPDATE_START: 'update:start',
    /** 当前应用版本号（设置页「关于」展示） */
    UPDATE_GET_VERSION: 'update:get-version',
    /** 主窗口挂载时拉取待展示的本次更新说明 */
    UPDATE_GET_WHATS_NEW: 'update:get-whats-new',
    /** 用户关闭/确认更新说明弹窗后通知主进程落盘版本号 */
    UPDATE_ACK_WHATS_NEW: 'update:ack-whats-new',
} as const

export type IpcChannel = typeof IpcChannels[keyof typeof IpcChannels]
