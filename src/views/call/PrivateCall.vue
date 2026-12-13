<template>
  <div class="call-stage-root" :style="{ '--call-shadow-pad': `${SHADOW_PAD}px` }">
    <!-- 远端音频播放节点：恒挂载在 DOM 中，静音受左下角声音开关控制 -->
    <audio ref="remoteAudioRef" autoplay playsinline :muted="isSpeakerMuted"></audio>

    <div
      ref="cardRef"
      class="voice-card"
      :class="{
        'is-expanded': isExpanded,
        'is-collapsed': !isExpanded,
        'is-dragging': isDragging,
      }"
      :style="cardStyle"
      @pointerdown="onPointerDown"
      @pointermove="onPointerMove"
      @pointerup="onPointerUp"
      @pointercancel="onPointerCancel"
      @lostpointercapture="onPointerCancel"
      @click="onCardClick"
    >
      <!-- 收起态左侧波形圆徽章 -->
      <div class="audio-wave-badge" :class="{ 'is-hidden': isExpanded }" aria-hidden="true">
        <div class="wave-bars">
          <span class="wave-bar animate-wave-1" />
          <span class="wave-bar animate-wave-2" />
          <span class="wave-bar animate-wave-3" />
        </div>
      </div>

      <!-- 收起态右侧状态 + 展开箭头 -->
      <div class="collapsed-trailing" :class="{ 'is-hidden': isExpanded }">
        <span class="collapsed-status">{{ collapsedStatusText }}</span>
        <ChevronDown class="chevron-icon" />
      </div>

      <!-- 展开态顶部栏：左上角标题“语音通话” + 右上角紧靠边缘的关闭/收起按钮 -->
      <div class="card-header" :class="{ 'is-visible': isExpanded }">
        <div class="header-left">
          <h2 class="call-title">语音通话</h2>
          <span
            v-if="headerStatusText"
            class="header-badge"
            :class="{ 'is-weak': networkWeak, 'is-connected': phase === 'connected' && !networkWeak }"
          >
            <span v-if="networkWeak" class="weak-dot" />
            <span>{{ headerStatusText }}</span>
          </span>
        </div>

        <CusTooltip :content="phase === 'ended' ? '关闭' : '收起'" placement="left">
          <button
            type="button"
            class="collapse-btn"
            data-no-drag
            :aria-label="phase === 'ended' ? '关闭' : '收起'"
            @click.stop="collapse"
          >
            <X class="app-icon app-icon--sm" />
          </button>
        </CusTooltip>
      </div>

      <!-- 顶部分割线 -->
      <div class="divider divider-top" :class="{ 'is-visible': isExpanded }" />

      <!-- 两位通话参与者（收起重叠胶囊 <-> 展开对称居中） -->
      <div
        v-for="(participant, index) in participants"
        :key="participant.key"
        class="participant-slot"
        :style="getSlotStyle(index)"
      >
        <div class="avatar-wrapper">
          <div class="avatar-ring" :style="{ width: `${avatarSize}px`, height: `${avatarSize}px` }">
            <Avatar
              :uid="participant.uid"
              width="100%"
              height="100%"
              radius="50%"
              click-mode="none"
              :disable-click="true"
            />

            <!-- 等待回复遮罩 + 跳动三点 -->
            <Transition name="mask-fade">
              <div v-if="participant.isWaiting" class="waiting-mask" :class="{ 'is-compact': !isExpanded }">
                <div class="waiting-dots">
                  <span class="waiting-dot dot-1" />
                  <span class="waiting-dot dot-2" />
                  <span class="waiting-dot dot-3" />
                </div>
              </div>
            </Transition>
          </div>

          <!-- 说话指示器：位于头像右上角跳动的圆形波形图标 -->
          <div
            class="speaking-indicator"
            :class="{ 'is-visible': isExpanded && participant.isSpeaking }"
            aria-hidden="true"
          >
            <div class="wave-bars wave-bars--sm">
              <span class="wave-bar animate-wave-1" />
              <span class="wave-bar animate-wave-2" />
              <span class="wave-bar animate-wave-3" />
            </div>
          </div>

          <!-- 麦克风关闭角标（仅展开且非等待态显示） -->
          <div
            class="mic-muted-badge"
            :class="{ 'is-visible': isExpanded && !participant.isWaiting && participant.isMicMuted }"
            aria-hidden="true"
          >
            <MicOff class="mic-muted-icon" />
          </div>

          <!-- 昵称（仅展开显示） -->
          <span
            class="participant-name"
            :class="{ 'is-visible': isExpanded }"
            :style="{
              top: `${avatarSize + 10}px`,
              transitionDelay: isExpanded ? `${150 + index * 30}ms` : '0ms',
            }"
            :title="participant.name"
          >
            {{ participant.name }}
          </span>
        </div>
      </div>

      <!-- 拒绝/异常结束时从下方操作区域上方弹出的气泡提醒 -->
      <Transition name="action-bubble-pop">
        <div
          v-if="isExpanded && noticeBubble"
          class="action-notice-bubble"
          :class="`tone-${noticeBubble.tone}`"
          role="status"
        >
          <span class="notice-text">{{ noticeBubble.text }}</span>
        </div>
      </Transition>

      <!-- 底部分割线 -->
      <div class="divider divider-bottom" :class="{ 'is-visible': isExpanded }" />

      <!-- 底部圆形按钮操作区 -->
      <div class="action-area" :class="{ 'is-visible': isExpanded }">
        <CallControlBar
          :is-muted="isMuted"
          :mic-disabled="noMic"
          :is-speaker-muted="isSpeakerMuted"
          :show-accept="isIncoming && phase === 'ringing'"
          :disabled="phase === 'ended'"
          :hangup-tooltip="hangupTooltip"
          @toggle-mute="toggleMute"
          @toggle-speaker="toggleSpeakerMute"
          @hangup="hangup"
          @accept="acceptCall"
        />
      </div>
    </div>
  </div>
