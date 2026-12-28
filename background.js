// Sign-in helpers. Google sign-in runs here, not in the popup: the popup closes as soon as the
// Google window takes focus, which would cut the sign-in off halfway.
// (Firefox lists config.js and auth.js as background scripts instead.)
if (typeof importScripts === 'function' && typeof SiteAuth === 'undefined') {
  try { importScripts('config.js', 'auth.js'); } catch (e) { /* sign-in unavailable */ }
}

const editors = {};

function generateId() {
  return Date.now().toString(36) + Math.random().toString(36).slice(2);
}

// ===== MESSAGE SENDERS =====
// Only this extension's own pages and its own content scripts can message the background
// (there is no externally_connectable), but each action still checks which of the two sent it.

const EXT_ORIGIN = chrome.runtime.getURL('');

function fromExtensionPage(sender, page) {
  if (!sender || sender.id !== chrome.runtime.id || typeof sender.url !== 'string') return false;
  if (sender.url.indexOf(EXT_ORIGIN) !== 0) return false;
  return !page || sender.url.indexOf(chrome.runtime.getURL(page)) === 0;
}

function fromContentScript(sender) {
  return !!(sender && sender.id === chrome.runtime.id && sender.tab && typeof sender.tab.id === 'number' &&
    !fromExtensionPage(sender));
}

// Content scripts save their latest result through the background, so the sign-in session in
// chrome.storage.local can be hidden from content scripts (see restrictStorageAccess below).
const SAVABLE_KEYS = { lastElementCode: 1, lastIdentifiedFont: 1 };
const MAX_SAVED_BYTES = 512 * 1024;

function saveResult(key, value) {
  if (!SAVABLE_KEYS[key] || !value || typeof value !== 'object') return Promise.reject(new Error('Not allowed'));
  if (JSON.stringify(value).length > MAX_SAVED_BYTES) return Promise.reject(new Error('Too large'));
  const o = {};
  o[key] = value;
  return chrome.storage.local.set(o);
}

// Hide chrome.storage.local (which holds the sign-in session) from content scripts, where supported.
function restrictStorageAccess() {
  try {
    if (chrome.storage.local.setAccessLevel) {
      const p = chrome.storage.local.setAccessLevel({ accessLevel: 'TRUSTED_CONTEXTS' });
      if (p && p.catch) p.catch(function() {});
    }
  } catch (e) { /* not supported in this browser */ }
}
restrictStorageAccess();

