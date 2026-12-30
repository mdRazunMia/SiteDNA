# Design Scanner

> **Extract design tokens, pick pixel colors, capture & annotate screenshots, inspect computed CSS, and export page assets — all locally in your browser (Manifest V3: Chrome, Edge, Firefox, Opera, Brave).**

[![Chrome Extension](https://img.shields.io/badge/Chrome-Manifest%20V3-4285F4?logo=googlechrome&logoColor=white)](https://developer.chrome.com/docs/extensions/mv3/intro/)
[![Version](https://img.shields.io/badge/Version-1.0.0-6366f1)](manifest.json)
[![JSZip](https://img.shields.io/badge/Powered%20by-JSZip-orange)](https://stuk.github.io/jszip/)
[![No CDN Libraries](https://img.shields.io/badge/Libraries-Bundled%20(No%20CDN)-success)](popup.html)

**Design Scanner** is a self-contained browser extension for designers, frontend developers, and QA engineers. Everything runs locally in your browser with bundled libraries. No account is needed for now (Google sign-in is [switched off](#account--sign-in)). Design extraction always runs locally in your browser.

---

## Table of Contents

- [Features Overview](#features-overview)
- [Detailed Feature Breakdown](#detailed-feature-breakdown)
  - [1. Design Tokens & Markdown Export (`Design` Tab)](#1-design-tokens--markdown-export-design-tab)
  - [2. Pixel-Level Color Picker (`Colors` Tab)](#2-pixel-level-color-picker-colors-tab)
  - [3. Screenshot Capture (`Capture` Tab)](#3-screenshot-capture-capture-tab)
  - [4. Screenshot Annotation Editor (`editor.html`)](#4-screenshot-annotation-editor-editorhtml)
  - [5. Live CSS Inspector (`Inspect` Tab)](#5-live-css-inspector-inspect-tab)
  - [6. Asset Extraction & Bulk ZIP Export (`Assets` Tab)](#6-asset-extraction--bulk-zip-export-assets-tab)
  - [7. Tech Stack Detection (`Tech Stack` Tab)](#7-tech-stack-detection-tech-stack-tab)
  - [8. Script Explorer (`JS Inspector` Tab)](#8-script-explorer-js-inspector-tab)
  - [9. Color Tools: Formats, Shades, Contrast & Palettes (`Colors` Tab)](#9-color-tools-formats-shades-contrast--palettes-colors-tab)
  - [10. Design Token Export Formats (`Design` Tab)](#10-design-token-export-formats-design-tab)
  - [11. Element Screenshot (`Capture` Tab)](#11-element-screenshot-capture-tab)
  - [12. Ruler, Edit Page & Copy Element as Code (`Inspect` Tab)](#12-ruler-edit-page--copy-element-as-code-inspect-tab)
  - [13. Responsive Preview, SEO & Accessibility (`Audit` Tab)](#13-responsive-preview-seo--accessibility-audit-tab)
  - [14. Keyboard Shortcuts (`Shortcuts` Tab)](#14-keyboard-shortcuts-shortcuts-tab)
  - [15. Motion Inspector (`Inspect` Tab)](#15-motion-inspector-inspect-tab)
  - [16. Font Downloader & Free Alternatives (`Assets` Tab)](#16-font-downloader--free-alternatives-assets-tab)
  - [17. Performance Report (`Audit` Tab)](#17-performance-report-audit-tab)
- [Keyboard Shortcuts & Controls](#keyboard-shortcuts--controls)
- [Installation](#installation)
- [Account & Sign-in](#account--sign-in)
- [Supabase setup (maintainers)](#supabase-setup-maintainers)
- [Permissions Explained](#permissions-explained)
- [Architecture & File Structure](#architecture--file-structure)
- [Bundled Libraries](#bundled-libraries)
- [Notes & Known Limitations](#notes--known-limitations)

---

## Features Overview

| Tab / Module | Capabilities | Output / Actions |
|---|---|---|
| **Design** | Extracts colors, typography, font families, spacing scale, shadows, and border radii | Overview cards open full click-to-copy lists; export full report as `design-system.md` |
| **Colors** | Viewport pixel eyedropper with 11×11 zoomed magnifier and scroll re-sync | Auto-copy HEX on click; view HEX/RGB & recent pick history |
| **Capture** | Visible viewport, full-page scroll & stitch, or resizable custom region | Opens directly in the built-in Screenshot Editor (`PNG`, `JPG`, `WebP`, `SVG`) |
| **Screenshot Editor** | Annotate captures with text, arrows, shapes, highlights, freehand pen, and blur | Undo/Clear, change format, download file, or copy to clipboard |
| **Inspect** | Real-time DOM hover highlight, floating CSS tooltip, and scroll-synced tracking | Copy computed CSS block from page tooltip or popup panel |
| **Contrast & Color Tools** (`Colors` tab) | HEX / RGB / HSL / OKLCH for the picked color, a 50–950 shade scale, a WCAG contrast checker with a suggested passing color, and named saved palettes | Copy any value, shades as CSS variables or Tailwind, palettes as CSS |
| **Token Export** (`Design` tab) | The extracted design system as CSS custom properties, a Tailwind `theme.extend` config, or W3C design-token JSON | Download or copy, next to Markdown |
| **Screen & Camera Recording** (`Capture` tab) | Records a screen, window or tab, the front camera, or the screen with the camera in a round picture in a corner | System audio, microphone, WebM or MP4; preview before saving |
| **Element Screenshot** (`Capture` tab) | Click one element to capture exactly its box (scrolls for tall elements) | Opens in the Screenshot Editor |
| **Responsive Preview** (`Audit` tab) | The page at phone, large phone, tablet, laptop and desktop widths side by side, with zoom and rotate | Screenshot the whole preview into the editor |
| **Ruler & Spacing** (`Inspect` tab) | Hover for a margin / padding / size overlay, pin an element and hover another for the gap, drag to measure an area | Esc to stop |
| **Edit Page** (`Inspect` tab) | Type on the live page to change text; Alt+click hides elements | Clean screenshots and quick mockups |
| **Copy Element as Code** (`Inspect` tab) | Click any element to copy its HTML plus the CSS that styles it | Copy HTML / CSS / both, or open in CodePen |
| **Motion Inspector** (`Inspect` tab) | Lists every CSS animation, transition and Web Animation on the page with duration, delay, easing curve, loops and state, plus unused `@keyframes` and the page's most used durations and easings | Show it on the page, replay it, pause or slow all animations to 0.25×, copy one or all as CSS |
| **Fonts** (`Assets` tab) | Every web font family the page loads, its weights, styles, file format and size, how many elements use it, and whether it is a free Google Font; for paid fonts, the closest free Google Fonts | Download one font file or `fonts-<host>.zip` |
| **Performance** (`Audit` tab) | Core Web Vitals (LCP, CLS, INP) plus FCP, server response and load time rated with Google's thresholds, the largest element, page weight by file type, and image problems (larger than shown, old formats, not lazy-loaded, no width/height) with estimated savings | Outline problem images on the page; copy the report |
| **Audit: SEO & A11y** | Google result and social card previews, meta and Open Graph tags, heading outline, SEO checks; accessibility quick check, color-blindness / low-vision simulator, keyboard focus order | Copy the report; outline issues on the page |
| **Keyboard Shortcuts** | Open the popup, pick a color, identify fonts, screenshot, measure, edit or copy code without opening the popup | Change keys on Chrome's shortcuts page |
| **Font Identifier** (`Inspect` tab) | Hover any text to see its rendered font, fallback stack, size, weight, line height, letter spacing, and color | Click text to copy its font CSS; last font shown in the popup |
| **Assets** | Discovers `<img>`, CSS `background-image`, inline `<svg>`, favicons and app icons, Open Graph / Twitter share images, and `<video>` files | Per-image or global format conversion (`Original`, `PNG`, `JPG`, `WebP`), single download, or `images.zip` |
| **Tech Stack** | Detects frameworks, CMS, UI/CSS libraries, JS libraries, analytics, chat, monitoring, CDNs, fonts, and widgets, with versions where the page exposes them | Grouped cards with Confirmed / Likely tags; copy the list as text |
| **JS Inspector** | Lists every external, inline, and injected script with host, size, and async/defer/module flags | Filter by first-party / third-party / inline, read any script's code, copy or download it, or get `scripts-<host>.zip` |

### Popup layout

The popup is a fixed 780×600 px window with a left sidebar. The sidebar shows the logo, the nine tabs (Design, Colors, Capture, Inspect, Assets, Tech Stack, JS Inspector, Audit, Shortcuts), and, when sign-in is switched on, the account with **Sign out** or **Sign in**; it does not scroll. A top bar shows the **Current Page** chip and a hostname chip that opens the page in a new tab (it reads "No page" for pages such as `chrome://` URLs). Only the main area scrolls. The sign-in screen is centered.

The **Design** tab opens on a **Design Tokens** overview with six cards (Color Palette, Typography, Font Families, Spacing Scale, Shadows & Effects, Border Radius), each showing a preview and a count. Clicking a card opens its full list; click any item to copy it, and use **← Back** to return to the overview.

---

## Detailed Feature Breakdown

### 1. Design Tokens & Markdown Export (`Design` Tab)

When the popup opens on any `http://`, `https://`, or `file://` page, `content.js` scans computed styles across `body` and all descendant elements (`body *`) and groups them into six token categories:

- **Color Palette** *(up to 80 colors, sorted by frequency)*
  - Collects non-transparent `color`, `backgroundColor`, and `borderTopColor` / `borderColor` values.
  - Automatically determines each color's dominant role (`text`, `background`, or `border`).
  - Converts values to HEX swatches; clicking any swatch copies its HEX code to the clipboard.
- **Typography** *(up to 40 unique styles)*
  - Samples semantic and text elements (`h1`–`h6`, `p`, `a`, `button`, `label`, `span`, `div`, `li`, `td`, `th`, `small`, `strong`, `em`), deduplicated by `tag + fontSize + fontWeight + fontFamily`.
  - Renders a live `"The quick brown fox"` specimen alongside metadata chips for `fontSize`, `fontWeight`, `lineHeight`, `letterSpacing`, and primary `fontFamily`.
- **Font Families** *(up to 30 unique typefaces)*
  - Parses computed `fontFamily` lists, strips quotes, filters out generic CSS keywords (`serif`, `sans-serif`, `monospace`, `cursive`, `fantasy`, `inherit`, `initial`, `unset`), and displays clickable `Aa` cards that copy the typeface name.
- **Spacing Scale** *(up to 50 values, sorted numerically)*
  - Collects non-zero `margin` and `padding` values across `Top`, `Right`, `Bottom`, and `Left` sides. Clicking any chip copies the value.
- **Shadows & Effects** *(up to 30 values)*
  - Captures non-`none` `boxShadow` and `textShadow` declarations and renders live visual preview boxes next to each CSS string.
- **Border Radius** *(up to 30 values)*
  - Captures non-`0px` `borderRadius` values with visual corner-radius previews.

#### Markdown Export (`Export .md`)
Clicking **Export .md** in the Design Tokens header generates and downloads `design-system.md`, including:
- Source page title, URL, and extraction timestamp
- Formatted Markdown tables for **Color Palette**, **Typography**, and **Spacing Scale** (`spacing-1`, `spacing-2`, ...)
- Bullet lists for **Font Families** and **Border Radius**
- Fenced `css` code blocks for **Shadows & Effects**

---

### 2. Pixel-Level Color Picker (`Colors` Tab)

A canvas-backed eyedropper built for sampling exact rendered pixels (including images, gradients, SVGs, and anti-aliased graphics):

1. Click **Enable Picker** — the extension captures the current viewport via `chrome.tabs.captureVisibleTab` onto an offscreen canvas (`willReadFrequently: true`) scaled for `window.devicePixelRatio`, switches the page cursor to `crosshair`, and closes the popup so the page is unobstructed.
2. **Live Magnifier Tooltip** — Moving the cursor displays a floating dark card (`200px` wide) containing:
   - A `44×44` pixelated magnifier showing an **11×11 pixel grid** centered on a reticle
   - Real-time **HEX** and **`rgb(r, g, b)`** values
   - Smart viewport edge-flipping so the tooltip stays visible near screen edges
3. **Scroll Sync** — Scrolling the page while the picker is active automatically triggers a viewport re-capture (`recaptureViewport`) so sampled pixels stay accurate.
4. **Pick & Auto-Release** — Clicking any pixel copies the HEX value to the clipboard, shows a `Copied #xxxxxx!` toast on the page, records the color, and automatically disables the picker to restore normal browsing. Press `Escape` or right-click to cancel at any time. Until then the picker stays on, and reopening the popup shows it as **ON**.
5. **Picked Color & History** — Reopening the popup shows the most recent color swatch (`HEX` + `RGB` with a **Copy** button) and a deduplicated **History** grid (your last 20 picks; the oldest drops off when a new color is added) with click-to-copy chips and a **Clear** button.

---

### 3. Screenshot Capture (`Capture` Tab)

Choose from three capture modes and four output formats (**PNG**, **JPG**, **WebP**, **SVG**). Every completed capture automatically opens in the **Screenshot Editor**.

- **Visible Area**
  - Captures the currently visible browser viewport in one click via `chrome.tabs.captureVisibleTab`.
- **Full Page**
  - Reads full scrollable page dimensions (`scrollWidth` / `scrollHeight`), scrolls tile-by-tile across columns and rows, displays a live progress bar (`Capturing X/Y...` → `Stitching...`), stitches all tiles together with `devicePixelRatio` scaling, and opens the full-page composite in the editor.
- **Custom Region**
  - Closes the popup and overlays the page with four blurred, darkened backdrop panels (`rgba(0,0,0,0.4)` + `backdrop-filter: blur(4px)`).
  - **Draw**: Click and drag anywhere to define an initial selection rectangle with live `W × H` dimensions.
  - **Adjust Mode**: After releasing the mouse, the selection enters adjust mode with:
    - **8 resize handles** (`nw`, `n`, `ne`, `e`, `se`, `s`, `sw`, `w`) with a minimum size of `10×10` px
    - **Drag to reposition** from inside the selection box
    - **Capture** and **×** (Cancel) action buttons positioned cleanly below or above the selection
    - `Enter` to capture or `Escape` to cancel
  - **Offscreen Cropping & Stitching (`background.js`)**: Uses `OffscreenCanvas` in the service worker to crop viewport regions directly, or stitch and crop multi-tile regions when needed.

---

### 4. Screenshot Annotation Editor (`editor.html`)

Every screenshot opens in a dedicated `1280×800` editor window displaying the image's exact pixel dimensions (`W × H px`) and a sidebar with annotation and export tools:

#### Annotation Tools
| Tool | Behavior |
|---|---|
| **None** | Default pointer mode (no drawing) |
| **Text** | Click the image and type in place (`Enter` adds a line; click outside, `Esc` or `Ctrl+Enter` finishes). With **Text** or no tool active, click a text to select it, then drag to move, drag a corner to resize, click it again to edit, use Color / Size, or press `Delete` to remove it |
| **Arrow** | Draws a directional line with an angled arrowhead |
| **Rect** | Draws a stroked rectangle |
| **Oval** | Draws a stroked ellipse |
| **HL** (Highlight) | Draws a semi-transparent filled highlight box (`35%` opacity) |
| **Pen** | Freehand smooth stroke drawing |
| **Blur** | Applies an `8px` CSS blur filter over the dragged region for redacting sensitive data |

#### Editor Controls & Export
- **Color**: Native color picker (default `#ef4444`)
- **Size**: Range slider from `2` to `40` (controls stroke width and text scaling)
- **Undo / Clear**: Undo every change step by step, including moving, resizing and editing text (button or `Ctrl+Z` / `Cmd+Z`), or **Clear** to revert to the original unannotated screenshot
- **Format**: Switch output format between `PNG`, `JPG` (`0.92` quality), `WebP` (`0.92` quality), and `SVG` (wraps the PNG raster inside an `<svg>` document)
- **Download**: Saves the annotated image as `screenshot.<format>`
- **Copy**: Copies the annotated image directly to your clipboard (`ClipboardItem` image blob for `PNG`/`JPG`/`WebP`, or SVG markup text for `SVG`)

---

### 5. Live CSS Inspector (`Inspect` Tab)

Inspect computed CSS on any page element without opening Chrome DevTools:

1. Click **Enable Inspector**. The popup closes so the page is free.
2. **Hover** any element (ignoring `html`, `body`, `head`, `script`, `style`, `meta`, `link`) to:
   - Highlight its bounding box with a dashed `#38bdf8` overlay
   - Display a floating dark tooltip showing a generated selector (`#id` or `tag.class1.class2`) and its computed CSS block
3. **Filtered Computed Properties**: Extracts 48 key CSS properties (positioning, sizing, colors, backgrounds, typography, padding, margin, borders, shadows, opacity, overflow, z-index, flexbox, and grid) while automatically omitting default/empty values (`none`, `auto`, `normal`, `0px`, `rgba(0, 0, 0, 0)`, `transparent`).
4. **Click & Scroll Sync**: Clicking an element locks/updates the inspected styles without triggering page clicks (`preventDefault` / `stopPropagation`); scrolling updates highlight and tooltip coordinates in place.
5. **Copy CSS**: Click **Copy CSS** inside the floating tooltip on the page, or copy from the **Last Picked Styles** panel inside the popup (synced automatically every `500ms` while active).
6. **Turning it off**: Copying (either **Copy** button, or selected text with `Ctrl+C`), `Escape` or a right-click anywhere on the page, embedded frames included, turns the inspector off. If you reopen the popup while it is still on, the button shows **Disable Inspector**.

#### Font Identifier

Below the inspector, click **Identify Fonts** (the popup closes so the page is free), then hover any text:

- A small tooltip shows the font that is actually rendering (the first family in the stack that is installed or loaded, found by canvas measurement), the full fallback stack, size, weight with its name (e.g. `600 (Semi Bold)`), line height, letter spacing, style, and color.
- **Click** text to copy its font CSS (`font-family`, `font-size`, `font-weight`, `line-height`, `color`, plus `letter-spacing` / `font-style` when set). Page links and buttons do not react while the tool is on.
- **Escape** stops it. The last identified font appears in the popup's **Last Identified Font** card with a **Copy** button (kept in `chrome.storage.local` as `lastIdentifiedFont`).
- Turning on the Inspector or Color Picker turns the Font Identifier off, and the other way round.

---

### 6. Asset Extraction & Bulk ZIP Export (`Assets` Tab)

Automatically discovers up to **200** unique visual assets on the active page from three sources:

- **`<img>` tags** (`img.src`)
- **CSS `background-image`** URLs extracted from computed styles across all elements (resolved relative to `document.baseURI`)
- **Inline `<svg>` elements** serialized with `XMLSerializer` into base64 `data:image/svg+xml` URLs

#### Conversion & Download Options
- **Visual Asset Grid**: Displays lazy-loaded previews for all discovered assets with total asset count.
- **Global & Per-Image Format Selection**:
  - Choose a global target format (`Original`, `PNG`, `JPG`, or `WebP`) at the top of the tab.
  - Override any individual asset using its card dropdown (`Global`, `Original`, `PNG`, `JPG`, `WebP`).
  - Non-original formats are converted client-side via HTML5 Canvas (`0.92` quality).
- **Single Download or Bulk ZIP**:
  - Click the download icon on any card to save `image_001.<ext>`.
  - Click **Download All as ZIP** to fetch, optionally convert, and package all accessible images into `images.zip` using **JSZip** (`STORE` compression) and **FileSaver.js**.

---

### 7. Tech Stack Detection (`Tech Stack` Tab)

The first time the tab opens, the popup runs `PageScan.collectPageSignals()` (in `page-scan.js`) inside the page's own JavaScript context (`chrome.scripting.executeScript` with `world: 'MAIN'`). Running there lets it read page globals such as `React.version`, `jQuery.fn.jquery`, `Vue.version`, or `google_tag_manager`, so most results come with a version number. It also gathers script, stylesheet, and iframe URLs, the `<meta name="generator">` tag, DOM markers (`#__next`, `[ng-version]`, `astro-island`, …), and class-name statistics. Nothing on the page is changed.

`PageScan.detectTech()` then matches those signals against 134 rules, grouped as Languages, Frameworks, CMS, Ecommerce & Payments, UI & CSS, JavaScript Libraries, Analytics, Marketing & Chat, Monitoring, CDN & Hosting, Fonts, Widgets, and Developer Tools. URL rules match specific file names and hosts, not loose words, so a file called `segment-tree.js` is not reported as Segment.

- **Confirmed**: found in the page's code, resources, or markup.
- **Likely**: a best guess, such as Tailwind CSS or Bootstrap from class names alone.
- **Plain pages**: when no framework, CMS, or library is found, the tab says so and lists the HTML, CSS, and JavaScript the page uses. JavaScript is marked Likely, because a library bundled into the site's own files can leave no trace.
- **Hosting** is recognized from addresses such as `github.io`, `netlify.app`, and `vercel.app`. A site on its own domain doesn't show its host this way.
- **Copy list** copies a plain-text list grouped by category. **Rescan** reads the page again (useful after it finishes loading or after you interact with it).

### 8. Script Explorer (`JS Inspector` Tab)

Uses the same page scan to list every executable `<script>` (external and inline, including `type="module"`) plus scripts that were loaded and then removed (taken from Resource Timing, tagged **injected**). JSON data blocks such as `application/ld+json` are skipped.

- **Summary**: script count, total size, third-party count, inline count. Sizes come from Resource Timing, or from fetching the file when the server hides them; a trailing `+` means some sizes are still loading or unavailable.
- **Filters**: All, First-party, Third-party (a different site from the page, e.g. `googletagmanager.com` on `example.com`), Inline.
- **Viewer**: click a row to read its code (the first 300,000 characters are shown; **Copy** and **Download** get the full file).
- **Download ZIP**: saves `scripts-<host>.zip` with numbered files, an `_index.txt` mapping each file to its URL, and `_failed.txt` listing scripts the server refused to send.

Scripts are fetched from the popup without cookies, so files that need a login show "Could not load this script".

---

### 9. Color Tools: Formats, Shades, Contrast & Palettes (`Colors` Tab)

- **Formats & Shades** shows the picked color (or any color from the swatch input) as HEX, RGB, HSL and OKLCH, plus an 11-step 50–950 scale built in OKLCH so the hue stays true. Click any value or shade to copy it; **Copy shades as CSS** / **Copy as Tailwind** copy the whole scale. Picking a color or clicking a history swatch updates it.
- **Contrast Checker** rates a text / background pair against WCAG 2.2: AA and AAA for normal and large text, and 3:1 for UI components. When normal text fails AA it suggests the closest passing text color in the same hue (**Use it** applies it). Translucent colors are blended before rating. **Check as text color** / **Check as background** send the current color here.
- **Saved Palettes** keeps up to 30 named palettes in `chrome.storage.local` (`savedPalettes`): **Save picked colors** stores the pick history, **Save page palette** stores the Design tab's colors. Click a name to rename, a swatch to copy it (right-click to load it into Formats & Shades), **CSS** to copy the palette as custom properties.

### 10. Design Token Export Formats (`Design` Tab)

The export menu next to **Export** offers Markdown (as before), **CSS variables** (`design-tokens-<host>.css`, a `:root` block grouped by color, font, font size, spacing, radius and shadow), a **Tailwind config** (`tailwind.config.js` with `theme.extend`), and **design-token JSON** (W3C Design Tokens format with `$type` / `$value`). **Copy** puts the same text on the clipboard. Colors are named by role (`text-1`, `background-2`, ...). The chosen format is remembered.

### 11. Element Screenshot (`Capture` Tab)

- **Element** mode: the popup closes, hover highlights elements with their size, and a click captures exactly that element's box (tall elements are scrolled and stitched) and opens it in the Screenshot Editor. Esc cancels.

### 12. Ruler, Edit Page & Copy Element as Code (`Inspect` Tab)

- **Ruler & Spacing**: hover shows margin (orange), padding (green) and content (blue) with size and values; click pins an element (red dashed), then hovering another draws the distances between them (or the inset distances when one is inside the other); drag anywhere draws a measured box. Esc clears, Esc again stops.
- **Edit Page** turns on `designMode` so any text can be edited, and Alt+click hides an element. A bar at the bottom has **Undo hide**, **Show all** and **Done**. Hidden elements stay hidden until the page reloads, so you can take a clean screenshot.
- **Copy Element as Code**: click an element to copy its HTML (ids, classes, inline handlers and scripts removed, URLs made absolute) with generated classes and the CSS that differs from browser defaults (first 400 elements). The popup shows the last copied element with **HTML**, **CSS**, **Both** and **CodePen** buttons (stored as `lastElementCode`).

### 13. Responsive Preview, SEO & Accessibility (`Audit` Tab)

- **Responsive Preview** opens `responsive.html` in a new tab with the page in frames at 375, 430, 768, 1280 and 1440 px wide (toggle devices, zoom 25–100%, rotate, reload). **Screenshot** sends the whole preview to the editor. To let sites that forbid framing (`X-Frame-Options`, CSP `frame-ancestors`) load, a session rule removes those two response headers for frames inside that preview tab only, and is removed when the tab closes. If site access has not been given yet, the page explains why it is needed and asks with an **Allow access** button; sites that answer with an error or can't be reached show a message, and **Open** shows the page in its own window at that width. Pages load signed out in the preview.
- **SEO & Meta**: a Google-style result preview, an Open Graph / Twitter social card preview, 14 checks (title and description length, one H1, heading order, canonical, lang, viewport, robots, Open Graph, Twitter card, image alt text, JSON-LD structured data, favicon), all meta tags (click to copy), the heading outline, word count and internal / external link counts.
- **Accessibility** quick check: low-contrast text (computed against the real background, large text at 3:1), images without alt, unlabeled form fields, links and buttons without a name, empty or skipped headings, missing page language, positive tabindex and duplicate ids, each with examples and **Show** to outline them on the page. The **vision simulator** filters the page for protanopia, deuteranopia, tritanopia, grayscale, blur and low contrast; **Keyboard focus order** numbers every focusable element in Tab order. **Copy report** copies either report as text.

### 14. Keyboard Shortcuts (`Shortcuts` Tab)

Lists every command with its current keys and links to `chrome://extensions/shortcuts` to change them. Chrome allows four suggested keys: **Alt+Shift+D** open SiteDNA, **Alt+Shift+K** pick a color, **Alt+Shift+F** identify fonts, **Alt+Shift+S** screenshot the visible area. **Screenshot an element**, **Ruler and spacing**, **Copy an element as code** and **Edit page mode** can be given keys there. Tools started by a shortcut work without opening the popup.

### 15. Motion Inspector (`Inspect` Tab)

- **Scan Animations** reads `document.getAnimations()` (running CSS animations, transitions and Web Animations), the computed `animation-*` / `transition-*` values of up to 5,000 elements (so hover transitions and finished intro animations are found too) and every readable `@keyframes` rule. Identical items are grouped with an element count.
- Each row shows a drawing of its easing curve, the name or property, type, state (*Playing*, *Paused*, *Played once*, *On hover / change*, *Not used*), the first element, duration, easing, delay and loops. **Show** outlines the elements, **Replay** restarts it (or re-runs its keyframes with `element.animate()`), **CSS** copies the `@keyframes` block plus the `animation` or `transition` line.
- **Pause all**, **Slow 0.25×** and **Normal** change every animation on the page, including ones that start later. Duration and easing chips list the page's motion tokens (click to copy). **Copy all CSS** copies everything as one stylesheet, each `@keyframes` once.

### 16. Font Downloader & Free Alternatives (`Assets` Tab)

- The **Fonts** filter lists each `@font-face` family from the page's stylesheets. Cross-origin stylesheets the page can't read are fetched by the popup (with one level of `@import`), and fonts loaded only through the `FontFace` API are listed without a file.
- Each family shows how many text elements use it, each weight and style rendered in the font itself, the file format, whether it is a subset, and the file size (from a `HEAD` request). **Download** saves one file as `Family-700-italic.woff2`; **Download All Fonts as ZIP** saves `fonts-<host>.zip` with a folder per family.
- A built-in list of about 130 free Google Fonts and 150 paid or system fonts (Proxima Nova, Gotham, Avenir, Circular, Helvetica Neue, SF Pro and more) marks each family **Free**, **Likely paid** with the two closest free Google Fonts, or **System**. Names are normalized first, so `ProximaNova-Bold` and `proxima-nova` both match. Most fonts are licensed, and the panel says so.

### 17. Performance Report (`Audit` Tab)

- `page-insights.js` starts `PerformanceObserver`s (buffered) for `largest-contentful-paint`, `layout-shift`, `event`, `first-input` and `paint` as soon as it loads. **LCP**, **CLS** (largest session window, ignoring shifts after input), **INP** (worst interaction, one outlier ignored per 50), **FCP**, **TTFB** and **load** are shown as tiles rated *Good* / *Needs work* / *Poor* with Google's thresholds. **Show** outlines the LCP element. INP needs at least one click on the page.
- **Page weight** groups every resource-timing entry into HTML, JavaScript, CSS, images, fonts, video & audio and other. Cross-origin files without `Timing-Allow-Origin` report no size and are counted separately.
- **Image problems** checks every visible `<img>`: larger than 1.5× its displayed size (at up to 2× pixel density), JPG/PNG/GIF over 100 KB (estimated WebP/AVIF saving), below the first screen without `loading="lazy"`, and no `width`/`height` or `aspect-ratio`. Each group has **Show** to outline the images. **Copy report** copies the whole report as text.

---

## Keyboard Shortcuts & Controls

| Context | Shortcut / Control | Action |
|---|---|---|
| **Color Picker** | `Click` | Copy pixel HEX to clipboard and exit picker |
| **Color Picker** | `Escape` / `Right-click` | Cancel and exit picker |
| **CSS Inspector** | `Copy CSS` / `Escape` / `Right-click` | Copy the styles and exit / exit |
| **Font Identifier** | `Click` | Copy the hovered text's font CSS |
| **Font Identifier** | `Escape` | Exit font identifier |
| **Element Screenshot / Copy as Code** | `Click` / `Escape` | Capture or copy the hovered element / cancel |
| **Ruler & Spacing** | `Click` / `Drag` / `Escape` | Pin an element / measure an area / clear, then exit |
| **Edit Page** | `Alt + Click` | Hide an element (Undo hide in the bottom bar) |
| **Anywhere** | `Alt + Shift + D / K / F / S` | Open SiteDNA / pick a color / identify fonts / screenshot (changeable) |
| **Custom Region Capture** | `Click & Drag` | Draw initial selection area |
| **Custom Region Capture** | `Enter` *(Adjust Mode)* | Confirm and capture selected region |
| **Custom Region Capture** | `Escape` | Cancel region selection |
| **Screenshot Editor** | `Ctrl + Z` / `Cmd + Z` | Undo last annotation (up to 30 steps) |

---

## Installation

### Load Unpacked in Chrome (Developer Mode)

1. Clone or download this repository to your machine.
2. Open `chrome://extensions` in Google Chrome (or any Chromium-based browser).
3. Toggle **Developer mode** ON in the top-right corner.
4. Click **Load unpacked** and select the `design-system-extractor` folder.
5. Pin **Design Scanner** to your browser toolbar and open it on any web page.

The repository root is the Chrome/Chromium development build (it keeps the manifest `key` so the extension ID, and with it the Google sign-in redirect URL, stays the same). For Firefox or a store upload, use the packages from `node scripts/build.js` (see below).

### Load in Firefox (temporary add-on)

1. Run `node scripts/build.js`.
2. Open `about:debugging#/runtime/this-firefox` and click **Load Temporary Add-on**.
3. Pick `dist/firefox/manifest.json`. Firefox 140 or newer is required.

---

## Publishing to browser stores

First `npm install` once (pulls the build-time tools — `terser` and `javascript-obfuscator`; the extension itself ships no npm dependencies). Then `node scripts/build.js` checks that every file the pages reference is packaged and writes:

| Package | Use for |
|---|---|
| `dist/design-scanner-unpacked-<version>.zip` | The website's Download button ("Load unpacked"). Keeps the manifest `key`, so the extension ID and Google sign-in redirect stay `agbfcbkocannfjgmibaanfhobpigikpe` |
| `dist/design-scanner-chromium-<version>.zip` | [Chrome Web Store](https://chrome.google.com/webstore/devconsole) (Brave installs from here too), [Microsoft Edge Add-ons](https://partner.microsoft.com/dashboard/microsoftedge/), [Opera add-ons](https://addons.opera.com/developer/) |
| `dist/design-scanner-firefox-<version>.zip` | [Firefox Add-ons (AMO)](https://addons.mozilla.org/developers/) |

The packages leave out the website (landing, privacy, terms), docs, tests and `keys/`.

### Hardening the shipped code

The repository keeps the source readable; the build is what gets hardened, so the packaged JavaScript is far harder to read than the source:

| Command | What the packaged JS gets |
|---|---|
| `node scripts/build.js` (default) | **Minified** with terser: every comment and all whitespace removed, local identifiers mangled, dead code dropped, no source maps. |
| `node scripts/build.js --obfuscate` | Minified **and obfuscated** with javascript-obfuscator: string literals (API paths, UI text) moved into an encoded string array, locals mangled further. ~40% larger. |

Both passes deliberately **never rename globals or object properties** (the extension shares globals across separately loaded files — `SITEDNA_CONFIG`, `SiteAuth`, `HostAccess`, `PageScan`, the content scripts injected together — and renaming them would break it) and **never introduce `eval`/`Function`** (the extension pages run under `script-src 'self'`, which forbids them). If the build-time tools are not installed the build still runs and simply copies readable source, with a warning.

> **Obfuscation raises the bar; it does not make the extension reverse-proof.** A browser extension runs entirely in the user's browser — anyone can unzip it, pretty-print the JavaScript and step through it in DevTools. Treat obfuscation as friction against casual copying, never as a place to hide a secret. Do not put any real secret in the client: the Supabase anon key in `config.js` is public by design.

> **Store policy — no store accepts obfuscated code.** The [Chrome Web Store](https://developer.chrome.com/docs/webstore/program-policies/code-readability) (obfuscation banned since January 2019), [Microsoft Edge Add-ons](https://learn.microsoft.com/legal/microsoft-edge/extensions/developer-policies) and [addons.mozilla.org](https://extensionworkshop.com/documentation/publish/add-on-policies/) all prohibit obfuscated code; Chrome and Mozilla explicitly allow minification. [Opera](https://help.opera.com/en/extensions/acceptance-criteria/) accepts minified code only when you link reviewers to the readable source and build steps. **Submit the default minified build (`node scripts/build.js`) to every store**, and supply this repository's source plus `npm ci && node scripts/build.js` where a store asks (AMO always; Opera). Use `--obfuscate` **only** for the website's Chrome download — never for a store upload. The Firefox package is never obfuscated, even with that flag, because [Mozilla doesn't allow obfuscated add-ons](https://extensionworkshop.com/documentation/publish/source-code-submission/) wherever they are hosted. The store builds drop the manifest `key` (stores assign their own). The Firefox build uses an event-page background, a fixed add-on ID (`design-scanner@mdrazunmia.github.io`, which can't change after the first upload) and declares its data collection (`none` required while sign-in is off, `authenticationInfo` and `personallyIdentifyingInfo` with it on; `websiteContent` optional, for CodePen export).

When sign-in is switched on: each store gives the extension its own ID, so Google sign-in needs that store's redirect URL in Supabase (**Authentication -> URL Configuration -> Redirect URLs**):

- Chrome Web Store, Edge, Opera: `https://<extension-id>.chromiumapp.org/` using the ID the store shows after the first upload.
- Firefox: the `identity.getRedirectURL()` value, `https://<hash>.extensions.allizom.org/` (open the extension's popup, then run `chrome.identity.getRedirectURL()` in its console to see it).

Store listing answers that match the code:

- **Single purpose:** inspect and export a website's design (colors, fonts, spacing, assets, screenshots).
- **Host permissions:** none required. `activeTab` covers the current tab; `<all_urls>` is optional and only requested when you download files hosted on other domains or open Responsive Preview.
- **Remote code:** none. All scripts are bundled; there is no `eval` in extension code.
- **Data use:** none collected while sign-in is switched off (with it on: email and Google name/picture, for sign-in only). Page content stays local except a user-confirmed CodePen export. Privacy policy: `privacy.html` on the website.

Safari is not included: it needs the extension converted with Apple's `xcrun safari-web-extension-converter` and built in Xcode on a Mac, then submitted through App Store Connect.


---

## Account & Sign-in

**Sign-in is switched off for now**: nothing asks for an account, and copying and downloading are open to everyone. The sign-in code is all still here. To bring it back, set `SIGN_IN_REQUIRED: true` in `config.js`, rebuild (`node scripts/build.js`) and reload the extension. Before publishing that, put the account wording back in `landing.html`, `privacy.html` and `terms.html`, and update the store's data-use answers.

With sign-in switched on, the extension still opens without an account. Scanning, picking, inspecting, taking and editing screenshots, and recording all work signed out. Copying or downloading a result needs a free account: the first time you use a copy or download button, the extension asks you to **Continue with Google**. (Email and password sign-in is turned off for now.)

- **Popup:** the sign-in page opens, with a way back to your scan. You can also use **Sign in** in the sidebar at any time.
- **Tools on the page:** the font identifier, the inspector and Copy element as code open the popup on the sign-in page. The color picker still shows and remembers the color, but doesn't copy it.
- **Screenshot editor and recorder:** sign-in happens in a dialog, so your screenshot or recording stays open. Then press **Continue** to finish.

Only a session token (access and refresh tokens) is stored in `chrome.storage.local`. Passwords are never stored by the extension. An already-stored session keeps working offline.

---

## Supabase setup (maintainers)

1. Create a project at [supabase.com](https://supabase.com).
2. Go to **Authentication -> Providers** and enable **Email** and **Google**. For Google, create an OAuth client in Google Cloud and paste its client ID and secret; add `https://<project-ref>.supabase.co/auth/v1/callback` as an authorized redirect URI in Google Cloud.
3. Go to **Authentication -> URL Configuration** and add `https://agbfcbkocannfjgmibaanfhobpigikpe.chromiumapp.org/**` to **Redirect URLs** (the ID of the repo folder and of the website's unpacked download; the `**` also allows the `?code=` that comes back). If this is missing, Supabase sends Google sign-in to the **Site URL** (the landing page) instead of back to the extension. Add each store's extension URL the same way.
4. Copy the **Project URL** and **anon public key** into `config.js`.
5. Email sign-up needs a confirmation email. Supabase's built-in email service only delivers to members of your Supabase team and only a few emails per hour, so other people's sign-ups fail with "Email address not authorized" or a rate-limit error. Either set up your own SMTP under **Authentication -> Emails -> SMTP Settings** (for example Resend, Brevo or Amazon SES), or turn off **Confirm email** under **Authentication -> Sign In / Providers -> Email** so new accounts can sign in right away.
6. Go to **Authentication -> Email Templates -> Reset Password** and include the code `{{ .Token }}` in the template body (for example "Your reset code is {{ .Token }}"). Users type this 6-digit code into the extension to set a new password.
7. In **Authentication -> URL Configuration**, set **Site URL** to the landing page or another real page, so email-confirmation links do not land on `localhost:3000`.
8. Publish the Google OAuth consent screen (set it to **In production**); otherwise only the listed test users can sign in with Google.
9. In **Authentication -> Providers -> Email**, set the minimum password length to at least 8 (the extension asks for 8). Turn on **leaked password protection** and keep the default rate limits. If you add database tables, enable Row Level Security on them, because the publishable key in `config.js` is public.
10. Back up `keys/sitedna-key.pem` and never commit it. It pins the extension ID (via the `key` in `manifest.json`); losing it changes the ID and breaks the redirect URL.

---

## Permissions Explained

Defined in [`manifest.json`](manifest.json):

| Permission | Purpose |
|---|---|
| `activeTab` | Access the current tab after you open the popup or use a shortcut: extract styles/assets, capture screenshots |
| `scripting` | Inject the page scripts on demand. Nothing runs on pages you haven't opened the extension on |
| `downloads` | Support saving exported files and archives |
| `clipboardWrite` | Copy HEX colors, computed CSS blocks, and annotated screenshots to the clipboard |
| `identity` | Run the Google sign-in flow (`chrome.identity.launchWebAuthFlow`). The build leaves it out while sign-in is switched off, because stores reject unused permissions |
| `storage` | Keep picked colors, palettes and settings, and the sign-in session when sign-in is on, in `chrome.storage.local` (hidden from content scripts) |
| `<all_urls>` (optional) | Asked for only when needed: downloading images/fonts/scripts from other domains, Responsive Preview |
| `declarativeNetRequestWithHostAccess` | Responsive Preview only: remove `X-Frame-Options` / CSP from frames inside the preview tab while it shows the preview |

### Security notes

- Page data shown in the popup is written with `textContent` and `element.style`, never `innerHTML`.
- The background checks who sent each message: screenshot and save actions only from the extension's own content scripts, the frame-header rule only from `responsive.html`, for its own tab, removed when the tab leaves the preview.
- Google sign-in uses the OAuth PKCE flow (a one-time code, no tokens in the redirect URL).
- Content scripts ignore synthetic (`isTrusted: false`) clicks while a picker mode is active.
- Assets are fetched without cookies, and only `http(s)`, `data:` and `blob:` URLs.

---

## Architecture & File Structure

```text
design-system-extractor/
├── manifest.json          # Chrome Extension Manifest V3 configuration & permissions
├── background.js          # Service worker: editor window management, viewport/segment capture, OffscreenCanvas crop & stitch
├── design-tools.js        # Pure helpers (colors, OKLCH shades, WCAG contrast, token export, SEO checks); loaded in the popup and as a content script; tested in tests/design-tools.test.js
├── insights-core.js       # Pure helpers for the Motion inspector, Fonts and Performance (easing curves, CSS output, @font-face parsing, free font matches, Web Vitals rating, image checks); loaded in the popup and as a content script; tested in tests/insights-core.test.js
├── page-insights.js       # Content script: motion scan / replay / speed, font faces, performance observers and image checks ("pi:" messages)
├── popup-insights.js      # Popup controller for the Motion Inspector, the Fonts filter and the Performance view
├── page-tools.js          # Content script: element screenshot, ruler & spacing, edit page, copy element as code, SEO data, accessibility check, vision simulator, focus order ("pt:" messages)
├── popup-tools.js         # Popup controller for the color tools, token export, element/responsive capture, Inspect tools, asset filters, Audit (SEO & A11y) and Shortcuts tabs
├── recorder.html / .js / .css # Screen and camera recorder window
├── recorder-camera-worker.js  # Draws the camera on top of the screen recording
├── responsive.html / .js  # Responsive Preview page
├── font-finder.js         # Content script loaded before content.js: hover Font Identifier (+ pure helpers, tested in tests/font-finder.test.js)
├── content.js             # Content script: design token extraction, asset discovery, CSS inspector, pixel picker, region overlay
├── popup.html             # Sidebar popup UI, 780×600 (Design, Colors, Capture, Inspect, Assets, Tech Stack, JS Inspector, Audit, Shortcuts tabs)
├── popup.js               # Popup controller: messaging, UI rendering, Markdown export, ZIP packaging, full-page stitching
├── popup-cards.js         # Pure helpers for the Design tab token cards (preview slicing, hostname chip text)
├── popup-prefs.js         # Remembers the choice made in each inner tab (localStorage)
├── page-scan.js           # Page scanner (runs in the page) + tech-detection rules and script-list helpers
├── popup-devtools.js      # Tech Stack and JS Inspector tab controller
├── styles.css             # Popup stylesheet
├── config.js              # Sign-in switch (SIGN_IN_REQUIRED), Supabase URL + anon key
├── auth.js                # SiteAuth: Supabase Auth REST client and session storage
├── popup-auth.js          # Popup sign-in view and account
├── sign-in-gate.js        # SignInGate: copy and download buttons ask for sign-in through this
├── sign-in-dialog.js      # Google sign-in dialog in the screenshot editor and recorder
├── copy-gate.js           # CopyGate: the same check for the tools on the page
├── tests/                 # Node tests for auth, manifest, popup-card and page-scan helpers (`node --test`)
├── editor.html            # Standalone Screenshot Editor window layout
├── editor.js              # Canvas annotation tools (Text, Arrow, Rect, Oval, Highlight, Pen, Blur), undo stack, export & clipboard
├── editor.css             # Screenshot Editor dark theme stylesheet
├── landing.html           # Product showcase / landing page
├── icon16.png             # 16×16 toolbar icon
├── icon48.png             # 48×48 extensions page icon
├── icon128.png            # 128×128 store/detail icon
└── lib/
    ├── jszip.min.js       # JSZip library for client-side ZIP generation
    └── FileSaver.min.js   # FileSaver.js helper for client-side file saving
```

---

## Bundled Libraries

- **[JSZip](https://stuk.github.io/jszip/)** 3.10.1 (`lib/jszip.min.js`) — Client-side `.zip` archive creation for bulk asset downloads.
- **[FileSaver.js](https://github.com/eligrey/FileSaver.js/)** 2.0.5 (`lib/FileSaver.min.js`) — Cross-browser file saving helper (with an anchor-element fallback in `popup.js`).
- **[js-beautify](https://github.com/beautifier/js-beautify)** (`lib/js-beautify.js`) — Formats scripts in the JS Inspector, run in a Web Worker.

JSZip 3.10.1 and FileSaver 2.0.5 are the unmodified files from their npm releases, so store reviewers can match them.

All dependencies are bundled locally — no external CDN requests are made.

---

## Notes & Known Limitations

- **Restricted Browser Pages**: Chrome blocks content script injection and tab capture on internal pages (`chrome://`, `chrome-extension://`, Chrome Web Store). The Inspector and Color Picker require `http://` or `https://` pages; Design/Asset extraction also supports `file://` URLs.
- **CORS on Image Format Conversion**: Downloading in `Original` format uses `fetch(src)`, whereas converting external images to `PNG`, `JPG`, or `WebP` draws them onto an HTML5 Canvas with `crossOrigin = 'anonymous'`. Remote servers without permissive CORS headers may block canvas conversion for those assets.
- **Color Picker Cross-Origin Frames**: Because the eyedropper samples from `chrome.tabs.captureVisibleTab`, it works even across cross-origin images and canvases visible in the viewport, though scrolling triggers a quick viewport re-capture.
- **JPG/WebP Transparency**: Converting transparent PNGs or SVGs to `JPG` uses a standard canvas export (`0.9`–`0.92` quality), where transparent pixels are flattened by the JPEG encoder.
