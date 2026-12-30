// Content script - runs in every page and extracts data on demand

chrome.runtime.onMessage.addListener((request, sender, sendResponse) => {
  if (request.action === 'ping') {
    sendResponse({ success: true });
    return true;
  }
  if (request.action === 'extractDesignSystem') {
    try {
      const data = extractDesignSystem();
      sendResponse({ success: true, data: data });
    } catch (err) {
      sendResponse({ success: false, error: err.message });
    }
  } else if (request.action === 'extractImages') {
    try {
      const data = extractImages();
      sendResponse({ success: true, data: data });
    } catch (err) {
      sendResponse({ success: false, error: err.message });
    }
  } else if (request.action === 'enableInspector') {
    try {
      enableInspector();
      sendResponse({ success: true });
    } catch (err) {
      sendResponse({ success: false, error: err.message });
    }
  } else if (request.action === 'disableInspector') {
    try {
      disableInspector();
      sendResponse({ success: true });
    } catch (err) {
      sendResponse({ success: false, error: err.message });
    }
  } else if (request.action === 'getInspectorState') {
    sendResponse({ success: true, active: inspectorActive, css: lastPickedCSS || '' });
  } else if (request.action === 'getPageDimensions') {
    const body = document.body;
    const html = document.documentElement;
    sendResponse({
      success: true,
      width: Math.max(body.scrollWidth, body.offsetWidth, html.scrollWidth, html.offsetWidth, html.clientWidth),
      height: Math.max(body.scrollHeight, body.offsetHeight, html.scrollHeight, html.offsetHeight, html.clientHeight),
      viewportWidth: window.innerWidth,
      viewportHeight: window.innerHeight,
      devicePixelRatio: window.devicePixelRatio || 1
    });
  } else if (request.action === 'scrollTo') {
    window.scrollTo(request.x, request.y);
    // Report where the page actually ended up (it stops at the bottom/right edge)
    sendResponse({ success: true, scrollX: window.scrollX, scrollY: window.scrollY });
  } else if (request.action === 'startRegionSelect') {
    startRegionSelector(request.format || 'png');
    sendResponse({ success: true });
  } else if (request.action === 'stopRegionSelect') {
    stopRegionSelector();
    sendResponse({ success: true });
  } else if (request.action === 'enableColorPicker') {
    enableColorPicker().then(function() {
      sendResponse({ success: true, active: colorPickerActive });
    }).catch(function(err) {
      sendResponse({ success: false, error: err.message });
    });
    return true;
  } else if (request.action === 'disableColorPicker') {
    try {
      disableColorPicker();
      sendResponse({ success: true, active: false });
    } catch (err) {
      sendResponse({ success: false, error: err.message });
    }
  } else if (request.action === 'getPickedColor') {
    sendResponse({ success: true, color: lastPickedColor || null });
  } else if (request.action === 'getPickerState') {
    sendResponse({ success: true, active: colorPickerActive });
  } else if (request.action === 'enableFontFinder') {
    if (!globalThis.dsaFontFinder) {
      sendResponse({ success: false, error: 'Font identifier not loaded' });
      return true;
    }
    // Only one hover tool at a time
    disableInspector();
    disableColorPicker();
    globalThis.dsaFontFinder.enable();
    sendResponse(Object.assign({ success: true }, globalThis.dsaFontFinder.getState()));
  } else if (request.action === 'disableFontFinder') {
    if (globalThis.dsaFontFinder) globalThis.dsaFontFinder.disable();
    sendResponse({ success: true, active: false });
  } else if (request.action === 'getFontFinderState') {
    var ffState = globalThis.dsaFontFinder ? globalThis.dsaFontFinder.getState() : { active: false, font: null };
    sendResponse(Object.assign({ success: true }, ffState));
  }
  return true; // Keep channel open for async
});

// ===== ELEMENT INSPECTOR =====

let inspectorActive = false;
let inspectorHighlight = null;
let inspectorTooltip = null;
let inspectorFrameStyle = null;
let lastHoveredElement = null;
let lastPickedCSS = '';

const INSPECTOR_IGNORED = ['html', 'body', 'head', 'script', 'style', 'meta', 'link'];
const INSPECTOR_FRAMES = ['iframe', 'object', 'embed']; // embedded content with its own mouse and keyboard events

function createInspectorTooltip() {
  if (inspectorTooltip) return;

  const tooltip = document.createElement('div');
  tooltip.id = 'dsa-inspector-tooltip';
  tooltip.style.cssText = [
    'position:absolute',
    'z-index:2147483647',
    'background:#0f172a',
    'color:#f8fafc',
    'border:1px solid #334155',
    'border-radius:10px',
    'padding:12px',
    'font-family:"Segoe UI",system-ui,sans-serif',
    'font-size:12px',
    'line-height:1.5',
    'max-width:320px',
    'box-shadow:0 10px 30px rgba(0,0,0,0.3)',
    'pointer-events:auto',
    'display:none',
    'overflow:hidden'
  ].join(';');

  const header = document.createElement('div');
  header.style.cssText = 'display:flex;justify-content:space-between;align-items:center;margin-bottom:8px;gap:8px;';

  const title = document.createElement('span');
  title.textContent = 'Element Styles';
  title.style.cssText = 'font-weight:700;font-size:13px;color:#fff;';

  const copyBtn = document.createElement('button');
  copyBtn.textContent = 'Copy CSS';
  copyBtn.style.cssText = 'padding:3px 8px;background:#fff;color:#0f172a;border:none;border-radius:4px;font-size:11px;font-weight:600;cursor:pointer;flex-shrink:0;';
  copyBtn.addEventListener('click', function(e) {
    if (!e.isTrusted) return;
    e.stopPropagation();
    const css = lastPickedCSS;
    if (!css) return;
    const note = function(msg) {
      copyBtn.textContent = msg;
      setTimeout(function() { copyBtn.textContent = 'Copy CSS'; }, 2500);
    };
    CopyGate.check(true, function(signedIn) {
      if (!signedIn) { note('Sign in to copy'); return; }
      copyFromPage(css).then(function(copied) {
        if (!copied) { note('Could not copy'); return; }
        // Copying is the end of the job, like picking a color
        disableInspector();
        showPickerToast('CSS copied!');
      });
    });
  });

  header.appendChild(title);
  header.appendChild(copyBtn);
  tooltip.appendChild(header);

  const content = document.createElement('pre');
  content.id = 'dsa-inspector-content';
  content.style.cssText = 'margin:0;padding:8px;background:#1e293b;border-radius:6px;font-family:"SF Mono",Monaco,monospace;font-size:11px;color:#cbd5e1;white-space:pre-wrap;word-break:break-all;max-height:240px;overflow-y:auto;';
  tooltip.appendChild(content);

  document.body.appendChild(tooltip);
  inspectorTooltip = tooltip;
}

function createInspectorHighlight() {
  if (inspectorHighlight) return;
  const el = document.createElement('div');
  el.id = 'dsa-inspector-highlight';
  el.style.cssText = [
    'position:absolute',
    'z-index:2147483646',
    'pointer-events:none',
    'box-sizing:border-box',
    'border:2px dashed #38bdf8',
    'background:rgba(56,189,248,0.08)',
    'border-radius:4px',
    'display:none',
    'transition:all 0.08s ease-out'
  ].join(';');
  document.body.appendChild(el);
  inspectorHighlight = el;

  // Mouse events inside a frame never reach this page, so a right-click there would do nothing.
  // Letting the mouse through frames makes them arrive; inspectorFrameAt() finds the frame again.
  inspectorFrameStyle = document.createElement('style');
  inspectorFrameStyle.id = 'dsa-inspector-frames';
  inspectorFrameStyle.textContent = INSPECTOR_FRAMES.join(',') + '{pointer-events:none!important}';
  document.head.appendChild(inspectorFrameStyle);
}

