<template>
    <div class="chat-input-area">
        <div class="disabled-overlay" v-if="disableReason">
            {{ disableReason }}
        </div>

        <!-- 顶部工具栏 -->
        <div class="toolbar">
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
        <div class="input-wrapper" @keydown.esc="handleEsc">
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
        <div class="actions">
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
    </div>
</template>

<script setup lang="ts">
import { computed, ref, watch } from 'vue';
import RichEditor from './components/RichEditor.vue';
import { useEmojiPicker } from '@/src/composables/useEmojiPicker';
import { ElMessage } from 'element-plus';
import { Smileys, Image, Document, History } from 'reicon-vue';
import { ALLOWED_IMAGE_EXTS } from '@/src/utils/fileFormat';
import type { QuotePayload } from '@shared/types/chatMessage';
import { CacheOptionType, ImTypes } from '@shared/types';
import { toResourceUrl } from '@/src/utils/resourceUrl';
import type { MentionCandidate, TextWithMentionsPayload } from '@/src/utils/messageMention';

const props = withDefaults(defineProps<{
    disableReason?: string;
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
    (e: 'sendImage', file: File): void;
    (e: 'sendFile', file: File): void;
    (e: 'openHistory'): void;
    (e: 'clearQuote'): void;
    (e: 'mentionTrigger'): void;
}>();

const quoteThumbUrl = computed(() => {
    const q = props.quote;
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

// 表情选择（全局单例弹层 + composable，避免首次点击卡顿）
const emojiBtnRef = ref<HTMLElement | null>(null);
const { toggleEmojiPicker, closeEmojiPicker } = useEmojiPicker({
    triggerEl: emojiBtnRef,
    id: 'chat-input',
    onSelect: (emoji) => {
        richEditorRef.value?.insertText(emoji);
        richEditorRef.value?.focus();
    },
});

watch(
    () => props.disableReason,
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
    focus: () => richEditorRef.value?.focus()
});
</script>

<style scoped lang="scss">
.chat-input-area {
    width: 100%;
    height: 100%;
    display: flex;
    flex-direction: column;
    background-color: var(--surface-default, #ffffff);
    padding: 8px 16px;
    box-sizing: border-box;
    position: relative;

    .disabled-overlay {
        position: absolute;
        inset: 0;
        background-color: rgba(255, 255, 255, 0.8);
        z-index: 10;
        display: flex;
        align-items: center;
        justify-content: center;
        color: $color-error;
        font-size: 14px;
        backdrop-filter: blur(2px);

        [data-color-scheme='dark'] & {
            background-color: rgba(30, 41, 59, 0.8);
        }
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
            background: rgba(0, 0, 0, 0.045);
            color: var(--text-secondary, #64748b);
            font-size: 12px;
            line-height: 1.4;

            [data-color-scheme='dark'] & {
                background: rgba(255, 255, 255, 0.08);
            }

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