</template>

<script setup lang="ts">
import { computed, onMounted, onUnmounted, ref, watch, type CSSProperties } from 'vue';
import { ChevronDown, MicOff, X } from 'reicon-vue';
import Avatar from '@/src/components/Avatar.vue';
import CusTooltip from '@/src/components/CusTooltip.vue';
import CallControlBar from './components/CallControlBar.vue';
import { useCallState } from '@/src/composables/useCallState';
import { useVoiceActivity } from '@/src/composables/useVoiceActivity';
import { useUserStore } from '@/src/store/user';
import { ipcService } from '@/src/services';
import { CALL_WINDOW_LAYOUT } from '@shared/config/window';
import { ImTypes, IpcChannels } from '@shared/types';

const props = defineProps<{
  callId: string;
  peerId: number;
  sessionKey: string;
  mediaType: ImTypes.CallMediaType;
  isIncoming: boolean;
}>();

const userStore = useUserStore();

const {
  phase,
  endReason,
  isMuted,
  noMic,
  isSpeakerMuted,
  peerMicOn,
  networkWeak,
  peerConnection,
  remoteStream,
  errorText,
  formattedDuration,
  startCall,
  acceptCall,
  hangup,
  toggleMute,
  toggleSpeakerMute,
} = useCallState({
  callId: props.callId,
  peerId: props.peerId,
  sessionKey: props.sessionKey,
  mediaType: props.mediaType,
  isIncoming: props.isIncoming,
});

const inCall = computed(() => phase.value === 'connecting' || phase.value === 'connected');

const { isLocalSpeaking, isRemoteSpeaking } = useVoiceActivity({
  peerConnection,
  localEnabled: computed(() => phase.value === 'connected' && !isMuted.value && !noMic.value),
  remoteEnabled: computed(() => phase.value === 'connected' && peerMicOn.value),
});

const remoteAudioRef = ref<HTMLAudioElement | null>(null);
const cardRef = ref<HTMLElement | null>(null);

watch(
  [remoteAudioRef, remoteStream],
  ([el, stream]) => {
    if (!el) return;
    if (el.srcObject !== stream) {
      el.srcObject = stream;
    }
    el.volume = 1;
    el.muted = isSpeakerMuted.value;
    if (stream) {
      el.play().catch((e) => console.warn('[Call] remote audio play failed:', e));
    }
  },
  { immediate: true },
);

watch(isSpeakerMuted, (muted) => {
  if (remoteAudioRef.value) {
    remoteAudioRef.value.muted = muted;
  }
});

