// SiteDNA page tools (content script, loaded after design-tools.js, font-finder.js and before content.js).
// Interactive modes: element screenshot, ruler & spacing, edit page, copy element as code.
// Page reports: SEO & meta, accessibility quick check (+ color-blindness simulation, focus order).
// Messages use the "pt:" prefix; content.js does not answer them.
(function (root) {
  'use strict';
  if (root.dsaPageTools) return; // already loaded in this page
  var api = {};
  root.dsaPageTools = api;

  var Z = '2147483646';
  var FONT = 'font:12px/1.4 "Segoe UI",system-ui,sans-serif;letter-spacing:normal;text-transform:none;';
  var mode = null;          // 'element-shot' | 'ruler' | 'edit' | 'copy-code'
  var modeOpts = {};
  var layer = null;         // fixed overlay container for the active mode
  var hoverEl = null;

  // ---- shared helpers ----

  function el(tag, css, text) {
    var n = document.createElement(tag);
    if (css) n.style.cssText = css;
    if (text !== undefined) n.textContent = text;
    return n;
  }

  function ensureLayer() {
    if (layer) return layer;
    layer = el('div', 'position:fixed;inset:0;z-index:' + Z + ';pointer-events:none;' + FONT);
    layer.id = 'sdna-tools-layer';
    document.documentElement.appendChild(layer);
    return layer;
  }

  function clearLayer() { if (layer) layer.textContent = ''; }

  function removeLayer() { if (layer) layer.remove(); layer = null; }

  function isOurs(node) {
    return !!(node && node.closest && (node.closest('#sdna-tools-layer') || node.closest('#sdna-edit-bar') ||
      node.closest('#sdna-focus-layer') || node.id === 'dsa-font-tooltip' || node.id === 'dsa-font-outline'));
  }

  function box(rect, css) {
    var b = el('div', 'position:absolute;box-sizing:border-box;left:' + rect.left + 'px;top:' + rect.top + 'px;width:' +
      Math.max(0, rect.width) + 'px;height:' + Math.max(0, rect.height) + 'px;' + (css || ''));
    ensureLayer().appendChild(b);
    return b;
  }

  function tag(text, x, y, css) {
    var t = el('div', 'position:absolute;left:' + x + 'px;top:' + y + 'px;background:#0f172a;color:#f8fafc;padding:3px 7px;' +
      'border-radius:5px;white-space:nowrap;font-weight:600;font-size:11px;box-shadow:0 2px 8px rgba(0,0,0,.25);' + (css || ''), text);
    ensureLayer().appendChild(t);
    // keep inside the viewport
    var r = t.getBoundingClientRect();
    if (r.right > window.innerWidth - 4) t.style.left = Math.max(4, window.innerWidth - r.width - 4) + 'px';
    if (r.bottom > window.innerHeight - 4) t.style.top = Math.max(4, y - r.height - 8) + 'px';
    if (r.top < 4) t.style.top = '4px';
    return t;
  }

  var toastEl = null;
  function toast(msg, type) {
    if (toastEl) toastEl.remove();
    var t = toastEl = el('div', 'position:fixed;top:24px;left:50%;transform:translateX(-50%);z-index:2147483647;padding:10px 18px;border-radius:8px;' +
      'background:' + (type === 'error' ? '#fef2f2' : '#0f172a') + ';color:' + (type === 'error' ? '#991b1b' : '#f8fafc') + ';' +
      'box-shadow:0 6px 20px rgba(0,0,0,.25);' + FONT + 'font-size:13px;font-weight:600;pointer-events:none;', msg);
    document.documentElement.appendChild(t);
    setTimeout(function () { t.remove(); if (toastEl === t) toastEl = null; }, 2600);
  }

  function describe(node) {
    var s = node.tagName.toLowerCase();
    if (node.id) s += '#' + node.id;
    else if (node.classList && node.classList.length) s += '.' + Array.prototype.slice.call(node.classList, 0, 2).join('.');
    return s;
  }

  function px(n) { return Math.round(n * 10) / 10; }

  function copyText(text) {
    if (navigator.clipboard && navigator.clipboard.writeText) {
      return navigator.clipboard.writeText(text).catch(function () { legacyCopy(text); });
    }
    legacyCopy(text);
    return Promise.resolve();
  }

  function legacyCopy(text) {
    var ta = el('textarea', 'position:fixed;top:-1000px;opacity:0;');
    ta.value = text;
    document.documentElement.appendChild(ta);
    ta.select();
    try { document.execCommand('copy'); } catch (e) { /* ignore */ }
    ta.remove();
  }

  // Turn off the other hover tools (they live in content.js / font-finder.js in this same world)
  function stopOtherTools() {
    try { if (typeof disableInspector === 'function') disableInspector(); } catch (e) {}
    try { if (typeof disableColorPicker === 'function') disableColorPicker(); } catch (e) {}
    try { if (root.dsaFontFinder) root.dsaFontFinder.disable(); } catch (e) {}
  }

  // ---- mode lifecycle ----

  var listeners = [];
  // Mode handlers ignore events dispatched by page scripts (only real user input counts)
  function on(target, type, fn) {
    var guarded = function (e) { if (e && e.isTrusted === false) return; return fn.apply(this, arguments); };
    target.addEventListener(type, guarded, true);
    listeners.push([target, type, guarded]);
  }
  function offAll() { listeners.forEach(function (l) { l[0].removeEventListener(l[1], l[2], true); }); listeners = []; }

  function start(name, opts) {
    stop();
    stopOtherTools();
    mode = name;
    modeOpts = opts || {};
    hoverEl = null;
    on(document, 'keydown', function (e) {
      if (e.key !== 'Escape') return;
      e.preventDefault();
      e.stopPropagation();
      if (mode === 'ruler' && (ruler.anchor || ruler.measure)) { ruler.anchor = null; ruler.measure = null; clearLayer(); return; }
      stop();
    });
    if (name === 'element-shot' || name === 'copy-code') startPicker();
    else if (name === 'ruler') startRuler();
    else if (name === 'edit') startEdit();
    var hints = {
      'element-shot': 'Click an element to screenshot it. Esc to cancel.',
      'copy-code': 'Click an element to copy its HTML and CSS. Esc to cancel.',
      'ruler': 'Hover for spacing, click to pin, hover another to measure, drag to draw. Esc to exit.',
      'edit': 'Edit text directly. Alt+click hides an element.'
    };
    if (hints[name] && name !== 'edit') toast(hints[name]);
  }

  function stop() {
    if (!mode) return;
    var was = mode;
    mode = null;
    offAll();
    removeLayer();
    hoverEl = null;
    if (was === 'edit') stopEdit();
    if (was === 'ruler') { ruler.anchor = null; ruler.measure = null; ruler.drag = null; }
  }

  // ---- picker (element screenshot, copy as code) ----

  function pickTarget(e) {
    var t = e.target;
    if (!t || t.nodeType !== 1 || isOurs(t) || t === document.documentElement) return null;
    return t;
  }

  function drawPick(target) {
    clearLayer();
    if (!target) return;
    var r = target.getBoundingClientRect();
    var color = mode === 'copy-code' ? '#8b5cf6' : '#22c55e';
    box(r, 'border:2px solid ' + color + ';background:' + color + '1a;border-radius:2px;');
    tag(describe(target) + '  ' + Math.round(r.width) + ' \u00d7 ' + Math.round(r.height), Math.max(4, r.left), Math.max(4, r.top - 26), 'background:' + color + ';');
  }

  function startPicker() {
    ensureLayer();
    on(document, 'mousemove', function (e) {
      var t = pickTarget(e);
      if (t && t !== hoverEl) { hoverEl = t; drawPick(t); }
    });
    on(window, 'scroll', function () { if (hoverEl) drawPick(hoverEl); });
    var swallow = function (e) { if (pickTarget(e)) { e.preventDefault(); e.stopPropagation(); } };
    on(document, 'mousedown', swallow);
    on(document, 'mouseup', swallow);
    on(document, 'click', function (e) {
      var t = pickTarget(e);
      if (!t) return;
      e.preventDefault();
      e.stopPropagation();
      var which = mode;
      var opts = modeOpts;
      stop();
      if (which === 'element-shot') captureElement(t, opts.format || 'png');
      else copyElementCode(t);
    });
  }

  // Element screenshot: capture the element's page rectangle (scrolling if it is taller than the screen)
  function captureElement(target, format) {
    var r = target.getBoundingClientRect();
    var x = Math.max(0, Math.round(r.left + window.scrollX));
    var y = Math.max(0, Math.round(r.top + window.scrollY));
    var w = Math.round(Math.min(r.width, document.documentElement.scrollWidth - x));
    var h = Math.round(r.height);
    if (w < 2 || h < 2) { toast('That element has no visible size.', 'error'); return; }
    var region = { x: x, y: y, width: w, height: h, viewportX: x - window.scrollX, viewportY: y - window.scrollY, viewportWidth: w, viewportHeight: h };
    var body = document.body, html = document.documentElement;
    var dims = {
      width: Math.max(body ? body.scrollWidth : 0, html.scrollWidth, html.clientWidth),
      height: Math.max(body ? body.scrollHeight : 0, html.scrollHeight, html.clientHeight),
      viewportWidth: window.innerWidth,
      viewportHeight: window.innerHeight,
      devicePixelRatio: window.devicePixelRatio || 1,
      scrollX: window.scrollX,
      scrollY: window.scrollY
    };
    setTimeout(function () {
      chrome.runtime.sendMessage({ action: 'captureRegion', region: region, dims: dims, format: format }, function (resp) {
        if (chrome.runtime.lastError || !resp || !resp.success) {
          toast('Capture failed: ' + ((resp && resp.error) || (chrome.runtime.lastError && chrome.runtime.lastError.message) || 'no response'), 'error');
          return;
        }
        if (typeof showRegionResult === 'function') showRegionResult(resp.dataUrl, w, h, format);
      });
    }, 120);
  }

  // ---- copy element as code ----

  var CODE_PROPS = [
    'display', 'position', 'top', 'right', 'bottom', 'left', 'z-index', 'float', 'clear', 'box-sizing',
    'flex-direction', 'flex-wrap', 'justify-content', 'align-items', 'align-content', 'align-self', 'flex-grow', 'flex-shrink', 'flex-basis', 'order', 'gap', 'row-gap', 'column-gap',
    'grid-template-columns', 'grid-template-rows', 'grid-column', 'grid-row', 'grid-auto-flow', 'place-items',
    'max-width', 'min-width', 'max-height', 'min-height', 'aspect-ratio',
    'margin-top', 'margin-right', 'margin-bottom', 'margin-left', 'padding-top', 'padding-right', 'padding-bottom', 'padding-left',
    'border-top', 'border-right', 'border-bottom', 'border-left', 'border-radius', 'outline',
    'background-color', 'background-image', 'background-size', 'background-position', 'background-repeat',
    'color', 'font-family', 'font-size', 'font-weight', 'font-style', 'line-height', 'letter-spacing', 'text-align', 'text-decoration-line', 'text-transform', 'white-space',
    'opacity', 'box-shadow', 'text-shadow', 'transform', 'overflow-x', 'overflow-y', 'object-fit', 'cursor', 'list-style-type', 'vertical-align', 'transition'
  ];
  var INHERITED = { 'color': 1, 'font-family': 1, 'font-size': 1, 'font-weight': 1, 'font-style': 1, 'line-height': 1, 'letter-spacing': 1, 'text-align': 1, 'text-transform': 1, 'white-space': 1, 'cursor': 1, 'list-style-type': 1 };
  var REPLACED = { IMG: 1, SVG: 1, VIDEO: 1, CANVAS: 1, IFRAME: 1, INPUT: 1, TEXTAREA: 1, SELECT: 1, PICTURE: 1 };
  var SKIP_TAGS = { SCRIPT: 1, STYLE: 1, NOSCRIPT: 1, TEMPLATE: 1, LINK: 1, META: 1 };
  var URL_ATTRS = { href: 1, src: 1, poster: 1, action: 1 };
  var defaultsFrame = null;
  var defaultsCache = {};

  function defaultStyle(tagName) {
    if (defaultsCache[tagName]) return defaultsCache[tagName];
    var map = {};
    try {
      if (!defaultsFrame) {
        defaultsFrame = el('iframe', 'position:absolute;width:0;height:0;border:0;visibility:hidden;');
        defaultsFrame.setAttribute('aria-hidden', 'true');
        document.documentElement.appendChild(defaultsFrame);
      }
      var d = defaultsFrame.contentDocument;
      var n = d.createElement(tagName);
      d.body.appendChild(n);
      var cs = defaultsFrame.contentWindow.getComputedStyle(n);
      CODE_PROPS.forEach(function (p) { map[p] = cs.getPropertyValue(p); });
      n.remove();
    } catch (e) { /* page blocks frames: keep the map empty, fall back to "boring value" checks */ }
    defaultsCache[tagName] = map;
    return map;
  }

  var BORING = /^(none|normal|auto|0px|0s|visible|static|start|stretch|baseline|row|nowrap|1|0|rgba\(0, 0, 0, 0\)|0px none rgb\(0, 0, 0\)|medium none rgb\(0, 0, 0\)|content-box|repeat|0% 0%)$/;

  function buildElementCode(target) {
    var originals = [target].concat(Array.prototype.slice.call(target.querySelectorAll('*')));
    var MAX = 400;
    var truncated = originals.length > MAX;
    var clone = target.cloneNode(true);
    var clones = [clone].concat(Array.prototype.slice.call(clone.querySelectorAll('*')));
    var rules = [];
    var styles = [];
    for (var i = 0; i < originals.length; i++) {
      var o = originals[i], c = clones[i];
      if (!c) continue;
      if (SKIP_TAGS[o.tagName]) { c.setAttribute('data-sdna-drop', ''); styles.push(null); continue; }
      // attributes: drop ids, classes, inline handlers and styles; make URLs absolute
      Array.prototype.slice.call(c.attributes).forEach(function (a) {
        var n = a.name.toLowerCase();
        if (n === 'id' || n === 'class' || n === 'style' || n.indexOf('on') === 0 || n.indexOf('data-') === 0 && n !== 'data-sdna-drop') c.removeAttribute(a.name);
        else if (URL_ATTRS[n] && a.value) {
          // Browsers ignore leading spaces and control characters in URLs, so test the trimmed value
          var v = a.value.replace(/^[\s\u0000-\u001f]+/, '');
          if (/^(javascript|vbscript):/i.test(v.replace(/[\s\u0000-\u001f]/g, ''))) c.removeAttribute(a.name);
          else if (!/^(data:|#)/i.test(v)) {
            try { c.setAttribute(a.name, new URL(v, document.baseURI).href); } catch (e) {}
          }
        } else if (n === 'srcset') c.removeAttribute(a.name);
      });
      var inSvg = o instanceof SVGElement && o.tagName.toLowerCase() !== 'svg';
      var cs = getComputedStyle(o);
      styles.push(cs);
      if (inSvg || i >= MAX) continue;
      var defs = defaultStyle(o.tagName.toLowerCase());
      var parentIdx = originals.indexOf(o.parentElement);
      var parentCs = parentIdx >= 0 ? styles[parentIdx] : null;
      var decl = [];
      CODE_PROPS.forEach(function (p) {
        var v = cs.getPropertyValue(p);
        if (!v) return;
        if (/^border-(top|right|bottom|left)$/.test(p) && /^0px/.test(v)) return; // no border
        if (p === 'outline' && / none /.test(' ' + v + ' ')) return;
        if ((p === 'min-width' || p === 'min-height') && v === 'auto') return;
        if (INHERITED[p]) {
          if (parentCs && i > 0 && parentCs.getPropertyValue(p) === v) return; // inherits from parent
          if (defs[p] !== undefined ? defs[p] === v : BORING.test(v)) return;
        } else {
          if (defs[p] !== undefined ? defs[p] === v : BORING.test(v)) return;
        }
        if (p === 'transition' && /^all 0s ease 0s$/.test(v)) return;
        decl.push('  ' + p + ': ' + v + ';');
      });
      if (i === 0 || REPLACED[o.tagName.toUpperCase()]) {
        // computed width/height already respect box-sizing
        var cw = cs.getPropertyValue('width'), ch = cs.getPropertyValue('height');
        if (cw && cw !== 'auto') decl.push('  width: ' + cw + ';');
        if (REPLACED[o.tagName.toUpperCase()] && ch && ch !== 'auto') decl.push('  height: ' + ch + ';');
      }
      if (!decl.length) continue;
      var cls = 'sdna-' + i;
      c.setAttribute('class', cls);
      rules.push('.' + cls + ' {\n' + decl.join('\n') + '\n}');
    }
    Array.prototype.slice.call(clone.querySelectorAll('[data-sdna-drop]')).forEach(function (n) { n.remove(); });
    var html = clone.outerHTML.replace(/ data-sdna-drop=""/g, '');
    var css = rules.join('\n\n');
    return { html: html, css: css, nodes: Math.min(originals.length, MAX), truncated: truncated, selector: describe(target) };
  }

  function copyElementCode(target) {
    var code;
    try { code = buildElementCode(target); } catch (e) { toast('Could not read that element: ' + e.message, 'error'); return; }
    var both = '<!-- ' + code.selector + ' (copied with Design Scanner from ' + location.href + ') -->\n' + code.html + '\n\n<style>\n' + code.css + '\n</style>\n';
    try { chrome.runtime.sendMessage({ action: 'saveResult', key: 'lastElementCode', value: { html: code.html, css: code.css, selector: code.selector, url: location.href, nodes: code.nodes, truncated: code.truncated, time: Date.now() } }, function () { void chrome.runtime.lastError; }); } catch (e) {}
    root.CopyGate.check(true, function (signedIn) {
      if (!signedIn) { toast('Sign in with Google to copy ' + code.selector); return; }
      copyText(both);
      toast('Copied ' + code.selector + ' as HTML + CSS' + (code.truncated ? ' (first 400 elements)' : ''));
    });
  }

  // ---- ruler & spacing ----

  var ruler = { anchor: null, measure: null, drag: null };
  var C_MARGIN = 'rgba(249,168,77,.35)', C_PADDING = 'rgba(132,204,22,.35)', C_CONTENT = 'rgba(59,130,246,.30)';

  function sides(cs, prop) {
    var suffix = prop === 'border' ? '-width' : '';
    return ['top', 'right', 'bottom', 'left'].map(function (s) { return parseFloat(cs.getPropertyValue(prop + '-' + s + suffix)) || 0; });
  }

  function fmtSides(v) {
    if (v[0] === v[1] && v[1] === v[2] && v[2] === v[3]) return px(v[0]) + '';
    if (v[0] === v[2] && v[1] === v[3]) return px(v[0]) + ' ' + px(v[1]);
    return v.map(px).join(' ');
  }

  function drawBoxModel(target) {
    var r = target.getBoundingClientRect();
    var cs = getComputedStyle(target);
    var m = sides(cs, 'margin'), b = sides(cs, 'border'), p = sides(cs, 'padding');
    box({ left: r.left - m[3], top: r.top - m[0], width: r.width + m[1] + m[3], height: r.height + m[0] + m[2] }, 'background:' + C_MARGIN + ';');
    var pad = { left: r.left + b[3], top: r.top + b[0], width: r.width - b[1] - b[3], height: r.height - b[0] - b[2] };
    box(pad, 'background:' + C_PADDING + ';');
    box({ left: pad.left + p[3], top: pad.top + p[0], width: pad.width - p[1] - p[3], height: pad.height - p[0] - p[2] }, 'background:' + C_CONTENT + ';');
    box(r, 'outline:1px solid #3b82f6;');
    var info = describe(target) + '   ' + px(r.width) + ' \u00d7 ' + px(r.height);
    if (m.some(Boolean)) info += '   margin ' + fmtSides(m);
    if (p.some(Boolean)) info += '   padding ' + fmtSides(p);
    tag(info, Math.max(4, r.left), r.bottom + m[2] + 6);
  }

  function hLine(x1, x2, y, label) {
    if (x2 - x1 < 1) return;
    box({ left: x1, top: y, width: x2 - x1, height: 1 }, 'background:#ef4444;');
    box({ left: x1, top: y - 4, width: 1, height: 9 }, 'background:#ef4444;');
    box({ left: x2 - 1, top: y - 4, width: 1, height: 9 }, 'background:#ef4444;');
    tag(label, (x1 + x2) / 2 - 14, y + 5, 'background:#ef4444;');
  }

  function vLine(y1, y2, x, label) {
    if (y2 - y1 < 1) return;
    box({ left: x, top: y1, width: 1, height: y2 - y1 }, 'background:#ef4444;');
    box({ left: x - 4, top: y1, width: 9, height: 1 }, 'background:#ef4444;');
    box({ left: x - 4, top: y2 - 1, width: 9, height: 1 }, 'background:#ef4444;');
    tag(label, x + 6, (y1 + y2) / 2 - 10, 'background:#ef4444;');
  }

  function drawDistances(a, b) {
    var A = a.getBoundingClientRect(), B = b.getBoundingClientRect();
    box(A, 'outline:2px dashed #ef4444;');
    box(B, 'outline:1px solid #ef4444;');
    var midY = (Math.max(A.top, B.top) + Math.min(A.bottom, B.bottom)) / 2;
    var midX = (Math.max(A.left, B.left) + Math.min(A.right, B.right)) / 2;
    var yForH = Math.max(A.top, B.top) < Math.min(A.bottom, B.bottom) ? midY : (B.top + B.bottom) / 2;
    var xForV = Math.max(A.left, B.left) < Math.min(A.right, B.right) ? midX : (B.left + B.right) / 2;
    var inside = B.left >= A.left && B.right <= A.right && B.top >= A.top && B.bottom <= A.bottom;
    var contains = A.left >= B.left && A.right <= B.right && A.top >= B.top && A.bottom <= B.bottom;
    if (inside || contains) {
      var o = inside ? A : B, n = inside ? B : A;
      var cy = (n.top + n.bottom) / 2, cx = (n.left + n.right) / 2;
      hLine(o.left, n.left, cy, px(n.left - o.left) + 'px');
      hLine(n.right, o.right, cy, px(o.right - n.right) + 'px');
      vLine(o.top, n.top, cx, px(n.top - o.top) + 'px');
      vLine(n.bottom, o.bottom, cx, px(o.bottom - n.bottom) + 'px');
      return;
    }
    if (B.left >= A.right) hLine(A.right, B.left, yForH, px(B.left - A.right) + 'px');
    else if (A.left >= B.right) hLine(B.right, A.left, yForH, px(A.left - B.right) + 'px');
    if (B.top >= A.bottom) vLine(A.bottom, B.top, xForV, px(B.top - A.bottom) + 'px');
    else if (A.top >= B.bottom) vLine(B.bottom, A.top, xForV, px(A.top - B.bottom) + 'px');
  }

  function drawMeasure(m) {
    var r = { left: Math.min(m.x1, m.x2), top: Math.min(m.y1, m.y2), width: Math.abs(m.x2 - m.x1), height: Math.abs(m.y2 - m.y1) };
    box(r, 'border:1px solid #ec4899;background:rgba(236,72,153,.12);');
    tag(Math.round(r.width) + ' \u00d7 ' + Math.round(r.height) + ' px', r.left, r.top + r.height + 6, 'background:#ec4899;');
  }

  function redrawRuler() {
    clearLayer();
    if (ruler.measure) { drawMeasure(ruler.measure); return; }
    if (ruler.anchor && hoverEl && hoverEl !== ruler.anchor) drawDistances(ruler.anchor, hoverEl);
    else if (ruler.anchor) { drawBoxModel(ruler.anchor); box(ruler.anchor.getBoundingClientRect(), 'outline:2px dashed #ef4444;'); }
    else if (hoverEl) drawBoxModel(hoverEl);
  }

  function startRuler() {
    ensureLayer();
    on(document, 'mousemove', function (e) {
      if (ruler.drag) {
        var d = ruler.drag;
        if (!d.moved && Math.abs(e.clientX - d.x1) + Math.abs(e.clientY - d.y1) > 4) d.moved = true;
        if (d.moved) { ruler.measure = { x1: d.x1, y1: d.y1, x2: e.clientX, y2: e.clientY }; redrawRuler(); }
        e.preventDefault();
        return;
      }
      if (ruler.measure) return;
      var t = pickTarget(e);
      if (t && t !== hoverEl) { hoverEl = t; redrawRuler(); }
    });
    on(document, 'mousedown', function (e) {
      if (isOurs(e.target) || e.button !== 0) return;
      e.preventDefault();
      e.stopPropagation();
      ruler.drag = { x1: e.clientX, y1: e.clientY, moved: false };
    });
    on(document, 'mouseup', function (e) {
      if (!ruler.drag) return;
      e.preventDefault();
      e.stopPropagation();
      var d = ruler.drag;
      ruler.drag = null;
      if (d.moved) return; // the drawn measurement stays until the next click
      ruler.measure = null;
      var t = pickTarget(e);
      ruler.anchor = t && t !== ruler.anchor ? t : null;
      hoverEl = t;
      redrawRuler();
    });
    on(document, 'click', function (e) { if (!isOurs(e.target)) { e.preventDefault(); e.stopPropagation(); } });
    on(window, 'scroll', function () { if (!ruler.measure) redrawRuler(); });
  }

  // ---- edit page mode ----

  var edit = { bar: null, hidden: [], prevDesignMode: 'off' };

  function startEdit() {
    edit.prevDesignMode = document.designMode;
    document.designMode = 'on';
    edit.hidden = [];
    var host = el('div', 'position:fixed;left:50%;bottom:20px;transform:translateX(-50%);z-index:2147483647;');
    host.id = 'sdna-edit-bar';
    host.setAttribute('contenteditable', 'false');
    var shadow = host.attachShadow({ mode: 'open' });
    shadow.innerHTML = '<style>' +
      '.bar{display:flex;align-items:center;gap:8px;background:#0f172a;color:#e2e8f0;padding:8px 10px;border-radius:12px;box-shadow:0 10px 30px rgba(0,0,0,.35);font:13px/1.3 "Segoe UI",system-ui,sans-serif;user-select:none}' +
      '.t{font-weight:700;color:#fff;margin-right:4px}.h{color:#94a3b8;font-size:12px;margin-right:6px}' +
      'button{font:inherit;font-size:12px;font-weight:600;border:0;border-radius:7px;padding:6px 10px;cursor:pointer;background:#1e293b;color:#e2e8f0}' +
      'button:hover{background:#334155}button.done{background:#22c55e;color:#052e16}button:disabled{opacity:.4;cursor:default}' +
      '</style><div class="bar"><span class="t">Editing page</span><span class="h">Type to change text \u00b7 Alt+click hides an element</span>' +
      '<button class="undo" disabled>Undo hide</button><button class="all" disabled>Show all</button><button class="done">Done</button></div>';
    var undoBtn = shadow.querySelector('.undo'), allBtn = shadow.querySelector('.all');
    function refresh() { undoBtn.disabled = allBtn.disabled = !edit.hidden.length; }
    undoBtn.addEventListener('click', function () { restore(edit.hidden.pop()); refresh(); });
    allBtn.addEventListener('click', function () { while (edit.hidden.length) restore(edit.hidden.pop()); refresh(); });
    shadow.querySelector('.done').addEventListener('click', function () { stop(); });
    document.documentElement.appendChild(host);
    edit.bar = host;
    edit.refresh = refresh;
    on(document, 'click', function (e) {
      if (!e.altKey || isOurs(e.target)) return;
      var t = e.target;
      if (!t || t === document.body || t === document.documentElement) return;
      e.preventDefault();
      e.stopPropagation();
      edit.hidden.push({ el: t, style: t.getAttribute('style') });
      t.style.setProperty('display', 'none', 'important');
      refresh();
    });
    // Links should not navigate while editing
    on(document, 'click', function (e) {
      var a = e.target && e.target.closest && e.target.closest('a[href]');
      if (a && !isOurs(a)) e.preventDefault();
    });
    toast('Edit mode on: type on the page to change text.');
  }

  function restore(item) {
    if (!item) return;
    if (item.style === null) item.el.removeAttribute('style'); else item.el.setAttribute('style', item.style);
  }

  function stopEdit() {
    document.designMode = edit.prevDesignMode === 'on' ? 'on' : 'off';
    if (edit.bar) edit.bar.remove();
    edit.bar = null;
    // hidden elements stay hidden (so a screenshot can be taken); reload the page to undo
    toast(edit.hidden.length ? 'Edit mode off. Hidden elements stay hidden until you reload.' : 'Edit mode off.');
  }

  // ---- SEO & meta ----

  function metaContent(sel) {
    var m = document.querySelector(sel);
    return m ? (m.getAttribute('content') || '').trim() : '';
  }

  function absolute(u) { try { return u ? new URL(u, document.baseURI).href : ''; } catch (e) { return u || ''; } }

  function collectSeo() {
    var og = {}, twitter = {};
    document.querySelectorAll('meta[property], meta[name]').forEach(function (m) {
      var k = (m.getAttribute('property') || m.getAttribute('name') || '').toLowerCase();
      var v = (m.getAttribute('content') || '').trim();
      if (!v) return;
      if (k.indexOf('og:') === 0 && !og[k]) og[k] = v;
      if (k.indexOf('twitter:') === 0 && !twitter[k]) twitter[k] = v;
    });
    if (og['og:image']) og['og:image'] = absolute(og['og:image']);
    if (twitter['twitter:image']) twitter['twitter:image'] = absolute(twitter['twitter:image']);
    var headings = [];
    document.querySelectorAll('h1,h2,h3,h4,h5,h6').forEach(function (h) {
      if (headings.length >= 150) return;
      headings.push({ level: +h.tagName[1], text: (h.textContent || '').replace(/\s+/g, ' ').trim().slice(0, 120) });
    });
    var imgs = document.querySelectorAll('img');
    var missingAlt = 0;
    imgs.forEach(function (i) { if (!i.hasAttribute('alt')) missingAlt++; });
    var links = { internal: 0, external: 0, nofollow: 0 };
    document.querySelectorAll('a[href]').forEach(function (a) {
      var href = a.getAttribute('href') || '';
      if (/^(#|javascript:|mailto:|tel:)/i.test(href)) return;
      try { if (new URL(href, document.baseURI).host === location.host) links.internal++; else links.external++; } catch (e) {}
      if (/nofollow/i.test(a.getAttribute('rel') || '')) links.nofollow++;
    });
    var schemaTypes = [];
    document.querySelectorAll('script[type="application/ld+json"]').forEach(function (s) {
      try {
        var collect = function (o) {
          if (!o || typeof o !== 'object') return;
          if (Array.isArray(o)) { o.forEach(collect); return; }
          var t = o['@type'];
          (Array.isArray(t) ? t : t ? [t] : []).forEach(function (x) { if (schemaTypes.indexOf(x) === -1) schemaTypes.push(x); });
          if (o['@graph']) collect(o['@graph']);
        };
        collect(JSON.parse(s.textContent));
      } catch (e) { /* invalid JSON-LD */ }
    });
    var icon = document.querySelector('link[rel~="icon"], link[rel="shortcut icon"], link[rel="apple-touch-icon"]');
    var canonical = document.querySelector('link[rel="canonical"]');
    var text = document.body ? (document.body.innerText || '') : '';
    return {
      url: location.href,
      host: location.host,
      title: (document.title || '').trim(),
      description: metaContent('meta[name="description" i]'),
      canonical: canonical ? absolute(canonical.getAttribute('href')) : '',
      robots: metaContent('meta[name="robots" i]'),
      lang: document.documentElement.getAttribute('lang') || '',
      viewport: metaContent('meta[name="viewport" i]'),
      og: og,
      twitter: twitter,
      headings: headings,
      images: { total: imgs.length, missingAlt: missingAlt },
      links: links,
      schemaTypes: schemaTypes,
      favicon: icon ? absolute(icon.getAttribute('href')) : '',
      wordCount: (text.match(/\S+/g) || []).length
    };
  }

  // ---- accessibility quick check ----

  var auditHits = {};

  function visible(n) {
    var r = n.getBoundingClientRect();
    if (r.width < 1 || r.height < 1) return false;
    var cs = getComputedStyle(n);
    return cs.visibility !== 'hidden' && cs.display !== 'none' && parseFloat(cs.opacity) > 0.05;
  }

  function accessibleName(n) {
    var label = n.getAttribute('aria-label') || n.getAttribute('title') || '';
    if (label.trim()) return label.trim();
    var by = n.getAttribute('aria-labelledby');
    if (by) {
      var t = by.split(/\s+/).map(function (id) { var x = document.getElementById(id); return x ? x.textContent : ''; }).join(' ').trim();
      if (t) return t;
    }
    var text = (n.textContent || '').trim();
    if (text) return text;
    var img = n.querySelector('img[alt]:not([alt=""]), svg title, [aria-label]');
    if (img) return img.getAttribute('alt') || img.getAttribute('aria-label') || img.textContent || 'x';
    if (n.tagName === 'INPUT' && n.value) return n.value;
    return '';
  }

  function hasLabel(f) {
    if ((f.getAttribute('aria-label') || '').trim() || f.getAttribute('aria-labelledby') || (f.getAttribute('title') || '').trim()) return true;
    if (f.id && document.querySelector('label[for="' + (window.CSS && CSS.escape ? CSS.escape(f.id) : f.id) + '"]')) return true;
    return !!f.closest('label');
  }

  function effectiveBackground(n) {
    var DT = root.DesignTools;
    var node = n;
    while (node && node.nodeType === 1) {
      var cs = getComputedStyle(node);
      if (cs.backgroundImage && cs.backgroundImage !== 'none') return null; // image or gradient: cannot judge
      var c = DT.parseColor(cs.backgroundColor);
      if (c && c.a > 0.95) return c;
      node = node.parentElement;
    }
    return { r: 255, g: 255, b: 255, a: 1 };
  }

  function ownText(n) {
    for (var c = n.firstChild; c; c = c.nextSibling) if (c.nodeType === 3 && c.nodeValue.trim()) return true;
    return false;
  }

  function snippet(n) {
    if (n === document.documentElement) return '<html> element';
    var t = (n.getAttribute && (n.getAttribute('aria-label') || n.getAttribute('alt') || n.getAttribute('name') || n.getAttribute('src'))) || n.textContent || '';
    t = String(t).replace(/\s+/g, ' ').trim();
    return describe(n) + (t ? ' \u2014 ' + t.slice(0, 60) : '');
  }

  function runA11yAudit() {
    var DT = root.DesignTools;
    var hits = { 'img-alt': [], 'form-label': [], 'name': [], 'headings': [], 'contrast': [], 'tabindex': [], 'ids': [], 'lang': [] };
    document.querySelectorAll('img').forEach(function (i) { if (!i.hasAttribute('alt') && visible(i)) hits['img-alt'].push(i); });
    document.querySelectorAll('input, select, textarea').forEach(function (f) {
      var type = (f.getAttribute('type') || '').toLowerCase();
      if (/^(hidden|submit|button|reset|image)$/.test(type) || !visible(f)) return;
      if (!hasLabel(f)) hits['form-label'].push(f);
    });
    document.querySelectorAll('a[href], button, [role="button"], [role="link"]').forEach(function (b) {
      if (visible(b) && !accessibleName(b)) hits['name'].push(b);
    });
    var prev = 0;
    document.querySelectorAll('h1,h2,h3,h4,h5,h6').forEach(function (h) {
      var lvl = +h.tagName[1];
      if (!(h.textContent || '').trim() || (prev && lvl > prev + 1)) hits['headings'].push(h);
      prev = lvl;
    });
    document.querySelectorAll('[tabindex]').forEach(function (n) { if (+n.getAttribute('tabindex') > 0) hits['tabindex'].push(n); });
    var ids = {};
    document.querySelectorAll('[id]').forEach(function (n) { (ids[n.id] = ids[n.id] || []).push(n); });
    Object.keys(ids).forEach(function (k) { if (ids[k].length > 1 && k) hits['ids'].push(ids[k][1]); });
    if (!document.documentElement.getAttribute('lang')) hits['lang'].push(document.documentElement);
    if (DT) {
      var checked = 0;
      var all = document.body ? document.body.querySelectorAll('*') : [];
      for (var i = 0; i < all.length && checked < 1500; i++) {
        var n = all[i];
        if (!ownText(n) || isOurs(n) || !visible(n)) continue;
        checked++;
        var cs = getComputedStyle(n);
        var fg = DT.parseColor(cs.color);
        var bg = effectiveBackground(n);
        if (!fg || !bg) continue;
        var ratio = DT.contrastRatio(fg, bg);
        var size = parseFloat(cs.fontSize), bold = parseInt(cs.fontWeight, 10) >= 700;
        var large = size >= 24 || (bold && size >= 18.66);
        if (ratio < (large ? 3 : 4.5)) { n.__sdnaRatio = ratio; hits['contrast'].push(n); }
      }
    }
    auditHits = hits;
    var defs = [
      ['contrast', 'Low-contrast text', 'error', 'Text below WCAG AA contrast (4.5:1, or 3:1 for large text)'],
      ['img-alt', 'Images without alt', 'error', 'Add alt text, or alt="" if the image is decorative'],
      ['form-label', 'Form fields without labels', 'error', 'Connect a <label>, or add aria-label'],
      ['name', 'Links and buttons without a name', 'error', 'Icon-only controls need aria-label or text'],
      ['headings', 'Empty or skipped headings', 'warn', 'Headings should not be empty or skip levels'],
      ['lang', 'Missing page language', 'warn', 'Add lang to the <html> element'],
      ['tabindex', 'Positive tabindex', 'warn', 'tabindex above 0 changes the natural tab order'],
      ['ids', 'Duplicate ids', 'warn', 'ids should be unique (labels and ARIA depend on them)']
    ];
    return defs.map(function (d) {
      var list = hits[d[0]];
      return {
        id: d[0], label: d[1], severity: list.length ? d[2] : 'ok', hint: d[3], count: list.length,
        samples: list.slice(0, 5).map(function (n) { return snippet(n) + (n.__sdnaRatio ? ' (' + n.__sdnaRatio + ':1)' : ''); })
      };
    });
  }

  var hl = null;
  function highlight(category) {
    if (hl) { hl.remove(); hl = null; }
    var list = (auditHits[category] || []).slice(0, 300);
    if (!list.length) return 0;
    hl = el('div', 'position:absolute;left:0;top:0;width:0;height:0;z-index:' + Z + ';pointer-events:none;');
    hl.id = 'sdna-tools-highlight';
    list.forEach(function (n, i) {
      var r = n.getBoundingClientRect();
      var b = el('div', 'position:absolute;box-sizing:border-box;border:2px solid #ef4444;background:rgba(239,68,68,.12);border-radius:3px;left:' +
        (r.left + scrollX) + 'px;top:' + (r.top + scrollY) + 'px;width:' + r.width + 'px;height:' + r.height + 'px;');
      var badge = el('div', 'position:absolute;left:-2px;top:-18px;background:#ef4444;color:#fff;font:700 10px/16px system-ui,sans-serif;padding:0 5px;border-radius:4px;', String(i + 1));
      b.appendChild(badge);
      hl.appendChild(b);
    });
    document.documentElement.appendChild(hl);
    var first = list[0].getBoundingClientRect();
    window.scrollTo({ top: Math.max(0, first.top + scrollY - 120), behavior: 'smooth' });
    setTimeout(function () { if (hl) { hl.remove(); hl = null; } }, 12000);
    return list.length;
  }

  // ---- vision simulation ----

  var SIM = {
    protanopia: '0.567 0.433 0 0 0  0.558 0.442 0 0 0  0 0.242 0.758 0 0  0 0 0 1 0',
    deuteranopia: '0.625 0.375 0 0 0  0.7 0.3 0 0 0  0 0.3 0.7 0 0  0 0 0 1 0',
    tritanopia: '0.95 0.05 0 0 0  0 0.433 0.567 0 0  0 0.475 0.525 0 0  0 0 0 1 0',
    achromatopsia: '0.299 0.587 0.114 0 0  0.299 0.587 0.114 0 0  0.299 0.587 0.114 0 0  0 0 0 1 0'
  };
  var simState = { type: 'none', prevFilter: null };

  function simulate(type) {
    var html = document.documentElement;
    if (simState.prevFilter === null) simState.prevFilter = html.style.filter || '';
    var svg = document.getElementById('sdna-sim-filters');
    if (!svg && SIM[type]) {
      svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
      svg.id = 'sdna-sim-filters';
      svg.setAttribute('style', 'position:absolute;width:0;height:0;overflow:hidden;');
      Object.keys(SIM).forEach(function (k) {
        var filter = document.createElementNS('http://www.w3.org/2000/svg', 'filter');
        filter.setAttribute('id', 'sdna-sim-' + k);
        filter.setAttribute('color-interpolation-filters', 'linearRGB');
        var matrix = document.createElementNS('http://www.w3.org/2000/svg', 'feColorMatrix');
        matrix.setAttribute('type', 'matrix');
        matrix.setAttribute('values', SIM[k]);
        filter.appendChild(matrix);
        svg.appendChild(filter);
      });
      (document.body || html).appendChild(svg);
    }
    if (SIM[type]) html.style.filter = 'url(#sdna-sim-' + type + ')';
    else if (type === 'blur') html.style.filter = 'blur(2.5px)';
    else if (type === 'lowcontrast') html.style.filter = 'contrast(0.55) brightness(1.1)';
    else { html.style.filter = simState.prevFilter; simState.prevFilter = null; if (svg) svg.remove(); type = 'none'; }
    simState.type = type;
    return type;
  }

  // ---- focus order ----

  var focusLayer = null;
  function focusOrder(show) {
    if (focusLayer) { focusLayer.remove(); focusLayer = null; }
    if (!show) return 0;
    var sel = 'a[href], button, input, select, textarea, summary, [tabindex], [contenteditable="true"]';
    var items = Array.prototype.slice.call(document.querySelectorAll(sel)).filter(function (n) {
      if (n.disabled || isOurs(n)) return false;
      var ti = n.getAttribute('tabindex');
      if (ti !== null && +ti < 0) return false;
      if (n.tagName === 'INPUT' && (n.type || '').toLowerCase() === 'hidden') return false;
      return visible(n);
    });
    var positive = items.filter(function (n) { return +n.getAttribute('tabindex') > 0; })
      .sort(function (a, b) { return +a.getAttribute('tabindex') - +b.getAttribute('tabindex'); });
    var rest = items.filter(function (n) { return !(+n.getAttribute('tabindex') > 0); });
    var order = positive.concat(rest).slice(0, 400);
    focusLayer = el('div', 'position:absolute;left:0;top:0;width:0;height:0;z-index:' + Z + ';pointer-events:none;');
    focusLayer.id = 'sdna-focus-layer';
    var prev = null;
    order.forEach(function (n, i) {
      var r = n.getBoundingClientRect();
      var x = r.left + scrollX, y = r.top + scrollY;
      focusLayer.appendChild(el('div', 'position:absolute;box-sizing:border-box;border:1.5px solid #8b5cf6;border-radius:3px;left:' + x + 'px;top:' + y + 'px;width:' + r.width + 'px;height:' + r.height + 'px;'));
      focusLayer.appendChild(el('div', 'position:absolute;left:' + (x - 9) + 'px;top:' + (y - 9) + 'px;min-width:18px;height:18px;padding:0 4px;box-sizing:border-box;border-radius:9px;background:#8b5cf6;color:#fff;font:700 10px/18px system-ui,sans-serif;text-align:center;box-shadow:0 1px 4px rgba(0,0,0,.3);', String(i + 1)));
      if (prev) {
        var x1 = prev.x, y1 = prev.y, dx = x - x1, dy = y - y1;
        var len = Math.sqrt(dx * dx + dy * dy);
        if (len > 2 && len < 2000) {
          focusLayer.appendChild(el('div', 'position:absolute;left:' + x1 + 'px;top:' + y1 + 'px;width:' + len + 'px;height:1px;background:rgba(139,92,246,.5);transform-origin:0 0;transform:rotate(' + Math.atan2(dy, dx) + 'rad);'));
        }
      }
      prev = { x: x, y: y };
    });
    document.documentElement.appendChild(focusLayer);
    return order.length;
  }

  // ---- messages ----

  chrome.runtime.onMessage.addListener(function (req, sender, sendResponse) {
    if (!req || typeof req.action !== 'string' || req.action.indexOf('pt:') !== 0) return false;
    try {
      switch (req.action) {
        case 'pt:start':
          if (req.toggle && mode === req.mode) { stop(); sendResponse({ success: true, mode: null }); break; }
          start(req.mode, req);
          sendResponse({ success: true, mode: mode });
          break;
        case 'pt:stop': stop(); sendResponse({ success: true, mode: null }); break;
        case 'pt:state': sendResponse({ success: true, mode: mode, sim: simState.type, focus: !!focusLayer }); break;
        case 'pt:seo': sendResponse({ success: true, data: collectSeo() }); break;
        case 'pt:a11y': sendResponse({ success: true, data: runA11yAudit() }); break;
        case 'pt:highlight': sendResponse({ success: true, count: highlight(req.category) }); break;
        case 'pt:simulate': sendResponse({ success: true, sim: simulate(req.type) }); break;
        case 'pt:focusOrder': sendResponse({ success: true, count: focusOrder(!!req.show) }); break;
        case 'pt:openEditor':
          // A screenshot taken by the background (keyboard shortcut): open it in the editor
          if (typeof showRegionResult === 'function' && req.dataUrl) showRegionResult(req.dataUrl, 0, 0, req.format || 'png');
          sendResponse({ success: true });
          break;
        default: sendResponse({ success: false, error: 'Unknown action' });
      }
    } catch (err) {
      sendResponse({ success: false, error: err.message });
    }
    return false;
  });

  api.start = start;
  api.stop = stop;
  api.getMode = function () { return mode; };
  api.collectSeo = collectSeo;
  api.runA11yAudit = runA11yAudit;
  api.buildElementCode = buildElementCode;
})(typeof globalThis !== 'undefined' ? globalThis : this);
