import { beforeEach, describe, expect, it, jest } from '@jest/globals';
import { readFileSync, readdirSync } from 'node:fs';
import { createPinia, setActivePinia } from 'pinia';
import { ImTypes } from '@shared/types';
import type { StickerManifest } from '@shared/types/sticker';
import { useChatPage } from '@/src/composables/useChatPage';
import { useSessionStore } from '@/src/store/session';
import { useMessageStore } from '@/src/store/message';
import { websocketService } from '@/src/services/websocketService';
import { chatService } from '@/src/services/chatService';
import { getHistory } from '@/src/apis/message';
import { buildForwardWsPayload, buildStickerLocalMsg, buildTextWsMessage, buildWsPayloadFromLocalMsg } from '@/src/utils/messageBuilder';
import { convertWSMessageToIChatMessage, getLastContent } from '@/src/utils/messageConverter';
import { buildForwardedLocalMsg, buildMergedForwardLocalMsg } from '@/src/utils/messageForward';
import { buildQuotePayload, parseQuoteFromMessage, serializeQuoteExt } from '@/src/utils/messageQuote';
import { forwardedSticker, isStickerMessage, stickerPayload } from '@/src/utils/messageSticker';
import { HISTORY_CATEGORY_TYPES, MESSAGE_FILTER_CONFIG } from '@shared/config/message';
import { createStickerCatalog } from '@/src/utils/stickerCatalog';

jest.mock('@shared/config/env', () => ({ getEnv: () => '' }));
jest.mock('element-plus', () => ({ ElMessage: { error: jest.fn() } }));
jest.mock('@/src/apis/message', () => ({ getHistory: jest.fn() }));
jest.mock('@/src/services/cacheService', () => ({}));
jest.mock('@/src/services/groupService', () => ({}));
jest.mock('@/src/services/sessionService', () => ({ sessionService: { saveMany: jest.fn() } }));
jest.mock('@/src/services/messageService', () => ({ messageService: { saveMessage: jest.fn(), saveMessages: jest.fn() } }));
jest.mock('@/src/services/websocketService', () => ({ websocketService: { send: jest.fn() } }));
jest.mock('@/src/services/settingService', () => ({}));
jest.mock('@/src/services/fileService', () => ({}));
jest.mock('@/src/utils/resourceUrl', () => ({}));
jest.mock('@/src/utils/mediaUtils', () => ({}));
jest.mock('@/src/composables/messageJump', () => ({}));
jest.mock('@/src/composables/useMessageContextMenu', () => ({ isSystemOrRecalled: () => false }));
jest.mock('@/src/store/user', () => ({ useUserStore: () => ({ getUserID: () => 1 }) }));

const { MessageType, SessionType } = ImTypes;
const privateChat = SessionType.SESSION_TYPE_PRIVATE;
const groupChat = SessionType.SESSION_TYPE_GROUP;
const payload = { packId: 'nexus-cat', id: 'wave', version: 1 };
const sticker = { ...payload, name: '你好', src: 'wave.webp', preview: 'wave-static.webp' };
const details = { ...payload, name: '你好' };
const meta = { packId: 'nexus-cat', stickerId: 'wave', version: '1' };
const summary = '[表情] 你好';

beforeEach(() => {
    jest.clearAllMocks();
    setActivePinia(createPinia());
    const sessions = useSessionStore();
    sessions.sessionList = [{ session_key: '1_2', session_id: '17', type: privateChat } as ImTypes.Session];
    sessions.currentSessionKey = '1_2';
});