// The frame inside el at this point of the window, if any
function inspectorFrameAt(el, x, y) {
  return Array.from(el.querySelectorAll(INSPECTOR_FRAMES.join(','))).find(function(frame) {
    const rect = frame.getBoundingClientRect();
    return x >= rect.left && x < rect.right && y >= rect.top && y < rect.bottom;
  });
}

function removeInspectorElements() {
  if (inspectorFrameStyle) {
    inspectorFrameStyle.remove();
    inspectorFrameStyle = null;
  }
  if (inspectorHighlight) {
    inspectorHighlight.remove();
    inspectorHighlight = null;
  }
  if (inspectorTooltip) {
    inspectorTooltip.remove();
    inspectorTooltip = null;
  }
}

function getSimpleSelector(el) {
  if (el.id) return '#' + el.id;
  let sel = el.tagName.toLowerCase();
  if (el.className && typeof el.className === 'string') {
    const cls = el.className.split(/\s+/).filter(function(c) { return c && !c.startsWith('dsa-inspector'); }).join('.');
    if (cls) sel += '.' + cls;
  }
  return sel;
}

function extractElementStyles(el) {
  const computed = window.getComputedStyle(el);
  const props = [
    'display', 'position', 'top', 'right', 'bottom', 'left',
    'width', 'height', 'min-width', 'min-height', 'max-width', 'max-height',
    'background-color', 'background-image', 'color',
    'font-family', 'font-size', 'font-weight', 'font-style', 'line-height', 'letter-spacing', 'text-align',
    'padding', 'padding-top', 'padding-right', 'padding-bottom', 'padding-left',
    'margin', 'margin-top', 'margin-right', 'margin-bottom', 'margin-left',
    'border', 'border-width', 'border-style', 'border-color', 'border-radius',
    'box-shadow', 'text-shadow',
    'opacity', 'overflow', 'z-index',
    'flex-direction', 'justify-content', 'align-items', 'gap',
    'grid-template-columns', 'grid-gap'
  ];

  var css = '/* ' + getSimpleSelector(el) + ' */\n';
  css += getSimpleSelector(el) + ' {\n';
  props.forEach(function(p) {
    var val = computed.getPropertyValue(p);
    if (val && val !== 'none' && val !== 'auto' && val !== 'normal' && val !== '0px' && val !== 'rgba(0, 0, 0, 0)' && val !== 'transparent') {
      css += '  ' + p + ': ' + val + ';\n';
    }
  });
  css += '}';
  return css;
}

function updateInspectorHighlight(el) {
  if (!inspectorHighlight) return;
  const rect = el.getBoundingClientRect();
  const scrollX = window.scrollX || window.pageXOffset;
  const scrollY = window.scrollY || window.pageYOffset;
  inspectorHighlight.style.display = 'block';
  inspectorHighlight.style.left = (rect.left + scrollX) + 'px';
  inspectorHighlight.style.top = (rect.top + scrollY) + 'px';
  inspectorHighlight.style.width = rect.width + 'px';
  inspectorHighlight.style.height = rect.height + 'px';
}

function updateInspectorTooltip(el) {
  if (!inspectorTooltip) return;
  const rect = el.getBoundingClientRect();
  const css = extractElementStyles(el);
  lastPickedCSS = css;
  const content = inspectorTooltip.querySelector('#dsa-inspector-content');
  if (content) content.textContent = css;

  // Position tooltip near element but keep inside viewport
  const tooltipRect = inspectorTooltip.getBoundingClientRect();
  let left = rect.right + 12;
  let top = rect.top;
  if (left + 320 > window.innerWidth) {
    left = rect.left - 332;
  }
  if (left < 0) left = 12;
  if (top + 300 > window.innerHeight) {
    top = window.innerHeight - 300;
  }
  if (top < 0) top = 12;

  inspectorTooltip.style.left = (left + window.scrollX) + 'px';
  inspectorTooltip.style.top = (top + window.scrollY) + 'px';
  inspectorTooltip.style.display = 'block';
}

function onInspectorHover(e) {
  if (!inspectorActive || !e.target || !e.target.querySelectorAll) return;
  const el = inspectorFrameAt(e.target, e.clientX, e.clientY) || e.target;
  if (el === lastHoveredElement || el === document.body || el === document.documentElement) return;
  if (el.id && (el.id === 'dsa-inspector-tooltip' || el.id === 'dsa-inspector-highlight')) return;
  if (INSPECTOR_IGNORED.indexOf(el.tagName.toLowerCase()) !== -1) return;
  if (el.closest && el.closest('#dsa-inspector-tooltip')) return;

  lastHoveredElement = el;
  updateInspectorHighlight(el);
  updateInspectorTooltip(el);
}

function onInspectorClick(e) {
  if (!e.isTrusted) return; // ignore clicks faked by page scripts
  if (!inspectorActive) return;
  if (e.target.closest && e.target.closest('#dsa-inspector-tooltip')) return;
  if (lastHoveredElement) {
    updateInspectorTooltip(lastHoveredElement);
    e.preventDefault();
    e.stopPropagation();
  }
}

function onInspectorScroll() {
  if (!inspectorActive || !lastHoveredElement) return;
  updateInspectorHighlight(lastHoveredElement);
  updateInspectorTooltip(lastHoveredElement);
}

function onInspectorKeyDown(e) {
  if (!e.isTrusted || !inspectorActive || e.key !== 'Escape') return;
  e.preventDefault();
  e.stopPropagation();
  disableInspector();
}

// Right-click stops inspecting, like Esc
function onInspectorContextMenu(e) {
  if (!e.isTrusted || !inspectorActive) return;
  e.preventDefault();
  e.stopPropagation();
  disableInspector();
}

// Some pages swallow the contextmenu event. The button itself then still counts, a moment later so
// that a contextmenu event that does arrive can hide the browser's menu first.
function onInspectorPointerUp(e) {
  if (!e.isTrusted || !inspectorActive || e.button !== 2) return;
  setTimeout(disableInspector, 50);
}

// Selected text copied with the keyboard, for example one line of the styles
function onInspectorCopy(e) {
  if (!e.isTrusted || !inspectorActive || !String(window.getSelection() || '')) return;
  // The browser reads the selection after this event, so the box has to stay until then
  setTimeout(disableInspector, 0);
}

function enableInspector() {
  if (inspectorActive) return;
  if (globalThis.dsaFontFinder) globalThis.dsaFontFinder.disable();
  inspectorActive = true;
  // Keys typed in a frame don't reach this page either, so take the keyboard back for Esc
  const focused = document.activeElement;
  if (focused && INSPECTOR_FRAMES.indexOf(focused.tagName.toLowerCase()) !== -1) focused.blur();
  createInspectorHighlight();
  createInspectorTooltip();
  document.addEventListener('mouseover', onInspectorHover, true);
  document.addEventListener('mousemove', onInspectorHover, true);
  document.addEventListener('click', onInspectorClick, true);
  // On window, to come before the page's own handlers
  window.addEventListener('keydown', onInspectorKeyDown, true);
  window.addEventListener('contextmenu', onInspectorContextMenu, true);
  window.addEventListener('pointerup', onInspectorPointerUp, true);
  document.addEventListener('copy', onInspectorCopy, true);
  window.addEventListener('scroll', onInspectorScroll, true);
}