// ── 参与者列表（主叫自己在左、对端在右；来电对端在左、自己在右） ───────────

interface CallParticipant {
  key: 'self' | 'peer';
  uid: number;
  name: string;
  isWaiting: boolean;
  isSpeaking: boolean;
  isMicMuted: boolean;
}

const participants = computed<CallParticipant[]>(() => {
  const selfUid = userStore.getUserID();
  const selfName = userStore.getUser(selfUid)?.user_name || '我';
  const peerName =
    userStore.getDisplayName(props.peerId) ||
    userStore.getUser(props.peerId)?.user_name ||
    String(props.peerId);

  const selfItem: CallParticipant = {
    key: 'self',
    uid: selfUid,
    name: selfName,
    isWaiting: props.isIncoming && phase.value === 'ringing',
    isSpeaking: isLocalSpeaking.value,
    isMicMuted: isMuted.value || noMic.value,
  };

  const peerItem: CallParticipant = {
    key: 'peer',
    uid: props.peerId,
    name: peerName,
    isWaiting: !props.isIncoming && phase.value === 'calling',
    isSpeaking: isRemoteSpeaking.value,
    isMicMuted: inCall.value && !peerMicOn.value,
  };

  return props.isIncoming ? [peerItem, selfItem] : [selfItem, peerItem];
});

// ── 状态文案与拒绝/异常底部气泡 ──────────────────────────────────────────

const collapsedStatusText = computed(() => {
  switch (phase.value) {
    case 'connected':
      return formattedDuration.value;
    case 'connecting':
      return '连接中';
    case 'ringing':
      return '来电中';
    case 'ended':
      return '已结束';
    default:
      return '呼叫中';
  }
});

const headerStatusText = computed(() => {
  if (phase.value === 'connected') {
    return networkWeak.value ? `网络不稳定 · ${formattedDuration.value}` : formattedDuration.value;
  }
  switch (phase.value) {
    case 'connecting':
      return '正在连接…';
    case 'ringing':
      return '邀请通话';
    case 'ended':
      return '通话结束';
    default:
      return '';
  }
});

const hangupTooltip = computed(() => {
  if (phase.value === 'ringing') return '拒绝';
  if (phase.value === 'calling') return '取消呼叫';
  return '退出通话';
});

type NoticeTone = 'danger' | 'warning' | 'neutral';

const noticeBubble = computed<{ text: string; tone: NoticeTone } | null>(() => {
  if (errorText.value) {
    return { text: errorText.value, tone: 'danger' };
  }
  if (phase.value !== 'ended') return null;

  switch (endReason.value) {
    case ImTypes.CallEndReason.CALL_END_REASON_REJECTED:
      return { text: '对方已拒绝', tone: 'danger' };
    case ImTypes.CallEndReason.CALL_END_REASON_BUSY:
      return { text: '对方忙线中', tone: 'warning' };
    case ImTypes.CallEndReason.CALL_END_REASON_MISSED:
      return { text: '对方无应答', tone: 'warning' };
    case ImTypes.CallEndReason.CALL_END_REASON_PEER_OFFLINE:
      return { text: '对方不在线', tone: 'warning' };
    case ImTypes.CallEndReason.CALL_END_REASON_CANCELED:
      return { text: '对方已取消', tone: 'neutral' };
    case ImTypes.CallEndReason.CALL_END_REASON_FAILED:
      return { text: '通话建立失败', tone: 'danger' };
    case ImTypes.CallEndReason.CALL_END_REASON_COMPLETED:
      return { text: '通话已结束', tone: 'neutral' };
    default:
      return { text: '通话已结束', tone: 'neutral' };
  }
});

// ── 展开 / 收起动画与透明区域鼠标穿透（保持窗体尺寸恒定，杜绝 DWM 缩窗闪烁） ─

const SHADOW_PAD = CALL_WINDOW_LAYOUT.shadowPadding;

const isExpanded = ref(true);
const isDragging = ref(false);

let expandInFlight = false;
let ignoreMouseState = false;
let lastClientX = -1;
let lastClientY = -1;

function setIgnoreMouse(ignore: boolean) {
  if (ignoreMouseState === ignore) return;
  ignoreMouseState = ignore;
  ipcService.send(IpcChannels.CALL_WINDOW_SET_IGNORE_MOUSE, ignore);
}

