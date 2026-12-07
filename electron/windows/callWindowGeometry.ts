import { CALL_WINDOW_LAYOUT } from '@shared/config/window';
import type { CallWindowBounds } from '@shared/types/window';

export const EXPANDED_WIN_WIDTH = CALL_WINDOW_LAYOUT.expandedWidth + CALL_WINDOW_LAYOUT.shadowPadding * 2;
export const EXPANDED_WIN_HEIGHT = CALL_WINDOW_LAYOUT.expandedHeight + CALL_WINDOW_LAYOUT.shadowPadding * 2;

function clamp(value: number, min: number, max: number): number {
    if (max < min) return min;
    return Math.min(Math.max(value, min), max);
}

/**
 * 将固定尺寸的通话悬浮窗（EXPANDED_WIN_WIDTH × EXPANDED_WIN_HEIGHT）钳位在当前显示器工作区内：
 * 始终保持窗口物理宽高不变（仅平移 x/y），彻底避免 Windows DWM 在 resize 瞬间拉伸旧纹理产生闪烁或变形。
 */
export function computeClampedExpandedBounds(
    currentBounds: CallWindowBounds,
    workArea: CallWindowBounds,
): CallWindowBounds {
    const pad = CALL_WINDOW_LAYOUT.shadowPadding;
    const margin = CALL_WINDOW_LAYOUT.screenMargin;

    const minX = workArea.x - pad + margin;
    const maxX = workArea.x + workArea.width - EXPANDED_WIN_WIDTH + pad - margin;
    const minY = workArea.y - pad + margin;
    const maxY = workArea.y + workArea.height - EXPANDED_WIN_HEIGHT + pad - margin;

    return {
        x: Math.round(clamp(currentBounds.x, minX, maxX)),
        y: Math.round(clamp(currentBounds.y, minY, maxY)),
        width: EXPANDED_WIN_WIDTH,
        height: EXPANDED_WIN_HEIGHT,
    };
}