chrome.runtime.onMessage.addListener((request, sender, sendResponse) => {
  if (!request || typeof request.action !== 'string') return false;
  if (!sender || sender.id !== chrome.runtime.id) return false;

  if (request.action === 'auth:google') {
    if (!fromExtensionPage(sender)) return false;
    signInWithGoogleInBackground(sender)
      .then(result => sendResponse(result));
    return true;
  }

  // The page tools ask this before they copy something
  if (request.action === 'auth:canCopy') {
    if (!fromContentScript(sender)) return false;
    canCopy(!!request.openSignIn, sender.tab.windowId)
      .then(signedIn => sendResponse({ signedIn }));
    return true;
  }

  if (request.action === 'saveResult') {
    if (!fromContentScript(sender)) return false;
    saveResult(request.key, request.value)
      .then(() => sendResponse({ success: true }))
      .catch(err => sendResponse({ success: false, error: err.message }));
    return true;
  }

  if (request.action === 'openEditor') {
    const id = generateId();
    // Open the editor as large as the browser window the screenshot came from, so screenshots
    // can be shown at full size instead of being shrunk (which makes text small and blurry)
    const create = function(bounds) {
      const opts = {
        url: 'editor.html?id=' + encodeURIComponent(id),
        type: 'popup',
        width: 1280,
        height: 800
      };
      if (bounds && bounds.width && bounds.height) {
        opts.width = Math.max(1000, bounds.width);
        opts.height = Math.max(700, bounds.height);
        if (typeof bounds.left === 'number') opts.left = bounds.left;
        if (typeof bounds.top === 'number') opts.top = bounds.top;
      }
      const done = function(win) {
        editors[id] = { windowId: win.id, tabId: win.tabs[0].id, ready: false, pending: null };
        sendResponse({ id: id });
      };
      chrome.windows.create(opts, function(win) {
        if (win && !chrome.runtime.lastError) { done(win); return; }
        // Chrome refuses bounds that fall mostly off-screen (small screens): let it place the window
        chrome.windows.create({ url: opts.url, type: 'popup', width: 1000, height: 700 }, function(win2) {
          if (win2 && !chrome.runtime.lastError) { done(win2); return; }
          sendResponse({ error: chrome.runtime.lastError ? chrome.runtime.lastError.message : 'Could not open the editor' });
        });
      });
    };
    const windowId = sender.tab ? sender.tab.windowId : undefined;
    if (windowId !== undefined) {
      chrome.windows.get(windowId, function(win) {
        create(chrome.runtime.lastError ? null : win);
      });
    } else {
      chrome.windows.getLastFocused(function(win) {
        create(chrome.runtime.lastError ? null : win);
      });
    }
    return true;
  }

  if (request.action === 'editorReady') {
    const ed = editors[request.id];
    if (ed) {
      ed.ready = true;
      if (ed.pending) {
        chrome.runtime.sendMessage({
          action: 'loadScreenshot',
          targetId: request.id,
          dataUrl: ed.pending.dataUrl,
          format: ed.pending.format
        });
        ed.pending = null;
      }
    }
    sendResponse({ success: true });
    return true;
  }

  if (request.action === 'loadScreenshot') {
    const ed = editors[request.targetId];
    if (!ed) {
      sendResponse({ success: false });
      return true;
    }
    if (ed.ready) {
      chrome.runtime.sendMessage({
        action: 'loadScreenshot',
        targetId: request.targetId,
        dataUrl: request.dataUrl,
        format: request.format
      });
    } else {
      ed.pending = { dataUrl: request.dataUrl, format: request.format };
    }
    sendResponse({ success: true });
    return true;
  }

  if (request.action === 'captureRegion') {
    if (!fromContentScript(sender)) return false;
    const fmt = request.format || 'png';
    captureAndSendRegion(request.region, request.dims, sender.tab.id, fmt)
      .then(dataUrl => sendResponse({ success: true, dataUrl }))
      .catch(err => sendResponse({ success: false, error: err.message }));
    return true;
  }

  if (request.action === 'captureSegment') {
    if (!fromContentScript(sender)) return false;
    captureSegment(request.x, request.y, sender.tab.id)
      .then(dataUrl => sendResponse({ success: true, dataUrl }))
      .catch(err => sendResponse({ success: false, error: err.message }));
    return true;
  }

  if (request.action === 'stitchAndCrop') {
    stitchAndCropRegion(request.segments, request.dims, request.region)
      .then(dataUrl => sendResponse({ success: true, dataUrl }))
      .catch(err => sendResponse({ success: false, error: err.message }));
    return true;
  }

  if (request.action === 'colorPicked') {
    if (!fromContentScript(sender)) return false;
    const windowId = sender.tab ? sender.tab.windowId : undefined;
    saveColorToHistory(request.color)
      .then(() => reopenPopup(windowId))
      .then(() => sendResponse({ success: true }))
      .catch(err => sendResponse({ success: false, error: err.message }));
    return true;
  }

  if (request.action === 'responsive:allowFrames') {
    // Only the Responsive Preview page itself may relax framing headers, and only for its own tab
    if (!fromExtensionPage(sender, 'responsive.html') || !sender.tab) {
      sendResponse({ success: false, error: 'Not allowed' });
      return false;
    }
    allowFramesInTab(sender.tab.id)
      .then(() => sendResponse({ success: true }))
      .catch(err => sendResponse({ success: false, error: err.message }));
    return true;
  }

  if (request.action === 'captureViewport') {
    // Capture the window the request came from (content script tab or the preview page's tab)
    const winId = sender.tab ? sender.tab.windowId : null;
    captureVisibleTabAsync(winId, { format: 'png' })
      .then(dataUrl => sendResponse({ success: true, dataUrl }))
      .catch(err => sendResponse({ success: false, error: err.message }));
    return true;
  }
});