describe('内置贴纸', () => {
    it('直接发送保留草稿，使用独立贴纸消息且不传资源路径', async () => {
        jest.mocked(websocketService.send).mockResolvedValue({ success: true, data: { sent: true } });
        const page = useChatPage();
        page.inputText.value = '还没写完';
        await page.sendStickerMessage(sticker);
        expect(page.inputText.value).toBe('还没写完');
        const local = useMessageStore().messages[0];
        expect(local).toMatchObject({ type: 109, content: summary, sticker: details });
        expect(local.ext).toBeUndefined();
        expect(JSON.stringify(local)).not.toContain('.webp');
        const [[msg]] = jest.mocked(websocketService.send).mock.calls;
        expect(convertWSMessageToIChatMessage(msg)).toMatchObject({ content: summary, sticker: details });
        expect(ImTypes.StickerMessage.decode(msg.payload)).toMatchObject({
            pack_id: payload.packId, sticker_id: payload.id, version: 1, name: '你好', base: { ext: {} },
        });
    });

    it.each([
        ['1_2', privateChat, 109, ImTypes.TargetType.USER],
        ['2', groupChat, 207, ImTypes.TargetType.GROUP],
    ] as const)('会话 %s 收发、引用与转发', (key, sessionType, type, route) => {
        const local = buildStickerLocalMsg(sticker, '17', key, sessionType, 1);
        const msg = buildWsPayloadFromLocalMsg(local, '17', key, sessionType, 1)!;
        expect(msg).toMatchObject({ type, route_target: [2], route_target_type: route });
        const original = convertWSMessageToIChatMessage({ ...msg, msg_id: '81', msg_seq: '31' })!;
        expect(original.type).toBe(type);
        expect(getLastContent(original)).toBe(summary);
        expect(isStickerMessage(original)).toBe(true);
        expect(HISTORY_CATEGORY_TYPES.sticker).toContain(type);
        expect(HISTORY_CATEGORY_TYPES.text).not.toContain(type);
        expect(MESSAGE_FILTER_CONFIG.keywordContentTypes).toContain(type);

        const quote = buildQuotePayload(original, '小猫');
        const withQuote = buildStickerLocalMsg(sticker, '17', key, sessionType, 1, serializeQuoteExt(quote));
        const replyPacket = buildWsPayloadFromLocalMsg(withQuote, '17', key, sessionType, 1)!;
        const reply = convertWSMessageToIChatMessage({ ...replyPacket, msg_id: '82', msg_seq: '32' })!;
        expect(parseQuoteFromMessage(reply)?.sticker).toEqual(payload);
        const forwarded = buildForwardedLocalMsg(reply, '18', '3', groupChat, 1)!;
        expect(forwarded).toMatchObject({ type: MessageType.GROUP_STICKER, sticker: details });
        expect(forwarded.ext).toBeUndefined();
        expect(parseQuoteFromMessage(forwarded)).toBeNull();

        const merged = buildMergedForwardLocalMsg([reply], '记录', '19', '1_3', privateChat, 1, () => ({ name: '小猫' }))!;
        expect(merged.items[0].meta).toEqual(meta);
        expect(forwardedSticker(merged.items[0])).toEqual(payload);
        const packet = buildForwardWsPayload(merged, '19', '1_3', privateChat, 1);
        const received = convertWSMessageToIChatMessage(packet);
        expect(received).toMatchObject({ items: [{ msgType: MessageType.CHAT_STICKER, content: summary, meta }] });
        expect(JSON.stringify(received)).not.toContain('reply');

        merged.items[0].meta = { ...meta, ...serializeQuoteExt(quote) };
        const resent = buildForwardedLocalMsg({ ...merged, msgId: '83', seq: '32' }, '20', '1_4', privateChat, 1);
        expect(resent).toMatchObject({ items: [{ meta }] });
        expect(JSON.stringify(resent)).not.toContain('reply');
        expect(merged.items[0].meta.reply).toBeDefined();
    });

    it('离线历史用独立类型和数字键还原贴纸，文本中的旧扩展字段不触发贴纸展示', async () => {
        const extra = { 2: '你好', 60: 'nexus-cat', 61: 'wave', 62: 1 };
        jest.mocked(getHistory).mockResolvedValue({
            data: { list: [109, 207, 100].map((type, i) => ({
                msg_type: type, msg_id: String(81 + i), session_id: '17', seq: String(31 + i),
                content: summary, extra: JSON.stringify(i === 2 ? { ext: { sticker: JSON.stringify(payload) } } : extra),
            })) },
        } as Awaited<ReturnType<typeof getHistory>>);
        const { messages } = await chatService.fetchMessagesSince('1_2', '0', 1);
        expect(messages.map(isStickerMessage)).toEqual([true, true, false]);
        expect(messages.filter(isStickerMessage).map(m => m.sticker)).toEqual([details, details]);
        expect(messages.map(m => getLastContent(m))).toEqual([summary, summary, summary]);
        expect(buildQuotePayload(messages[2], '猫').sticker).toBeUndefined();
    });

    it('转发引用了贴纸的普通文字，只保留回复正文', () => {
        const original = buildStickerLocalMsg(sticker, '17', '1_2', privateChat, 1);
        const quote = buildQuotePayload({ ...original, msgId: '81', seq: '31' }, '小猫');
        const text = buildTextWsMessage('收到', '17', '1_2', privateChat, 1, serializeQuoteExt(quote));
        const reply = { ...text.localMsg, msgId: '82', seq: '32' };
        const forwarded = buildForwardedLocalMsg(reply, '18', '3', groupChat, 1)!;
        expect(getLastContent(forwarded)).toBe('收到');
        expect(forwarded.ext).toBeUndefined();
        const merged = buildMergedForwardLocalMsg([reply], '记录', '19', '1_3', privateChat, 1, () => ({ name: '小猫' }))!;
        expect(merged.items[0].content).toBe('收到');
        expect(merged.items[0].meta).toBeUndefined();
        expect(JSON.stringify(merged)).not.toContain('nexus-cat');
    });

    it('升级后隐藏的贴纸仅供旧消息解析，不与其他包的同名 ID 混淆', () => {
        const entry = { id: 'wave', name: '你好', file: 'wave.webp', preview: 'static.webp' };
        const pack = { id: 'nexus-cat', name: '猫', version: 2, cover: 'static.webp', stickers: [entry] };
        const catalog = createStickerCatalog({
            'cat/manifest.json': { ...pack, stickers: [{ ...entry, hidden: true }] },
            'dog/manifest.json': { ...pack, id: 'dog', name: '狗' },
        }, {
            'cat/wave.webp': 'cat', 'cat/static.webp': 'cat-preview',
            'dog/wave.webp': 'dog', 'dog/static.webp': 'dog-preview',
        });
        expect(catalog.packs.map(p => p.id)).toEqual(['dog']);
        expect(catalog.resolveSticker(payload)?.src).toBe('cat');
        expect(catalog.resolveSticker({ ...payload, packId: 'dog' })?.src).toBe('dog');
    });

    it('过滤无效标识及本地路径', () => {
        for (const raw of [null, [], { ...payload, id: '../wave' }, { ...payload, version: 0 },
            { ...payload, version: 2 ** 32 }]) {
            expect(stickerPayload(raw)).toBeUndefined();
        }
        expect(stickerPayload(sticker)).toEqual(payload);
    });

    it('所有内置清单的 ID 唯一且静态预览与动图文件齐全', () => {
        const root = 'src/assets/stickers';
        const manifests: Record<string, StickerManifest> = {};
        const files: Record<string, string> = {};
        for (const dir of readdirSync(root, { withFileTypes: true }).filter(d => d.isDirectory())) {
            const folder = root + '/' + dir.name;
            const path = folder + '/manifest.json';
            const manifest: StickerManifest = JSON.parse(readFileSync(path, 'utf8'));
            manifests[path] = manifest;
            expect(new Set(manifest.stickers.map(item => item.id)).size).toBe(manifest.stickers.length);
            for (const file of readdirSync(folder).filter(f => f.endsWith('.webp'))) {
                files[folder + '/' + file] = file;
            }
            expect(files[folder + '/' + manifest.cover]).toBeTruthy();
            for (const item of manifest.stickers) {
                const animation = readFileSync(folder + '/' + item.file);
                const preview = readFileSync(folder + '/' + item.preview);
                expect(animation.toString('ascii', 8, 12)).toBe('WEBP');
                expect(animation.includes('ANMF')).toBe(true);
                expect(preview.toString('ascii', 8, 12)).toBe('WEBP');
                expect(preview.includes('ANMF')).toBe(false);
            }
        }
        const catalog = createStickerCatalog(manifests, files);
        expect(new Set(Object.values(manifests).map(m => m.id)).size).toBe(Object.keys(manifests).length);
        expect(catalog.resolveSticker(payload)).toMatchObject({ id: 'wave', name: '你好' });
        expect(catalog.resolveSticker({ ...payload, id: 'unknown' })).toBeUndefined();
        for (const manifest of Object.values(manifests)) {
            for (const item of manifest.stickers) {
                const key = { packId: manifest.id, id: item.id, version: 1 };
                expect(catalog.resolveSticker(key)?.src).toBe(item.file);
            }
        }
    });
});
