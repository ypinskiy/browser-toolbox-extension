# Browser Toolbox — Chrome Extension Plan

A Manifest V3 Chrome extension that packs eight everyday browser utilities into a single
**side panel** UI (the panel stays open while you work, unlike a popup).

## Architecture

```
browser-toolbox-extension/
├── manifest.json               # MV3 manifest, permissions, side panel declaration
├── background/
│   └── service-worker.js       # Auto-refresh timer (chrome.alarms), tab-closed cleanup
├── sidepanel/
│   ├── sidepanel.html          # Panel UI: one card per feature
│   ├── sidepanel.css           # Panel styling
│   └── sidepanel.js            # All feature logic (panel calls chrome.* APIs directly)
├── content/
│   └── printer-friendly.css    # Styles injected into the page for print view
├── icons/
│   ├── icon-16.png             # 16×16
│   ├── icon-48.png             # 48×48
│   └── icon-128.png            # 128×128
├── PLAN.md                     # This document
└── TODO.md                     # Implementation steps (kept up to date)
```

### Design decisions

- **Side panel, not popup.** Eight features with lists (cookies, tabs) need persistent,
  scrollable UI. The side panel is declared in the manifest and opened via the action
  button. The panel page is registered in the manifest via
  `"side_panel": { "default_path": "sidepanel/sidepanel.html" }` (without this,
  clicking the icon does nothing), and the service worker opens it with an explicit
  `chrome.action.onClicked` → `chrome.sidePanel.open({ windowId })` handler, falling
  back to opening the panel page in a regular tab if that fails.
- **Panel calls `chrome.*` APIs directly.** The panel is a full extension page; no
  message-passing boilerplate is needed except for nothing at all — the service worker
  only exists for the background auto-refresh timer and tab-closed cleanup.
- **`tabs` + `<all_urls>` host permissions** (not `activeTab`): the side panel persists
  across navigation, and `activeTab` only works on direct user gestures, not panel buttons.
- **Full-page screenshot & PDF via `chrome.debugger` (CDP).** `chrome.tabs.captureVisibleTab`
  only captures the viewport. We attach the debugger to the current tab and use
  `Page.captureScreenshot({ captureBeyondViewport: true })` and `Page.printToPDF()`.
  Chrome shows a brief "debugging this browser" infobar while attached — inherent to the
  API; we attach, capture, and detach immediately.
- **Downloads** use `chrome.downloads.download()` with data URLs; filenames are derived
  from the page hostname/title and sanitized.
- **Auto-refresh timer**: state persisted in `chrome.storage.local`. Intervals ≥ 30 s run
  in the service worker via `chrome.alarms` (works with the panel closed). Shorter
  intervals run via `setInterval` in the side panel (alarms have a 30 s minimum); the
  panel is the authoritative driver in that mode and the countdown is visible while it's
  open.

## Permissions

| Permission | Why |
|---|---|
| `tabs` | Read `url`/`title` of tabs (save list, cookie scope, refresh) |
| `sidePanel` | Host the toolbox UI |
| `cookies` | View/delete/export cookies for the current tab |
| `downloads` | Save tab lists, cookie files, screenshots, PDFs |
| `scripting` | Inject printer-friendly styles into the current page |
| `debugger` | Full-page screenshot (CDP `captureBeyondViewport`) and PDF (`printToPDF`) |
| `alarms` | Auto-refresh timer that survives service-worker suspension |
| `storage` | Persist timer state and UI preferences |
| `browsingData` | Clear the current site's cache before the forced refresh |
| `host_permissions: <all_urls>` | Panel actions operate on whatever site is active |

## Features

### 1. Save current window's tabs
- Button exports **either** format for the current window:
  - **JSON** — array of objects: `url`, `hostname`, `title`, `faviconUrl`, `index`,
    `pinned`, `active`, `windowId`.
  - **TXT** — one URL per line (title appended after a tab when available is *not* done;
    strictly URL per line for maximum compatibility).
- Files are downloaded via `chrome.downloads` with hostname-based filenames.

### 2. Restore tabs into a new window
- File picker in the panel accepts `.json` (objects with `url`) or `.txt` (URL lines).
- Parses, validates/normalizes URLs, then opens a new browser window with all URLs via
  `chrome.windows.create({ url: [...] })`.
- Shows a summary ("Opened 12 of 13 URLs — 1 invalid skipped").

### 3. View & delete cookies for the current tab
- Lists all cookies for the active tab's URL (`chrome.cookies.getAll({ url })`):
  name, value (truncated), domain, path, expiration, secure/httponly flags.
- Per-cookie **Delete** button (`chrome.cookies.remove`) and **Delete all** for the site.

