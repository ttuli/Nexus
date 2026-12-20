---
name: nexus-theme-styling
description: >-
  在 Nexus 桌面端新增、修改或评审 Vue 组件、页面、弹窗、按钮及主题样式时使用。
  适用于配色、圆角、字体、间距、阴影、遮罩、动效和多主题适配。
  先检查 src/style 中的 SCSS 与 CSS 变量，复用已有定义，按需补充缺失变量。
---

# Nexus 组件样式与主题规范

以仓库根目录下的 `src/style/` 为设计值的统一来源。组件负责结构、布局和交互状态。仅涉及业务逻辑的改动无需顺带重写样式。

## 先查找，再定义

1. 查阅 `src/style/themes/_engine.scss` 的 `$base-tokens`、`themes/index.scss` 注册的主题及各主题的 `$tokens`。在 `src/style/_variables.scss` 和 `_mixins.scss` 中查找已有别名、尺寸和公共样式。检查当前组件及相似组件的实际用法。
2. 按用途复用变量。不要因为颜色或尺寸相同就借用聊天气泡、侧栏等无关模块的专用变量。不要在 Vue 的样式、模板、内联样式或脚本里重复写色值、圆角、阴影、公共尺寸、遮罩和动效参数。避免用硬编码的 `var()` 回退值掩盖缺失定义。
3. 需要随主题实时变化的值使用 CSS 自定义属性或指向它们的 SCSS 别名。跨主题固定的字号、字重和间距可复用 SCSS 常量。组件可以保留 flex、grid、相对定位和内容自适应等布局规则。

## 常用映射

| 用途 | 已有定义 |
| --- | --- |
| 小、中、大、全圆角 | `--radius-sm`、`--radius-md`、`--radius-lg`、`--radius-full`，当前默认分别为 4px、8px、12px、9999px |
| 面板、边框、阴影 | `--surface-default`、`--border-color`、`--shadow-card` |
| 标题、正文、辅助文字 | `--text-title`、`--text-primary`、`--text-secondary` |
| 品牌与反馈状态 | `--color-primary`、`--color-success`、`--color-warning`、`--color-error` |
| 悬停、按下、禁用、遮罩 | `--bg-hover`、`--bg-active`、`--bg-disabled`、`--bg-overlay` |
| 字体与间距 | `$font-size-base`、`$font-weight-semibold`、`$spacing-sm`、`$spacing-md`、`$spacing-lg` |

例如，确认框、输入框和按钮要求 8px 圆角时直接复用中号圆角。修改全局圆角前先确认影响范围。

```scss
.dialog-card {
    padding: $spacing-lg;
    background: var(--surface-default);
    border: 1px solid var(--border-color);
    border-radius: var(--radius-md);
    box-shadow: var(--shadow-card);
}
```

## 补充缺失的值

- 多主题共用、允许个别主题覆盖的变量放入 `src/style/themes/_engine.scss` 的 `$base-tokens`。使用不含前导双横线的 Sass 键，主题引擎会生成对应 CSS 变量。优先引用现有变量以保留主题联动。
- 在需要差异化的主题文件中覆写同名键。默认浅色主题的 `$tokens` 同时定义必填键集合，向其中添加键时同步检查所有已注册主题，避免触发编译校验。每套主题都需独立指定的值应在所有主题文件中定义。
- 通用按钮配色按用途命名，如 `--button-danger-bg` 和 `--button-solid-text`。弹窗独有的宽度、遮罩模糊或过渡可按需新增 `--dialog-width`、`--dialog-mask-blur`、`--dialog-transition`。这些是候选名，使用前先查找并定义。不要为每个已有变量再建一层别名。
- 将配色推导、混色和明暗差异留在主题层。避免在组件内按主题名或 `data-color-scheme` 分支写颜色。通过 `src/composables/useTheme.ts` 已维护的根节点 `data-theme` 自动切换，挂到 `document.body` 的弹窗也应继承根变量。
- 共用样式可在 `src/style/_mixins.scss` 中复用或提取。检查已有 mixin 的默认、悬停和按下效果。例如 `primary-button` 自带渐变，`window-close-button` 悬停变红。若只需调整弹窗，避免连带改变登录页、窗口控件或其他遮罩。

## 验证

- 检查本次差异，确认引用的变量均有定义，新增设计值集中在样式层。用项目 Sass 编译主题入口，检查缺失或未知的主题键。
- 对实际 UI 改动，检查浅色、深色及春夏秋冬主题。保持组件打开并切换主题，确认背景、文字、阴影、图标及按钮各状态同步更新。检查实心按钮文字对比度、键盘焦点、窄窗口与长文本。
- 如仅制定方案，区分已有变量与拟新增变量。汇报实际验证范围，标明尚未完成的检查。