function disableInspector() {
  if (!inspectorActive) return;
  inspectorActive = false;
  lastHoveredElement = null;
  document.removeEventListener('mouseover', onInspectorHover, true);
  document.removeEventListener('mousemove', onInspectorHover, true);
  document.removeEventListener('click', onInspectorClick, true);
  window.removeEventListener('keydown', onInspectorKeyDown, true);
  window.removeEventListener('contextmenu', onInspectorContextMenu, true);
  window.removeEventListener('pointerup', onInspectorPointerUp, true);
  document.removeEventListener('copy', onInspectorCopy, true);
  window.removeEventListener('scroll', onInspectorScroll, true);
  removeInspectorElements();
}

// ===== REGION SELECTOR =====

let regionSelectorActive = false;
let regionOverlay = null;
let regionStartX = 0, regionStartY = 0;
let regionRect = null;
let regionFormat = 'png';
let regionAdjustMode = false;
let regionDrag = null;

const REGION_HANDLE_DIRS = ['nw', 'n', 'ne', 'e', 'se', 's', 'sw', 'w'];
const REGION_MIN_SIZE = 10;

function createRegionOverlay() {
  if (regionOverlay) return;

  // Container holds all panels + label (no clip-path needed)
  const container = document.createElement('div');
  container.id = 'dsa-region-container';
  container.style.cssText = [
    'position:fixed',
    'z-index:2147483647',
    'top:0',
    'left:0',
    'width:100%',
    'height:100%',
    'cursor:crosshair',
    'pointer-events:auto'
  ].join(';');

  // Create 4 blur/dark panels that frame the selection
  const panelBase = [
    'position:absolute',
    'background:rgba(0,0,0,0.4)',
    'backdrop-filter:blur(4px)'
  ].join(';');

  for (const id of ['dsa-panel-top', 'dsa-panel-bottom', 'dsa-panel-left', 'dsa-panel-right']) {
    const panel = document.createElement('div');
    panel.id = id;
    panel.style.cssText = panelBase;
    container.appendChild(panel);
  }

  const label = document.createElement('div');
  label.id = 'dsa-region-label';
  label.textContent = 'Click and drag to select a region';
  label.style.cssText = [
    'position:absolute',
    'top:50%',
    'left:50%',
    'transform:translate(-50%,-50%)',
    'color:#fff',
    'font-family:system-ui,sans-serif',
    'font-size:18px',
    'font-weight:600',
    'text-shadow:0 2px 8px rgba(0,0,0,0.5)',
    'pointer-events:none',
    'text-align:center',
    'line-height:1.4'
  ].join(';');
  container.appendChild(label);
  document.body.appendChild(container);

  // Selection border — sits in the clear gap between panels
  const border = document.createElement('div');
  border.id = 'dsa-region-border';
  border.style.cssText = [
    'position:fixed',
    'z-index:2147483648',
    'border:2px dashed #fff',
    'border-radius:4px',
    'display:none',
    'pointer-events:none',
    'box-sizing:border-box'
  ].join(';');

  const info = document.createElement('div');
  info.id = 'dsa-region-size';
  info.style.cssText = [
    'position:absolute',
    'bottom:-28px',
    'left:0',
    'background:#0f172a',
    'color:#f8fafc',
    'padding:3px 10px',
    'border-radius:4px',
    'font-family:monospace',
    'font-size:12px',
    'white-space:nowrap',
    'pointer-events:none'
  ].join(';');
  border.appendChild(info);
  document.body.appendChild(border);

  const handleCursors = {
    nw: 'nwse-resize', se: 'nwse-resize',
    ne: 'nesw-resize', sw: 'nesw-resize',
    n: 'ns-resize', s: 'ns-resize',
    e: 'ew-resize', w: 'ew-resize'
  };
  const handlePositions = {
    nw: 'left:-8px;top:-8px;',
    n: 'left:50%;margin-left:-7px;top:-8px;',
    ne: 'right:-8px;top:-8px;',
    e: 'right:-8px;top:50%;margin-top:-7px;',
    se: 'right:-8px;bottom:-8px;',
    s: 'left:50%;margin-left:-7px;bottom:-8px;',
    sw: 'left:-8px;bottom:-8px;',
    w: 'left:-8px;top:50%;margin-top:-7px;'
  };

  for (const dir of REGION_HANDLE_DIRS) {
    const handle = document.createElement('div');
    handle.className = 'dsa-region-handle';
    handle.style.cssText = [
      'display:none',
      'position:absolute',
      handlePositions[dir],
      'width:14px',
      'height:14px',
      'background:#ffffff',
      'border:1.5px solid #0f172a',
      'border-radius:2px',
      'box-shadow:0 1px 3px rgba(0,0,0,0.35)',
      'pointer-events:auto',
      'cursor:' + handleCursors[dir],
      'z-index:2147483649'
    ].join(';');
    handle.addEventListener('mousedown', function(e) {
      e.preventDefault();
      e.stopPropagation();
      startRegionResize(dir, e);
    });
    border.appendChild(handle);
  }

  const actions = document.createElement('div');
  actions.id = 'dsa-region-actions';
  actions.style.cssText = 'position:absolute;right:0;display:none;gap:8px;pointer-events:auto;z-index:2147483649;';

  const captureBtn = document.createElement('button');
  captureBtn.id = 'dsa-region-capture';
  captureBtn.textContent = 'Capture';
  captureBtn.style.cssText = 'padding:6px 16px;background:#7c3aed;color:#fff;border:1px solid #7c3aed;border-radius:8px;font-family:system-ui,sans-serif;font-size:12px;font-weight:600;cursor:pointer;';
  captureBtn.addEventListener('mousedown', function(e) { e.stopPropagation(); });
  captureBtn.addEventListener('click', function(e) {
    if (!e.isTrusted) return;
    e.stopPropagation();
    confirmRegionCapture();
  });

  const cancelBtn = document.createElement('button');
  cancelBtn.id = 'dsa-region-cancel';
  cancelBtn.textContent = '×';
  cancelBtn.title = 'Cancel (Esc or right-click)';
  cancelBtn.style.cssText = 'padding:6px 10px;background:#ffffff;color:#0f172a;border:1px solid #cbd5e1;border-radius:8px;font-family:system-ui,sans-serif;font-size:12px;font-weight:600;cursor:pointer;line-height:1;';
  cancelBtn.addEventListener('mousedown', function(e) { e.stopPropagation(); });
  cancelBtn.addEventListener('click', function(e) {
    e.stopPropagation();
    stopRegionSelector();
  });

  actions.appendChild(captureBtn);
  actions.appendChild(cancelBtn);
  border.appendChild(actions);

  regionOverlay = { container, border };
}

function removeRegionOverlay() {
  if (regionOverlay) {
    regionOverlay.container.remove();
    regionOverlay.border.remove();
    regionOverlay = null;
  }
}

