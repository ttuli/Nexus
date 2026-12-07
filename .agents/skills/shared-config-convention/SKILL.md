---
name: shared-config-convention
description: >-
  Use this skill whenever adding, modifying, or refactoring configurable parameters,
  timeouts, cooldown/throttle intervals, cache TTLs, item limits, UI thresholds,
  window/message/update/WebSocket settings, or shared constants in Nexus so they are
  centralized under share/config/ rather than scattered across components or composables.
---

# `share/config` Centralized Configuration Convention

All business-tunable parameters and cross-module constants in Nexus live under `share/config/` organized by domain and re-exported through `share/config/index.ts`, instead of being hardcoded inside `.vue` components, composables, services, or `electron/` modules.

---

## 1. Domain Layout (`share/config/`)

Place new or updated config entries in the matching domain module:

| File | Responsibility & Existing Exports |
| :--- | :--- |
| `env.ts` | Cross-runtime environment variable helper (`getEnv`). |
| `constants.ts` | Global invariants, backend server URLs, HTTP/upload timeouts, progress throttle intervals, image resize/compress quality, ICE/call timing, app icons (`APP_CONSTANTS`, `CALL_CONFIG`, `APP_ICON`, `LOCAL_CACHE_SCHEME`). |
| `storage.ts` | Persistent storage keys, SQLite/SQLCipher settings, memory LRU & SQLite resource cache policy, SWR refresh cooldowns, and `localcache://` MIME/header rules (`StorageKeys`, `dbKeyForUser`, `DB_CONFIG`, `CACHE_CONFIG`, `FILE_CACHE_CONFIG`). |
| `message.ts` | Message filtering types, message UI thresholds (`sendingSpinnerDelayMs`, `messageTimeGroupGapMs`), session/message cache caps, forward limits, and global Emoji scale/size settings (`HISTORY_CATEGORY_TYPES`, `MESSAGE_FILTER_CONFIG`, `MESSAGE_UI_CONFIG`, `SESSION_CONFIG`, `MESSAGE_FORWARD_CONFIG`, `EMOJI_UI_CONFIG`). |
| `websocket.ts` | WebSocket close codes, heartbeat/reconnect timing, offline queue & dedup limits (`WS_CLOSE_CODE`, `WS_DEFAULT_CONFIG`, `getWsConfig`, `getWsMessageVersion`, `MESSAGE_QUEUE_CONFIG`). |
| `window.ts` & `windowKeys.ts` | Declarative `BrowserWindow` specs, window defaults/timeouts, tray menu & call floating window geometry, allowed media permissions, window enum keys (`WindowKey`, `WINDOW_SPECS`, `WINDOW_DEFAULTS`, `TRAY_MENU_CONFIG`, `TRAY_CONFIG`, `CALL_WINDOW_LAYOUT`, `ALLOWED_MEDIA_PERMISSIONS`). |
| `update.ts` | App update & version-check config (`UPDATE_CONFIG`). |
| `index.ts` | Unified barrel file exporting all `share/config/*` modules. If you create a new domain file under `share/config/`, you **must** add `export * from './<domain>';` here. |

---

## 2. What Belongs in `share/config/` (and What Does Not)

**Put it in `share/config/` when it is:**
- Any **timeout, TTL, debounce/throttle, or SWR cooldown interval** (e.g., `CACHE_CONFIG.userRefreshCooldownMs`, `MESSAGE_UI_CONFIG.sendingSpinnerDelayMs`, `CALL_CONFIG.connectTimeoutMs`).
- Any **size cap, pagination limit, history cap, or resource constraint** (e.g., `CACHE_CONFIG.maxItems`, `SESSION_CONFIG.maxCachedMessageSessions`, `MESSAGE_FORWARD_CONFIG.maxMessages`, `APP_CONSTANTS.imageCompressQuality`).
- Any **shared protocol/header/scheme/key identifier** or **declarative multi-process geometry** (e.g., `LOCAL_CACHE_SCHEME`, `CALL_WINDOW_LAYOUT`, `TRAY_MENU_CONFIG`).
- Any constant shared between **main process (`electron/`)** and **renderer (`src/`)**, or referenced across multiple views/composables.

**Keep it local to a component/helper only when it is:**
- Purely local one-off CSS layout proportions or animation keyframes (unless shared with Electron window sizing).
- Pure mathematical/UI interaction constants tied strictly to a single internal widget detail (and unlikely to ever be tuned at the product/business level).

---

## 3. Authoring Rules

1. **Purely declarative & runtime-agnostic**: Never import Electron runtime objects (`BrowserWindow`, `app`, `ipcMain`), Vue reactivity (`ref`, `computed`), or browser DOM APIs inside `share/config/`. Both `electron/` and `src/` import `@shared/config/*`.
2. **Use `as const`**: Annotate config objects with `as const` (and explicit narrow union/array types where needed, e.g., `as readonly ResourceType[]`).
3. **Explicit unit suffixes**: Always include clear unit suffixes on numeric fields so callers never guess units: `Ms` (milliseconds), `Px` (pixels), `Bytes`, `MB`, `Seconds`, etc.
4. **Concise Chinese JSDoc comments**: Document each config group and key field with brief Chinese comments explaining *why* and *where* it takes effect (matching existing `share/config/*.ts` files).
5. **Import via `@shared/config`**: In both `src/` and `electron/`, import from `@shared/config/<module>` or `@shared/config` rather than relative `../../share/config/...` paths.