function isPointInCard(clientX: number, clientY: number): boolean {
  const rect = cardRef.value?.getBoundingClientRect();
  if (!rect) return false;
  return (
    clientX >= rect.left - 2 &&
    clientX <= rect.right + 2 &&
    clientY >= rect.top - 2 &&
    clientY <= rect.bottom + 2
  );
}

function isPointInCollapsedTarget(clientX: number, clientY: number): boolean {
  if (clientX < 0 || clientY < 0) return false;
  return (
    clientX >= SHADOW_PAD - 2 &&
    clientX <= SHADOW_PAD + CALL_WINDOW_LAYOUT.collapsedWidth + 2 &&
    clientY >= SHADOW_PAD - 2 &&
    clientY <= SHADOW_PAD + CALL_WINDOW_LAYOUT.collapsedHeight + 2
  );
}

function handleGlobalMouseMove(e: MouseEvent) {
  lastClientX = e.clientX;
  lastClientY = e.clientY;
  if (isExpanded.value || pointerActive || isDragging.value) {
    setIgnoreMouse(false);
    return;
  }
  setIgnoreMouse(!isPointInCard(e.clientX, e.clientY));
}

function handleDocumentMouseLeave() {
  if (!isExpanded.value && !pointerActive && !isDragging.value) {
    setIgnoreMouse(true);
  }
}

const cardStyle = computed<CSSProperties>(() => ({
  width: `${isExpanded.value ? CALL_WINDOW_LAYOUT.expandedWidth : CALL_WINDOW_LAYOUT.collapsedWidth}px`,
  height: `${isExpanded.value ? CALL_WINDOW_LAYOUT.expandedHeight : CALL_WINDOW_LAYOUT.collapsedHeight}px`,
  borderRadius: `${isExpanded.value ? 24 : 30}px`,
}));

const avatarSize = computed(() => (isExpanded.value ? 64 : 44));

function getSlotStyle(index: number): CSSProperties {
  const size = avatarSize.value;
  if (!isExpanded.value) {
    const startX = 58;
    const overlap = -12;
    return {
      left: `${startX + index * (44 + overlap)}px`,
      top: '8px',
      width: `${size}px`,
      height: `${size}px`,
      zIndex: 2 - index,
      transitionDelay: `${(1 - index) * 40}ms`,
    };
  }
  const startX = 64;
  const stepX = 128;
  return {
    left: `${startX + index * stepX}px`,
    top: '74px',
    width: `${size}px`,
    height: `${size + 28}px`,
    zIndex: 2,
    transitionDelay: `${30 + index * 40}ms`,
  };
}

function collapse() {
  if (phase.value === 'ended') {
    window.close();
    return;
  }
  if (!isExpanded.value) return;
  isExpanded.value = false;
  if (!isPointInCollapsedTarget(lastClientX, lastClientY)) {
    setIgnoreMouse(true);
  }
}

async function expand() {
  if (isExpanded.value || expandInFlight) return;
  setIgnoreMouse(false);
  expandInFlight = true;
  try {
    await ipcService.invoke(IpcChannels.CALL_WINDOW_ENSURE_VISIBLE);
  } catch (e) {
    console.warn('[Call] ensure visible failed:', e);
  } finally {
    isExpanded.value = true;
    expandInFlight = false;
  }
}

// 收起态收到拒绝/异常气泡提醒时，自动展开卡片展示气泡
watch(noticeBubble, (notice) => {
  if (notice && !isExpanded.value) {
    void expand();
  }
});

// ── 收起态/空白区域手动拖拽（4px 阈值区分拖拽与点击） ────────────────────

const DRAG_THRESHOLD_PX = 4;
let pointerActive = false;
let dragMoved = false;
let activePointerId: number | null = null;
let dragStartX = 0;
let dragStartY = 0;
let dragRafId: number | null = null;
let suppressClickUntil = 0;

function stopDragRaf() {
  if (dragRafId !== null) {
    cancelAnimationFrame(dragRafId);
    dragRafId = null;
  }
}

