# Security review & release hardening

_Design Scanner (SiteDNA) — review of `master` @ `300e1c0`, December 2026._

This covers two things the review set out to do:

1. **Security audit** of the extension (manifest, background, content scripts, popup, auth, message passing, storage, network, CSP).
2. **Anti-reverse-engineering**: harden the shipped JavaScript so it is much harder to read, while the repository source stays readable.

---

## 1. Security audit

**Headline: the extension is already in strong shape.** The big items from the earlier store-readiness review were fixed in PRs #4/#5, and those fixes hold. No high- or medium-severity, exploitable issues were found. What remains is low-severity / residual, documented below with recommendations.

### Verified good

| Area | Finding |
|---|---|
| **Permissions** | Minimal. `activeTab` + on-demand `scripting`; `<all_urls>` is in `optional_host_permissions` and requested only when a feature needs cross-origin files (`host-access.js`). No standing `tabs` host grab. |
| **CSP** | `extension_pages: script-src 'self'; object-src 'none'; base-uri 'none'`. No inline script, no remote script. |
| **`eval` / remote code** | None in extension code (only `new Function` in a unit test). |
| **Message passing** | `background.js` validates every message: `sender.id === chrome.runtime.id`, and `fromExtensionPage()` / `fromContentScript()` distinguish the two trusted sources. No `externally_connectable`, so web pages cannot message the extension. |
| **`innerHTML`** | Every `innerHTML` assignment is a **static literal** (icons, tooltip chrome). No page-derived string (font names, URLs, element text) is ever written as HTML — the earlier "font name → innerHTML" issue is fixed (`popup.js` now uses `element.style` / `textContent`). |
| **Auth** | Google sign-in uses **PKCE (S256)**; `launchWebAuthFlow` guarantees the redirect returns to the extension's own `chromiumapp.org` URL. Session lives in `chrome.storage.local` with `setAccessLevel('TRUSTED_CONTEXTS')`, hiding it from content scripts. |
| **Secrets** | No private key or `.pem` in the tree or git history. The manifest `key` is the extension's **public** key (intentional, for a stable ID). The Supabase anon key in `config.js` is public by design. |
| **Network / exfiltration** | The only backend call is to the user's own Supabase. Every page-asset fetch uses `credentials: 'omit'` and an allowlist (`^(https?|data|blob):`). No user data is sent to any third party. |
| **Web-accessible resources** | None declared — extension pages/resources are not exposed to web content. |

### Residual / low-severity items (recommendations, not blockers)

1. **Responsive Preview removes whole response headers.** `allowFramesInTab()` (background.js) strips `X-Frame-Options` and the entire `Content-Security-Policy` from **sub-frames in the preview tab** so framed sites will load. This is already well-contained: keyed to the preview tab's id, `resourceTypes: ['sub_frame']` only, requires the user's explicit `<all_urls>` grant, and is removed as soon as the tab navigates away or closes. _Residual:_ it drops CSP for every sub-frame in that tab, not just the previewed document, which disables those framed pages' own XSS protections inside the preview. `declarativeNetRequest` can only remove a whole header (not just `frame-ancestors`), so a narrower fix isn't available without a different approach. **Accepted tradeoff; documented.**
2. **Implicit-flow tokens still parsed.** `parseAuthRedirect()` reads `access_token`/`refresh_token` from the URL hash as a fallback, though the Google flow only uses the PKCE `code`. Not exploitable (the redirect origin is guaranteed by `launchWebAuthFlow`), but the hash-token path could be dropped for defence in depth.
3. **Download file names.** Names derived from page data flow into `chrome.downloads` / FileSaver. `chrome.downloads` already rejects path traversal and reserved names, so risk is low; an explicit sanitizer would be belt-and-suspenders.

No code changes were made for these — each is either an accepted, well-scoped tradeoff or a marginal hardening that would risk regressing tested behaviour for little gain.

---

## 2. Anti-reverse-engineering (build hardening)

### What changed

A build-time hardening step was added so the **packaged** JavaScript is far harder to read than the repository source. The source stays readable; `dist/` ships the transformed code.

- `scripts/obfuscate.js` — the transform (terser minify, optional javascript-obfuscator).
- `scripts/build.js` — applies it to every packaged `.js`; new `--obfuscate` flag.
- `package.json` / `package-lock.json` — build-time dev dependencies (`terser`, `javascript-obfuscator`). The extension itself still ships **zero** runtime dependencies.
- `tests/obfuscate.test.js` — covers comment stripping, global/property preservation, CSP-safety, per-file prefixes.
- `README.md` — "Hardening the shipped code" section.

| Command | Packaged JS |
|---|---|
| `node scripts/build.js` | **Minified** (terser): comments + whitespace gone, locals mangled, dead code dropped, no source maps. |
| `node scripts/build.js --obfuscate` | Minified **and obfuscated**: string literals (API paths, UI text) moved into an encoded string array, locals mangled further. |

### Safety constraints (why it doesn't break the extension)

- **Globals and object properties are never renamed.** The extension shares globals across separately loaded files (`SITEDNA_CONFIG`, `SiteAuth`, `HostAccess`, `PageScan`, `Popup*`, and the content scripts injected together). terser keeps top-level names (`mangle.toplevel = false`); the obfuscator keeps them (`renameGlobals = false`) and keeps property names, so the public API and message `action` fields survive.
- **No `eval` / `Function` / self-defending code** — the extension pages run under `script-src 'self'`, which forbids them. Verified absent from the obfuscated output.
- **Per-file identifier prefix.** The obfuscator names its string-array accessor the same way in every file; files that share a scope (`importScripts` into the worker, the popup's many `<script>` tags, the co-injected content scripts) would then collide on redeclaration and fail to load. Each file gets a unique `identifiersPrefix` to prevent this. _(This was caught and fixed during testing — the first obfuscated build's service worker failed to start until the prefix was added.)_

### Verification

- `node --test tests/*.test.js` — all unit tests pass (incl. new build/obfuscate tests).
- Every produced file passes `node --check`.
- The **obfuscated** Chromium build was loaded in headless Chrome (Chrome for Testing 159): the service worker starts, all shared globals resolve (`generateId`, `fromExtensionPage`, `SiteAuth`, `SITEDNA_CONFIG`), the popup's `initApp` runs and renders, and the six content scripts inject together and `extractDesignSystem()` returns real data — no identifier clashes, no CSP violations.

### Honest limits — this is not reverse-proof

A browser extension runs entirely in the user's browser. Anyone can unzip it, pretty-print the JavaScript and step through it in DevTools. Obfuscation is **friction against casual copying**, not secrecy:

- It cannot hide behaviour from a determined reverse-engineer.
- It must never be used to hide a secret. Keep real secrets server-side (the Supabase anon key is public by design; sensitive logic/data stays behind Supabase row-level security on the backend).

### Store-policy caveat

**No browser store accepts obfuscated code.** The [Chrome Web Store](https://developer.chrome.com/docs/webstore/program-policies/code-readability) (obfuscation banned since January 2019), [Microsoft Edge Add-ons](https://learn.microsoft.com/legal/microsoft-edge/extensions/developer-policies) and [addons.mozilla.org](https://extensionworkshop.com/documentation/publish/add-on-policies/) all prohibit obfuscated code; Chrome and Mozilla explicitly allow minification. [Opera](https://help.opera.com/en/extensions/acceptance-criteria/) accepts minified code only when you link reviewers to the readable source and build steps. **Ship the default minified build (`node scripts/build.js`) to every store**, and supply the source + `npm ci && node scripts/build.js` where asked (AMO always; Opera). `--obfuscate` is for the self-hosted website download only — never a store upload.