// Region coordinates (regionRect, regionStartX/Y) are PAGE coordinates, so a selection can
// extend past the visible area. They are converted to viewport coordinates only for drawing.
const REGION_EDGE = 48;         // px from the viewport edge where auto-scroll starts
const REGION_SCROLL_MAX = 28;   // max auto-scroll speed in px per frame
let regionMouse = null;         // last mouse position (viewport coordinates)
let regionAutoScrollId = null;

function regionDocSize() {
  return {
    width: Math.max(document.body.scrollWidth, document.documentElement.scrollWidth, document.documentElement.clientWidth),
    height: Math.max(document.body.scrollHeight, document.documentElement.scrollHeight, document.documentElement.clientHeight)
  };
}

function toPagePoint(clientX, clientY) {
  return { x: clientX + window.scrollX, y: clientY + window.scrollY };
}

function pointInRegion(clientX, clientY) {
  if (!regionRect) return false;
  const p = toPagePoint(clientX, clientY);
  return p.x >= regionRect.x && p.x <= regionRect.x + regionRect.width &&
    p.y >= regionRect.y && p.y <= regionRect.y + regionRect.height;
}

function updateOverlayPanels(x, y, w, h) {
  const c = regionOverlay?.container;
  if (!c) return;
  const iw = window.innerWidth;
  const ih = window.innerHeight;
  // Clamp the (viewport) selection to the screen so panels never get negative sizes
  const x1 = Math.max(0, Math.min(iw, x));
  const y1 = Math.max(0, Math.min(ih, y));
  const x2 = Math.max(0, Math.min(iw, x + w));
  const y2 = Math.max(0, Math.min(ih, y + h));
  const bg = 'background:rgba(0,0,0,0.4);backdrop-filter:blur(4px)';

  const top = c.querySelector('#dsa-panel-top');
  const bottom = c.querySelector('#dsa-panel-bottom');
  const left = c.querySelector('#dsa-panel-left');
  const right = c.querySelector('#dsa-panel-right');

  if (top)    top.style.cssText    = `position:absolute;top:0;left:0;width:100%;height:${y1}px;${bg}`;
  if (bottom) bottom.style.cssText = `position:absolute;top:${y2}px;left:0;width:100%;height:${ih - y2}px;${bg}`;
  if (left)   left.style.cssText   = `position:absolute;top:${y1}px;left:0;width:${x1}px;height:${y2 - y1}px;${bg}`;
  if (right)  right.style.cssText  = `position:absolute;top:${y1}px;left:${x2}px;width:${iw - x2}px;height:${y2 - y1}px;${bg}`;
}

function hideOverlayPanels() {
  const c = regionOverlay?.container;
  if (!c) return;
  for (const id of ['dsa-panel-top', 'dsa-panel-bottom', 'dsa-panel-left', 'dsa-panel-right']) {
    const p = c.querySelector('#' + id);
    if (p) p.style.cssText = 'position:absolute;display:none';
  }
}

function startRegionResize(dir, e) {
  const p = toPagePoint(e.clientX, e.clientY);
  regionDrag = {
    mode: 'resize',
    dir: dir,
    startX: p.x,
    startY: p.y,
    orig: { x: regionRect.x, y: regionRect.y, width: regionRect.width, height: regionRect.height }
  };
  regionMouse = { x: e.clientX, y: e.clientY };
  startRegionAutoScroll();
}

function onRegionMouseDown(e) {
  if (!e.isTrusted) return; // ignore clicks faked by page scripts
  if (!regionSelectorActive) return;
  if (e.button === 2) return; // right-click cancels, see onRegionContextMenu
  if (e.target.closest && (e.target.closest('.dsa-region-handle') || e.target.closest('#dsa-region-actions'))) return;
  regionMouse = { x: e.clientX, y: e.clientY };

  if (regionAdjustMode) {
    if (pointInRegion(e.clientX, e.clientY)) {
      const p = toPagePoint(e.clientX, e.clientY);
      regionDrag = {
        mode: 'move',
        startX: p.x,
        startY: p.y,
        orig: { x: regionRect.x, y: regionRect.y, width: regionRect.width, height: regionRect.height }
      };
      startRegionAutoScroll();
      e.preventDefault();
    }
    return;
  }

  e.preventDefault();
  const start = toPagePoint(e.clientX, e.clientY);
  regionStartX = start.x;
  regionStartY = start.y;
  regionRect = { x: start.x, y: start.y, width: 0, height: 0 };

  const label = document.getElementById('dsa-region-label');
  if (label) label.style.display = 'none';

  hideOverlayPanels();

  const border = document.getElementById('dsa-region-border');
  if (border) border.style.display = 'block';
  updateRegionVisuals();
  startRegionAutoScroll();
}

function handleRegionDrag(clientX, clientY) {
  const p = toPagePoint(clientX, clientY);
  const dx = p.x - regionDrag.startX;
  const dy = p.y - regionDrag.startY;
  const orig = regionDrag.orig;
  const doc = regionDocSize();

  if (regionDrag.mode === 'move') {
    const nx = Math.min(Math.max(0, orig.x + dx), Math.max(0, doc.width - orig.width));
    const ny = Math.min(Math.max(0, orig.y + dy), Math.max(0, doc.height - orig.height));
    regionRect = { x: nx, y: ny, width: orig.width, height: orig.height };
  } else {
    const dir = regionDrag.dir;
    let x = orig.x;
    let y = orig.y;
    let w = orig.width;
    let h = orig.height;

    if (dir.indexOf('e') !== -1) w = orig.width + dx;
    if (dir.indexOf('s') !== -1) h = orig.height + dy;
    if (dir.indexOf('w') !== -1) { x = orig.x + dx; w = orig.width - dx; }
    if (dir.indexOf('n') !== -1) { y = orig.y + dy; h = orig.height - dy; }

    if (w < REGION_MIN_SIZE) { w = REGION_MIN_SIZE; if (dir.indexOf('w') !== -1) x = orig.x + orig.width - REGION_MIN_SIZE; }
    if (h < REGION_MIN_SIZE) { h = REGION_MIN_SIZE; if (dir.indexOf('n') !== -1) y = orig.y + orig.height - REGION_MIN_SIZE; }
    if (x < 0) { w += x; x = 0; }
    if (y < 0) { h += y; y = 0; }
    if (x + w > doc.width) w = doc.width - x;
    if (y + h > doc.height) h = doc.height - y;
    if (w < REGION_MIN_SIZE) w = REGION_MIN_SIZE;
    if (h < REGION_MIN_SIZE) h = REGION_MIN_SIZE;

    regionRect = { x: x, y: y, width: w, height: h };
  }

  updateRegionVisuals();
}

function updateDrawnRegion(clientX, clientY) {
  const p = toPagePoint(clientX, clientY);
  const doc = regionDocSize();
  const px = Math.max(0, Math.min(doc.width, p.x));
  const py = Math.max(0, Math.min(doc.height, p.y));
  regionRect = {
    x: Math.min(regionStartX, px),
    y: Math.min(regionStartY, py),
    width: Math.abs(px - regionStartX),
    height: Math.abs(py - regionStartY)
  };
  updateRegionVisuals();
}

// True while the mouse button is held to draw, move or resize the selection
function regionPointerActive() {
  return !!regionDrag || (!regionAdjustMode && !!regionRect);
}

