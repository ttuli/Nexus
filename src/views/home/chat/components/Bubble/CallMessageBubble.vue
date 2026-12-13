<template>
  <CusTooltip :content="redialTitle" placement="top">
    <div
      class="call-phone-wrap"
      :class="{
        'is-self': isSelf,
        'is-missed': isMissed,
        'is-completed': isCompleted,
        'is-long-duration': isLongDuration,
      }"
      role="button"
      tabindex="0"
      :aria-label="`${callTitle}，${statusBadgeText}${isCompleted ? '，时长 ' + durationDisplay : ''}`"
      @click="redial"
      @keydown.enter.prevent="redial"
      @keydown.space.prevent="redial"
    >
      <!-- 顶部实体音量键 -->
      <div class="phone-top-buttons" aria-hidden="true">
        <span class="hw-btn hw-btn-sm" />
        <span class="hw-btn hw-btn-md" />
      </div>

      <!-- 横屏极简手机机身 -->
      <div class="phone-shell">
        <!-- 左侧听筒与前置摄像头区 -->
        <div class="phone-bezel-left" aria-hidden="true">
          <span class="bezel-camera" />
          <span class="bezel-earpiece" />
        </div>

        <!-- 中央屏幕展示区 -->
        <div class="phone-screen-slot">
          <div class="phone-screen">
            <div class="screen-info">
              <div class="title-row">
                <span class="status-dot" />
                <span class="call-title">{{ callTitle }}</span>
                <span class="status-pill">{{ statusBadgeText }}</span>
              </div>
              <div class="duration-text">{{ durationDisplay }}</div>
            </div>

            <!-- 右侧 7 柱圆角声波 -->
            <div class="waveform" :class="{ 'is-inactive': !isCompleted }" aria-hidden="true">
              <span
                v-for="(bar, idx) in waveBars"
                :key="idx"
                class="wave-bar"
                :class="{ 'is-core': bar.core }"
                :style="{
                  height: `${isCompleted ? bar.activeHeight : bar.idleHeight}px`,
                  '--bar-delay': `${idx * 0.08}s`,
                }"
              />
            </div>
          </div>
        </div>

        <!-- 右侧手势条区 -->
        <div class="phone-bezel-right" aria-hidden="true">
          <span class="bezel-home-bar" />
        </div>
      </div>
    </div>
  </CusTooltip>
</template>

<script setup lang="ts">
import { computed } from 'vue';
import { ImTypes } from '@shared/types';
import type { ILocalCallMessage } from '@shared/types';
import { formatCallDuration } from '@/src/utils/messageConverter';
import { useUserStore } from '@/src/store/user';
import { useSessionStore } from '@/src/store/session';
import { openAudioCallWindow } from '@/src/utils/window';
import { extractTargetIdFromSessionId } from '@/src/utils/sessionUtils';

interface Props {
  message: ILocalCallMessage;
  isSelf?: boolean;
}

const props = withDefaults(defineProps<Props>(), {
  isSelf: false,
});

const userStore = useUserStore();
const sessionStore = useSessionStore();

/** 7 根圆角声波柱：中央 3 根高亮，两侧柔和渐变；未接通时降为低振幅平缓态 */
const waveBars = [
  { activeHeight: 11, idleHeight: 6, core: false },
  { activeHeight: 20, idleHeight: 8, core: false },
  { activeHeight: 30, idleHeight: 11, core: true },
  { activeHeight: 38, idleHeight: 14, core: true },
  { activeHeight: 28, idleHeight: 11, core: true },
  { activeHeight: 21, idleHeight: 8, core: false },
  { activeHeight: 12, idleHeight: 6, core: false },
] as const;

const isSelf = computed(() => {
  return props.isSelf || props.message.fromUserId === userStore.getUserID();
});

const isVideo = computed(
  () => props.message.mediaType === ImTypes.CallMediaType.CALL_MEDIA_TYPE_VIDEO
);

const isCompleted = computed(
  () => props.message.endReason === ImTypes.CallEndReason.CALL_END_REASON_COMPLETED
);

/** 未接听 / 未接通（仅在被叫侧标红警示） */
const isMissed = computed(() => {
  if (isSelf.value) return false;
  return [
    ImTypes.CallEndReason.CALL_END_REASON_CANCELED,
    ImTypes.CallEndReason.CALL_END_REASON_MISSED,
    ImTypes.CallEndReason.CALL_END_REASON_PEER_OFFLINE,
    ImTypes.CallEndReason.CALL_END_REASON_BUSY,
    ImTypes.CallEndReason.CALL_END_REASON_REJECTED,
  ].includes(props.message.endReason);
});

