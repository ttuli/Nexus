# 更新界面开发预览指南

仅在开发环境（`import.meta.env.DEV`）通过动态 `import` 启用，用于无需搭建伪造更新源或等待真实下载即可预览**强制更新 / 更新进度窗口**、**主窗口可选更新询问弹窗**与**主窗口更新完成说明弹窗**的各类 UI 状态。生产环境打包时 Vite 会自动剔除相关代码，不会影响正式包。

---

## 一、预览更新窗口（`UpdateWindow`）

### 1. 打开更新窗口

在任意已打开窗口的 DevTools Console 中执行：

```js
window.ipcRenderer.send('window:new-window', { key: 'update' })
```

### 2. 切换预览状态

切换到**更新窗口对应的 DevTools Console** 后，调用 `window.__setUpdatePreview(...)`：

```js
// 查看所有可用预设与用法提示
__setUpdatePreview()

// 切换预设状态
__setUpdatePreview('forced-downloading')

// 传第二个参数可临时覆盖任意字段
__setUpdatePreview('downloaded', { targetVersion: '2.0.0' })

// 直接传自定义 UpdateState 对象
__setUpdatePreview({
  mode: 'forced',
  phase: 'downloading',
  currentVersion: '1.2.0',
  targetVersion: '1.5.0',
  progress: { percent: 85, transferred: 76_500_000, total: 90_000_000, bytesPerSecond: 6_200_000 },
})

// 恢复为主进程真实状态（若未触发真实更新则会回到默认 checking 态）
__setUpdatePreview('reset')
```

### 可用预设一览

| 预设名 | 模式（`mode`） | 阶段（`phase`） | 展示效果 |
| --- | --- | --- | --- |
| `forced-checking` | `forced` | `checking` | 全窗简约主题背景、居中 Logo 与应用名、底部「正在检查更新...」；点击关闭按钮弹窗提示「更新尚未完成，确定退出吗？」 |
| `forced-connecting` | `forced` | `downloading` | 进度条直接置于背景上、上方左侧「下载中...」与右侧 `0%`、下方为不确定滚动进度条；点击关闭按钮弹窗确认退出 |
| `forced-downloading` | `forced` | `downloading` | 进度条直接置于背景上、上方左侧「下载中...」与右侧 `68%`、无强制更新标识与底部说明；点击关闭按钮弹窗确认退出 |
| `optional-downloading` | `optional` | `downloading` | 可选更新下载中、进度条上方左侧「下载中...」与右侧 `42%`、带「取消下载」按钮；点击关闭按钮弹窗确认退出 |
| `downloaded` | `optional` | `downloaded` | 进度条保持 `100%`（「正在安装...」），无重启或稍后安装按钮；点击关闭按钮弹窗确认退出 |
| `installing` | `forced` | `installing` | 进度条保持 `100%`（「正在安装...」），自动触发安装；点击关闭按钮弹窗确认退出 |
| `error-check` | `forced` | `error` | 检查失败紧凑错误条、「重试更新 / 前往官网下载 / 退出应用」 |
| `error-download` | `optional` | `error` | 下载失败紧凑错误条、「重试更新 / 前往官网下载 / 关闭」 |
| `install-failed` | `forced` | `install-failed` | 自动安装多次失败兜底、「打开安装包位置 / 重新安装 / 前往官网下载 / 退出应用」 |
| `reset` | — | — | 清空模拟状态并重新拉取主进程真实 `UpdateState` |

---

## 二、预览主窗口「发现新版本」询问弹窗

「发现新版本」询问弹窗挂载在登录后的**主窗口（`Home`）**内（非独立窗口）。在**主窗口的 DevTools Console** 执行：

```js
// 使用默认模拟版本（1.2.0 -> 1.3.0）弹出询问框
__previewUpdatePrompt()

// 自定义版本号与更新说明
__previewUpdatePrompt({
  currentVersion: '1.2.0',
  version: '2.0.0',
  releaseNotes: '新增功能\n- 自定义预览说明 1\n- 自定义预览说明 2',
})
```

- 预览弹窗内的点击（「立即更新」「稍后」「跳过此版本」或右上角关闭）**只会把选择结果打印到控制台**，不会写入“跳过此版本”本地存储，也不会真正触发主进程下载。

---

## 三、预览主窗口「更新完成」说明弹窗

「更新完成」说明弹窗同样挂载在登录后的**主窗口（`Home`）**内（通过 `window.__previewWhatsNew` 注册）。在**主窗口的 DevTools Console** 执行：

```js
// 使用默认模拟版本（1.3.1 -> 1.3.2）弹出更新完成说明框
__previewWhatsNew()

// 自定义版本号与更新说明
__previewWhatsNew({
  version: '2.0.0',
  previousVersion: '1.3.2',
  releaseNotes: '【新增功能】\n- 自定义预览说明 1\n- 自定义预览说明 2',
})

// 不传 previousVersion 时，隐藏「从 vX.Y.Z 升级」副标题（用于预览老版本首次升级态）
__previewWhatsNew({
  version: '2.0.0',
  previousVersion: undefined,
})
```

- 预览弹窗关闭（「我知道了」或右上角关闭）**只会在控制台打印关闭日志**，不会发送确认 IPC 或写入 `update.lastVersion` 本地存储。

---

## 四、深浅色主题切换提示

可在「设置 → 通用设置 → 外观模式」中切换浅色/深色主题后，再次打开或刷新上述预览界面，验证不同主题下的配色与对比度效果。
