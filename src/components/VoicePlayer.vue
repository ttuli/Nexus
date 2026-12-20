<template>
    <div class="voice-player" :class="{ preview: draft, outgoing: isSelf && !history, history }"
        :style="{ '--voice-length': Math.sqrt(duration) }" data-interactive @click.stop>
        <button class="voice-play" type="button" :aria-label="buttonLabel" :title="buttonLabel"
            @click="toggle(source, incoming)">
            <span v-if="busy" class="spinner" />
            <svg v-else viewBox="0 0 20 20" fill="currentColor" aria-hidden="true">
                <path v-if="showPause" d="M4 3h4v14H4zM12 3h4v14h-4z" />
                <path v-else d="M5 3.3a1 1 0 0 1 1.52-.85l11 6.7a1 1 0 0 1 0 1.7l-11 6.7A1 1 0 0 1 5 16.7z" />
            </svg>
        </button>
        <div class="voice-content">
            <div class="timeline">
                <VoiceWaveform :levels="levels" :progress="position / duration" />
                <input type="range" min="0" :max="duration" step="0.01" :value="position" aria-label="语音播放进度"
                    :aria-valuetext="formatVoiceTime(position) + ' / ' + total"
                    @input="seek(source, incoming, ($event.target as HTMLInputElement).valueAsNumber)" />
            </div>
            <div class="voice-meta">
                <span v-if="failed" role="alert">播放失败</span>
                <span v-else-if="busy">加载中…</span>
                <span v-else>{{ active || draft ? formatVoiceTime(position) + ' / ' : '' }}{{ total }}</span>
                <span v-if="unheard" class="unheard" title="未播放" aria-label="未播放" />
                <span class="spacer" />
                <span v-if="uploading">{{ message?.uploadProgress }}%</span>
                <button v-else-if="active" class="rate" type="button" aria-label="切换播放速度" @click="changeRate">
                    {{ VOICE_CONFIG.playbackRates[rateIndex] }}×
                </button>
                <span v-else-if="draft">语音草稿</span>
            </div>
        </div>
    </div>
</template>

<script setup lang="ts">
import { computed } from 'vue';
import { VOICE_CONFIG } from '@shared/config/message';
import { ImTypes } from '@shared/types';
import type { ILocalAudioMessage } from '@shared/types/chatMessage';
import { decodeWaveform, formatVoiceTime, type VoiceDraft } from '@/src/utils/voice';
import { voiceKey, voicePlayer } from '@/src/composables/useVoicePlayer';
import VoiceWaveform from './VoiceWaveform.vue';

const props = defineProps<{
    message?: ILocalAudioMessage;
    draft?: VoiceDraft;
    isSelf?: boolean;
    history?: boolean;
}>();
const { playing, loading, elapsed, rateIndex, toggle, seek, changeRate } = voicePlayer;
const source = computed(() => props.draft ?? props.message!);
const incoming = computed(() => !!props.message && !props.isSelf);
const unheard = computed(() => incoming.value && !props.message?.isPlayed);
const uploading = computed(() => props.message?.status === ImTypes.MessageStatus.MESSAGE_STATUS_SENDING
    && (props.message.uploadProgress ?? 100) < 100);
const key = computed(() => voiceKey(source.value));
const active = computed(() => voicePlayer.active.value === key.value);
const failed = computed(() => voicePlayer.failed.value === key.value);
const busy = computed(() => active.value && loading.value);
const showPause = computed(() => active.value && playing.value);
const buttonLabel = computed(() => busy.value ? '取消加载' : showPause.value ? '暂停语音'
    : failed.value ? '重试播放' : props.draft ? '试听语音' : '播放语音');
const duration = computed(() => Math.max(1, Number(source.value.duration) || 0));
const total = computed(() => formatVoiceTime(Math.round(duration.value)));
const position = computed(() => active.value ? Math.min(duration.value, elapsed.value) : 0);
const levels = computed(() => decodeWaveform(props.draft?.waveform ?? props.message?.ext?.[VOICE_CONFIG.waveformKey]));
</script>

<style scoped lang="scss">
.voice-player {
    display: flex;
    align-items: center;
    gap: $spacing-base;
    width: min($voice-bubble-max, calc($voice-bubble-base + $voice-bubble-step * var(--voice-length)));
    max-width: 100%;
    min-width: 0;
    box-sizing: border-box;
    color: var(--text-secondary);
    user-select: none;
    line-height: $line-height-tight;
    font-variant-numeric: tabular-nums;

    button {
        display: inline-flex;
        align-items: center;
        justify-content: center;
        cursor: pointer;
        border: none;
        border-radius: var(--radius-full);
        padding: 0;
        transition: filter $transition-base;
        &:hover { filter: var(--button-hover-filter); }
        &:active { filter: var(--button-active-filter); }
        &:focus-visible { box-shadow: var(--focus-ring); outline: none; }
    }

    .voice-play {
        width: $voice-play-size;
        height: $voice-play-size;
        flex: none;
        background: var(--color-primary);
        color: var(--button-solid-text);
        svg { width: $icon-size-md; height: $icon-size-md; }
    }

    .spinner {
        width: $icon-size-sm;
        height: $icon-size-sm;
        border: $spacing-xxs solid currentColor;
        border-top-color: transparent;
        border-radius: var(--radius-full);
        animation: voice-spin var(--spinner-duration) linear infinite;
    }

    .voice-content { flex: 1; min-width: 0; }
    .timeline {
        position: relative;

        input {
            position: absolute;
            inset: 0;
            width: 100%;
            height: 100%;
            margin: 0;
            opacity: 0;
            cursor: pointer;
        }

        &:has(:focus-visible) { box-shadow: var(--focus-ring); }
    }

    .voice-meta {
        display: flex;
        align-items: center;
        gap: $spacing-xs;
        margin-top: $spacing-xxs;
        height: $icon-size-md;
        font-size: $font-size-sm;
        white-space: nowrap;
    }

    .spacer { flex: 1; }
    .unheard {
        width: $spacing-tight;
        height: $spacing-tight;
        background: var(--color-primary);
        border-radius: var(--radius-full);
    }
    .rate {
        background: var(--voice-rate-bg);
        font: inherit;
        font-weight: $font-weight-semibold;
        color: inherit;
        padding: $spacing-xxs $spacing-tight;
    }
    &.outgoing {
        --voice-rest: var(--voice-wave-self-rest);
        --voice-fill: var(--bubble-self-text);
        color: var(--bubble-self-text);
        .voice-play {
            background: var(--bubble-self-text);
            color: var(--button-primary-bg);
        }
    }
    &.history, &.preview {
        padding: $spacing-sm $spacing-roomy $spacing-sm $spacing-base;
        background: var(--voice-preview-bg);
        border-radius: var(--radius-full);
    }
    &.preview {
        width: 100%;
        gap: $spacing-md;
        :deep(.voice-wave) {
            --wave-step: #{$voice-bar-width + $spacing-xxs};
            height: $icon-size-xl;
        }
        .voice-play { width: $voice-preview-play-size; height: $voice-preview-play-size; }
    }
}

@keyframes voice-spin { to { transform: rotate(360deg); } }
</style>