function captureVisibleTabAsync(windowId, options) {
  return new Promise((resolve, reject) => {
    chrome.tabs.captureVisibleTab(windowId, options, (dataUrl) => {
      if (chrome.runtime.lastError) {
        reject(new Error(chrome.runtime.lastError.message));
      } else {
        resolve(dataUrl);
      }
    });
  });
}

function sendMessageToTabAsync(tabId, message) {
  return new Promise((resolve, reject) => {
    chrome.tabs.sendMessage(tabId, message, (response) => {
      if (chrome.runtime.lastError) {
        reject(new Error(chrome.runtime.lastError.message));
      } else {
        resolve(response);
      }
    });
  });
}

async function captureSegment(x, y, tabId) {
  await sendMessageToTabAsync(tabId, { action: 'scrollTo', x, y }).catch(() => {});
  await new Promise(r => setTimeout(r, 300));
  return captureVisibleTabAsync(null, { format: 'png' });
}

async function captureAndSendRegion(region, dims, tabId, format) {
  const fitsViewport = region.viewportX >= 0 && region.viewportY >= 0 &&
    (region.viewportX + region.width) <= dims.viewportWidth &&
    (region.viewportY + region.height) <= dims.viewportHeight;

  if (fitsViewport) {
    const dataUrl = await captureVisibleTabAsync(null, { format: 'png' });
    return cropImage(dataUrl, region.viewportX, region.viewportY, region.width, region.height, dims.devicePixelRatio || 1, format);
  }

  // The selection is bigger than (or outside) the viewport: scroll through only the part of the page
  // that the selection covers, capture each screenful and stitch them into one image of the selection.
  try {
    return await captureScrollingRegion(region, dims, tabId, format);
  } finally {
    if (dims.scrollX !== undefined && dims.scrollY !== undefined) {
      await sendMessageToTabAsync(tabId, { action: 'scrollTo', x: dims.scrollX, y: dims.scrollY }).catch(() => {});
    }
  }
}

async function captureScrollingRegion(region, dims, tabId, format) {
  const dpr = dims.devicePixelRatio || 1;
  const vw = dims.viewportWidth;
  const vh = dims.viewportHeight;
  const out = new OffscreenCanvas(Math.round(region.width * dpr), Math.round(region.height * dpr));
  const octx = out.getContext('2d');

  // Scroll positions that together cover the selection
  const ys = [];
  for (let y = region.y; y < region.y + region.height; y += vh) ys.push(y);
  const xs = [];
  for (let x = region.x; x < region.x + region.width; x += vw) xs.push(x);

  let lastCapture = 0;
  for (const y of ys) {
    for (const x of xs) {
      const resp = await sendMessageToTabAsync(tabId, { action: 'scrollTo', x, y }).catch(() => null);
      const sx = resp && typeof resp.scrollX === 'number' ? resp.scrollX : x;
      const sy = resp && typeof resp.scrollY === 'number' ? resp.scrollY : y;
      // Wait for the page to repaint, and respect Chrome's limit of 2 captures per second
      const wait = Math.max(150, 550 - (Date.now() - lastCapture));
      await new Promise(r => setTimeout(r, wait));
      const dataUrl = await captureVisibleTabAsync(null, { format: 'png' });
      lastCapture = Date.now();
      const bitmap = await createImageBitmap(await (await fetch(dataUrl)).blob());
      // The screenful shows page area [sx, sx+vw) x [sy, sy+vh); place it relative to the selection
      octx.drawImage(bitmap, Math.round((sx - region.x) * dpr), Math.round((sy - region.y) * dpr));
    }
  }

  const mime = mimeFromFormat(format);
  if (format === 'svg') {
    const pngBlob = await out.convertToBlob({ type: 'image/png' });
    return rasterToSvgDataUrl(await blobToDataUrl(pngBlob));
  }
  const blob = await out.convertToBlob({ type: mime, quality: format === 'jpg' ? 0.9 : undefined });
  return blobToDataUrl(blob);
}