### 4. Export cookies to Netscape cookie format
- Serializes the current tab's cookies to the Netscape `cookies.txt` table format:
  `domain \t includeSubdomains(TRUE/FALSE) \t path \t secure \t expiration \t name \t value`
  with the standard header comment lines. Downloaded as a `.txt` file, or copied
  straight to the clipboard with the "Copy table" button.

### 5. Full-page screenshot / PDF of the current tab
- **Screenshot**: attaches `chrome.debugger` to the active tab, runs
  `Page.captureScreenshot({ format: 'png', captureBeyondViewport: true })`, detaches,
  and downloads the PNG.
- **PDF**: same attach flow with `Page.printToPDF({ printBackground: true })`, downloads
  the PDF.
- Errors on restricted pages (`chrome://`, Web Store) are surfaced in the panel.

### 6. Printer-friendly rendering
- Injects `content/printer-friendly.css` into the current page via
  `chrome.scripting.insertCSS` (tracked by an injected marker so it can be toggled off):
  - `@page { size: A4 portrait }`, black-on-white, serif body text.
  - Hides `nav`, `aside`, `header`, `footer`, `[role=navigation|banner|complementary]`,
    sidebars/menus/ads (heuristic class/id selectors), `iframe`, `svg`, `button`,
    `form`, and small icon-sized images.
  - Content images constrained to page width and de-emphasized.
- The mode is toggled with **Enter mode** / **Exit mode** buttons. Entering applies the
  styles only (no automatic dialog); a separate **Print…** button opens the print dialog
  (auto-entering the mode first if needed), and the user can also print from the browser
  menu.

### 7. Auto-refresh timer
- Inputs for **minutes** and **seconds**, plus Start/Stop.
- State (`tabId`, `intervalSeconds`, `startedAt`) persisted in `chrome.storage.local` so
  the panel can rehydrate its display after closing.
- **≥ 30 s**: service worker creates a `chrome.alarms` alarm with `periodInMinutes` and
  reloads the target tab on each tick — keeps working with the panel closed.
- **< 30 s**: the panel drives a `setInterval` (alarms minimum is 30 s) and reloads the
  tab directly; a live countdown is shown in the panel.
- If the target tab is closed (`chrome.tabs.onRemoved`), the timer stops automatically.

### 8. Forced refresh with cache clear
- Button clears the current site's HTTP cache via
  `chrome.browsingData.removeCache({ origins: [origin] })`, then
  `chrome.tabs.reload(tabId, { bypassCache: true })`.
- Checkbox **"also clear site cookies"** — when checked, first removes all cookies for
  the tab's origin via `chrome.cookies.getAll({ url })` + `chrome.cookies.remove`
  (per-cookie, because `removeAll` needs URL scheme specifics handled per cookie).

## UI design system (Tailwind principles)

The side panel UI follows Tailwind CSS design principles, implemented as plain CSS
(no build step — Chrome extension CSP forbids remote stylesheets/scripts):

- **Semantic design tokens** — all colors, radii, shadows, spacing, and font sizes are
  CSS custom properties on `:root` (`--background`, `--foreground`, `--card`, `--muted`,
  `--primary`, `--destructive`, `--ring`, …), mapped to the Tailwind slate/blue/red/green
  palettes. Components only ever reference tokens, never raw colors.
- **4px spacing scale** — `--space-1` … `--space-6` (4/8/12/16/20/24px) used for all
  padding, gaps, and margins.
- **Component variants** — buttons follow the Tailwind/shadcn variant model:
  `.btn-primary`, `.btn-outline`, `.btn-destructive`, `.btn-ghost`; cards use the
  `card-header` / `card-title` / `card-description` / `card-body` structure with
  `rounded-lg`, `border`, and `shadow-sm`.
- **Interaction states** — `transition` on colors, `hover` states per variant,
  `disabled` = `opacity: 50%` + no pointer events, and Tailwind-style
  `focus-visible` double rings (ring-offset + ring) on all buttons and inputs.
- **Typography** — compact type scale (11/12/13/15px), semibold headings with tight
  letter-spacing, `tabular-nums` for the timer countdown.
- **Dark mode** — automatic via `@media (prefers-color-scheme: dark)`; token overrides
  swap the whole palette (slate-900 surfaces, lightened accents) with no component
  changes.
- **Collapsible cards** — each feature is a native `<details>`/`<summary>` accordion,
  collapsed by default, so long lists (e.g. many cookies) never push other features
  far down the page. Chevron indicator rotates on expand; headers are hover/focus
  styled and keyboard accessible.

## Error handling & UX

- Every async action is wrapped in try/catch with status messages rendered in a status
  area of the panel (no silent failures).
- Restricted pages (`chrome://`, `edge://`, Chrome Web Store) are detected and reported
  before debugger/cookie/cache operations.

## Out of scope

- Chrome Web Store publishing (this is a local/unpacked tool for now).
- Syncing tab lists to a server — files are saved through the user's Downloads folder.