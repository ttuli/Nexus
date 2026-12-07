<template>
  <div class="call-window-wrapper">
    <PrivateCall
      :call-id="callId"
      :peer-id="peerId"
      :session-key="sessionKey"
      :media-type="mediaType"
      :is-incoming="isIncoming"
    />
  </div>
</template>

<script setup lang="ts">
import { onMounted } from 'vue';
import PrivateCall from './PrivateCall.vue';
import { useRoute } from 'vue-router';
import { signalWindowReady } from '@/src/utils/window';
import { ImTypes } from '@shared/types';

// 窗口参数由主进程以 query 传入（windowManager.loadWindowContent 把 data 序列化为 query），
// 窗口生命周期内不变，读一次即可。useRoute 必须在 setup 同步阶段调用，不能放进 onMounted。
const route = useRoute();

/** 来电时服务端已下发；呼出时为空，由 CALL_INVITE 回执带回 */
const callId = (route.query.callId as string) || '';
const peerId = Number(route.query.peerId ?? route.query.targetId ?? 0);
const sessionKey = (route.query.sessionKey as string) || '';
const mediaType: ImTypes.CallMediaType = Number(route.query.mediaType ?? ImTypes.CallMediaType.CALL_MEDIA_TYPE_AUDIO);
// query 全是字符串，'0' 也是真值，必须显式比较
const isIncoming = String(route.query.isIncoming) === '1';

onMounted(signalWindowReady);
</script>

<style scoped lang="scss">
.call-window-wrapper {
  position: fixed;
  inset: 0;
  background: transparent;
  overflow: hidden;
  // 覆盖 App.vue .container 的全局 drag，避免吞掉收起胶囊态单击展开与自定义拖拽指针事件
  -webkit-app-region: no-drag;
}
</style>