function onRegionMouseMove(e) {
  if (!regionSelectorActive) return;
  regionMouse = { x: e.clientX, y: e.clientY };

  if (regionDrag) {
    handleRegionDrag(e.clientX, e.clientY);
    return;
  }

  if (regionAdjustMode) {
    const c = regionOverlay ? regionOverlay.container : null;
    if (c && regionRect) c.style.cursor = pointInRegion(e.clientX, e.clientY) ? 'move' : 'default';
    return;
  }

  if (!regionRect) return;
  updateDrawnRegion(e.clientX, e.clientY);
}

// Scroll the page while the mouse is held near the viewport edge, so the selection can grow
// past what is visible. Runs every animation frame while drawing, moving or resizing.
function startRegionAutoScroll() {
  if (regionAutoScrollId) return;
  const step = function() {
    regionAutoScrollId = null;
    if (!regionSelectorActive || !regionMouse || !regionPointerActive()) return;
    const iw = window.innerWidth;
    const ih = window.innerHeight;
    const speed = function(dist) {
      return Math.ceil(REGION_SCROLL_MAX * Math.min(1, (REGION_EDGE - dist) / REGION_EDGE));
    };
    let sx = 0;
    let sy = 0;
    if (regionMouse.y > ih - REGION_EDGE) sy = speed(ih - regionMouse.y);
    else if (regionMouse.y < REGION_EDGE) sy = -speed(regionMouse.y);
    if (regionMouse.x > iw - REGION_EDGE) sx = speed(iw - regionMouse.x);
    else if (regionMouse.x < REGION_EDGE) sx = -speed(regionMouse.x);
    if (sx || sy) {
      const beforeX = window.scrollX;
      const beforeY = window.scrollY;
      window.scrollBy(sx, sy);
      if (window.scrollX !== beforeX || window.scrollY !== beforeY) {
        if (regionDrag) handleRegionDrag(regionMouse.x, regionMouse.y);
        else updateDrawnRegion(regionMouse.x, regionMouse.y);
      }
    }
    regionAutoScrollId = requestAnimationFrame(step);
  };
  regionAutoScrollId = requestAnimationFrame(step);
}

function stopRegionAutoScroll() {
  if (regionAutoScrollId) cancelAnimationFrame(regionAutoScrollId);
  regionAutoScrollId = null;
}

function onRegionScroll() {
  if (!regionSelectorActive || !regionRect) return;
  updateRegionVisuals();
}

function updateRegionVisuals() {
  if (!regionRect || !regionOverlay) return;
  // Convert page coordinates to viewport coordinates for drawing
  const x = regionRect.x - window.scrollX;
  const y = regionRect.y - window.scrollY;
  const w = regionRect.width;
  const h = regionRect.height;
  const ih = window.innerHeight;

  updateOverlayPanels(x, y, w, h);

  const border = regionOverlay.border;
  border.style.left = x + 'px';
  border.style.top = y + 'px';
  border.style.width = w + 'px';
  border.style.height = h + 'px';

  // Keep the size label and buttons on screen even when the selection is taller than the viewport
  const bottom = y + h;
  let rowTop;
  if (bottom + 48 <= ih) rowTop = bottom + 8;            // below the selection
  else if (y - 40 >= 0) rowTop = y - 40;                 // above the selection
  else rowTop = Math.min(bottom, ih) - 44;               // inside, at the bottom of the screen
  rowTop = Math.max(4, rowTop);

  const actions = border.querySelector('#dsa-region-actions');
  if (actions) {
    actions.style.top = (rowTop - y) + 'px';
    actions.style.bottom = 'auto';
  }

  const info = border.querySelector('#dsa-region-size');
  if (info) {
    info.style.top = (rowTop - y + 4) + 'px';
    info.style.bottom = 'auto';
    info.textContent = Math.round(w) + ' \u00d7 ' + Math.round(h) + (regionAdjustMode ? ' \u00b7 Enter to capture' : '');
  }
}

function enterAdjustMode() {
  regionAdjustMode = true;
  const border = regionOverlay ? regionOverlay.border : null;
  if (!border) return;
  border.querySelectorAll('.dsa-region-handle').forEach(function(h) { h.style.display = 'block'; });
  const actions = border.querySelector('#dsa-region-actions');
  if (actions) actions.style.display = 'flex';
  const c = regionOverlay.container;
  if (c) c.style.cursor = 'default';
  updateRegionVisuals();
}

async function confirmRegionCapture() {
  if (!regionRect) return;
  const r = {
    x: Math.round(regionRect.x),
    y: Math.round(regionRect.y),
    width: Math.round(regionRect.width),
    height: Math.round(regionRect.height)
  };
  const region = {
    x: r.x,
    y: r.y,
    width: r.width,
    height: r.height,
    viewportX: r.x - window.scrollX,
    viewportY: r.y - window.scrollY,
    viewportWidth: r.width,
    viewportHeight: r.height
  };

  const doc = regionDocSize();
  const dims = {
    width: doc.width,
    height: doc.height,
    viewportWidth: window.innerWidth,
    viewportHeight: window.innerHeight,
    devicePixelRatio: window.devicePixelRatio || 1,
    scrollX: window.scrollX,
    scrollY: window.scrollY
  };

  stopRegionSelector();
  // Let the overlay disappear before capture
  await new Promise(res => setTimeout(res, 100));

  try {
    const resp = await chrome.runtime.sendMessage({ action: 'captureRegion', region, dims, format: regionFormat });
    if (resp && resp.success && resp.dataUrl) {
      showRegionResult(resp.dataUrl, r.width, r.height, regionFormat);
    } else {
      showRegionToast('Capture failed: ' + (resp ? resp.error : 'No response'), 'error');
    }
  } catch (err) {
    showRegionToast('Capture failed: ' + err.message, 'error');
  }
}

function onRegionMouseUp(e) {
  if (!e.isTrusted) return; // ignore clicks faked by page scripts
  if (!regionSelectorActive || e.button === 2) return;

  if (regionDrag) {
    regionDrag = null;
    return;
  }

  if (regionAdjustMode) return;

  if (!regionRect || regionRect.width < 5 || regionRect.height < 5) {
    regionRect = null;
    return;
  }

  enterAdjustMode();
}

function showRegionResult(dataUrl, w, h, format) {
  chrome.runtime.sendMessage({ action: 'openEditor' }, function(response) {
    if (!response || !response.id) {
      showRegionToast('Could not open editor.', 'error');
      return;
    }
    chrome.runtime.sendMessage({
      action: 'loadScreenshot',
      targetId: response.id,
      dataUrl: dataUrl,
      format: format || 'png'
    }, function() {
      if (chrome.runtime.lastError) {
        showRegionToast('Could not send screenshot to editor.', 'error');
      } else {
        showRegionToast('Screenshot opened in editor.', 'success');
      }
    });
  });
}

function showRegionToast(msg, type) {
  const toast = document.createElement('div');
  toast.textContent = msg;
  toast.style.cssText = [
    'position:fixed',
    'top:24px',
    'left:50%',
    'transform:translateX(-50%)',
    'z-index:2147483647',
    'padding:' + (type === 'error' ? '10px 20px' : '10px 20px'),
    'background:' + (type === 'error' ? '#fef2f2' : '#f0fdf4'),
    'color:' + (type === 'error' ? '#991b1b' : '#166534'),
    'border-radius:' + (type === 'error' ? '8px' : '8px'),
    'font-family:system-ui,sans-serif',
    'font-size:14px',
    'font-weight:600',
    'box-shadow:0 4px 16px rgba(0,0,0,0.15)',
    'animation:dsaFadeIn 0.2s ease-out'
  ].join(';');
  document.body.appendChild(toast);
  setTimeout(function() { toast.remove(); }, 3000);
}

