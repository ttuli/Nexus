<template>
    <div class="chat-input-area">
        <div class="disabled-overlay" v-if="disableReason">
            {{ disableReason }}
        </div>

        <!-- 顶部工具栏 -->
        <div v-show="!voiceMode" class="toolbar">
            <CusTooltip content="表情" placement="top">
                <div class="icon-wrapper" ref="emojiBtnRef" @click="toggleEmojiPicker()">
                    <Smileys class="app-icon app-icon--md app-icon--btn" />
                </div>
            </CusTooltip>

            <CusTooltip content="图片" placement="top">
                <div class="icon-wrapper" @click="triggerImageSelect">
                    <Image class="app-icon app-icon--md app-icon--btn" />
                </div>
            </CusTooltip>

            <CusTooltip content="文件" placement="top">
                <div class="icon-wrapper" @click="triggerFileSelect">
                    <Document class="app-icon app-icon--md app-icon--btn" />
                </div>
            </CusTooltip>

            <CusTooltip content="录制语音" placement="top">
                <button class="icon-wrapper mic-tool" type="button" aria-label="录制语音" @click="startVoice">
                    <Mic class="app-icon app-icon--md app-icon--btn" />
                </button>
            </CusTooltip>

            <CusTooltip content="历史消息" placement="top">
                <div class="icon-wrapper history-btn" @click="emit('openHistory')">
                    <History class="app-icon app-icon--md app-icon--btn" />
                </div>
            </CusTooltip>

            <input type="file" ref="imageInputRef" accept=".jpg,.jpeg,.png,.gif,.bmp,.webp" multiple style="display: none"
                @change="handleImageSelect">
            <input type="file" ref="fileInputRef" multiple style="display: none" @change="handleFileSelect">
        </div>

        <!-- 独立封装的富文本输入组件 -->
        <div v-show="!voiceMode" class="input-wrapper" @keydown.esc="handleEsc">
            <RichEditor 
                ref="richEditorRef" 
                :external-drop="externalDrop"
                :mention-enabled="mentionEnabled && !disableReason"
                :mention-candidates="mentionCandidates"
                @sendText="emit('send', $event)"
                @sendImage="emit('sendImage', $event)"
                @sendFile="emit('sendFile', $event)"
                @mentionTrigger="emit('mentionTrigger')"
            />
        </div>

        <!-- 底部操作栏（左侧引用预览条 + 右侧提示与发送按钮） -->
        <div v-show="!voiceMode" class="actions">
            <div v-if="quote" class="quote-preview">
                <template v-if="showQuoteThumb">
                    <span class="quote-sender">{{ quote.senderName }}：</span>
                    <img :src="quoteThumbUrl" class="quote-thumb" alt="" @error="quoteThumbFailed = true" />
                </template>
                <CusTooltip v-else :content="`${quote.senderName}：${quote.summary}`" placement="top">
                    <span class="quote-text">{{ quote.senderName }}：{{ quote.summary }}</span>
                </CusTooltip>
                <CusTooltip content="取消引用 (Esc)" placement="top">
                    <button class="quote-close" type="button" @click="emit('clearQuote')">&times;</button>
                </CusTooltip>
            </div>
            <div class="action-right">
                <span class="tip">Enter 发送，Ctrl+Enter 换行</span>
                <CusButton type="primary" :show-icon="false" class="send-btn" @click="richEditorRef?.submit()">
                    发送
                </CusButton>
            </div>
        </div>

        <div v-if="voiceMode" class="voice-composer" :class="{ recording: phase !== 'idle' }">
            <template v-if="phase !== 'idle'">
                <div class="record-status">
                    <span class="record-label" role="status">
                        <i />{{ phase === 'requesting' ? '正在打开麦克风…' : phase === 'finishing' ? '正在处理录音…' : '正在录音' }}
                    </span>
                    <span><strong>{{ formatVoiceTime(elapsed) }}</strong> / {{ formatVoiceTime(VOICE_CONFIG.maxSeconds) }}</span>
                </div>
                <VoiceWaveform :levels="levels" live />
                <div class="voice-actions">
                    <button type="button" class="discard" :disabled="phase === 'finishing'" @click="stop(true)">
                        <Trash class="app-icon app-icon--sm" /> 取消
                    </button>
                    <button type="button" class="primary stop" :disabled="phase !== 'recording'" @click="stop()">
                        <i /> 停止录音
                    </button>
                </div>
            </template>
            <template v-else-if="draft">
                <VoicePlayer :draft="draft" />
                <div class="voice-actions">
                    <button type="button" class="discard" :disabled="savingVoice" @click="discardDraft">
                        <Trash class="app-icon app-icon--sm" /> 删除
                    </button>
                    <button type="button" :disabled="savingVoice" @click="startVoice">
                        <Mic class="app-icon app-icon--sm" /> 重录
                    </button>
                    <button type="button" class="primary" :disabled="savingVoice" @click="emit('sendAudio', draft)">
                        <Send class="app-icon app-icon--sm" /> {{ savingVoice ? '保存中…' : '发送' }}
                    </button>
                </div>
            </template>
        </div>
    </div>