function blobToDataUrl(blob) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result);
    reader.onerror = reject;
    reader.readAsDataURL(blob);
  });
}

function mimeFromFormat(format) {
  if (format === 'jpg' || format === 'jpeg') return 'image/jpeg';
  if (format === 'webp') return 'image/webp';
  if (format === 'svg') return 'image/svg+xml';
  return 'image/png';
}

async function rasterToSvgDataUrl(dataUrl) {
  const resp = await fetch(dataUrl);
  const blob = await resp.blob();
  const bitmap = await createImageBitmap(blob);
  const w = bitmap.width;
  const h = bitmap.height;
  const svgString = `<?xml version="1.0" encoding="UTF-8"?>
<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" width="${w}" height="${h}">
  <image width="${w}" height="${h}" xlink:href="${dataUrl}"/>
</svg>`;
  const svgBlob = new Blob([svgString], { type: 'image/svg+xml' });
  const reader = new FileReader();
  return new Promise((resolve, reject) => {
    reader.onload = () => resolve(reader.result);
    reader.onerror = reject;
    reader.readAsDataURL(svgBlob);
  });
}

async function stitchAndCropRegion(segments, dims, region, format) {
  const dpr = dims.devicePixelRatio || 1;
  const fullWidth = dims.width * dpr;
  const fullHeight = dims.height * dpr;
  const mime = mimeFromFormat(format);

  const fullCanvas = new OffscreenCanvas(fullWidth, fullHeight);
  const ctx = fullCanvas.getContext('2d');

  for (const seg of segments) {
    const resp = await fetch(seg.dataUrl);
    const blob = await resp.blob();
    const bitmap = await createImageBitmap(blob);
    ctx.drawImage(bitmap, seg.x * dpr, seg.y * dpr);
  }

  const cropCanvas = new OffscreenCanvas(region.width * dpr, region.height * dpr);
  const cCtx = cropCanvas.getContext('2d');
  cCtx.drawImage(fullCanvas, region.x * dpr, region.y * dpr, region.width * dpr, region.height * dpr, 0, 0, region.width * dpr, region.height * dpr);

  if (format === 'svg') {
    const pngBlob = await cropCanvas.convertToBlob({ type: 'image/png' });
    const pngReader = new FileReader();
    const pngDataUrl = await new Promise((resolve, reject) => {
      pngReader.onload = () => resolve(pngReader.result);
      pngReader.onerror = reject;
      pngReader.readAsDataURL(pngBlob);
    });
    return rasterToSvgDataUrl(pngDataUrl);
  }

  const blob = await cropCanvas.convertToBlob({ type: mime, quality: format === 'jpg' ? 0.9 : undefined });
  const reader = new FileReader();
  return new Promise((resolve, reject) => {
    reader.onload = () => resolve(reader.result);
    reader.onerror = reject;
    reader.readAsDataURL(blob);
  });
}

async function cropImage(dataUrl, x, y, w, h, dpr, format) {
  const resp = await fetch(dataUrl);
  const blob = await resp.blob();
  const bitmap = await createImageBitmap(blob);

  const canvas = new OffscreenCanvas(w * dpr, h * dpr);
  const ctx = canvas.getContext('2d');
  ctx.drawImage(bitmap, x * dpr, y * dpr, w * dpr, h * dpr, 0, 0, w * dpr, h * dpr);

  if (format === 'svg') {
    const pngBlob = await canvas.convertToBlob({ type: 'image/png' });
    const pngReader = new FileReader();
    const pngDataUrl = await new Promise((resolve, reject) => {
      pngReader.onload = () => resolve(pngReader.result);
      pngReader.onerror = reject;
      pngReader.readAsDataURL(pngBlob);
    });
    return rasterToSvgDataUrl(pngDataUrl);
  }

  const mime = mimeFromFormat(format);
  const croppedBlob = await canvas.convertToBlob({ type: mime, quality: format === 'jpg' ? 0.9 : undefined });
  const reader = new FileReader();
  return new Promise((resolve, reject) => {
    reader.onload = () => resolve(reader.result);
    reader.onerror = reject;
    reader.readAsDataURL(croppedBlob);
  });
}

