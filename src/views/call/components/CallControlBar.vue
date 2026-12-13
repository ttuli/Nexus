<template>
  <div class="call-control-bar" :class="{ 'is-incoming-ringing': showAccept }">
    <template v-if="showAccept">
      <CusTooltip content="接听" placement="top">
        <button
          type="button"
          class="circle-btn accept-btn"
          :disabled="disabled"
          aria-label="接听"
          @click.stop="emit('accept')"
        >
          <Phone class="app-icon app-icon--md" />
        </button>
      </CusTooltip>

      <CusTooltip content="拒绝" placement="top">
        <button
          type="button"
          class="circle-btn hangup-btn"
          :disabled="disabled"
          aria-label="拒绝"
          @click.stop="emit('hangup')"
        >
          <PhoneHangup class="app-icon app-icon--md" />
        </button>
      </CusTooltip>
    </template>

    <template v-else>
      <CusTooltip :content="micTooltip" placement="top">
        <button
          type="button"
          class="circle-btn toggle-btn"
          :class="{ 'is-off': isMuted, 'is-disabled': micDisabled || disabled }"
          :disabled="micDisabled || disabled"
          :aria-label="micTooltip"
          @click.stop="!micDisabled && !disabled && emit('toggle-mute')"
        >
          <MicOff v-if="isMuted" class="app-icon app-icon--md" />
          <Mic v-else class="app-icon app-icon--md" />
        </button>
      </CusTooltip>

      <CusTooltip :content="speakerTooltip" placement="top">
        <button
          type="button"
          class="circle-btn toggle-btn"
          :class="{ 'is-off': isSpeakerMuted, 'is-disabled': disabled }"
          :disabled="disabled"
          :aria-label="speakerTooltip"
          @click.stop="!disabled && emit('toggle-speaker')"
        >
          <VolumeOff v-if="isSpeakerMuted" class="app-icon app-icon--md" />
          <VolumeUp v-else class="app-icon app-icon--md" />
        </button>
      </CusTooltip>

      <CusTooltip :content="hangupTooltip" placement="top">
        <button
          type="button"
          class="circle-btn hangup-btn"
          :class="{ 'is-disabled': disabled }"
          :disabled="disabled"
          :aria-label="hangupTooltip"
          @click.stop="!disabled && emit('hangup')"
        >
          <PhoneHangup class="app-icon app-icon--md" />
        </button>
      </CusTooltip>
    </template>
  </div>
</template>

<script setup lang="ts">
import { computed } from 'vue';
import { Mic, MicOff, Phone, PhoneHangup, VolumeOff, VolumeUp } from 'reicon-vue';
import CusTooltip from '@/src/components/CusTooltip.vue';

const props = withDefaults(defineProps<{
  isMuted: boolean;
  micDisabled?: boolean;
  isSpeakerMuted: boolean;
  showAccept: boolean;
  disabled?: boolean;
  hangupTooltip?: string;
}>(), {
  micDisabled: false,
  disabled: false,
  hangupTooltip: '退出通话',
});

const emit = defineEmits<{
  (e: 'toggle-mute'): void;
  (e: 'toggle-speaker'): void;
  (e: 'hangup'): void;
  (e: 'accept'): void;
}>();

const micTooltip = computed(() => {
  if (props.micDisabled) return '未检测到麦克风';
  return props.isMuted ? '开启麦克风' : '关闭麦克风';
});

const speakerTooltip = computed(() => (props.isSpeakerMuted ? '开启声音' : '关闭声音'));
</script>

<style scoped lang="scss">
.call-control-bar {
  display: flex;
  align-items: center;
  justify-content: center;
  gap: 24px;
  -webkit-app-region: no-drag;

  &.is-incoming-ringing {
    gap: 36px;
  }
}

.circle-btn {
  width: 44px;
  height: 44px;
  padding: 0;
  border-radius: 50%;
  border: 1px solid transparent;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  cursor: pointer;
  outline: none;
  -webkit-app-region: no-drag;
  transition:
    background-color 0.2s ease,
    border-color 0.2s ease,
    color 0.2s ease,
    transform 0.16s ease,
    box-shadow 0.2s ease,
    opacity 0.2s ease;

  &:active:not(:disabled) {
    transform: scale(0.94);
  }

  &.is-disabled,
  &:disabled {
    opacity: 0.45;
    cursor: not-allowed;
  }
}

.toggle-btn {
  background-color: var(--bg-hover, #f1f5f9);
  border-color: var(--border-color, #e2e8f0);
  color: var(--text-primary, #1e293b);

  &:hover:not(:disabled) {
    background-color: var(--bg-active, #e2e8f0);
  }

  &.is-off {
    background-color: #0f172a;
    border-color: #0f172a;
    color: #ffffff;

    &:hover:not(:disabled) {
      background-color: #1e293b;
      border-color: #1e293b;
    }
  }

  [data-color-scheme='dark'] & {
    background-color: rgba(255, 255, 255, 0.1);
    border-color: rgba(255, 255, 255, 0.08);
    color: #f8fafc;

    &:hover:not(:disabled) {
      background-color: rgba(255, 255, 255, 0.18);
    }

    &.is-off {
      background-color: #f1f5f9;
      border-color: #f1f5f9;
      color: #0f172a;

      &:hover:not(:disabled) {
        background-color: #ffffff;
        border-color: #ffffff;
      }
    }
  }
}

.accept-btn {
  background-color: #22c55e;
  color: #ffffff;
  box-shadow: 0 4px 12px rgba(34, 197, 94, 0.28);

  &:hover:not(:disabled) {
    background-color: #16a34a;
    box-shadow: 0 6px 16px rgba(34, 197, 94, 0.36);
  }
}

.hangup-btn {
  background-color: #ef4444;
  color: #ffffff;
  box-shadow: 0 4px 12px rgba(239, 68, 68, 0.28);

  &:hover:not(:disabled) {
    background-color: #dc2626;
    box-shadow: 0 6px 16px rgba(239, 68, 68, 0.36);
  }
}
</style>