</template>

<script setup lang="ts">
import { computed, ref, watch } from 'vue';
import RichEditor from './components/RichEditor.vue';
import { useEmojiPicker } from '@/src/composables/useEmojiPicker';
import { useStickerStore } from '@/src/store/sticker';
import { resolveSticker } from '@/src/services/stickerService';
import type { StickerItem } from '@shared/types/sticker';
import { ElMessage } from 'element-plus';
import { Smileys, Image, Document, History, Mic, Trash, Send } from 'reicon-vue';
import { VOICE_CONFIG } from '@shared/config/message';
import { formatVoiceTime, type VoiceDraft } from '@/src/utils/voice';
import { useVoiceRecorder } from '@/src/composables/useVoiceRecorder';
import VoicePlayer from '@/src/components/VoicePlayer.vue';
import VoiceWaveform from '@/src/components/VoiceWaveform.vue';
import { ALLOWED_IMAGE_EXTS } from '@/src/utils/fileFormat';
import type { QuotePayload } from '@shared/types/chatMessage';
import { CacheOptionType, ImTypes } from '@shared/types';
import { toResourceUrl } from '@/src/utils/resourceUrl';
import type { MentionCandidate, TextWithMentionsPayload } from '@/src/utils/messageMention';

const props = withDefaults(defineProps<{
    disableReason?: string;
    selecting?: boolean;
    savingVoice?: boolean;
    quote?: QuotePayload | null;
    externalDrop?: boolean;
    mentionEnabled?: boolean;
    mentionCandidates?: MentionCandidate[];
}>(), {
    disableReason: '',
    quote: null,
    externalDrop: false,
    mentionEnabled: false,
    mentionCandidates: () => [],
});

const emit = defineEmits<{
    (e: 'send', payload: TextWithMentionsPayload): void;
    (e: 'sendSticker', sticker: StickerItem): void;
    (e: 'sendImage', file: File): void;
    (e: 'sendFile', file: File): void;
    (e: 'sendAudio', draft: VoiceDraft): void;
    (e: 'openHistory'): void;
    (e: 'clearQuote'): void;
    (e: 'mentionTrigger'): void;
}>();

const quoteThumbUrl = computed(() => {
    const q = props.quote;
    if (q?.sticker) return resolveSticker(q.sticker)?.preview || '';
    if (!q?.thumbUrl) return '';
    const isVideo = q.type === ImTypes.MessageType.CHAT_VIDEO || q.type === ImTypes.MessageType.GROUP_VIDEO;
    return toResourceUrl(q.thumbUrl, {
        cacheType: isVideo ? CacheOptionType.VIDEO_THUMB : CacheOptionType.IMAGE_THUMB,
        width: 48,
        height: 48,
    });
});

const quoteThumbFailed = ref(false);
watch(quoteThumbUrl, () => {
    quoteThumbFailed.value = false;
});
const showQuoteThumb = computed(() => !!quoteThumbUrl.value && !quoteThumbFailed.value);

const handleEsc = () => {
    if (props.quote) {
        emit('clearQuote');
    }
};

const richEditorRef = ref<InstanceType<typeof RichEditor> | null>(null);
const { draft, phase, elapsed, levels, start, stop, discardDraft } = useVoiceRecorder(
    () => !!props.disableReason || !!props.selecting,
);
const voiceMode = computed(() => !props.disableReason && (phase.value !== 'idle' || !!draft.value));
function startVoice() {
    closeEmojiPicker();
    richEditorRef.value?.closeMentionPicker();
    void start();
}

