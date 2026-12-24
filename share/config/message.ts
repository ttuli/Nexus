import type { HistoryMessageCategory } from '@shared/types/chatMessage';
import { MessageType } from '@shared/types/proto';

/** 历史消息窗口的类型筛选映射（单聊 + 群聊） */
export const HISTORY_CATEGORY_TYPES: Record<HistoryMessageCategory, readonly MessageType[]> = {
    text: [MessageType.CHAT_TEXT, MessageType.GROUP_TEXT],
    sticker: [MessageType.CHAT_STICKER, MessageType.GROUP_STICKER],
    call: [MessageType.CHAT_CALL],
    image: [MessageType.CHAT_IMAGE, MessageType.GROUP_IMAGE],
    file: [MessageType.CHAT_FILE, MessageType.GROUP_FILE],
    video: [MessageType.CHAT_VIDEO, MessageType.GROUP_VIDEO],
    audio: [MessageType.CHAT_AUDIO, MessageType.GROUP_AUDIO],
};

/** 语音消息。时长上限只触发停止，发送始终需要用户确认。 */
export const VOICE_CONFIG = {
    minSeconds: 1,
    maxSeconds: 60,
    /** Electron 录音使用单声道 WebM/Opus，format 记录实际 MIME。 */
    mimeType: 'audio/webm;codecs=opus',
    bitsPerSecond: 24_000,
    /** 录音电平采样周期及波形保留的最大采样点数。 */
    sampleIntervalMs: 40,
    waveformLength: 64,
    /** 录制中滚动展示的电平样本数，宽窗口也能覆盖完整输入区。 */
    liveSampleCount: 384,
    /** 本地读取、网络回源和首次解码的总等待上限（毫秒）。 */
    loadTimeoutMs: 15_000,
    /** BaseMessage.ext 中的波形，每个字符对应一个量化振幅。 */
    waveformKey: 'voice_waveform',
    playbackRates: [1, 1.5, 2],
} as const;

/** 历史消息检索过滤配置 */
export const MESSAGE_FILTER_CONFIG = {
    historyCategoryTypes: HISTORY_CATEGORY_TYPES,
    /** 关键词匹配正文字段（$.content）的消息类型 */
    keywordContentTypes: [...HISTORY_CATEGORY_TYPES.text, ...HISTORY_CATEGORY_TYPES.sticker],
    /** 关键词匹配文件名字段（$.fileName）的消息类型 */
    keywordFileNameTypes: [
        ...HISTORY_CATEGORY_TYPES.file,
        ...HISTORY_CATEGORY_TYPES.image,
        ...HISTORY_CATEGORY_TYPES.video,
    ] as readonly MessageType[],
    /** 通知类消息（撤回通知、群操作通知），与服务端未读计数及会话预览口径一致 */
    notificationTypes: [
        MessageType.MSG_OP_RECALL,
        MessageType.GROUP_OP_NOTIFICATION,
    ] as readonly MessageType[],
} as const;

/** 消息列表与气泡 UI 交互/展示配置 */
export const MESSAGE_UI_CONFIG = {
    /** 消息进入发送中状态（SENDING / SENT）后延迟多久才显示转圈图标（毫秒），避免正常秒发时闪一下转圈 */
    sendingSpinnerDelayMs: 800,
    /** 聊天窗口里相邻两条消息的发送时间相差超过这么久，就另起一个时间分组（组首那条的上方显示时间戳） */
    messageTimeGroupGapMs: 5 * 60 * 1000,
    /** 图片消息气泡加载失败后的自动重试次数（覆盖远端短时 503 / 本地缩略图失效回退网络等场景） */
    imageLoadMaxRetries: 2,
    /** 图片消息气泡自动重试的基础延迟（毫秒，按重试序号递增） */
    imageLoadRetryDelayMs: 600,
} as const;

/** 会话列表与消息内存缓存配置 */
export const SESSION_CONFIG = {
    /** 侧边栏会话列表最大保留条数 */
    maxSessionListCount: 40,
    /** 内存中保留消息列表缓存的会话数上限（LRU 淘汰） */
    maxCachedMessageSessions: 8,
    /** 在途跨会话发送消息 clientId -> sessionKey 追踪映射的最大保留数 */
    maxPendingOutboundKeys: 500,
} as const;

