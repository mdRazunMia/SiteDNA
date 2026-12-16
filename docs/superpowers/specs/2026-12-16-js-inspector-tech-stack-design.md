# JS Inspector and Tech Stack tabs — design

**Why:** Design Scanner users want to know how a site is built, not only how it looks: which frameworks and services it runs, and which scripts it loads.

**Goals**
- A **Tech Stack** tab: technologies grouped by category (Frameworks, CMS, UI & CSS, JavaScript Libraries, Analytics, Ecommerce & Payments, CDN & Hosting, Fonts, Widgets, Developer Tools), each with name, version when the page exposes it, and a "Confirmed"/"Likely" tag. Copy-as-text button.
- A **JS Inspector** tab: summary (script count, total size, third-party count), filter chips (All / First-party / Third-party / Inline), one row per script (name, host, size, async/defer/module flags, first line for inline), a read-only source viewer with Copy and Download, and "Download all as ZIP".

**Non-goals:** editing or running code on the page, live console/debugger, network monitoring, AVIF-style extras.

**Anti-goals:** changing the page in any way; long false-positive lists from loose URL substring matches.

**Approach (chosen by the builder, approved by the user: "do it in your way")**
- One self-contained collector function runs in the page's **MAIN world** via `chrome.scripting.executeScript({ world: 'MAIN' })`, so it can read page globals (`React.version`, `jQuery.fn.jquery`, …). It returns raw signals only: probe results, script/style/iframe URLs, meta generator, DOM markers, class statistics, the script list with inline text (capped).
- Pure rule matching (`detectTech`) and script helpers (`summarizeScripts`, `isThirdParty`, …) live in `page-scan.js`, unit-tested with `node --test`.
- Script sizes come from Resource Timing when available, otherwise from fetching the script in the popup (host permission `<all_urls>` already exists). Fetched text is cached for the viewer and the ZIP.
- Tabs load lazily, the first time they are opened.
- The old, unused `extractTechnologies` in `content.js` is removed; the new detector replaces it.

Alternatives considered: keeping detection in the isolated-world content script (cannot see page globals, so no versions and weaker detection); a large third-party fingerprint database such as Wappalyzer's (heavy, licensing, needs a build step) — rejected.

**Left to the builder:** exact rule list, styling within the existing purple card system, sidebar icons.