// 表情选择（全局单例弹层 + composable，避免首次点击卡顿）
const emojiBtnRef = ref<HTMLElement | null>(null);
const stickerStore = useStickerStore();
const { toggleEmojiPicker, closeEmojiPicker } = useEmojiPicker({
    triggerEl: emojiBtnRef,
    id: 'chat-input',
    onSelect: (emoji) => {
        richEditorRef.value?.insertText(emoji);
        richEditorRef.value?.focus();
    },
    onSelectSticker: (sticker) => {
        if (props.disableReason || props.selecting || voiceMode.value) return;
        emit('sendSticker', sticker);
        stickerStore.remember(sticker);
        richEditorRef.value?.focus();
    },
});

watch(
    () => props.disableReason || props.selecting,
    (reason) => {
        if (reason) {
            closeEmojiPicker();
            richEditorRef.value?.closeMentionPicker();
        }
    },
);

// 文件/图片选择
const imageInputRef = ref<HTMLInputElement | null>(null);
const fileInputRef = ref<HTMLInputElement | null>(null);

const triggerImageSelect = () => {
    imageInputRef.value?.click();
};

const triggerFileSelect = () => {
    fileInputRef.value?.click();
};

const handleImageSelect = (event: Event) => {
    const target = event.target as HTMLInputElement;
    if (target.files && target.files.length > 0) {
        let invalidCount = 0;
        let inserted = false;
        for (const file of Array.from(target.files)) {
            const dotIdx = file.name.lastIndexOf('.');
            const ext = dotIdx >= 0 ? file.name.slice(dotIdx).toLowerCase() : '';
            if (!ALLOWED_IMAGE_EXTS.includes(ext)) {
                invalidCount++;
                continue;
            }
            richEditorRef.value?.insertImage(file);
            inserted = true;
        }
        if (invalidCount > 0) {
            ElMessage.error('仅支持 jpg、png、gif、bmp、webp 格式的图片');
        }
        if (inserted) {
            richEditorRef.value?.focus();
        }
    }
    target.value = '';
};

const handleFileSelect = (event: Event) => {
    const target = event.target as HTMLInputElement;
    if (target.files && target.files.length > 0) {
        for (const file of Array.from(target.files)) {
            richEditorRef.value?.insertFile(file);
        }
        richEditorRef.value?.focus();
    }
    target.value = '';
};

defineExpose({
    voiceMode,
    stopRecording: () => stop(),
    insertText: (text: string) => richEditorRef.value?.insertText(text),
    insertMention: (userId: number, userName: string) => richEditorRef.value?.insertMention(userId, userName),
    insertImage: (file: File) => richEditorRef.value?.insertImage(file),
    insertFile: (file: File) => richEditorRef.value?.insertFile(file),
    insertFiles: (files: FileList | File[]) => richEditorRef.value?.insertFiles(files),
    exportDraft: () => richEditorRef.value?.exportDraft() ?? null,
    restoreDraft: (draft: Parameters<NonNullable<typeof richEditorRef.value>['restoreDraft']>[0]) =>
        richEditorRef.value?.restoreDraft(draft),
    closeMentionPicker: () => richEditorRef.value?.closeMentionPicker(),
    clear: () => richEditorRef.value?.clear(),
    focus: () => { if (!voiceMode.value) richEditorRef.value?.focus(); }
});
</script>