const callTitle = computed(() => (isVideo.value ? '视频通话' : '语音通话'));

const statusBadgeText = computed(() => {
  const iAmCaller = isSelf.value;
  switch (props.message.endReason) {
    case ImTypes.CallEndReason.CALL_END_REASON_COMPLETED:
      return '已接通';
    case ImTypes.CallEndReason.CALL_END_REASON_CANCELED:
      return iAmCaller ? '已取消' : '未接来电';
    case ImTypes.CallEndReason.CALL_END_REASON_REJECTED:
      return iAmCaller ? '对方已拒绝' : '已拒绝';
    case ImTypes.CallEndReason.CALL_END_REASON_MISSED:
      return iAmCaller ? '对方无应答' : '未接来电';
    case ImTypes.CallEndReason.CALL_END_REASON_PEER_OFFLINE:
      return iAmCaller ? '对方不在线' : '未接来电';
    case ImTypes.CallEndReason.CALL_END_REASON_BUSY:
      return iAmCaller ? '对方忙线' : '未接来电';
    default:
      return '未接通';
  }
});

const durationDisplay = computed(() => {
  if (!isCompleted.value) return '--:--';
  return formatCallDuration(props.message.duration || 0);
});

const isLongDuration = computed(() => durationDisplay.value.length > 5);

const redialTitle = computed(() => (isSelf.value ? '再次拨打语音通话' : '回拨语音通话'));

/**
 * 回拨：恒为语音。
 * 视频通话已下线，历史记录里的视频通话（标题仍如实显示为视频）也只能回拨语音。
 */
const redial = () => {
  const sessionKey = props.message.sessionKey || sessionStore.currentSessionKey;
  const peerId = extractTargetIdFromSessionId(sessionKey, userStore.getUserID());
  if (!peerId) return;

  openAudioCallWindow(peerId, sessionKey);
};
</script>

