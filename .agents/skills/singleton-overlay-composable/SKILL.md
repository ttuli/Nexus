---
name: singleton-overlay-composable
description: >-
  Use this skill when designing or refactoring globally unique, mutually exclusive
  Vue 3 / Electron overlay components (such as context menus, user profile popovers,
  anchor-positioned action cards, or overlays triggered from virtualized lists and
  multiple views) into a global singleton instance paired with a business composable.
---

# Global Singleton Overlay + Business Composable Pattern

Split reusable, mutually exclusive UI overlays into two layers: a **global singleton UI module** mounted once at app root, and a **business composable** that adapts that overlay to specific page contexts without polluting view components.

---

## 1. When to Use (and When Not to)

**Use this pattern when:**
- At most **one instance** of the overlay should be open across the window at any time (e.g., right-click menus, profile popovers, floating action cards).
- Triggered inside **virtualized lists** or many sibling rows/cards (avoids mounting N component trees and escaping `overflow: hidden` / `transform` clipping).
- Multiple views share the same overlay visual shell, but need different context data, action subsets, or callbacks.
- The overlay must stay **mutually exclusive** with other global overlays (opening a profile popover closes any open context menu, and vice versa).

**Do NOT use this pattern when:**
- Multiple instances may stack or stay open simultaneously (e.g., independent per-component inline tooltips or multi-window forms).
- The modal/form is strictly coupled to a single page's local state and never reused.

---

## 2. Two-Layer Architecture

### Layer A: Global Singleton UI (`src/components/<OverlayName>/`)

Structure the overlay directory with three focused files:

```text
src/components/<OverlayName>/
├── types.ts                # Open options, action payloads
├── index.ts                # Module-level reactive state + singleton controller
└── <OverlayName>.vue       # Stateless view consuming the module state
```

1. **`types.ts`**: Define `OpenOptions` (anchor rect/coordinates, payload IDs, optional feature flags, and optional `on<Action>` / `onClose` callbacks).
2. **`index.ts`**:
   - Store state in a single exported object using `ref` for primitives and `shallowRef` for `DOMRect`, `HTMLElement`, option arrays, and callback functions (never deep-proxy DOM nodes or functions).
   - Maintain an incrementing `openSeq = ref(0)` so switching directly from trigger A to trigger B remounts/replays enter animations and invalidates stale async measurements.
   - Export a singleton controller (`open`, `close`, `isOpen`, plus `toggle` if needed):
     - In `open(options)`: validate target, **close mutually exclusive overlays** (e.g., `contextMenu.close()` / `userProfilePopover.close()`), invoke the previous `onClose` if replacing an open overlay, populate state, increment `openSeq`, and set `visible = true`.
     - In `close()`: guard on `visible`, reset state & callbacks first, then invoke the saved `onClose` (prevents re-entrant loops).
   - Export action dispatcher helpers (e.g., `triggerPopoverMessage()`) that **snapshot `uid` and callback, close the overlay, and then invoke the callback**.
3. **`<OverlayName>.vue`**:
   - Mount **once** inside `src/App.vue` (guarded by `v-if="isAppMounted"` alongside `<ContextMenu />`).
   - Wrap with `<Teleport to="body">` and use `:key="openSeq"` on the floating card when replaying anchor-based enter animations.
   - Set `-webkit-app-region: no-drag;` on the floating card so Electron frameless drag regions cannot swallow clicks.
   - Clamp coordinates (`left`, `top`) against viewport padding; set `transformOrigin` toward the anchor center for scale-from-anchor animations.
   - Close on outside `mousedown` / `wheel` / `contextmenu` and capture-phase `Escape` (`window.addEventListener('keydown', ..., true)` with `event.stopPropagation()` so outer `Escape` handlers like multi-select exit do not misfire); always clean up listeners and call `close()` in `onBeforeUnmount`.

### Layer B: Business Composable (`src/composables/use<OverlayName>.ts`)

Keep store mutations, API fetches, routing, and modal coordination out of both `<OverlayName>.vue` and page views:

1. Accept reactive or getter options via `MaybeRefOrGetter<T>` and read with `toValue(...)` (e.g., `groupId`, `disableMentionReason`).
2. Tailor visible actions by optional callbacks: e.g., only show `@TA` when `options.onMention` is provided, so non-input views (member lists, forward details, history) hide it automatically.
3. Coordinate follow-up local modals (e.g., `ApplyRelationModal` state `showApplyModal`, `applyingUser`) inside the composable and return only the minimal reactive state + handlers the caller template needs.
4. Auto-close both the global overlay and any follow-up modal in `onDeactivated` (`<keep-alive>` pages) and `onBeforeUnmount`. Callers inside persistent views with internal tab/session switching (like `watch(currentSessionKey, ...)`) should also call `close...()` on session change.

---

## 3. Reference Implementations in This Repo

- **Context menu singleton**: [src/components/ContextMenu/index.ts](src/components/ContextMenu/index.ts), [ContextMenu.vue](src/components/ContextMenu/ContextMenu.vue), [useMessageContextMenu.ts](src/composables/useMessageContextMenu.ts)
- **User profile popover singleton**: [src/components/UserProfilePopover/index.ts](src/components/UserProfilePopover/index.ts), [UserProfilePopover.vue](src/components/UserProfilePopover/UserProfilePopover.vue), [useUserProfilePopover.ts](src/composables/useUserProfilePopover.ts)
- **App root mount**: [src/App.vue](src/App.vue)

---

## 4. Verification Checklist

After implementing or refactoring an overlay with this pattern:
1. Confirm the overlay is mounted once in `src/App.vue` and removed from individual feature views.
2. Confirm mutually exclusive overlays call each other's `close()` in `open()`.
3. Confirm `Escape` capture + `<keep-alive>` `onDeactivated` + session/route change cleanup leave no stale overlay or leaked window listeners.
4. Run typecheck and build:
   ```powershell
   npx vue-tsc --noEmit
   npx vite build
   ```