// ===== GOOGLE SIGN-IN =====

let googleSignInRunning = null;

function signInWithGoogleInBackground(sender) {
  if (typeof SiteAuth === 'undefined') {
    return Promise.resolve({ success: false, error: 'Sign-in is not available. Please reload the extension.' });
  }
  // A second click while the Google window is open reuses the same sign-in
  if (googleSignInRunning) return googleSignInRunning;
  const windowId = sender && sender.tab ? sender.tab.windowId : undefined;
  // The screenshot editor and the recorder stay open during sign-in and show the result themselves
  const fromPopup = fromExtensionPage(sender, 'popup.html');
  googleSignInRunning = chrome.storage.local.remove('authError')
    .then(() => SiteAuth.signInWithGoogle())
    .then(
      () => ({ success: true }),
      err => {
        const message = (err && err.message) || 'Google sign-in failed. Please try again.';
        if (!fromPopup) return { success: false, error: message };
        // The popup has usually closed by now; it shows this message the next time it opens
        return chrome.storage.local.set({ authError: message }).then(() => ({ success: false, error: message }));
      })
    .then(result => {
      googleSignInRunning = null;
      if (!fromPopup) {
        if (windowId === undefined) return result;
        return chrome.windows.update(windowId, { focused: true }).then(() => result, () => result);
      }
      // Bring the popup back so the user lands in the extension, signed in (or sees the error)
      return reopenPopup(windowId).catch(function() {}).then(() => result);
    });
  return googleSignInRunning;
}

// Whether the person is signed in. If not, openSignIn opens the popup on its sign-in page.
async function canCopy(openSignIn, windowId) {
  if (typeof SITEDNA_CONFIG !== 'undefined' && SITEDNA_CONFIG.SIGN_IN_REQUIRED === false) return true;
  let session = null;
  try { session = await SiteAuth.getSession(); } catch (e) { /* counts as signed out */ }
  if (session) return true;
  if (openSignIn) {
    await chrome.storage.local.set({ signInRequested: true });
    await reopenPopup(windowId);
  }
  return false;
}

// ===== COLOR PICKER HISTORY =====

const COLOR_HISTORY_LIMIT = 20; // the oldest colors drop off; popup.js shows the same limit

async function saveColorToHistory(color) {
  if (!color || !color.hex) return;
  const entry = { hex: color.hex, rgb: color.rgb || '', time: Date.now() };
  const stored = await chrome.storage.local.get({ colorHistory: [] });
  const history = (stored.colorHistory || []).filter(c => c.hex.toLowerCase() !== entry.hex.toLowerCase());
  history.unshift(entry);
  if (history.length > COLOR_HISTORY_LIMIT) history.length = COLOR_HISTORY_LIMIT;
  await chrome.storage.local.set({
    colorHistory: history,
    lastPickedColor: entry,
    // The popup copies this again on open (in case the page blocked the copy) and clears it
    pendingColorCopy: entry.hex,
    // Ask the popup to open on the Colors tab (one-shot; the popup clears it)
    popupOpenTab: 'colorpicker'
  });
}

async function reopenPopup(windowId) {
  // chrome.action.openPopup is available to all extensions from Chrome 127.
  // It opens the popup for the active tab of the given window, so the user's page stays selected.
  if (chrome.action && typeof chrome.action.openPopup === 'function') {
    try {
      await chrome.action.openPopup(windowId !== undefined ? { windowId } : undefined);
      return;
    } catch (err) {
      console.log('[colorPicked] openPopup failed:', err && err.message);
    }
  }
  // Fallback for older Chrome: show a badge so the user knows to click the icon
  try {
    await chrome.action.setBadgeBackgroundColor({ color: '#22c55e' });
    await chrome.action.setBadgeText({ text: '1' });
  } catch (e) {}
}

