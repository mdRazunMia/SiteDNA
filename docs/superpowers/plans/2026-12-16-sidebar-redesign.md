# Popup Sidebar Redesign Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Restyle the signed-in popup into the mockup's layout: a sidebar, a top bar, and token cards with detail views. Every existing feature keeps working.

**Architecture:**

- All existing element IDs and the `.tab-btn[data-tab]` → `#<tab>.tab-content` contract stay the same, so `popup.js` feature code keeps working.
- New markup wraps them in a sidebar shell.
- The Design tab gets a card overview. The existing full-list `.ds-section` blocks become the detail views.
- Small pure helpers live in a new `popup-cards.js`, testable in Node.

**Tech Stack:** plain ES5-style JS (var/function), HTML, CSS, `node --test`. No build step, no new libraries, inline SVG icons.

**Spec:** `docs/superpowers/specs/2026-12-16-sidebar-redesign-design.md`

## Global Constraints

- Keep every existing ID used by `popup.js` and `popup-auth.js`:
  - `appView`, `authView`, `userBadge`, `signOutBtn`
  - `downloadDesignSystem`, `downloadAll`, `status`
  - `colors`, `typography`, `fonts`, `spacing`, `shadows`, `radius`
  - `colorCount`, `typographyCount`, `fontCount`, `spacingCount`, `shadowCount`, `radiusCount`
  - every ID inside the colorpicker, screenshot, inspector and images tabs
- Nav buttons keep the class `tab-btn` and `data-tab` values `design`, `colorpicker`, `screenshot`, `inspector`, `images`.
- Popup size: `body` width 780px, height 600px. The sidebar is fixed, and only the main area scrolls.
- No page-derived string goes into new `innerHTML`. Use `textContent` and `style` properties.
- Accent colors:
  - primary purple gradient `#8b5cf6` → `#7c3aed`
  - purple tint `#f3efff`
  - ink `#0f172a`
  - muted `#64748b`
  - card background `#fff`, radius 18px, soft shadow
- Not built: Tech, Settings, Help, history, pin, and the open-in-new-window icon.

## Review Focus

- Zero-data pages: every card shows "0 …" and an empty-state line, with no "+0" chip and no broken "Aa" font.
- Very long font names and emails must truncate with ellipsis, not widen the sidebar or the cards.
- Switching away from Design while a detail view is open, then back, shows the overview again.
- Special URLs (`chrome://`, an empty URL) leave the hostname chip showing "No page" without throwing.
- Click-to-copy inside the detail lists still shows the "Copied …" status toast, and the toast is visible above the scroll area.

---

### Task 1: Pure helpers (`popup-cards.js`)

**Files:**
- Create: `popup-cards.js`
- Test: `tests/popup-cards.test.js`

**Interfaces:**
- Produces a global `PopupCards`, plus `module.exports` in Node:
  - `previewList(items: Array, max: number) -> { shown: Array, more: number }`
  - `hostnameOf(url: string) -> string` returns `'No page'` for empty, invalid or non-http(s) URLs.

- [ ] **Step 1:** Write the failing tests:
  - `previewList([1,2,3,4,5,6,7,8], 6)` → `{shown:[1..6], more:2}`
  - `previewList([1,2], 6)` → `{shown:[1,2], more:0}`
  - `previewList(undefined, 4)` → `{shown:[], more:0}`
  - `hostnameOf('https://www.example.com/a?b')` → `'www.example.com'`
  - `hostnameOf('chrome://extensions')` → `'No page'`
  - `hostnameOf('')` → `'No page'`
  - `hostnameOf('not a url')` → `'No page'`
- [ ] **Step 2:** Run `node --test`. Expect FAIL: module not found.
- [ ] **Step 3:** Implement as an IIFE, matching the `auth.js` export pattern.
- [ ] **Step 4:** Run `node --test`. Expect all tests to PASS.
- [ ] **Step 5:** Commit with the message "Add popup card helpers".

### Task 2: Sidebar shell, top bar and Design cards

**Files:**
- Modify: `popup.html`, `styles.css`, `popup.js`

**Interfaces:**
- Consumes: `PopupCards.previewList`, `PopupCards.hostnameOf`.
- Produces:
  - In `popup.js`, `renderCards(data)`, called at the end of `renderDesignSystem(data)`.
  - `showDesignOverview()`.
  - The `#pageHost` chip.

