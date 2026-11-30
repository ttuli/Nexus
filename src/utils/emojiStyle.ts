import { EMOJI_UI_CONFIG } from '@shared/config/message';

const EMOJI_STYLE_ID = 'nexus-emoji-style';

/**
 * 覆盖常用 Emoji 与变体选择符 / ZWJ 序列的 Unicode 区间，
 * 避开 ASCII 数字与常规标点，确保仅对彩色 Emoji 生效。
 */
const EMOJI_UNICODE_RANGE = [
    'U+200D',
    'U+20E3',
    'U+2122',
    'U+2139',
    'U+2194-2199',
    'U+21A9-21AA',
    'U+231A-231B',
    'U+2328',
    'U+23CF',
    'U+23E9-23F3',
    'U+23F8-23FA',
    'U+24C2',
    'U+25AA-25AB',
    'U+25B6',
    'U+25C0',
    'U+25FB-25FE',
    'U+2600-27BF',
    'U+2934-2935',
    'U+2B05-2B07',
    'U+2B1B-2B1C',
    'U+2B50',
    'U+2B55',
    'U+3030',
    'U+303D',
    'U+3297',
    'U+3299',
    'U+FE0F',
    'U+1F000-1FAFF',
].join(', ');

/**
 * 根据 share/config/message.ts 的 EMOJI_UI_CONFIG 初始化全局 Emoji 样式：
 * 1. 注入 @font-face("NexusEmoji")，通过 size-adjust 统一缩放全程序内联 emoji 大小；
 * 2. 写入表情选择器尺寸 CSS 变量（--emoji-picker-font-size / --emoji-picker-cell-size）。
 */
export function initEmojiStyle(): void {
    if (typeof document === 'undefined') return;

    const root = document.documentElement;
    root.style.setProperty('--emoji-picker-font-size', `${EMOJI_UI_CONFIG.pickerFontSizePx}px`);
    root.style.setProperty('--emoji-picker-cell-size', `${EMOJI_UI_CONFIG.pickerCellSizePx}px`);

    const scalePercent = Math.round(EMOJI_UI_CONFIG.inlineSizeScale * 1000) / 10;
    const cssText = `
@font-face {
    font-family: "NexusEmoji";
    src: local("Segoe UI Emoji"), local("Apple Color Emoji"), local("Noto Color Emoji");
    size-adjust: ${scalePercent}%;
    unicode-range: ${EMOJI_UNICODE_RANGE};
}
`.trim();

    let styleEl = document.getElementById(EMOJI_STYLE_ID) as HTMLStyleElement | null;
    if (!styleEl) {
        styleEl = document.createElement('style');
        styleEl.id = EMOJI_STYLE_ID;
        document.head.appendChild(styleEl);
    }
    styleEl.textContent = cssText;
}