// ===== RESPONSIVE PREVIEW =====
// The preview page shows sites in iframes. Many sites forbid framing with X-Frame-Options or
// CSP frame-ancestors, so those headers are removed, but only:
//  - for sub-frames inside the tab that shows responsive.html (the rule is keyed by tab id),
//  - while that tab still shows the preview (the rule is removed as soon as it navigates away
//    or closes),
//  - and only when the user has granted host access (declarativeNetRequestWithHostAccess).

const PREVIEW_URL = chrome.runtime.getURL('responsive.html');

async function allowFramesInTab(tabId) {
  if (!tabId || !chrome.declarativeNetRequest) return;
  await chrome.declarativeNetRequest.updateSessionRules({
    removeRuleIds: [tabId],
    addRules: [{
      id: tabId,
      priority: 1,
      action: {
        type: 'modifyHeaders',
        responseHeaders: [
          { header: 'x-frame-options', operation: 'remove' },
          { header: 'content-security-policy', operation: 'remove' }
        ]
      },
      condition: { tabIds: [tabId], resourceTypes: ['sub_frame'] }
    }]
  });
}

function removeFrameRule(tabId) {
  if (!chrome.declarativeNetRequest) return;
  chrome.declarativeNetRequest.updateSessionRules({ removeRuleIds: [tabId] }).catch(function() {});
}

chrome.tabs.onRemoved.addListener(function(tabId) {
  removeFrameRule(tabId);
});

// A tab that leaves the preview page (the user typed another address in it) loses the rule.
chrome.tabs.onUpdated.addListener(function(tabId, changeInfo) {
  if (changeInfo.url && changeInfo.url.indexOf(PREVIEW_URL) !== 0) removeFrameRule(tabId);
});

// ===== KEYBOARD SHORTCUTS =====

const PAGE_SCRIPTS = ['copy-gate.js', 'design-tools.js', 'font-finder.js', 'page-tools.js', 'insights-core.js', 'page-insights.js', 'content.js'];

async function ensurePageScripts(tabId) {
  try {
    const r = await sendMessageToTabAsync(tabId, { action: 'ping' });
    if (r && r.success) return true;
  } catch (e) { /* not injected yet */ }
  try {
    await chrome.scripting.executeScript({ target: { tabId: tabId }, files: PAGE_SCRIPTS });
    return true;
  } catch (e) {
    return false;
  }
}

chrome.commands.onCommand.addListener(async function(command, tab) {
  if (!tab || !tab.id || !/^https?:/.test(tab.url || '')) return;
  if (!(await ensurePageScripts(tab.id))) return;
  try {
    if (command === 'toggle-color-picker') {
      const st = await sendMessageToTabAsync(tab.id, { action: 'getPickerState' });
      await sendMessageToTabAsync(tab.id, { action: st && st.active ? 'disableColorPicker' : 'enableColorPicker' });
    } else if (command === 'toggle-font-identifier') {
      const st = await sendMessageToTabAsync(tab.id, { action: 'getFontFinderState' });
      await sendMessageToTabAsync(tab.id, { action: st && st.active ? 'disableFontFinder' : 'enableFontFinder' });
    } else if (command === 'capture-visible') {
      const dataUrl = await captureVisibleTabAsync(tab.windowId, { format: 'png' });
      await sendMessageToTabAsync(tab.id, { action: 'pt:openEditor', dataUrl: dataUrl, format: 'png' });
    } else if (command === 'element-screenshot') {
      await sendMessageToTabAsync(tab.id, { action: 'pt:start', mode: 'element-shot', format: 'png', toggle: true });
    } else if (command === 'toggle-ruler') {
      await sendMessageToTabAsync(tab.id, { action: 'pt:start', mode: 'ruler', toggle: true });
    } else if (command === 'toggle-edit-page') {
      await sendMessageToTabAsync(tab.id, { action: 'pt:start', mode: 'edit', toggle: true });
    } else if (command === 'copy-element-code') {
      await sendMessageToTabAsync(tab.id, { action: 'pt:start', mode: 'copy-code', toggle: true });
    }
  } catch (err) {
    console.log('[command] ' + command + ' failed:', err && err.message);
  }
});