function showPickerToast(msg) {
  if (!document.getElementById('dsa-region-style')) {
    var style = document.createElement('style');
    style.id = 'dsa-region-style';
    style.textContent = '@keyframes dsaFadeIn { from { opacity:0; transform:translateX(-50%) translateY(16px); } to { opacity:1; transform:translateX(-50%) translateY(0); } }';
    document.head.appendChild(style);
  }
  const existing = document.getElementById('dsa-cp-toast');
  if (existing) existing.remove();

  const toast = document.createElement('div');
  toast.id = 'dsa-cp-toast';
  toast.textContent = msg;
  toast.style.cssText = [
    'position:fixed',
    'top:24px',
    'left:50%',
    'transform:translateX(-50%)',
    'z-index:2147483647',
    'padding:10px 20px',
    'background:#0f172a',
    'color:#f8fafc',
    'border:1px solid #334155',
    'border-radius:10px',
    'font-family:system-ui,sans-serif',
    'font-size:14px',
    'font-weight:600',
    'box-shadow:0 8px 32px rgba(0,0,0,0.3)',
    'animation:dsaFadeIn 0.2s ease-out'
  ].join(';');
  document.body.appendChild(toast);
  setTimeout(function() { toast.remove(); }, 2000);
}

function onRegionKeyDown(e) {
  if (!regionSelectorActive) return;
  if (e.key === 'Escape') {
    stopRegionSelector();
  } else if (e.key === 'Enter' && regionAdjustMode) {
    e.preventDefault();
    confirmRegionCapture();
  }
}

// Right-click cancels the selection, like Esc
function onRegionContextMenu(e) {
  if (!e.isTrusted || !regionSelectorActive) return;
  e.preventDefault();
  e.stopPropagation();
  stopRegionSelector();
}

function startRegionSelector(format) {
  if (regionSelectorActive) return;
  regionFormat = format || 'png';
  regionSelectorActive = true;
  regionRect = null;
  regionMouse = null;
  createRegionOverlay();
  window.addEventListener('scroll', onRegionScroll, true);
  document.addEventListener('mousedown', onRegionMouseDown, true);
  document.addEventListener('mousemove', onRegionMouseMove, true);
  document.addEventListener('mouseup', onRegionMouseUp, true);
  document.addEventListener('keydown', onRegionKeyDown, true);
  document.addEventListener('contextmenu', onRegionContextMenu, true);
}

function stopRegionSelector() {
  if (!regionSelectorActive) return;
  regionSelectorActive = false;
  regionAdjustMode = false;
  regionDrag = null;
  regionRect = null;
  regionMouse = null;
  stopRegionAutoScroll();
  window.removeEventListener('scroll', onRegionScroll, true);
  document.removeEventListener('mousedown', onRegionMouseDown, true);
  document.removeEventListener('mousemove', onRegionMouseMove, true);
  document.removeEventListener('mouseup', onRegionMouseUp, true);
  document.removeEventListener('keydown', onRegionKeyDown, true);
  document.removeEventListener('contextmenu', onRegionContextMenu, true);
  removeRegionOverlay();
}

// ===== COLOR PICKER (Pixel-level eyedropper) =====

let colorPickerActive = false;
let colorPickerTooltip = null;
let colorPickerCanvas = null;
let colorPickerCtx = null;
let lastPickedColor = null;
let colorHistory = [];

function createPickerTooltip() {
  if (colorPickerTooltip) return;
  const el = document.createElement('div');
  el.id = 'dsa-cp-tooltip';
  el.style.cssText = [
    'position:fixed',
    'z-index:2147483647',
    'background:#0f172a',
    'color:#f8fafc',
    'border:1px solid #334155',
    'border-radius:12px',
    'padding:12px',
    'font-family:"Segoe UI",system-ui,sans-serif',
    'font-size:12px',
    'box-shadow:0 10px 30px rgba(0,0,0,0.4)',
    'pointer-events:none',
    'display:none',
    'width:200px'
  ].join(';');

  // Inner: magnifier preview + color info
  el.innerHTML = '<div style="display:flex;align-items:center;gap:12px;">' +
    '<div id="dsa-cp-magnifier" style="width:44px;height:44px;border-radius:8px;border:2px solid #334155;overflow:hidden;flex-shrink:0;position:relative;">' +
      '<canvas id="dsa-cp-mag-canvas" width="44" height="44" style="display:block;image-rendering:pixelated"></canvas>' +
      '<div style="position:absolute;top:50%;left:50%;width:2px;height:2px;margin:-1px 0 0 -1px;background:rgba(255,255,255,0.8);border:1px solid rgba(0,0,0,0.4);border-radius:50%"></div>' +
    '</div>' +
    '<div style="flex:1;min-width:0;">' +
      '<div id="dsa-cp-hex" style="font-weight:700;font-family:monospace;font-size:15px;color:#fff">#000000</div>' +
      '<div id="dsa-cp-rgb" style="font-size:10px;color:#94a3b8;font-family:monospace;margin-top:1px;">rgb(0,0,0)</div>' +
    '</div>' +
  '</div>';

  document.body.appendChild(el);
  colorPickerTooltip = el;
}

function removePickerElements() {
  if (colorPickerTooltip) { colorPickerTooltip.remove(); colorPickerTooltip = null; }
  colorPickerCanvas = null;
  colorPickerCtx = null;
}