<style scoped lang="scss">
.call-phone-wrap {
  /* 亮色默认（接收方） */
  --phone-shell-bg: linear-gradient(180deg, #f8fafc 0%, #f1f5f9 100%);
  --phone-shell-border: #ced8e4;
  --phone-shell-highlight: rgba(255, 255, 255, 0.85);
  --phone-shell-shadow: 0 3px 10px rgba(15, 23, 42, 0.06);
  --phone-shell-shadow-hover: 0 6px 16px rgba(15, 23, 42, 0.11);
  --phone-divider: #d9e2ec;
  --phone-hw-btn: #cfd9e6;
  --phone-bezel-accent: #94a3b8;
  --phone-home-bar: #cbd5e1;

  --phone-screen-bg: #ffffff;
  --phone-screen-border: #dde6f0;
  --phone-title-color: #1e293b;
  --phone-duration-color: #182334;
  --phone-duration-muted: #94a3b8;

  --phone-dot: #29b6f6;
  --phone-pill-bg: #e3f2fd;
  --phone-pill-text: #1976d2;
  --phone-wave-core: linear-gradient(180deg, #38bdf8 0%, #0ea5e9 100%);
  --phone-wave-outer: linear-gradient(180deg, #93c5fd 0%, #7cb8ff 100%);
  --phone-wave-idle: #cbd5e1;
  --phone-hover-border: var(--color-primary, #1890ff);

  position: relative;
  display: inline-block;
  padding-top: 3px;
  cursor: pointer;
  user-select: none;
  outline: none;
  transition: transform 0.22s cubic-bezier(0.22, 1, 0.36, 1);

  &:hover,
  &:focus-visible {
    transform: translateY(-1.5px);

    .phone-shell {
      border-color: var(--phone-hover-border);
      box-shadow: var(--phone-shell-shadow-hover);
    }

    .waveform:not(.is-inactive) .wave-bar {
      animation: phoneWaveBounce 1.05s ease-in-out infinite;
      animation-delay: var(--bar-delay, 0s);
    }
  }

  &:active {
    transform: translateY(0) scale(0.99);
  }

  /* 非已接通且非标红（主叫侧取消 / 无应答 / 不在线等） */
  &:not(.is-completed):not(.is-missed) {
    --phone-dot: #94a3b8;
    --phone-pill-bg: #f1f5f9;
    --phone-pill-text: #64748b;
  }

  /* 自己发出的通话（亮色：冰蓝质感机身 + 纯白屏幕） */
  &.is-self {
    --phone-shell-bg: linear-gradient(180deg, #eef6ff 0%, #e1effe 100%);
    --phone-shell-border: #b6d4f8;
    --phone-divider: #c7def9;
    --phone-hw-btn: #b6d4f8;
    --phone-bezel-accent: #7ca8dc;
    --phone-home-bar: #a9ccf4;
    --phone-screen-border: #cde2fa;
    --phone-shell-shadow: 0 3px 10px rgba(24, 144, 255, 0.1);
    --phone-shell-shadow-hover: 0 6px 16px rgba(24, 144, 255, 0.18);

    &:not(.is-completed) {
      --phone-pill-bg: #eef5fc;
      --phone-pill-text: #5b7da6;
    }
  }

  /* 被叫侧未接来电 / 已拒绝（柔和红警示态） */
  &.is-missed {
    --phone-shell-bg: linear-gradient(180deg, #fff6f6 0%, #fceaea 100%);
    --phone-shell-border: #f2c4c4;
    --phone-divider: #f5d2d2;
    --phone-hw-btn: #f2c4c4;
    --phone-bezel-accent: #d98c8c;
    --phone-home-bar: #eab8b8;
    --phone-screen-border: #f7dada;
    --phone-dot: #ef4444;
    --phone-pill-bg: #fee2e2;
    --phone-pill-text: #dc2626;
    --phone-wave-idle: #fca5a5;
    --phone-hover-border: #ef4444;
    --phone-shell-shadow: 0 3px 10px rgba(239, 68, 68, 0.08);
    --phone-shell-shadow-hover: 0 6px 16px rgba(239, 68, 68, 0.15);
  }

  /* ==================== 暗色主题适配 ==================== */
  [data-color-scheme='dark'] & {
    --phone-shell-bg: linear-gradient(180deg, #273549 0%, #1d283a 100%);
    --phone-shell-border: #3c4d64;
    --phone-shell-highlight: rgba(255, 255, 255, 0.07);
    --phone-shell-shadow: 0 4px 12px rgba(0, 0, 0, 0.32);
    --phone-shell-shadow-hover: 0 7px 18px rgba(0, 0, 0, 0.48);
    --phone-divider: #35455b;
    --phone-hw-btn: #465871;
    --phone-bezel-accent: #64748b;
    --phone-home-bar: #475569;

    --phone-screen-bg: #0f172a;
    --phone-screen-border: #2a394e;
    --phone-title-color: #f1f5f9;
    --phone-duration-color: #f8fafc;
    --phone-duration-muted: #64748b;

    --phone-dot: #38bdf8;
    --phone-pill-bg: rgba(56, 189, 248, 0.16);
    --phone-pill-text: #7dd3fc;
    --phone-wave-core: linear-gradient(180deg, #38bdf8 0%, #0284c7 100%);
    --phone-wave-outer: linear-gradient(180deg, #60a5fa 0%, #3b82f6 100%);
    --phone-wave-idle: #334155;
    --phone-hover-border: var(--color-primary-light, #40a9ff);

    &:not(.is-completed):not(.is-missed) {
      --phone-dot: #64748b;
      --phone-pill-bg: rgba(148, 163, 184, 0.14);
      --phone-pill-text: #94a3b8;
    }

    &.is-self {
      --phone-shell-bg: linear-gradient(180deg, #1b365d 0%, #142a48 100%);
      --phone-shell-border: #2f588c;
      --phone-divider: #264875;
      --phone-hw-btn: #35629a;
      --phone-bezel-accent: #6da0d8;
      --phone-home-bar: #4c7bb3;
      --phone-screen-bg: #0b192c;
      --phone-screen-border: #214069;
      --phone-shell-shadow: 0 4px 12px rgba(2, 12, 27, 0.42);
      --phone-shell-shadow-hover: 0 7px 18px rgba(23, 125, 220, 0.28);

      &:not(.is-completed) {
        --phone-pill-bg: rgba(147, 197, 253, 0.12);
        --phone-pill-text: #93b4d8;
      }
    }

    &.is-missed {
      --phone-shell-bg: linear-gradient(180deg, #351f26 0%, #28161c 100%);
      --phone-shell-border: #6b3540;
      --phone-divider: #552a33;
      --phone-hw-btn: #6b3540;
      --phone-bezel-accent: #a65c67;
      --phone-home-bar: #7c424c;
      --phone-screen-bg: #180f13;
      --phone-screen-border: #4a232b;
      --phone-dot: #f87171;
      --phone-pill-bg: rgba(248, 113, 113, 0.18);
      --phone-pill-text: #fca5a5;
      --phone-wave-idle: #7f3d47;
      --phone-hover-border: #f87171;
      --phone-shell-shadow: 0 4px 12px rgba(0, 0, 0, 0.36);
      --phone-shell-shadow-hover: 0 7px 18px rgba(248, 113, 113, 0.2);
    }
  }
}

/* 顶部实体按键 */
.phone-top-buttons {
  position: absolute;
  top: 0;
  left: 38px;
  display: flex;
  align-items: flex-end;
  gap: 6px;
  pointer-events: none;

  .hw-btn {
    height: 3.5px;
    border-radius: 2.5px 2.5px 0 0;
    background: var(--phone-hw-btn);
    transition: background-color 0.2s ease;
  }

  .hw-btn-sm {
    width: 14px;
  }

  .hw-btn-md {
    width: 17px;
  }
}

/* 横屏手机主体 */
.phone-shell {
  width: 274px;
  height: 86px;
  border-radius: 15px;
  background: var(--phone-shell-bg);
  border: 1.5px solid var(--phone-shell-border);
  box-shadow:
    inset 0 1px 0 var(--phone-shell-highlight),
    var(--phone-shell-shadow);
  display: flex;
  align-items: stretch;
  box-sizing: border-box;
  overflow: hidden;
  transition: border-color 0.2s ease, box-shadow 0.2s ease;
}

/* 左侧摄像头 + 听筒边框 */
.phone-bezel-left {
  width: 28px;
  flex-shrink: 0;
  border-right: 1px solid var(--phone-divider);
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: 5px;
  box-sizing: border-box;

  .bezel-camera {
    width: 4.5px;
    height: 4.5px;
    border-radius: 50%;
    background: var(--phone-bezel-accent);
  }

  .bezel-earpiece {
    width: 4.5px;
    height: 20px;
    border-radius: 999px;
    background: var(--phone-bezel-accent);
  }
}

/* 中央屏幕嵌槽 */
.phone-screen-slot {
  flex: 1;
  min-width: 0;
  padding: 6px 2px 6px 7px;
  display: flex;
  box-sizing: border-box;
}

.phone-screen {
  flex: 1;
  min-width: 0;
  background: var(--phone-screen-bg);
  border: 1px solid var(--phone-screen-border);
  border-radius: 7px;
  padding: 8px 11px;
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  box-sizing: border-box;
}

.screen-info {
  flex: 1;
  min-width: 0;
  display: flex;
  flex-direction: column;
  justify-content: center;
  gap: 4px;
}

.title-row {
  display: flex;
  align-items: center;
  gap: 5px;
  min-width: 0;

  .status-dot {
    width: 6.5px;
    height: 6.5px;
    border-radius: 50%;
    background: var(--phone-dot);
    flex-shrink: 0;
  }

  .call-title {
    font-size: 13px;
    font-weight: 600;
    line-height: 1.2;
    color: var(--phone-title-color);
    white-space: nowrap;
  }

  .status-pill {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    height: 17px;
    padding: 0 7px;
    border-radius: 999px;
    background: var(--phone-pill-bg);
    color: var(--phone-pill-text);
    font-size: 10px;
    font-weight: 500;
    line-height: 1;
    white-space: nowrap;
    flex-shrink: 0;
  }
}

.duration-text {
  font-size: 22px;
  font-weight: 700;
  line-height: 1.08;
  letter-spacing: 0.02em;
  font-variant-numeric: tabular-nums;
  color: var(--phone-duration-color);

  .call-phone-wrap:not(.is-completed) & {
    color: var(--phone-duration-muted);
    font-weight: 600;
    letter-spacing: 0.08em;
  }

  .call-phone-wrap.is-long-duration & {
    font-size: 18px;
  }
}

/* 右侧 7 柱声波 */
.waveform {
  display: flex;
  align-items: center;
  gap: 3.5px;
  height: 38px;
  flex-shrink: 0;

  .wave-bar {
    width: 4px;
    border-radius: 999px;
    background: var(--phone-wave-outer);
    transform-origin: center;
    transition: height 0.2s ease, opacity 0.2s ease;

    &.is-core {
      background: var(--phone-wave-core);
    }
  }

  &.is-inactive .wave-bar {
    background: var(--phone-wave-idle);
    opacity: 0.72;
  }
}

/* 右侧 Home 手势条边框 */
.phone-bezel-right {
  width: 20px;
  flex-shrink: 0;
  display: flex;
  align-items: center;
  justify-content: center;

  .bezel-home-bar {
    width: 4px;
    height: 24px;
    border-radius: 999px;
    background: var(--phone-home-bar);
  }
}

@keyframes phoneWaveBounce {
  0%,
  100% {
    transform: scaleY(1);
  }
  50% {
    transform: scaleY(0.56);
  }
}
</style>
