import { MENTION_CONFIG } from '@shared/config/message';
import { ImTypes } from '@shared/types';
import type { IChatMessage, ILocalTextMessage } from '@shared/types/chatMessage';

/** @所有人 约定的 user_id */
export const AT_ALL_USER_ID = MENTION_CONFIG.atAllUserId;

/** @所有人 展示名称 */
export const AT_ALL_LABEL = MENTION_CONFIG.atAllLabel;

/** 会话列表预览前的 @ 提示标签 */
export const MENTION_PREVIEW_PREFIX = MENTION_CONFIG.previewPrefix;

/** 群聊 @ 候选人条目（供 MentionPicker 渲染与筛选） */
export interface MentionCandidate {
    userId: number;
    name: string;
    /** 辅助检索文本（如原始用户名 / 好友备注 / ID） */
    searchTokens?: string[];
    role?: ImTypes.GroupRole;
    isAll?: boolean;
}

/** 编辑器单段内容（纯文本或原子 @ 标签） */
export type MentionEditorPart =
    | { type: 'text'; text: string }
    | { type: 'mention'; userId: number; userName: string };

/** 带 @ 列表的文本消息发送载荷 */
export interface TextWithMentionsPayload {
    content: string;
    atList: ImTypes.AtInfo[];
}

/** 聊天气泡分段渲染结构 */
export interface MentionTextSegment {
    text: string;
    mention?: ImTypes.AtInfo;
    isMentioningMe?: boolean;
}

function toFiniteNonNegInt(value: unknown): number {
    if (typeof value === 'number' && Number.isFinite(value)) {
        return Math.max(0, Math.floor(value));
    }
    if (typeof value === 'string' && value.trim() !== '') {
        const parsed = Number(value);
        if (Number.isFinite(parsed)) return Math.max(0, Math.floor(parsed));
    }
    return 0;
}

/**
 * 规整来自 WS（snake_case）或历史 API / MongoDB BSON（小写 userid/username）或 camelCase 的 at_list
 */
export function normalizeAtList(raw: unknown): ImTypes.AtInfo[] {
    if (!Array.isArray(raw) || raw.length === 0) return [];
    const result: ImTypes.AtInfo[] = [];
    for (const item of raw) {
        if (!item || typeof item !== 'object') continue;
        const obj = item as Record<string, unknown>;
        const rawUid = obj.user_id ?? obj.userid ?? obj.userId ?? 0;
        const rawName = obj.user_name ?? obj.username ?? obj.userName ?? '';
        const userId = toFiniteNonNegInt(rawUid);
        const userName = typeof rawName === 'string' ? rawName : '';
        const offset = toFiniteNonNegInt(obj.offset);
        const length = toFiniteNonNegInt(obj.length);

        // 至少要有有效用户名或有效 user_id（@所有人 时 user_id === 0 且 user_name === '所有人'）
        if (!userName && userId === 0) continue;
        result.push({
            user_id: userId,
            user_name: userName || (userId === AT_ALL_USER_ID ? AT_ALL_LABEL : ''),
            offset,
            length,
        });
    }
    return result;
}

/**
 * 判断一条群聊消息是否 @ 了指定用户（包含 @所有人；排除自己发的消息、私聊与已撤回消息）
 */
export function isMessageMentioningUser(msg: IChatMessage | null | undefined, meId: number): boolean {
    if (!msg || !meId || meId <= 0) return false;
    if (msg.type !== ImTypes.MessageType.GROUP_TEXT) return false;
    if (msg.fromUserId === meId) return false;
    if (msg.status === ImTypes.MessageStatus.MESSAGE_STATUS_RECALLED) return false;

    const atList = normalizeAtList((msg as ILocalTextMessage).atList);
    if (atList.length === 0) return false;

    return atList.some(at => at.user_id === AT_ALL_USER_ID || at.user_id === meId);
}

/**
 * 将编辑器提取出的文本与原子 @ 片段合并为规范的 { content, atList }：
 * - @ 之后若紧邻非空白文本，自动补一个空格分隔（避免发送后与正文粘连）
 * - 对整段首尾 trim 时，同步校正每条 AtInfo 的 offset，保证与最终 content 精确对齐
 */