/** 会话启动预热与交互预热配置 */
export const SESSION_WARMUP_CONFIG = {
    /** 启动预热最多缓存的会话数（应低于 SESSION_CONFIG.maxCachedMessageSessions，给手动切换留出缓冲位） */
    maxWarmupSessions: 5,
    /** 每个预热会话预读的最新消息条数（与 messageStore.pageSize 对齐） */
    messagesPerSession: 20,
    /** 预热选品：有未读或 @我 的会话最多占用的名额 */
    maxUnreadSlots: 3,
    /** 预热选品：置顶会话最多占用的名额（防止置顶过多挤占普通近期会话） */
    maxPinnedSlots: 2,
    /** 离线同步完成后，对本轮收到新消息的会话最多补热的条数 */
    maxPostSyncWarmupSessions: 3,
    /** 首屏左侧会话列表同步预读本地 user/group 缓存的最大会话条数 */
    firstScreenMetaSessionCount: 20,
    /** 启动预读快照在主进程内的最大有效时长（毫秒），避免异常滞留的旧快照被误消费 */
    snapshotTtlMs: 30 * 1000,
    /** 上次活跃会话记录在本地 SQLite 中的有效时长（毫秒，默认 90 天） */
    lastActiveSessionTtlMs: 90 * 24 * 60 * 60 * 1000,
} as const;

/** 消息转发（单条/逐条/合并转发）配置 */
export const MESSAGE_FORWARD_CONFIG = {
    /** 单次最多同时转发的目标会话数 */
    maxTargets: 9,
    /** 单次转发（逐条/合并）最多包含的消息条数 */
    maxMessages: 50,
    /** 转发弹窗底部单条预览摘要的最大字符数 */
    maxPreviewLength: 80,
    /** 合并转发单条文本快照的最大字符数 */
    maxMergeItemTextLength: 2000,
    /** 合并转发卡片单行摘要的最大字符数 */
    maxMergePreviewLineLength: 40,
    /** 合并转发卡片最多展示的摘要行数 */
    maxMergePreviewLines: 4,
    /** 转发附言最大字符数 */
    maxNoteLength: 200,
} as const;

/**
 * 全局 Emoji 显示尺寸配置
 * - inlineSizeScale：全程序正文/输入框/气泡/历史消息/会话摘要等内联 emoji 相对当前文字字号的缩放倍率
 *   （通过 @font-face size-adjust + unicode-range 全局生效，零 DOM 侵入，不破坏 contenteditable 光标与复制粘贴）
 * - pickerFontSizePx：表情选择器面板中单个 emoji 的显示字号（px）
 * - pickerCellSizePx：表情选择器面板中单个格子的宽高（px）
 */
export const EMOJI_UI_CONFIG = {
    /** 内联 emoji 相对所在文字字号的缩放倍率（如 1.15 表示 115%，14px 正文下约 16px） */
    inlineSizeScale: 1.15,
    /** 表情选择器内单个 emoji 的显示大小（px） */
    pickerFontSizePx: 22,
    /** 表情选择器内单个格子的宽高（px） */
    pickerCellSizePx: 32,
    /** 包含顶部说明和底部分组栏的面板尺寸。 */
    pickerHeightPx: 384,
    pickerWidthPx: 336,
    /** 面板随可用空间缩小，预留窗口边距和触发按钮间距。 */
    pickerViewportPaddingPx: 8,
    pickerAnchorGapPx: 10,
    /** 滚动停止后再恢复悬停预览，避免途经的动图同时加载。 */
    pickerScrollIdleMs: 120,
} as const;

/** 群聊 @ 提及配置 */
export const MENTION_CONFIG = {
    /** @所有人 的约定 user_id（proto3 uint64 默认值 0，与真实用户 ID 隔离） */
    atAllUserId: 0,
    /** @所有人 的展示文案 */
    atAllLabel: '所有人',
    /** 收到 @自己 或 @所有人 消息时，会话列表预览最前方显示的标识 */
    previewPrefix: '[有人@]',
    /** @ 后连续输入用于筛选候选人的最大字符数，超出则自动收起弹框 */
    maxQueryLength: 30,
} as const;