function finishPointerInteraction() {
  if (!pointerActive && !dragMoved) return;
  stopDragRaf();

  if (activePointerId !== null && cardRef.value?.hasPointerCapture?.(activePointerId)) {
    try {
      cardRef.value.releasePointerCapture(activePointerId);
    } catch {
      // ignore
    }
  }

  if (dragMoved) {
    ipcService.send(IpcChannels.CALL_WINDOW_DRAG_END);
    suppressClickUntil = performance.now() + 120;
  }

  pointerActive = false;
  dragMoved = false;
  activePointerId = null;
  isDragging.value = false;

  if (!isExpanded.value) {
    setIgnoreMouse(!isPointInCard(lastClientX, lastClientY));
  }
}

function onPointerDown(e: PointerEvent) {
  if (e.button !== 0) return;
  const target = e.target as HTMLElement | null;
  if (target?.closest('button, [data-no-drag]')) return;

  pointerActive = true;
  dragMoved = false;
  activePointerId = e.pointerId;
  dragStartX = e.clientX;
  dragStartY = e.clientY;

  try {
    cardRef.value?.setPointerCapture(e.pointerId);
  } catch {
    // ignore
  }
}

function onPointerMove(e: PointerEvent) {
  if (!pointerActive) return;

  if (!dragMoved) {
    if (Math.hypot(e.clientX - dragStartX, e.clientY - dragStartY) < DRAG_THRESHOLD_PX) {
      return;
    }
    dragMoved = true;
    isDragging.value = true;
    ipcService.send(IpcChannels.CALL_WINDOW_DRAG_START);
  }

  if (dragRafId === null) {
    dragRafId = requestAnimationFrame(() => {
      dragRafId = null;
      if (dragMoved) {
        ipcService.send(IpcChannels.CALL_WINDOW_DRAG_MOVE);
      }
    });
  }
}

function onPointerUp() {
  finishPointerInteraction();
}

function onPointerCancel() {
  finishPointerInteraction();
}

function onCardClick() {
  if (isExpanded.value) return;
  if (performance.now() < suppressClickUntil) return;
  void expand();
}

function handleWindowBlur() {
  finishPointerInteraction();
}

onMounted(() => {
  window.addEventListener('blur', handleWindowBlur);
  window.addEventListener('mousemove', handleGlobalMouseMove);
  document.documentElement.addEventListener('mouseleave', handleDocumentMouseLeave);
  // 向对方发起语音通话时，展开界面并立即发出呼叫；来电方等用户点击接听
  if (!props.isIncoming) {
    void startCall();
  }
});

onUnmounted(() => {
  if (remoteAudioRef.value) {
    remoteAudioRef.value.pause();
    remoteAudioRef.value.srcObject = null;
  }
  finishPointerInteraction();
  setIgnoreMouse(false);
  window.removeEventListener('blur', handleWindowBlur);
  window.removeEventListener('mousemove', handleGlobalMouseMove);
  document.documentElement.removeEventListener('mouseleave', handleDocumentMouseLeave);
});
</script>

<style scoped lang="scss">
$morph-ease: cubic-bezier(0.32, 0.72, 0, 1);

.call-stage-root {
  position: relative;
  width: 100%;
  height: 100%;
  background: transparent;
  user-select: none;
  -webkit-app-region: no-drag;
}

