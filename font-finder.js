// Font Identifier - hover any text on the page to see which font it uses.
// Loaded as a content script before content.js; content.js routes the
// enableFontFinder / disableFontFinder / getFontFinderState messages here.
(function (root) {
  'use strict';

  var GENERIC_FAMILIES = [
    'serif', 'sans-serif', 'monospace', 'cursive', 'fantasy', 'system-ui',
    'ui-serif', 'ui-sans-serif', 'ui-monospace', 'ui-rounded', 'emoji',
    'math', 'fangsong', '-apple-system', 'blinkmacsystemfont'
  ];

  // ---- Pure helpers (unit tested) ----

  // Split a CSS font-family value into clean family names, keeping order.
  function parseFontStack(value) {
    if (!value) return [];
    var out = [];
    var current = '';
    var quote = null;
    for (var i = 0; i < value.length; i++) {
      var ch = value[i];
      if (quote) {
        if (ch === quote) quote = null; else current += ch;
      } else if (ch === '"' || ch === "'") {
        quote = ch;
      } else if (ch === ',') {
        if (current.trim()) out.push(current.trim().replace(/\s+/g, ' '));
        current = '';
      } else {
        current += ch;
      }
    }
    if (current.trim()) out.push(current.trim().replace(/\s+/g, ' '));
    return out;
  }

  function isGenericFamily(name) {
    return GENERIC_FAMILIES.indexOf(String(name).toLowerCase()) !== -1;
  }

  // rgb()/rgba() string -> #rrggbb (or #rrggbbaa when translucent).
  function rgbToHex(color) {
    var m = String(color || '').match(/rgba?\(\s*([\d.]+)[\s,]+([\d.]+)[\s,]+([\d.]+)(?:[\s,/]+([\d.]+%?))?\s*\)/i);
    if (!m) return color || '';
    function h(n) {
      var v = Math.max(0, Math.min(255, Math.round(Number(n))));
      return (v < 16 ? '0' : '') + v.toString(16);
    }
    var hex = '#' + h(m[1]) + h(m[2]) + h(m[3]);
    if (m[4] !== undefined) {
      var a = m[4].slice(-1) === '%' ? parseFloat(m[4]) / 100 : parseFloat(m[4]);
      if (a < 1) hex += h(a * 255);
    }
    return hex;
  }

  var WEIGHT_NAMES = {
    100: 'Thin', 200: 'Extra Light', 300: 'Light', 400: 'Regular', 500: 'Medium',
    600: 'Semi Bold', 700: 'Bold', 800: 'Extra Bold', 900: 'Black'
  };

  function weightLabel(weight) {
    var n = parseInt(weight, 10);
    if (isNaN(n)) return String(weight || '');
    var rounded = Math.min(900, Math.max(100, Math.round(n / 100) * 100));
    return n + ' (' + WEIGHT_NAMES[rounded] + ')';
  }

  function quoteFamily(name) {
    return isGenericFamily(name) || /^[a-z-]+$/i.test(name) ? name : '"' + name + '"';
  }

  // Build the info object shown in the tooltip from computed-style values.
  function buildFontInfo(style, renderedFamily) {
    var stack = parseFontStack(style.fontFamily);
    return {
      family: renderedFamily || stack[0] || '',
      stack: stack,
      size: style.fontSize,
      weight: style.fontWeight,
      weightLabel: weightLabel(style.fontWeight),
      lineHeight: style.lineHeight,
      letterSpacing: style.letterSpacing,
      fontStyle: style.fontStyle,
      color: rgbToHex(style.color)
    };
  }

  function fontInfoToCSS(info) {
    var lines = [
      'font-family: ' + info.stack.map(quoteFamily).join(', ') + ';',
      'font-size: ' + info.size + ';',
      'font-weight: ' + info.weight + ';',
      'line-height: ' + info.lineHeight + ';'
    ];
    if (info.letterSpacing && info.letterSpacing !== 'normal') {
      lines.push('letter-spacing: ' + info.letterSpacing + ';');
    }
    if (info.fontStyle && info.fontStyle !== 'normal') {
      lines.push('font-style: ' + info.fontStyle + ';');
    }
    lines.push('color: ' + info.color + ';');
    return lines.join('\n');
  }

  var api = {
    parseFontStack: parseFontStack,
    isGenericFamily: isGenericFamily,
    rgbToHex: rgbToHex,
    weightLabel: weightLabel,
    buildFontInfo: buildFontInfo,
    fontInfoToCSS: fontInfoToCSS
  };

  if (typeof module !== 'undefined' && module.exports) {
    module.exports = api;
    return;
  }

  // Already loaded in this page (e.g. injected again by the popup): keep the first copy.
  if (root.dsaFontFinder) return;
  root.dsaFontFinder = api;

  // ---- In-page mode ----

  var active = false;
  var tooltip = null;
  var outline = null;
  var currentEl = null;
  var currentInfo = null;
  var lastInfo = null;
  var availabilityCache = {};
  var measureCtx = null;

  // Is this family actually available to the page (installed or loaded web font)?
  function isFontAvailable(name) {
    if (isGenericFamily(name)) return true;
    if (availabilityCache.hasOwnProperty(name)) return availabilityCache[name];
    if (!measureCtx) measureCtx = document.createElement('canvas').getContext('2d');
    var sample = 'mmmmmmmmmmlliWWQ@#0123456789';
    var result = false;
    var bases = ['monospace', 'serif', 'sans-serif'];
    for (var i = 0; i < bases.length && !result; i++) {
      measureCtx.font = '72px ' + bases[i];
      var baseWidth = measureCtx.measureText(sample).width;
      measureCtx.font = '72px "' + name.replace(/"/g, '') + '", ' + bases[i];
      if (measureCtx.measureText(sample).width !== baseWidth) result = true;
    }
    availabilityCache[name] = result;
    return result;
  }

  function renderedFamily(stack) {
    for (var i = 0; i < stack.length; i++) {
      if (isFontAvailable(stack[i])) return stack[i];
    }
    return stack[0] || '';
  }

  function hasOwnText(el) {
    for (var n = el.firstChild; n; n = n.nextSibling) {
      if (n.nodeType === 3 && n.nodeValue.trim()) return true;
    }
    return false;
  }

  function isOwnElement(el) {
    return el && (el === tooltip || el === outline || (tooltip && tooltip.contains(el)));
  }

  function createElements() {
    outline = document.createElement('div');
    outline.id = 'dsa-font-outline';
    outline.style.cssText = 'position:fixed;z-index:2147483646;pointer-events:none;' +
      'border:1.5px dashed #6366f1;background:rgba(99,102,241,0.06);border-radius:2px;display:none;';

    tooltip = document.createElement('div');
    tooltip.id = 'dsa-font-tooltip';
    tooltip.style.cssText = 'position:fixed;z-index:2147483647;pointer-events:none;display:none;' +
      'background:#0f172a;color:#e2e8f0;border:1px solid #334155;border-radius:10px;padding:10px 12px;' +
      'font:12px/1.45 "Segoe UI",system-ui,sans-serif;min-width:200px;max-width:300px;' +
      'box-shadow:0 10px 30px rgba(0,0,0,0.35);text-align:left;letter-spacing:normal;';
    document.documentElement.appendChild(outline);
    document.documentElement.appendChild(tooltip);
  }

  function removeElements() {
    if (tooltip) tooltip.remove();
    if (outline) outline.remove();
    tooltip = null;
    outline = null;
  }

  function row(label, value, extra) {
    var r = document.createElement('div');
    r.style.cssText = 'display:flex;justify-content:space-between;gap:12px;';
    var l = document.createElement('span');
    l.textContent = label;
    l.style.cssText = 'color:#94a3b8;';
    var v = document.createElement('span');
    v.style.cssText = 'color:#f8fafc;font-weight:600;text-align:right;display:flex;align-items:center;gap:6px;';
    if (extra) v.appendChild(extra);
    v.appendChild(document.createTextNode(value));
    r.appendChild(l);
    r.appendChild(v);
    return r;
  }

  function renderTooltip(info, note) {
    tooltip.textContent = '';
    var name = document.createElement('div');
    name.textContent = info.family;
    name.style.cssText = 'font-size:16px;font-weight:700;color:#fff;margin-bottom:2px;' +
      'white-space:nowrap;overflow:hidden;text-overflow:ellipsis;font-family:"' +
      info.family.replace(/"/g, '') + '",system-ui,sans-serif;';
    tooltip.appendChild(name);

    if (info.stack.length > 1) {
      var stack = document.createElement('div');
      stack.textContent = info.stack.join(', ');
      stack.style.cssText = 'color:#64748b;font-size:11px;margin-bottom:6px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;';
      tooltip.appendChild(stack);
    }

    var swatch = document.createElement('span');
    swatch.style.cssText = 'display:inline-block;width:10px;height:10px;border-radius:3px;border:1px solid #475569;background:' + info.color + ';';

    tooltip.appendChild(row('Size', info.size));
    tooltip.appendChild(row('Weight', info.weightLabel));
    tooltip.appendChild(row('Line height', info.lineHeight));
    if (info.letterSpacing && info.letterSpacing !== 'normal') tooltip.appendChild(row('Letter spacing', info.letterSpacing));
    if (info.fontStyle && info.fontStyle !== 'normal') tooltip.appendChild(row('Style', info.fontStyle));
    tooltip.appendChild(row('Color', info.color, swatch));

    var hint = document.createElement('div');
    hint.textContent = note || 'Click to copy CSS \u00b7 Esc to exit';
    hint.style.cssText = 'margin-top:8px;padding-top:6px;border-top:1px solid #1e293b;font-size:11px;color:' + (note ? '#34d399' : '#64748b') + ';';
    tooltip.appendChild(hint);
  }

  function positionTooltip(x, y) {
    var pad = 14;
    tooltip.style.display = 'block';
    var w = tooltip.offsetWidth;
    var h = tooltip.offsetHeight;
    var left = x + pad;
    var top = y + pad;
    if (left + w > window.innerWidth - 8) left = Math.max(8, x - w - pad);
    if (top + h > window.innerHeight - 8) top = Math.max(8, y - h - pad);
    tooltip.style.left = left + 'px';
    tooltip.style.top = top + 'px';
  }

  function positionOutline(el) {
    var r = el.getBoundingClientRect();
    outline.style.display = 'block';
    outline.style.left = r.left + 'px';
    outline.style.top = r.top + 'px';
    outline.style.width = r.width + 'px';
    outline.style.height = r.height + 'px';
  }

  function hide() {
    currentEl = null;
    currentInfo = null;
    if (tooltip) tooltip.style.display = 'none';
    if (outline) outline.style.display = 'none';
  }

  function onMouseMove(e) {
    if (!active) return;
    var el = e.target;
    if (isOwnElement(el)) return;
    if (!el || el.nodeType !== 1 || !hasOwnText(el)) { hide(); return; }
    if (el !== currentEl) {
      var style = window.getComputedStyle(el);
      var stack = parseFontStack(style.fontFamily);
      currentEl = el;
      currentInfo = buildFontInfo(style, renderedFamily(stack));
      renderTooltip(currentInfo);
    }
    positionOutline(el);
    positionTooltip(e.clientX, e.clientY);
  }

  function copyText(text) {
    if (navigator.clipboard && navigator.clipboard.writeText) {
      return navigator.clipboard.writeText(text).catch(function () { legacyCopy(text); });
    }
    legacyCopy(text);
    return Promise.resolve();
  }

  function legacyCopy(text) {
    var ta = document.createElement('textarea');
    ta.value = text;
    ta.style.cssText = 'position:fixed;top:-1000px;opacity:0;';
    document.documentElement.appendChild(ta);
    ta.select();
    try { document.execCommand('copy'); } catch (err) { /* ignore */ }
    ta.remove();
  }

  function onClick(e) {
    if (!e.isTrusted) return;
    if (!active || !currentInfo) return;
    e.preventDefault();
    e.stopPropagation();
    lastInfo = Object.assign({ css: fontInfoToCSS(currentInfo) }, currentInfo);
    try { chrome.runtime.sendMessage({ action: 'saveResult', key: 'lastIdentifiedFont', value: lastInfo }, function () { void chrome.runtime.lastError; }); } catch (err) { /* ignore */ }
    var info = currentInfo, x = e.clientX, y = e.clientY;
    root.CopyGate.check(true, function (signedIn) {
      if (signedIn) copyText(fontInfoToCSS(info));
      if (!active || currentInfo !== info) return; // the pointer has moved on to other text
      renderTooltip(info, signedIn ? 'Copied CSS to clipboard' : 'Sign in with Google to copy');
      positionTooltip(x, y);
    });
  }

  // Stop the page from reacting to presses while identifying fonts.
  function swallow(e) {
    if (active && currentInfo) { e.preventDefault(); e.stopPropagation(); }
  }

  function onKeyDown(e) {
    if (e.key === 'Escape') { e.preventDefault(); disable(); }
  }

  function onScroll() {
    if (currentEl && outline) positionOutline(currentEl);
  }

  function enable() {
    if (active) return;
    active = true;
    createElements();
    document.addEventListener('mousemove', onMouseMove, true);
    document.addEventListener('click', onClick, true);
    document.addEventListener('mousedown', swallow, true);
    document.addEventListener('mouseup', swallow, true);
    document.addEventListener('keydown', onKeyDown, true);
    window.addEventListener('scroll', onScroll, true);
  }

  function disable() {
    if (!active) return;
    active = false;
    document.removeEventListener('mousemove', onMouseMove, true);
    document.removeEventListener('click', onClick, true);
    document.removeEventListener('mousedown', swallow, true);
    document.removeEventListener('mouseup', swallow, true);
    document.removeEventListener('keydown', onKeyDown, true);
    window.removeEventListener('scroll', onScroll, true);
    removeElements();
    currentEl = null;
    currentInfo = null;
  }

  api.enable = enable;
  api.disable = disable;
  api.getState = function () { return { active: active, font: lastInfo }; };
})(typeof globalThis !== 'undefined' ? globalThis : this);
