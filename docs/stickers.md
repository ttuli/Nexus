# 添加内置表情包

在 `src/assets/stickers/` 下为每个包创建一个目录。参考 [Nexus 小猫](../src/assets/stickers/nexus-cat/manifest.json)，把 `manifest.json`、动态 WebP、静态预览放在同一层。封面可以复用静态预览。

```json
{
  "id": "nexus-dog",
  "name": "Nexus 小狗",
  "version": 1,
  "cover": "wave-static.webp",
  "stickers": [
    {
      "id": "wave",
      "name": "你好",
      "file": "wave.webp",
      "preview": "wave-static.webp"
    }
  ]
}
```

- 包 ID 全局唯一，贴纸 ID 在包内唯一。使用英文字母、数字、连字符和下划线，以字母或数字开头。文件名要和清单的大小写一致。
- `stickers` 数组的顺序就是面板顺序。建议用 256 × 256 的透明循环动图和 160 × 160 的静态图。预览图用于选择面板、引用卡片、窗口隐藏和系统减少动态效果时的展示。
- 改版时递增正整数 `version`。历史记录按 `packId` 和 `id` 查找当前资源，保留已发布的 ID 及其含义。下架时给条目添加 `"hidden": true` 并保留文件，历史消息仍能显示。
- 运行 `npm test -- --runInBand stickerMessage` 检查清单、文件和消息兼容性。Vite 会自动收集资源，重新构建和分发客户端即可提供新包。

## 消息协议

单聊使用 `CHAT_STICKER`（109），群聊使用 `GROUP_STICKER`（207）。WebSocket 载荷为 `StickerMessage`，包含 `base`、`pack_id`、`sticker_id`、`version` 和 `name`。网关、消息服务和客户端要同步更新。文本消息中的旧扩展字段不会触发贴纸渲染。

| 字段 | SQLite 消息 JSON | MongoDB 与历史接口 |
| --- | --- | --- |
| 消息类型 | `type`，与索引列同步 | `msg_type` |
| 包 ID | `sticker.packId` | `extra["60"]` |
| 贴纸 ID | `sticker.id` | `extra["61"]` |
| 包版本 | `sticker.version` | `extra["62"]` |
| 名称 | `sticker.name` | `extra["2"]` |
| 可搜索摘要 | `content` | `content` |

摘要例如 `[表情] 你好`，用于会话列表、搜索和本地尚未安装该表情包的场景。只有本机清单中的资源会被加载。

直接回复使用 `ext.reply`。逐条转发按目标会话生成新贴纸消息。合并转发的贴纸快照使用 `CHAT_STICKER`，在 `ForwardItem.meta` 中保存 `packId`、`stickerId`、`version` 三个字符串。两种转发都清除引用。最近使用的贴纸按账号保存在当前设备，相关尺寸和数量限制位于 [贴纸配置](../share/config/sticker.ts) 和 [面板配置](../share/config/message.ts)。
