# Popup sidebar redesign: design

**Date:** 2026-12-16
**Branch:** `feature/sidebar-redesign`
**Reference:** the user's mockup "Design Scanner / Design Tokens". It has a left sidebar, a page header with Export .md, and token cards in a 2-column grid.

## Intent

Restyle the signed-in popup to match the mockup. **Every existing feature must keep working exactly as before.** This changes the look and layout only. No feature is removed.

## Goals

- **Popup size and scrolling:** the popup is about 780px wide, up to Chrome's 600px height limit. The sidebar stays fixed and the main area scrolls.
- **Sidebar:**
  - At the top, the logo (`icon128.png`) with "Design Scanner".
  - Below it, nav items for Design, Colors, Capture, Inspect and Assets, each with an inline SVG icon. The active item is a purple gradient pill.
  - At the bottom, where the mockup has Settings and Help:
    - the account: avatar or initial, plus email (`#userBadge`)
    - Sign out (`#signOutBtn`)
- **Top bar:**
  - A "Current Page" chip with a green dot.
  - A chip with the real hostname of the scanned tab. Clicking it opens the page URL in a new tab.
- **Design tab:**
  - **Header:** title "Design Tokens", subtitle "Extracted design system from this page.", and the **Export .md** button, which stays `#downloadDesignSystem`. It's purple, with a download icon.
  - **Six cards:** Color Palette, Typography, Font Families, Spacing Scale, Shadows & Effects, Border Radius. Each card has an icon tile, a title, a count and a ›, plus a compact preview built from the extracted data:
    - Color Palette: up to 6 swatches, then "+N"
    - Typography: a large "Aa" in the first style's font, the pangram, then tag, size and weight chips
    - Font Families: an "Aa" tile and a comma list of up to 4 fonts
    - Spacing Scale: up to 4 chips, then "+N"
    - Shadows & Effects: up to 3 shadow boxes
    - Border Radius: up to 4 outlined boxes
  - **Detail views:** clicking a card, or its ›, shows a detail view for that token type with a "← Back" link. The detail view contains the **existing** full-list container (`#colors`, `#typography`, `#fonts`, `#spacing`, `#shadows`, `#radius`), so the existing render code and click-to-copy keep working unchanged.
- **Colors, Capture, Inspect and Assets tabs:**
  - They keep all their current controls and element IDs.
  - They get the new look: page title and subtitle, white rounded cards, purple primary buttons.
- **Status toast:** `#status` stays visible for success and error messages.
- **Sign-in screen:** same contents, centered in the wider popup.

## Non-goals / dropped from the mockup

- **No feature behind them yet:** Tech, Settings, Help, and the history and pin icons. These are left out.
- **Open-in-new-window icon: left out, which changes the approved approach.** In a full tab, every `chrome.tabs.query({active, currentWindow})` call would find the extension's own tab. Capture would then screenshot the extension, and Inspect and the color picker would attach to the wrong page. Making it work would mean changing how every feature finds its target page, which is out of scope here.

## Anti-goals

- Breaking or changing the behavior of any feature (extraction, copy, export, picker, capture modes and editor, inspector, asset download, sign-in and sign-out).
- External fonts, icon CDNs or new libraries. Icons are inline SVG.
- Putting page-derived strings into new `innerHTML`. The new card previews use `textContent` and style properties.

## Approach

**Chosen:** keep the existing DOM IDs and render functions. Add a sidebar shell, card previews, and a detail-view toggle on top of them.

- The detail views reuse the existing containers. Each card preview is a small new render step that reads the same `data` object `renderDesignSystem` already receives.
- **Alternative rejected:** rewriting each section's rendering into new components. It costs more and risks behavior changes in copy handlers, which the user explicitly asked to avoid.

## Files

- **`popup.html`:** new shell (sidebar and main area), cards, detail views.
- **`styles.css`:** restyled. The auth styles are kept.
- **`popup.js`:**
  - nav switching on the sidebar items (same `data-tab` contract)
  - card previews and the detail toggle
  - the hostname chip
- **`popup-auth.js`:** unchanged, unless the sidebar account markup needs it.

## Verification

- `node --test` stays green.
- **Browser preview with the stubbed chrome API:**
  - every nav item shows its tab
  - the cards render previews from sample data
  - each detail view opens and Back returns
  - click-to-copy still fires
  - Export button wired
  - sign-in and sign-out views
  - no console errors
- **Real Chrome:** the user reloads the extension and checks Capture, Inspect, the picker and asset download on a real page.

## Left to the builder

Exact spacing, shadows and gradient values matching the mockup. Icon artwork, simple stroke icons in the mockup's style.