<style scoped lang="scss">
.chat-input-area {
    width: 100%;
    height: 100%;
    display: flex;
    flex-direction: column;
    // 底色与毛玻璃由外层 .input-area 统一承载，避免半透明主题下双重叠加
    background-color: transparent;
    padding: 8px 16px;
    box-sizing: border-box;
    position: relative;

    .disabled-overlay {
        position: absolute;
        inset: 0;
        background-color: color-mix(in srgb, var(--surface-default) 82%, transparent);
        z-index: 10;
        display: flex;
        align-items: center;
        justify-content: center;
        color: $color-error;
        font-size: 14px;
        backdrop-filter: blur(2px);
    }

    .toolbar {
        display: flex;
        gap: 16px;
        margin-bottom: 8px;
        padding-left: 4px;
        color: var(--text-secondary);

        .icon-wrapper {
            display: flex;
            align-items: center;
            justify-content: center;
            cursor: pointer;

            .app-icon {
                color: var(--text-secondary);
                transition: color 0.2s ease, transform 0.2s ease;

                &:hover {
                    color: $color-primary;
                }
            }
        }

        // 历史消息是查看类入口：靠右，与左侧的编辑类按钮分开；
        // 层级高于「无法发送消息」的遮罩，不能发消息时也能翻看历史
        .history-btn {
            margin-left: auto;
            margin-right: 4px;
            position: relative;
            z-index: 11;
        }
    }

    .input-wrapper {
        flex: 1;
        overflow: hidden;
    }

    button.mic-tool, .voice-actions button {
        font: inherit;
        font-size: $font-size-compact;
        display: inline-flex;
        align-items: center;
        gap: $spacing-tight;
        border: none;
        border-radius: var(--radius-full);
        background: transparent;
        color: var(--text-secondary);
        padding: 0;
        cursor: pointer;
        &:focus-visible { box-shadow: var(--focus-ring); outline: none; }
        &:disabled { opacity: .55; cursor: default; }
    }

    .voice-composer {
        display: flex;
        flex-direction: column;
        justify-content: center;
        gap: $spacing-base;
        margin: auto 0;
        font-size: $font-size-compact;
        &.recording { gap: $spacing-roomy; }
    }

    .record-status, .record-label, .voice-actions {
        display: flex;
        align-items: center;
        gap: $spacing-compact;
    }

    .record-status {
        justify-content: space-between;
        color: var(--text-secondary);
        font-variant-numeric: tabular-nums;
        strong {
            color: var(--text-primary);
            font-size: $font-size-lg;
            font-weight: $font-weight-semibold;
        }
    }

    .record-label {
        color: var(--text-primary);
        i {
            width: $spacing-sm;
            height: $spacing-sm;
            background: var(--color-error);
            border-radius: var(--radius-full);
            animation: voice-pulse $pulse-cycle ease-in-out infinite;
        }
    }

    .voice-actions {
        gap: $spacing-md;
        button {
            padding: 0 $spacing-tight;
            height: $voice-action-height;
            &:hover:enabled { color: var(--color-primary); }
            &.discard:hover:enabled { color: var(--button-danger-text); }
            &.primary {
                margin-left: auto;
                padding: 0 $spacing-md;
                background: var(--button-primary-bg);
                color: var(--button-solid-text);
                &:hover:enabled { filter: var(--button-hover-filter); color: var(--button-solid-text); }
            }
            &.stop {
                background: var(--button-danger-bg);
                i {
                    width: $spacing-compact;
                    height: $spacing-compact;
                    border-radius: $spacing-xxs;
                    background: currentColor;
                }
            }
        }
    }

    @keyframes voice-pulse { 50% { opacity: .4; } }
    @media (prefers-reduced-motion: reduce) { .record-label i { animation: none; } }

    .actions {
        display: flex;
        justify-content: space-between;
        align-items: center;
        gap: 12px;
        margin-top: 8px;
        min-height: 32px;

        .quote-preview {
            display: inline-flex;
            align-items: center;
            gap: 6px;
            max-width: 58%;
            min-width: 0;
            padding: 4px 8px;
            border-radius: 6px;
            background: var(--chat-quote-bg);
            color: var(--text-secondary, #64748b);
            font-size: 12px;
            line-height: 1.4;

            .quote-sender {
                white-space: nowrap;
                flex-shrink: 0;
            }

            .quote-thumb {
                width: 24px;
                height: 24px;
                border-radius: 3px;
                object-fit: cover;
                flex-shrink: 0;
            }

            .quote-text {
                min-width: 0;
                overflow: hidden;
                text-overflow: ellipsis;
                white-space: nowrap;
            }

            .quote-close {
                border: none;
                background: transparent;
                color: var(--text-secondary, #94a3b8);
                font-size: 15px;
                line-height: 1;
                padding: 0 2px;
                cursor: pointer;
                flex-shrink: 0;
                border-radius: 50%;
                transition: color 0.15s ease, background-color 0.15s ease;

                &:hover {
                    color: $color-text-primary;
                    background: rgba(0, 0, 0, 0.08);
                }
            }
        }

        .action-right {
            display: flex;
            align-items: center;
            margin-left: auto;
            flex-shrink: 0;
        }

        .tip {
            font-size: 12px;
            color: $color-text-placeholder;
            margin-right: 12px;
        }

        .send-btn {
            width: 80px;
            height: 32px;
            font-size: 13px;
            border-radius: 6px;
        }
    }
}
</style>
