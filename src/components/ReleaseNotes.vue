<template>
    <div class="release-notes" :class="{ embedded }">
        <div v-if="!hideVersionHeader" class="version-row">
            <span class="version-tag">v{{ version }}</span>
            <span v-if="currentVersion" class="current-version">当前版本 v{{ currentVersion }}</span>
            <span v-else-if="previousVersion" class="current-version">从 v{{ previousVersion }} 升级</span>
        </div>
        <!-- 按纯文本逐行结构化渲染（主进程已剥掉 HTML），不走 v-html -->
        <div class="notes scroll-bar-normal" :class="{ embedded }" :style="{ maxHeight }">
            <template v-for="(block, idx) in parsedBlocks" :key="idx">
                <div v-if="block.kind === 'section'" class="note-section">
                    <span class="section-dot"></span>
                    <span class="section-label">{{ block.text }}</span>
                </div>
                <div v-else-if="block.kind === 'item'" class="note-item">
                    <span class="item-bullet"></span>
                    <span class="item-text">{{ block.text }}</span>
                </div>
                <p v-else class="note-paragraph">{{ block.text }}</p>
            </template>
        </div>
    </div>
</template>

<script setup lang="ts">
/**
 * 新版本信息：版本号 + 更新说明。
 * 更新提示框与更新窗口共用。
 */
import { computed } from 'vue'

type NoteBlock =
    | { kind: 'section'; text: string }
    | { kind: 'item'; text: string }
    | { kind: 'paragraph'; text: string }

const props = withDefaults(defineProps<{
    version: string
    currentVersion?: string
    previousVersion?: string
    notes?: string
    /** 说明区最大高度，超出滚动 */
    maxHeight?: string
    /** 隐藏内置版本号头部（外层已展示版本胶囊时使用） */
    hideVersionHeader?: boolean
    /** 嵌入模式：去掉外边框与底色，融入外层卡片 */
    embedded?: boolean
}>(), {
    currentVersion: '',
    previousVersion: '',
    notes: '',
    maxHeight: 'var(--release-notes-height)',
    hideVersionHeader: false,
    embedded: false,
})

const parsedBlocks = computed<NoteBlock[]>(() => {
    const raw = (props.notes || '').trim() || '本次更新包含问题修复与体验优化。'
    const lines = raw.split(/\r?\n/)
    const blocks: NoteBlock[] = []

    for (const line of lines) {
        const trimmed = line.trim()
        if (!trimmed) continue

        // 识别形如【体验优化】【问题修复】的分节标题
        const sectionMatch = trimmed.match(/^【([^】]+)】(.*)$/)
        if (sectionMatch) {
            blocks.push({ kind: 'section', text: sectionMatch[1].trim() })
            const rest = sectionMatch[2].trim()
            if (rest) {
                blocks.push({ kind: 'paragraph', text: rest })
            }
            continue
        }

        // 识别 - / • / * 开头的列表条目
        const itemMatch = trimmed.match(/^[-•*]\s+(.+)$/)
        if (itemMatch) {
            blocks.push({ kind: 'item', text: itemMatch[1].trim() })
            continue
        }

        blocks.push({ kind: 'paragraph', text: trimmed })
    }

    return blocks.length > 0 ? blocks : [{ kind: 'paragraph', text: '本次更新包含问题修复与体验优化。' }]
})
</script>

<style scoped lang="scss">
.release-notes {
    display: flex;
    flex-direction: column;
    gap: $spacing-compact;
    min-height: 0;

    &.embedded {
        gap: 0;
    }

    .version-row {
        display: flex;
        align-items: center;
        gap: $spacing-compact;

        .version-tag {
            padding: $spacing-xxs $spacing-compact;
            border-radius: var(--radius-full);
            font-size: $font-size-compact;
            font-weight: $font-weight-semibold;
            font-variant-numeric: tabular-nums;
            background: $color-primary-bg;
            color: $color-primary;
        }

        .current-version {
            font-size: $font-size-sm;
            font-variant-numeric: tabular-nums;
            color: $color-text-secondary;
        }
    }

    .notes {
        overflow-y: auto;
        padding: $spacing-base $spacing-md;
        border-radius: var(--radius-md);
        border: 1px solid $color-border-divider;
        background: $bg-body;
        font-size: $font-size-compact;
        line-height: var(--dialog-line-height);
        color: $color-text-primary;
        overflow-wrap: anywhere;
        // 窗口整体可拖拽，说明区需独立支持滚动与选中复制
        -webkit-app-region: no-drag;
        user-select: text;
        display: flex;
        flex-direction: column;
        gap: $spacing-tight;

        &.embedded {
            padding: 0;
            border: none;
            border-radius: 0;
            background: transparent;
        }
    }

    .note-section {
        display: flex;
        align-items: center;
        gap: $spacing-sm;
        margin-top: $spacing-tight;

        &:first-child {
            margin-top: 0;
        }

        .section-dot {
            width: $spacing-tight;
            height: $spacing-tight;
            border-radius: var(--radius-full);
            background: $color-primary;
            flex-shrink: 0;
        }

        .section-label {
            font-size: $font-size-sm;
            font-weight: $font-weight-semibold;
            letter-spacing: 0.02em;
            color: $color-text-title;
        }
    }

    .note-item {
        display: flex;
        align-items: flex-start;
        gap: $spacing-sm;
        padding-left: $spacing-xxs;

        .item-bullet {
            width: $spacing-xs;
            height: $spacing-xs;
            border-radius: var(--radius-full);
            background: $color-text-placeholder;
            margin-top: $spacing-sm;
            flex-shrink: 0;
        }

        .item-text {
            flex: 1;
            min-width: 0;
            font-size: $font-size-compact;
            color: $color-text-primary;
        }
    }

    .note-paragraph {
        margin: 0;
        font-size: $font-size-compact;
        color: $color-text-primary;
    }
}
</style>
