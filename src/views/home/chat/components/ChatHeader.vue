<template>
    <div class="header">
        <div class="title-wrap">
            <span class="title">{{ title }}</span>
            <span v-if="groupMemberCount !== null" class="member-count">({{ groupMemberCount }})</span>
        </div>
        <div class="actions">
            <!-- 仅语音通话：视频入口已下线（服务器出向带宽不足以做 TURN 中转视频，
                 详见 useCallState 头注释）。
                 音频 SDP 没有 video m-line，通话中也不提供开摄像头入口 -->
            <template v-if="showAudioCall">
                <CusTooltip content="语音通话" placement="bottom">
                    <div class="icon-btn" @click="emit('start-call')">
                        <CallCalling class="app-icon app-icon--sm" />
                    </div>
                </CusTooltip>
            </template>
            <CusTooltip content="聊天信息" placement="bottom" :disabled="!canOpenSidebar">
                <div
                    class="icon-btn"
                    :class="{ disabled: !canOpenSidebar }"
                    @click.stop="emit('toggle-sidebar')"
                >
                    ⋮
                </div>
            </CusTooltip>
        </div>
    </div>
</template>

<script setup lang="ts">
import { CallCalling } from 'reicon-vue';

defineProps<{
    title: string;
    groupMemberCount: number | null;
    showAudioCall: boolean;
    canOpenSidebar: boolean;
}>();

const emit = defineEmits<{
    (e: 'start-call'): void;
    (e: 'toggle-sidebar'): void;
}>();
</script>

<style scoped lang="scss">
.header {
    // 压在侧栏（z-index: 100）之上，遮住侧栏合成层顶部取整产生的 1px 缝隙
    position: relative;
    z-index: 101;
    height: 30px;
    flex-shrink: 0;
    display: flex;
    align-items: center;
    justify-content: space-between;
    padding: 0 20px;
    padding-top: 35px;
    padding-right: 0;
    background: var(--surface-default, #ffffff);
    border-bottom: 1px solid var(--border-divider, #ececec);

    [data-color-scheme='dark'] & {
        background: var(--surface-default, #1e293b);
        border-bottom: 1px solid var(--border-color, #334155);
    }

    .title-wrap {
        display: flex;
        align-items: baseline;
        min-width: 0;
        flex: 1;
        margin-right: 12px;
        margin-bottom: 5px;
    }

    .title {
        font-size: 18px;
        font-weight: 600;
        color: $color-text-primary;
        @include ellipsis;
        min-width: 0;
    }

    .member-count {
        flex-shrink: 0;
        font-size: 18px;
        font-weight: 600;
        color: $color-text-primary;
    }

    .actions {
        -webkit-app-region: no-drag;
        display: flex;
        flex-direction: row;
        align-items: center;
        gap: 4px;

        .icon-btn {
            width: 32px;
            height: 32px;
            display: flex;
            align-items: center;
            justify-content: center;
            border-radius: 6px;
            cursor: pointer;
            color: var(--text-secondary);
            transition: background-color 0.2s, color 0.2s;

            &:hover {
                background-color: var(--bg-hover);
                color: var(--text-title);
            }

            &.disabled {
                cursor: default;
                color: var(--text-disabled);

                &:hover {
                    background-color: transparent;
                }
            }
        }
    }
}
</style>