**popup.html**
- [ ] `#appView` becomes `.app-shell`, containing `aside.sidebar` and `main.main`.
- [ ] **Sidebar:**
  - brand: `icon128.png` and "Design Scanner"
  - `nav` with five `button.tab-btn.nav-item[data-tab]`, each with an inline SVG icon and a label
  - `.sidebar-account` at the bottom, holding `#userBadge` and `#signOutBtn`
- [ ] **Main:**
  - `.topbar`, with a "Current Page" chip (green dot) and `a#pageHost.chip` (external-link icon, opens in a new tab)
  - the five `.tab-content` blocks
  - `#status`
- [ ] **Design tab:**
  - `.page-head`: h1 "Design Tokens", the subtitle, and `#downloadDesignSystem`
  - `.card-grid#dsOverview`: six `button.token-card[data-detail="colors|typography|fonts|spacing|shadows|radius"]`. Each contains:
    - an icon tile
    - a title
    - a count span: `#colorCount` etc., moved here from the old headers
    - a ›
    - a preview container: `#pvColors`, `#pvTypography`, `#pvFonts`, `#pvSpacing`, `#pvShadows`, `#pvRadius`
  - `#dsDetail` (hidden), with a `.back-link` "← Back" and the six existing `.ds-section` blocks. Each gets `data-section="<same key>"` and keeps its full-list container ID. Its header shows only the title. The count now lives on the card, because IDs must stay unique.
- [ ] **The other four tabs:** wrap the heading in `.page-head` (h1 plus subtitle) and the controls in `.panel`. No ID changes.

**popup.js**
- [ ] Tab switching: no change needed, because the class contract is kept. Additionally call `showDesignOverview()` when the `design` tab is clicked.
- [ ] Card click → hide `#dsOverview`, show `#dsDetail` with only the matching `[data-section]` visible, and scroll `.main` to the top. Back → `showDesignOverview()`.
- [ ] `renderCards(data)`, built with DOM nodes and `textContent` only:
  - colors: up to 6 swatches, then "+N"
  - typography: big "Aa" in the first style's font family, the pangram, then chips for tag, size and weight
  - fonts: "Aa" tile and the first 4 names joined by ", "
  - spacing: up to 4 chips, then "+N"
  - shadows: up to 3 boxes with `style.boxShadow`
  - radius: up to 4 boxes with `style.borderRadius`
  - empty list: a muted line, "None found"
- [ ] Wherever `pageUrl` is set, set `#pageHost` text to `hostnameOf(pageUrl)`. Set its href to `pageUrl` only for http(s) URLs. Otherwise remove the href.
- [ ] Load `popup-cards.js` in `popup.html` before `popup.js`.

**styles.css**
- [ ] `body` 780×600, `overflow: hidden`.
- [ ] `.app-shell` is a grid of 200px and 1fr, at full height.
- [ ] `.sidebar` has a white-to-lavender background and a right border. `.main` has `overflow-y: auto`.
- [ ] `.nav-item.active` gets the purple gradient pill with white text and icon.
- [ ] Token cards: 2-column grid, white, 18px radius, soft shadow. The icon tile is 44px on `#f3efff`, with a purple icon.
- [ ] Replace the old `.header`, `.tabs`, `.tab-btn::after` and `.account-bar` styles.
- [ ] Restyle `.btn-primary` to the purple gradient. Restyle `.btn-download` to the purple Export button.
- [ ] `.status` becomes fixed at the bottom-right of `.main`, so it shows regardless of scroll position.
- [ ] Ellipsis on `.user-email` and on the font list.
- [ ] The auth view stays centered: `.auth-view` keeps a max width of about 380px, centered in the 780px body.

- [ ] **Verify in the preview server** (`.claude/launch.json` "sitedna-static"), with the stubbed chrome API:
  - every nav item shows its tab
  - the cards render from sample data
  - each detail view opens, and Back returns
  - copy shows the toast
  - zero-data state
  - long email and long font names
  - sign-in view
  - no console errors
  - check at 780×600
- [ ] Run `node --test`. Expect everything to PASS.
- [ ] Commit with the message "Redesign popup with sidebar layout and token cards".

### Task 3: Docs

- [ ] README: update the popup description and screenshots text where it mentions the tab bar or the 420px width.
- [ ] Commit.