.voice-card {
  position: absolute;
  top: var(--call-shadow-pad, 10px);
  left: var(--call-shadow-pad, 10px);
  overflow: hidden;
  box-sizing: border-box;
  background: var(--bg-card, #ffffff);
  border: 1px solid var(--border-color, #e2e8f0);
  box-shadow:
    0 2px 8px rgba(15, 23, 42, 0.14),
    0 1px 2px rgba(15, 23, 42, 0.08);
  transition:
    width 500ms $morph-ease,
    height 500ms $morph-ease,
    border-radius 500ms $morph-ease,
    box-shadow 300ms ease,
    background-color 250ms ease,
    border-color 250ms ease;
  -webkit-app-region: no-drag;

  &.is-collapsed {
    cursor: pointer;

    &:hover {
      box-shadow:
        0 2px 8px rgba(15, 23, 42, 0.2),
        0 1px 3px rgba(15, 23, 42, 0.1);
    }
  }

  &.is-dragging {
    cursor: grabbing !important;
  }

  [data-color-scheme='dark'] & {
    background: var(--bg-card, #1e293b);
    border-color: var(--border-color, #334155);
    box-shadow:
      0 2px 8px rgba(0, 0, 0, 0.42),
      0 1px 3px rgba(0, 0, 0, 0.28);

    &.is-collapsed:hover {
      box-shadow:
        0 2px 8px rgba(0, 0, 0, 0.54),
        0 1px 3px rgba(0, 0, 0, 0.34);
    }
  }
}

/* ── 收起态左侧声波徽章 ───────────────────────────────────────────────── */

.audio-wave-badge {
  position: absolute;
  left: 10px;
  top: 50%;
  width: 40px;
  height: 40px;
  border-radius: 50%;
  background: var(--text-title, #0f172a);
  color: var(--bg-card, #ffffff);
  display: flex;
  align-items: center;
  justify-content: center;
  pointer-events: none;
  transform: translateY(-50%) scale(1);
  opacity: 1;
  transition:
    opacity 450ms $morph-ease,
    transform 450ms $morph-ease;

  &.is-hidden {
    opacity: 0;
    transform: translateY(-50%) scale(0.75);
  }
}

.wave-bars {
  display: flex;
  align-items: center;
  justify-content: center;
  gap: 2.5px;
  height: 16px;

  .wave-bar {
    width: 3px;
    height: 6px;
    border-radius: 999px;
    background-color: currentColor;
  }

  &.wave-bars--sm {
    gap: 2px;
    height: 12px;

    .wave-bar {
      width: 2.5px;
      height: 4px;
    }
  }
}

@keyframes voice-wave {
  0%,
  100% {
    height: 5px;
  }
  50% {
    height: 14px;
  }
}

@keyframes voice-wave-sm {
  0%,
  100% {
    height: 4px;
  }
  50% {
    height: 11px;
  }
}

.animate-wave-1 {
  animation: voice-wave 0.52s ease-in-out infinite;
}
.animate-wave-2 {
  animation: voice-wave 0.52s ease-in-out infinite 0.12s;
}
.animate-wave-3 {
  animation: voice-wave 0.52s ease-in-out infinite 0.24s;
}

.wave-bars--sm .animate-wave-1 {
  animation: voice-wave-sm 0.52s ease-in-out infinite;
}
.wave-bars--sm .animate-wave-2 {
  animation: voice-wave-sm 0.52s ease-in-out infinite 0.12s;
}
.wave-bars--sm .animate-wave-3 {
  animation: voice-wave-sm 0.52s ease-in-out infinite 0.24s;
}

/* ── 收起态右侧状态 + 箭头 ─────────────────────────────────────────────── */

.collapsed-trailing {
  position: absolute;
  right: 14px;
  top: 50%;
  transform: translateY(-50%);
  display: flex;
  align-items: center;
  gap: 4px;
  color: var(--text-secondary, #64748b);
  pointer-events: none;
  opacity: 1;
  transition: opacity 400ms $morph-ease;

  &.is-hidden {
    opacity: 0;
  }

  .collapsed-status {
    font-size: 12px;
    font-weight: 500;
    font-variant-numeric: tabular-nums;
    white-space: nowrap;
  }

  .chevron-icon {
    width: 14px;
    height: 14px;
    flex-shrink: 0;
  }
}

/* ── 展开态顶部栏（左上角标题 + 右上角紧靠边缘关闭按钮） ────────────── */

.card-header {
  position: absolute;
  inset: 0 0 auto 0;
  height: 46px;
  padding: 0 44px 0 18px;
  display: flex;
  align-items: center;
  opacity: 0;
  pointer-events: none;
  transition: opacity 400ms $morph-ease;

  &.is-visible {
    opacity: 1;
    pointer-events: auto;
    transition-delay: 100ms;
  }

  .header-left {
    display: flex;
    align-items: center;
    gap: 8px;
    min-width: 0;
  }

  .call-title {
    margin: 0;
    font-size: 14px;
    font-weight: 600;
    color: var(--text-title, #0f172a);
    line-height: 1.2;
    white-space: nowrap;
  }

  .header-badge {
    display: inline-flex;
    align-items: center;
    gap: 5px;
    padding: 2px 8px;
    border-radius: 999px;
    background: var(--bg-hover, #f1f5f9);
    color: var(--text-secondary, #64748b);
    font-size: 11px;
    font-weight: 500;
    font-variant-numeric: tabular-nums;
    white-space: nowrap;

    &.is-connected {
      background: rgba(34, 197, 94, 0.12);
      color: #16a34a;

      [data-color-scheme='dark'] & {
        background: rgba(34, 197, 94, 0.18);
        color: #4ade80;
      }
    }

    &.is-weak {
      background: rgba(245, 158, 11, 0.14);
      color: #d97706;

      [data-color-scheme='dark'] & {
        color: #fbbf24;
      }
    }

    .weak-dot {
      width: 6px;
      height: 6px;
      border-radius: 50%;
      background: currentColor;
      animation: dot-pulse 1.2s ease-in-out infinite;
    }
  }
}

.collapse-btn {
  position: absolute;
  top: 7px;
  right: 7px;
  width: 32px;
  height: 32px;
  padding: 0;
  border: none;
  border-radius: 50%;
  background: transparent;
  color: var(--text-secondary, #64748b);
  display: inline-flex;
  align-items: center;
  justify-content: center;
  cursor: pointer;
  outline: none;
  -webkit-app-region: no-drag;
  transition: background-color 0.2s ease, color 0.2s ease, transform 0.15s ease;

  &:hover {
    background-color: var(--bg-hover, #f1f5f9);
    color: var(--text-title, #0f172a);
  }

  &:active {
    transform: scale(0.92);
  }
}

/* ── 分割线 ────────────────────────────────────────────────────────────── */

.divider {
  position: absolute;
  left: 16px;
  right: 16px;
  height: 1px;
  background: var(--border-divider, #e5e7eb);
  opacity: 0;
  pointer-events: none;
  transition: opacity 420ms $morph-ease;

  &.is-visible {
    opacity: 1;
    transition-delay: 80ms;
  }

  &.divider-top {
    top: 46px;
  }

  &.divider-bottom {
    bottom: 76px;
  }
}

/* ── 参与者头像与动态指示 ──────────────────────────────────────────────── */

.participant-slot {
  position: absolute;
  pointer-events: none;
  transition:
    left 500ms $morph-ease,
    top 500ms $morph-ease,
    width 500ms $morph-ease,
    height 500ms $morph-ease;
}

.avatar-wrapper {
  position: relative;
  display: flex;
  flex-direction: column;
  align-items: center;
}

.avatar-ring {
  position: relative;
  border-radius: 50%;
  overflow: hidden;
  box-shadow:
    0 0 0 2.5px var(--bg-card, #ffffff),
    0 2px 8px rgba(15, 23, 42, 0.12);
  transition:
    width 500ms $morph-ease,
    height 500ms $morph-ease,
    box-shadow 250ms ease;

  :deep(.avatar-img) {
    box-shadow: none;
  }
}

/* 等待回复遮罩 + 跳动三点 */
.waiting-mask {
  position: absolute;
  inset: 0;
  border-radius: 50%;
  background: rgba(15, 23, 42, 0.54);
  backdrop-filter: blur(1px);
  display: flex;
  align-items: center;
  justify-content: center;
  z-index: 2;

  .waiting-dots {
    display: flex;
    align-items: center;
    gap: 5px;
  }

  .waiting-dot {
    width: 5px;
    height: 5px;
    border-radius: 50%;
    background: #ffffff;
    animation: waiting-dot-bounce 1.2s ease-in-out infinite;
  }

  .dot-1 {
    animation-delay: 0ms;
  }
  .dot-2 {
    animation-delay: 160ms;
  }
  .dot-3 {
    animation-delay: 320ms;
  }

  &.is-compact {
    .waiting-dots {
      gap: 3px;
    }
    .waiting-dot {
      width: 3.5px;
      height: 3.5px;
    }
  }
}

@keyframes waiting-dot-bounce {
  0%,
  60%,
  100% {
    transform: translateY(0);
    opacity: 0.48;
  }
  30% {
    transform: translateY(-4px);
    opacity: 1;
  }
}

@keyframes dot-pulse {
  0%,
  100% {
    opacity: 0.5;
  }
  50% {
    opacity: 1;
  }
}

.mask-fade-enter-active,
.mask-fade-leave-active {
  transition: opacity 240ms ease;
}

.mask-fade-enter-from,
.mask-fade-leave-to {
  opacity: 0;
}

/* 说话状态：头像右上角跳动的圆形波形图标 */
.speaking-indicator {
  position: absolute;
  top: -4px;
  right: -4px;
  width: 24px;
  height: 24px;
  border-radius: 50%;
  background: var(--bg-card, #ffffff);
  color: var(--text-title, #0f172a);
  border: 1px solid var(--border-color, #e2e8f0);
  box-shadow: 0 2px 8px rgba(15, 23, 42, 0.18);
  display: flex;
  align-items: center;
  justify-content: center;
  z-index: 4;
  opacity: 0;
  transform: scale(0);
  transition:
    opacity 320ms $morph-ease,
    transform 320ms $morph-ease;

  &.is-visible {
    opacity: 1;
    transform: scale(1);
  }

  [data-color-scheme='dark'] & {
    box-shadow: 0 2px 10px rgba(0, 0, 0, 0.42);
  }
}

/* 麦克风关闭小徽章 */
.mic-muted-badge {
  position: absolute;
  bottom: -2px;
  right: -2px;
  width: 20px;
  height: 20px;
  border-radius: 50%;
  background: #ef4444;
  color: #ffffff;
  border: 2px solid var(--bg-card, #ffffff);
  display: flex;
  align-items: center;
  justify-content: center;
  z-index: 3;
  opacity: 0;
  transform: scale(0);
  transition:
    opacity 240ms $morph-ease,
    transform 240ms $morph-ease;

  &.is-visible {
    opacity: 1;
    transform: scale(1);
  }

  .mic-muted-icon {
    width: 11px;
    height: 11px;
  }
}

.participant-name {
  position: absolute;
  max-width: 112px;
  font-size: 13px;
  font-weight: 500;
  color: var(--text-secondary, #64748b);
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
  opacity: 0;
  transition: opacity 420ms $morph-ease;

  &.is-visible {
    opacity: 1;
  }
}

/* ── 底部操作区域上方弹出的气泡提醒 ──────────────────────────────────── */

.action-notice-bubble {
  position: absolute;
  bottom: 84px;
  left: 50%;
  transform: translateX(-50%);
  max-width: 268px;
  padding: 7px 14px;
  border-radius: 14px;
  font-size: 12.5px;
  font-weight: 500;
  line-height: 1.35;
  z-index: 20;
  pointer-events: none;
  box-shadow: 0 8px 20px rgba(15, 23, 42, 0.16);

  .notice-text {
    display: block;
    max-width: 100%;
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
  }

  &::after {
    content: '';
    position: absolute;
    left: 50%;
    bottom: -5px;
    width: 10px;
    height: 10px;
    transform: translateX(-50%) rotate(45deg);
    background: inherit;
    border-radius: 2px;
  }

  &.tone-danger {
    background: #ef4444;
    color: #ffffff;
  }

  &.tone-warning {
    background: #f59e0b;
    color: #ffffff;
  }

  &.tone-neutral {
    background: #1e293b;
    color: #f8fafc;

    [data-color-scheme='dark'] & {
      background: #334155;
      color: #f8fafc;
    }
  }
}

.action-bubble-pop-enter-active {
  transition:
    opacity 280ms ease,
    transform 340ms cubic-bezier(0.34, 1.56, 0.64, 1);
}

.action-bubble-pop-leave-active {
  transition:
    opacity 180ms ease,
    transform 180ms ease;
}

.action-bubble-pop-enter-from {
  opacity: 0;
  transform: translateX(-50%) translateY(16px) scale(0.86);
}

.action-bubble-pop-leave-to {
  opacity: 0;
  transform: translateX(-50%) translateY(8px) scale(0.92);
}

/* ── 底部操作区 ────────────────────────────────────────────────────────── */

.action-area {
  position: absolute;
  inset: auto 0 0 0;
  height: 76px;
  display: flex;
  align-items: center;
  justify-content: center;
  opacity: 0;
  transform: translateY(10px);
  pointer-events: none;
  transition:
    opacity 420ms $morph-ease,
    transform 420ms $morph-ease;

  &.is-visible {
    opacity: 1;
    transform: translateY(0);
    pointer-events: auto;
    transition-delay: 140ms;
  }
}
</style>