export function buildMentionPayloadFromParts(parts: MentionEditorPart[]): TextWithMentionsPayload {
    let rawContent = '';
    const rawMentions: ImTypes.AtInfo[] = [];

    for (let i = 0; i < parts.length; i++) {
        const part = parts[i];
        if (part.type === 'text') {
            rawContent += part.text;
            continue;
        }

        const displayName = part.userName || (part.userId === AT_ALL_USER_ID ? AT_ALL_LABEL : '');
        if (!displayName) continue;

        const mentionText = `@${displayName}`;
        const offset = rawContent.length;
        rawContent += mentionText;
        rawMentions.push({
            user_id: part.userId,
            user_name: displayName,
            offset,
            length: mentionText.length,
        });

        // 下一个片段若不是以空白开头，补一个空格，使展示与复制更自然
        const next = parts[i + 1];
        if (next) {
            if (next.type === 'mention') {
                rawContent += ' ';
            } else if (next.text.length > 0 && !/^\s/.test(next.text)) {
                rawContent += ' ';
            }
        }
    }

    const trimmedStart = rawContent.trimStart();
    const leadingTrimmed = rawContent.length - trimmedStart.length;
    const content = trimmedStart.trimEnd();

    if (!content) {
        return { content: '', atList: [] };
    }

    const atList: ImTypes.AtInfo[] = [];
    for (const m of rawMentions) {
        const adjustedOffset = m.offset - leadingTrimmed;
        if (adjustedOffset >= 0 && adjustedOffset + m.length <= content.length) {
            atList.push({
                ...m,
                offset: adjustedOffset,
            });
        }
    }

    return { content, atList };
}

/**
 * 根据 atList 将文本消息切分为普通文本与 @ 高亮片段，供气泡安全渲染（无 v-html）
 */
export function splitTextWithMentions(
    content: string,
    rawAtList: ImTypes.AtInfo[] | undefined,
    meId?: number,
): MentionTextSegment[] {
    if (!content) return [];
    const atList = normalizeAtList(rawAtList);
    if (atList.length === 0) return [{ text: content }];

    const isMe = (at: ImTypes.AtInfo) =>
        Boolean(meId && meId > 0 && (at.user_id === AT_ALL_USER_ID || at.user_id === meId));

    // 优先使用有效且不重叠的 offset/length；若缺失则按顺序在剩余文本里兜底匹配 @user_name
    const resolved: Array<{ start: number; end: number; mention: ImTypes.AtInfo }> = [];
    const sorted = [...atList].sort((a, b) => a.offset - b.offset);

    let fallbackCursor = 0;
    for (const at of sorted) {
        const expectedToken = at.user_name ? `@${at.user_name}` : '';
        const hasValidSpan =
            at.length > 0
            && at.offset >= 0
            && at.offset + at.length <= content.length
            && content[at.offset] === '@';

        if (hasValidSpan) {
            resolved.push({ start: at.offset, end: at.offset + at.length, mention: at });
            fallbackCursor = Math.max(fallbackCursor, at.offset + at.length);
        } else if (expectedToken) {
            const foundIdx = content.indexOf(expectedToken, fallbackCursor);
            if (foundIdx !== -1) {
                resolved.push({
                    start: foundIdx,
                    end: foundIdx + expectedToken.length,
                    mention: { ...at, offset: foundIdx, length: expectedToken.length },
                });
                fallbackCursor = foundIdx + expectedToken.length;
            }
        }
    }

    if (resolved.length === 0) return [{ text: content }];

    resolved.sort((a, b) => a.start - b.start);

    const segments: MentionTextSegment[] = [];
    let cursor = 0;

    for (const span of resolved) {
        if (span.start < cursor) continue; // 忽略重叠区间
        if (span.start > cursor) {
            segments.push({ text: content.slice(cursor, span.start) });
        }
        segments.push({
            text: content.slice(span.start, span.end),
            mention: span.mention,
            isMentioningMe: isMe(span.mention),
        });
        cursor = span.end;
    }

    if (cursor < content.length) {
        segments.push({ text: content.slice(cursor) });
    }

    return segments;
}

/**
 * 筛选 @ 候选人列表（支持匹配名称、辅助搜索词与 @所有人 的中文/all 关键词）
 */
export function filterMentionCandidates(
    candidates: MentionCandidate[],
    keyword: string,
): MentionCandidate[] {
    const kw = keyword.trim().toLowerCase();
    if (!kw) return candidates;
    return candidates.filter((item) => {
        if (item.name.toLowerCase().includes(kw)) return true;
        if (item.isAll && ('all'.includes(kw) || '所有人'.includes(kw) || '全体'.includes(kw))) {
            return true;
        }
        if (item.searchTokens?.some(token => token.toLowerCase().includes(kw))) {
            return true;
        }
        return false;
    });
}