function toHex(color) {
  const ctx = document.createElement('canvas').getContext('2d');
  ctx.fillStyle = color;
  const normalized = ctx.fillStyle;
  if (normalized.charAt(0) === '#') return normalized;
  const rgb = normalized.match(/^rgba?\((\d+),\s*(\d+),\s*(\d+)/);
  if (!rgb) return color;
  const r = parseInt(rgb[1], 10);
  const g = parseInt(rgb[2], 10);
  const b = parseInt(rgb[3], 10);
  return '#' + ((1 << 24) + (r << 16) + (g << 8) + b).toString(16).slice(1);
}

function rgbToHex(r, g, b) {
  return '#' + ((1 << 24) + (r << 16) + (g << 8) + b).toString(16).slice(1);
}

function samplePixel(clientX, clientY) {
  if (!colorPickerCtx) return null;
  const dpr = window.devicePixelRatio || 1;
  const px = Math.round(clientX * dpr);
  const py = Math.round(clientY * dpr);

  // Constrain to canvas bounds
  const w = colorPickerCanvas.width;
  const h = colorPickerCanvas.height;
  if (px < 0 || py < 0 || px >= w || py >= h) return null;

  const data = colorPickerCtx.getImageData(px, py, 1, 1).data;
  return { r: data[0], g: data[1], b: data[2], hex: rgbToHex(data[0], data[1], data[2]) };
}

function updateMagnifier(clientX, clientY) {
  const magCanvas = document.getElementById('dsa-cp-mag-canvas');
  if (!magCanvas || !colorPickerCtx) return;
  const magCtx = magCanvas.getContext('2d');
  const dpr = window.devicePixelRatio || 1;
  const size = 11; // 11x11 pixel block
  const cx = Math.round(clientX * dpr);
  const cy = Math.round(clientY * dpr);
  const hw = Math.floor(size / 2);
  const sx = Math.max(0, cx - hw);
  const sy = Math.max(0, cy - hw);
  const sw = Math.min(size, colorPickerCanvas.width - sx);
  const sh = Math.min(size, colorPickerCanvas.height - sy);
  magCtx.imageSmoothingEnabled = false;
  magCtx.clearRect(0, 0, 44, 44);
  magCtx.drawImage(colorPickerCanvas, sx, sy, sw, sh, 0, 0, 44, 44);
}

function updatePickerTooltip(clientX, clientY, pixel) {
  if (!colorPickerTooltip || !pixel) {
    if (colorPickerTooltip) colorPickerTooltip.style.display = 'none';
    return;
  }
  document.getElementById('dsa-cp-hex').textContent = pixel.hex;
  document.getElementById('dsa-cp-rgb').textContent = 'rgb(' + pixel.r + ', ' + pixel.g + ', ' + pixel.b + ')';
  updateMagnifier(clientX, clientY);

  const tipW = 224;
  let left = clientX + 16;
  let top = clientY - 30;
  if (left + tipW > window.innerWidth - 8) left = clientX - tipW - 16;
  if (top < 8) top = 8;
  if (top + 80 > window.innerHeight) top = window.innerHeight - 88;
  colorPickerTooltip.style.left = left + 'px';
  colorPickerTooltip.style.top = top + 'px';
  colorPickerTooltip.style.display = 'block';
}

function onPickerMouseMove(e) {
  if (!colorPickerActive) return;
  const pixel = samplePixel(e.clientX, e.clientY);
  updatePickerTooltip(e.clientX, e.clientY, pixel);
}

// Resolves to whether the text was copied
function copyFromPage(text) {
  // execCommand is the most reliable way in content scripts
  var copied = false;
  var textarea = document.createElement('textarea');
  textarea.value = text;
  textarea.style.position = 'fixed';
  textarea.style.opacity = '0';
  textarea.style.zIndex = '-1';
  document.body.appendChild(textarea);
  textarea.focus();
  textarea.select();
  try {
    copied = document.execCommand('copy');
  } catch (err) {}
  document.body.removeChild(textarea);
  // Also try the async Clipboard API (works on pages where execCommand is blocked)
  if (navigator.clipboard && navigator.clipboard.writeText) {
    return navigator.clipboard.writeText(text).then(function() { return true; }, function() { return copied; });
  }
  return Promise.resolve(copied);
}

function onPickerClick(e) {
  if (!e.isTrusted) return; // ignore clicks faked by page scripts
  if (!colorPickerActive) return;
  // Ignore clicks on the tooltip and its children
  const tooltip = document.getElementById('dsa-cp-tooltip');
  if (tooltip && tooltip.contains(e.target)) return;
  if (e.target && e.target.closest && e.target.closest('#dsa-cp-tooltip')) return;
  const pixel = samplePixel(e.clientX, e.clientY);
  if (!pixel) return;

  // Picking is free; copying needs sign-in. The popup reopens on the Colors tab either way.
  CopyGate.check(false, function(signedIn) {
    if (signedIn) copyFromPage(pixel.hex);
    showPickerToast(signedIn ? 'Copied ' + pixel.hex + '!' : 'Picked ' + pixel.hex);
  });

  lastPickedColor = { hex: pixel.hex, rgb: 'rgb(' + pixel.r + ', ' + pixel.g + ', ' + pixel.b + ')', role: 'Pixel' };
  if (!colorHistory.find(function(c) { return c.hex === pixel.hex; })) {
    colorHistory.unshift(lastPickedColor);
    if (colorHistory.length > 20) colorHistory.pop();
  }

  // Tell the background to save the color to history and reopen the popup on the Colors tab
  try {
    chrome.runtime.sendMessage({ action: 'colorPicked', color: lastPickedColor }, function() {
      void chrome.runtime.lastError;
    });
  } catch (err) {}

  e.preventDefault();
  e.stopPropagation();
  // Auto-disable picker after picking a color so cursor is released
  disableColorPicker();
}

function onPickerKeyDown(e) {
  if (!colorPickerActive) return;
  if (e.key === 'Escape') {
    disableColorPicker();
  }
}

// Right-click cancels picking, like Esc
function onPickerContextMenu(e) {
  if (!e.isTrusted || !colorPickerActive) return;
  e.preventDefault();
  e.stopPropagation();
  disableColorPicker();
}

function onPickerScroll() {
  if (!colorPickerActive) return;
  // Re-capture viewport when user scrolls to keep pixel data in sync
  recaptureViewport();
}

async function recaptureViewport() {
  try {
    const resp = await chrome.runtime.sendMessage({ action: 'captureViewport' });
    if (!resp || !resp.success || !resp.dataUrl) return;
    const img = new Image();
    await new Promise(function(resolve, reject) {
      img.onload = resolve;
      img.onerror = reject;
      img.src = resp.dataUrl;
    });
    const canvas = document.createElement('canvas');
    canvas.width = img.width;
    canvas.height = img.height;
    const ctx = canvas.getContext('2d', { willReadFrequently: true });
    ctx.drawImage(img, 0, 0);
    colorPickerCanvas = canvas;
    colorPickerCtx = ctx;
  } catch (e) {
    // ignore
  }
}

async function enableColorPicker() {
  if (colorPickerActive) return;
  if (globalThis.dsaFontFinder) globalThis.dsaFontFinder.disable();

  // Capture the visible viewport via background
  let dataUrl;
  try {
    const resp = await chrome.runtime.sendMessage({ action: 'captureViewport' });
    if (!resp || !resp.success || !resp.dataUrl) throw new Error('Capture failed');
    dataUrl = resp.dataUrl;
  } catch (err) {
    console.error('Color picker: viewport capture failed', err);
    return;
  }

  // Draw screenshot onto a hidden canvas for pixel sampling
  const img = new Image();
  await new Promise(function(resolve, reject) {
    img.onload = resolve;
    img.onerror = reject;
    img.src = dataUrl;
  });

  const canvas = document.createElement('canvas');
  canvas.width = img.width;
  canvas.height = img.height;
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  ctx.drawImage(img, 0, 0);
  colorPickerCanvas = canvas;
  colorPickerCtx = ctx;

  // Create tooltip and overlay
  createPickerTooltip();
  document.body.style.cursor = 'crosshair';

  colorPickerActive = true;
  document.addEventListener('mousemove', onPickerMouseMove, true);
  document.addEventListener('click', onPickerClick, true);
  document.addEventListener('keydown', onPickerKeyDown, true);
  document.addEventListener('contextmenu', onPickerContextMenu, true);
  window.addEventListener('scroll', onPickerScroll, true);
}

function disableColorPicker() {
  if (!colorPickerActive) return;
  colorPickerActive = false;
  document.body.style.cursor = '';
  document.removeEventListener('mousemove', onPickerMouseMove, true);
  document.removeEventListener('click', onPickerClick, true);
  document.removeEventListener('keydown', onPickerKeyDown, true);
  document.removeEventListener('contextmenu', onPickerContextMenu, true);
  window.removeEventListener('scroll', onPickerScroll, true);
  removePickerElements();
}

// ===== DESIGN SYSTEM EXTRACTION =====

// ===== DESIGN SYSTEM EXTRACTION =====

function extractDesignSystem() {
  function isValidColor(val) {
    return val && val !== 'rgba(0, 0, 0, 0)' && val !== 'transparent' && val !== 'initial' && val !== 'inherit';
  }

  function addColor(map, value, role) {
    if (!map.has(value)) map.set(value, []);
    map.get(value).push(role);
  }

  function getDominantRole(roles) {
    const counts = {};
    roles.forEach(function(r) { counts[r] = (counts[r] || 0) + 1; });
    let max = 0;
    let dom = 'accent';
    for (const r in counts) {
      if (counts[r] > max) { max = counts[r]; dom = r; }
    }
    return dom;
  }

  const colors = new Map();
  const fonts = new Set();
  const typography = [];
  const spacing = new Set();
  const shadows = new Set();
  const radius = new Set();

  const elements = document.querySelectorAll('body, body *');

  elements.forEach(function(el) {
    const style = window.getComputedStyle(el);
    const tag = el.tagName.toLowerCase();

    const colorVal = style.color;
    if (isValidColor(colorVal)) addColor(colors, colorVal, 'text');
    const bgVal = style.backgroundColor;
    if (isValidColor(bgVal)) addColor(colors, bgVal, 'background');
    const borderVal = style.borderTopColor || style.borderColor;
    if (isValidColor(borderVal)) addColor(colors, borderVal, 'border');

    const fontFamily = style.fontFamily;
    if (fontFamily) {
      fontFamily.split(',').forEach(function(f) {
        const clean = f.trim().replace(/["']/g, '');
        // Skip generic names, and names a page could use to smuggle markup or control characters
        if (clean && clean.length <= 100 && !/[<>\u0000-\u001f\u007f]/.test(clean) &&
            !/^(inherit|initial|unset|serif|sans-serif|monospace|cursive|fantasy)$/.test(clean)) {
          fonts.add(clean);
        }
      });
    }

    if (['h1','h2','h3','h4','h5','h6','p','a','button','label','span','div','li','td','th','small','strong','em'].indexOf(tag) !== -1) {
      const key = tag + '-' + style.fontSize + '-' + style.fontWeight + '-' + style.fontFamily;
      const exists = typography.some(function(t) { return t._key === key; });
      if (!exists) {
        typography.push({
          _key: key,
          tag: tag,
          fontSize: style.fontSize,
          fontWeight: style.fontWeight,
          lineHeight: style.lineHeight,
          letterSpacing: style.letterSpacing,
          fontFamily: style.fontFamily,
          color: style.color
        });
      }
    }

    ['margin', 'padding'].forEach(function(prop) {
      ['Top', 'Right', 'Bottom', 'Left'].forEach(function(side) {
        const val = style[prop + side];
        if (val && val !== '0px') spacing.add(val);
      });
    });

    const boxShadow = style.boxShadow;
    if (boxShadow && boxShadow !== 'none') shadows.add(boxShadow);
    const textShadow = style.textShadow;
    if (textShadow && textShadow !== 'none') shadows.add(textShadow);

    const borderRadius = style.borderRadius;
    if (borderRadius && borderRadius !== '0px') radius.add(borderRadius);
  });

  const colorArray = Array.from(colors.entries())
    .map(function(entry) {
      return { value: entry[0], role: getDominantRole(entry[1]), count: entry[1].length };
    })
    .sort(function(a, b) { return b.count - a.count; })
    .slice(0, 80);

  const spacingArray = Array.from(spacing).sort(function(a, b) {
    return parseFloat(a) - parseFloat(b);
  }).slice(0, 50);

  return {
    colors: colorArray,
    fonts: Array.from(fonts).slice(0, 30),
    typography: typography.slice(0, 40),
    spacing: spacingArray,
    shadows: Array.from(shadows).slice(0, 30),
    radius: Array.from(radius).slice(0, 30)
  };
}

// ===== IMAGE EXTRACTION =====

function assetExt(src, fallback) {
  if (/^data:image\/svg/i.test(src)) return 'svg';
  const m = String(src).split('#')[0].split('?')[0].match(/\.([a-z0-9]{2,5})$/i);
  return m ? m[1].toLowerCase() : fallback;
}

function extractImages() {
  const images = [];
  const seen = new Set();

  function addAsset(src, kind, fallbackExt) {
    if (!src || /^blob:/i.test(src)) return;
    let abs = src;
    try { abs = new URL(src, document.baseURI).href; } catch (e) { return; }
    if (seen.has(abs)) return;
    seen.add(abs);
    const ext = assetExt(abs, fallbackExt || 'png');
    images.push({ src: abs, ext: ext, kind: kind === 'image' && ext === 'svg' ? 'svg' : kind });
  }

  // Social share images (Open Graph / Twitter)
  document.querySelectorAll('meta[property="og:image"], meta[property="og:image:secure_url"], meta[name="twitter:image"], meta[property="twitter:image"], meta[name="twitter:image:src"]').forEach(function(m) {
    addAsset((m.getAttribute('content') || '').trim(), 'social', 'jpg');
  });

  // Favicons and app icons
  let hasIcon = false;
  document.querySelectorAll('link[rel~="icon"], link[rel="shortcut icon"], link[rel~="apple-touch-icon"], link[rel="apple-touch-icon-precomposed"], link[rel="mask-icon"]').forEach(function(l) {
    const href = l.getAttribute('href');
    if (href) { hasIcon = true; addAsset(href, 'icon', 'png'); }
  });
  if (!hasIcon && /^https?:/.test(location.protocol)) addAsset('/favicon.ico', 'icon', 'ico');

  document.querySelectorAll('img').forEach(function(img) {
    if (img.src && !seen.has(img.src)) {
      seen.add(img.src);
      const ext = assetExt(img.src, 'png');
      images.push({ src: img.src, ext: ext, kind: ext === 'svg' ? 'svg' : 'image' });
    }
  });

  document.querySelectorAll('*').forEach(function(el) {
    const style = window.getComputedStyle(el);
    const bgImage = style.backgroundImage;
    if (bgImage && bgImage !== 'none') {
      const match = bgImage.match(/url\(["']?(.*?)["']?\)/);
      if (match && match[1] && !seen.has(match[1])) {
        seen.add(match[1]);
        const src = match[1].startsWith('http') ? match[1] : new URL(match[1], document.baseURI).href;
        const ext = assetExt(src, 'png');
        images.push({ src: src, ext: ext, kind: ext === 'svg' ? 'svg' : 'image' });
      }
    }
  });

  document.querySelectorAll('svg').forEach(function(svg) {
    const serializer = new XMLSerializer();
    const svgStr = serializer.serializeToString(svg);
    const dataUrl = 'data:image/svg+xml;base64,' + btoa(unescape(encodeURIComponent(svgStr)));
    if (!seen.has(dataUrl)) {
      seen.add(dataUrl);
      images.push({ src: dataUrl, ext: 'svg', kind: 'svg' });
    }
  });

  // Videos (streams that play from blob: URLs cannot be downloaded and are skipped)
  document.querySelectorAll('video').forEach(function(v) {
    const sources = [v.getAttribute('src')].concat(Array.prototype.map.call(v.querySelectorAll('source[src]'), function(s) { return s.getAttribute('src'); }));
    sources.forEach(function(s) { if (s) addAsset(s, 'video', 'mp4'); });
    if (v.poster) addAsset(v.poster, 'image', 'jpg');
  });

  return images.slice(0, 250);
}
