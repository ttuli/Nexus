# Nexus 悦联客户端

基于 **Electron + Vue 3 + TypeScript** 的 Windows 桌面即时通讯客户端。

## 技术栈

| 层级 | 技术 |
| --- | --- |
| 桌面框架 | Electron |
| 前端框架 | Vue 3（`<script setup>`）、Vue Router、TypeScript |
| 状态管理 | Pinia |
| UI 组件 | Element Plus（按需引入：`unplugin-vue-components`）、`@tanstack/vue-virtual`（虚拟列表） |
| 构建工具 | Vite、`vite-plugin-electron`、`electron-builder`（NSIS 安装包，仅 Windows） |
| 通信 | HTTP（axios）、WebSocket（`ws`），消息使用 Protobuf 序列化（`@bufbuild/protobuf` / `ts-proto`） |
| 本地存储 | SQLite + SQLCipher 加密（`better-sqlite3-multiple-ciphers`，运行在主进程 Worker）、`electron-store`、自定义文件缓存 |
| 自动更新 | `electron-updater` |
| 测试 | Jest + ts-jest |

## 如何启动

### 环境要求

- Windows
- Node.js 18+
- npm（仓库提供 `package-lock.json`）

### 1. 安装依赖

```bash
npm install
```

### 2. 配置环境变量

在项目根目录创建 `.env`（已被 git 忽略），填写后端地址：

```ini
VITE_AUTH_SERVER=
VITE_USER_SERVER=
VITE_GROUP_SERVER=
VITE_MESSAGE_SERVER=
VITE_SOCIAL_SERVER=
VITE_FILE_SERVER=
VITE_WS_SERVER=
VITE_WS_VERSION=
VITE_DOWNLOAD_PAGE_URL=
# 仅打包时需要：自动更新源，会写进安装包，发布后无法修改
PUBLISH_URL=
```

### 3. 开发模式

```bash
npm run dev
```

Vite 会启动渲染进程（支持 HMR），并通过 `vite-plugin-electron` 自动编译主进程、拉起 Electron 窗口，无需另开终端。

### 4. 打包

```bash
npm run build
# 指定更新方式（prompt 弹窗确认 / silent 静默）：
npm run build -- --update-mode=silent
```

流程：校验 `.env`（必须配置 `PUBLISH_URL` 与各 `VITE_*_SERVER`、`VITE_WS_VERSION`）→ `vue-tsc` 类型检查 → `vite build` → `electron-builder` 出安装包（输出到 `release/<版本号>/`）。更新说明取自 `release-notes/<版本号>.md`。

### 其他命令

| 命令 | 说明 |
| --- | --- |
| `npm test` | 运行 Jest 单元测试（`__tests__/`） |
| `npm run proto` | 根据 `share/types/**/*.proto` 重新生成 TS 类型（需 PowerShell） |
| `npm run preview` | 预览构建后的渲染进程 |
| `npm run publish:oss` | 发布安装包到 OSS |

## 目录结构

- `electron/`：主进程
  - `main.ts` / `preload.ts`：入口与预加载脚本
  - `db/`：SQLite 存储（数据库 Worker、密钥管理、消息/会话/用户/群组 Store）
  - `websocket/`：WebSocket 连接、消息路由、ACK 队列、Protobuf 序列化
  - `windows/`：窗口、托盘、通话窗口、媒体权限
  - `resource/`：用户、群组、好友、Token 等资源管理，文件缓存，自定义协议
  - `update/`：自动更新与「更新内容」提示
- `src/`：渲染进程（Vue）
  - `views/`、`components/`、`router/`、`store/`（Pinia）、`services/`、`composables/`、`apis/`、`utils/`
- `share/`：主进程与渲染进程共享的配置（`config/`）、类型（`types/`，含 `.proto`）与工具
- `scripts/`：构建、Protobuf 生成、发布脚本
- `release-notes/`：各版本更新说明
- `__tests__/`：单元测试

## 自定义协议

| 协议 | 用途 | 行为 |
| --- | --- | --- |
| `imcache://` | 网络图片本地磁盘缓存（头像、聊天图片等） | 命中缓存直接返回本地文件；未命中则后台下载，本次回退到原始 URL |
| `imlocal://` | 本地图片缩略图预览 | 使用 `nativeImage` 等比缩放并缓存，`width` 参数指定最大宽度（默认 250） |
| `imlocalraw://` | 本地图片原图预览 | 不裁剪、不压缩，直接返回原始文件内容 |

渲染进程通过 `src/utils/chat.ts` 中的 `toNetworkPreviewUrl`、`toLocalPreviewUrl`、`toLocalPreviewUrlRaw` 生成对应地址。
