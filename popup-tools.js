// SiteDNA popup: Colors tools (formats, shades, contrast, palettes), design-token export,
// element screenshot, responsive preview, Inspect page tools, SEO & accessibility, shortcuts.
// Page data is only written with textContent.
var PopupTools = (function () {
  'use strict';
  var DT = window.DesignTools;
  var opts = {
    showStatus: function () {},
    sendToTab: null,
    getDesign: function () { return { data: null, title: '', url: '' }; },
    generateMarkdown: null
  };
  var state = { color: null, palettes: [], audit: { seo: null, a11y: null, view: PopupPrefs.get('auditView', ['seo', 'a11y', 'perf'], 'seo'), loading: false }, assetKind: PopupPrefs.get('assetKind', ['all', 'image', 'svg', 'icon', 'social', 'video', 'font'], 'all'), elementCode: null };

  function $(id) { return document.getElementById(id); }
  function el(tag, cls, text) {
    var n = document.createElement(tag);
    if (cls) n.className = cls;
    if (text !== undefined && text !== null) n.textContent = text;
    return n;
  }
  function status(msg, type) { opts.showStatus(msg, type || 'success'); }

  function copy(text, label) {
    SignInGate.run(function () {
      navigator.clipboard.writeText(text).then(function () {
        status('Copied ' + (label || text) + '!', 'success');
      }).catch(function () { status('Could not copy to the clipboard.', 'error'); });
    });
  }

  function hostOf(url) { try { return new URL(url).hostname.replace(/^www\./, ''); } catch (e) { return 'page'; } }

  function download(text, filename, mime) {
    var blob = new Blob([text], { type: mime || 'text/plain' });
    var url = URL.createObjectURL(blob);
    var a = document.createElement('a');
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(function () { URL.revokeObjectURL(url); }, 1000);
  }

  // Active http(s) tab, or an error toast
  function withTab(cb) {
    chrome.tabs.query({ active: true, currentWindow: true }, function (tabs) {
      var tab = tabs && tabs[0];
      if (!tab || !tab.url || !/^https?:/.test(tab.url)) {
        status('This page does not support this tool. Open a website first.', 'error');
        return;
      }
      cb(tab);
    });
  }

  function send(tab, msg, cb) {
    if (opts.sendToTab) opts.sendToTab(tab, msg, cb || function () {});
    else chrome.tabs.sendMessage(tab.id, msg, function (r) { if (chrome.runtime.lastError) r = null; (cb || function () {})(r); });
  }

  // Ask the page without injecting anything (used for passive state sync)
  function peek(tab, msg, cb) {
    chrome.tabs.sendMessage(tab.id, msg, function (r) { if (chrome.runtime.lastError) r = null; cb(r); });
  }

  // ================= COLORS =================

  function setColor(input) {
    var f = DT.colorFormats(input);
    if (!f) return;
    state.color = f.hex.slice(0, 7);
    var pick = $('formatColorPick');
    if (pick) pick.value = state.color;
    var box = $('colorFormats');
    if (box) {
      box.textContent = '';
      [['HEX', f.hex], ['RGB', f.rgb], ['HSL', f.hsl], ['OKLCH', f.oklch]].forEach(function (p) {
        var b = el('button', 'format-chip');
        b.type = 'button';
        b.title = 'Copy ' + p[1];
        b.appendChild(el('span', 'format-chip-label', p[0]));
        b.appendChild(el('span', 'format-chip-value', p[1]));
        b.addEventListener('click', function () { copy(p[1]); });
        box.appendChild(b);
      });
    }
    var scale = $('shadeScale');
    if (scale) {
      scale.textContent = '';
      DT.shadeScale(state.color).forEach(function (s) {
        var b = el('button', 'shade');
        b.type = 'button';
        b.style.background = s.hex;
        b.title = s.step + ': ' + s.hex + ' (click to copy)';
        var light = DT.contrastRatio('#000000', s.hex) > DT.contrastRatio('#ffffff', s.hex);
        b.style.color = light ? '#0f172a' : '#ffffff';
        b.appendChild(el('span', 'shade-step', String(s.step)));
        b.appendChild(el('span', 'shade-hex', s.hex.slice(1)));
        b.addEventListener('click', function () { copy(s.hex); });
        scale.appendChild(b);
      });
    }
  }

  function shadesCss() {
    return DT.shadeScale(state.color).map(function (s) { return '--color-' + s.step + ': ' + s.hex + ';'; }).join('\n');
  }

  function shadesTailwind() {
    return 'brand: {\n' + DT.shadeScale(state.color).map(function (s) { return "  " + s.step + ": '" + s.hex + "',"; }).join('\n') + '\n},';
  }

  // ---- contrast ----

  var CC_KEY = 'sitedna.contrast';

  function ccUpdate(save) {
    var fgIn = $('ccFg'), bgIn = $('ccBg');
    if (!fgIn || !bgIn) return;
    var fg = DT.parseColor(fgIn.value), bg = DT.parseColor(bgIn.value);
    fgIn.classList.toggle('invalid', !fg);
    bgIn.classList.toggle('invalid', !bg);
    if (fg) $('ccFgPick').value = DT.toHex({ r: fg.r, g: fg.g, b: fg.b });
    if (bg) $('ccBgPick').value = DT.toHex({ r: bg.r, g: bg.g, b: bg.b });
    var ratioEl = $('ccRatio'), badges = $('ccBadges'), fix = $('ccFix'), prev = $('ccPreview');
    if (!fg || !bg) { ratioEl.textContent = '-'; badges.textContent = ''; fix.hidden = true; return; }
    prev.style.color = fgIn.value.trim();
    prev.style.background = bgIn.value.trim();
    var ratio = DT.contrastRatio(fg, bg);
    var r = DT.wcagRating(ratio);
    ratioEl.textContent = ratio.toFixed(2) + ':1';
    ratioEl.className = 'contrast-ratio ' + (r.aaNormal ? 'pass' : r.aaLarge ? 'partial' : 'fail');
    badges.textContent = '';
    [['AA', 'Normal text', r.aaNormal], ['AA', 'Large text', r.aaLarge], ['AAA', 'Normal text', r.aaaNormal], ['AAA', 'Large text', r.aaaLarge], ['AA', 'UI & icons', r.ui]].forEach(function (b) {
      var badge = el('span', 'cc-badge ' + (b[2] ? 'pass' : 'fail'));
      badge.appendChild(el('strong', null, (b[2] ? '\u2713 ' : '\u2717 ') + b[0]));
      badge.appendChild(el('span', null, b[1]));
      badges.appendChild(badge);
    });
    if (!r.aaNormal) {
      var s = DT.suggestTextColor(fgIn.value, bgIn.value, 4.5);
      fix.hidden = !s;
      if (s) {
        var fb = $('ccFixBtn');
        fb.textContent = s + '  (' + DT.contrastRatio(s, bg).toFixed(2) + ':1)';
        fb.style.setProperty('--fix', s);
        fb.dataset.hex = s;
      }
    } else fix.hidden = true;
    if (save) { try { localStorage.setItem(CC_KEY, JSON.stringify({ fg: fgIn.value, bg: bgIn.value })); } catch (e) {} }
  }

  function setContrast(which, value) {
    var input = $(which === 'fg' ? 'ccFg' : 'ccBg');
    if (!input) return;
    input.value = value;
    ccUpdate(true);
    var panel = $('contrastPanel');
    if (panel && panel.scrollIntoView) panel.scrollIntoView({ behavior: 'smooth', block: 'start' });
  }

  function initContrast() {
    if (!$('ccFg')) return;
    try {
      var saved = JSON.parse(localStorage.getItem(CC_KEY) || 'null');
      if (saved && saved.fg && saved.bg) { $('ccFg').value = saved.fg; $('ccBg').value = saved.bg; }
    } catch (e) {}
    ['ccFg', 'ccBg'].forEach(function (id) { $(id).addEventListener('input', function () { ccUpdate(true); }); });
    $('ccFgPick').addEventListener('input', function () { $('ccFg').value = this.value; ccUpdate(true); });
    $('ccBgPick').addEventListener('input', function () { $('ccBg').value = this.value; ccUpdate(true); });
    $('ccSwap').addEventListener('click', function () {
      var a = $('ccFg').value; $('ccFg').value = $('ccBg').value; $('ccBg').value = a; ccUpdate(true);
    });
    $('ccFixBtn').addEventListener('click', function () { if (this.dataset.hex) copy(this.dataset.hex); });
    $('ccFixApply').addEventListener('click', function () { var h = $('ccFixBtn').dataset.hex; if (h) setContrast('fg', h); });
    ccUpdate(false);
  }

  // ---- saved palettes ----

  function loadPalettes(cb) {
    chrome.storage.local.get({ savedPalettes: [] }, function (res) {
      state.palettes = Array.isArray(res.savedPalettes) ? res.savedPalettes : [];
      renderPalettes();
      if (cb) cb();
    });
  }

  function savePalettes() { chrome.storage.local.set({ savedPalettes: state.palettes }); renderPalettes(); }

  function addPalette(name, colors) {
    var clean = [];
    colors.forEach(function (c) {
      var p = DT.parseColor(c);
      if (!p) return;
      var hex = DT.toHex(p);
      if (clean.indexOf(hex) === -1) clean.push(hex);
    });
    if (!clean.length) { status('No colors to save yet.', 'error'); return; }
    state.palettes.unshift({ id: Date.now().toString(36), name: name, colors: clean.slice(0, 40), time: Date.now() });
    if (state.palettes.length > 30) state.palettes.length = 30;
    savePalettes();
    status('Saved "' + name + '" with ' + Math.min(clean.length, 40) + ' colors.', 'success');
  }

  function paletteCss(p) {
    var base = String(p.name).toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'palette';
    return ':root {\n' + p.colors.map(function (c, i) { return '  --' + base + '-' + (i + 1) + ': ' + c + ';'; }).join('\n') + '\n}';
  }

  var ICONS = {
    eye: ['M2 12s3.6-7 10-7 10 7 10 7-3.6 7-10 7-10-7-10-7z', 'M12 9a3 3 0 1 1 0 6 3 3 0 0 1 0-6z'],
    download: ['M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4', 'M7 10l5 5 5-5', 'M12 15V3'],
    replay: ['M3 12a9 9 0 1 0 3-6.7L3 8', 'M3 3v5h5'],
    copy: ['M11 9h9a2 2 0 0 1 2 2v9a2 2 0 0 1-2 2h-9a2 2 0 0 1-2-2v-9a2 2 0 0 1 2-2z', 'M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1'],
    trash: ['M3 6h18', 'M8 6V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2', 'M19 6l-1 14a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2L5 6', 'M10 11v6', 'M14 11v6'],
    pencil: ['M12 20h9', 'M16.5 3.5a2.1 2.1 0 0 1 3 3L7 19l-4 1 1-4z'],
    palette: ['M12 22a10 10 0 1 1 10-10c0 2.8-2.2 4-4.5 4H15a2 2 0 0 0-1.5 3.3c.9 1 .2 2.7-1.5 2.7z', 'M7.5 12h.01', 'M10 7.5h.01', 'M15 7.5h.01']
  };

  function icon(name) {
    var ns = 'http://www.w3.org/2000/svg';
    var svg = document.createElementNS(ns, 'svg');
    var attrs = { viewBox: '0 0 24 24', fill: 'none', stroke: 'currentColor', 'stroke-width': '2', 'stroke-linecap': 'round', 'stroke-linejoin': 'round', 'aria-hidden': 'true' };
    Object.keys(attrs).forEach(function (k) { svg.setAttribute(k, attrs[k]); });
    ICONS[name].forEach(function (d) {
      var path = document.createElementNS(ns, 'path');
      path.setAttribute('d', d);
      svg.appendChild(path);
    });
    return svg;
  }

  // Change the text of a button that has an icon, and keep the icon
  function setLabel(b, text) { (b.querySelector('span') || b).textContent = text; }

  function iconButton(cls, iconName, label, title, onClick) {
    var b = el('button', cls + ' icon-btn');
    b.type = 'button';
    if (title) b.title = title;
    b.appendChild(icon(iconName));
    if (label) b.appendChild(el('span', null, label));
    else b.setAttribute('aria-label', title);
    b.addEventListener('click', onClick);
    return b;
  }

  function renderPalettes() {
    var list = $('paletteList');
    if (!list) return;
    list.textContent = '';
    if (!state.palettes.length) {
      var empty = el('div', 'palette-empty');
      empty.appendChild(icon('palette'));
      empty.appendChild(el('strong', null, 'No saved palettes yet'));
      empty.appendChild(el('span', null, 'Pick some colors, or scan a page on the Design tab, then save them here.'));
      list.appendChild(empty);
      return;
    }
    state.palettes.forEach(function (p) {
      var card = el('div', 'palette-card');
      var head = el('div', 'palette-head');
      var name = el('span', 'palette-name', p.name);
      name.contentEditable = 'true';
      name.spellcheck = false;
      name.title = 'Click to rename';
      name.addEventListener('keydown', function (e) { if (e.key === 'Enter') { e.preventDefault(); name.blur(); } });
      name.addEventListener('blur', function () {
        var v = name.textContent.trim().slice(0, 60);
        if (v && v !== p.name) { p.name = v; savePalettes(); } else name.textContent = p.name;
      });
      var titles = el('div', 'palette-titles');
      var nameRow = el('div', 'palette-name-row');
      nameRow.appendChild(name);
      nameRow.appendChild(iconButton('palette-rename', 'pencil', '', 'Rename this palette', function () {
        name.focus();
        window.getSelection().selectAllChildren(name);
      }));
      titles.appendChild(nameRow);
      titles.appendChild(el('span', 'palette-count', p.colors.length + (p.colors.length === 1 ? ' color' : ' colors')));
      head.appendChild(titles);
      var actions = el('div', 'palette-actions');
      var cssBtn = iconButton('btn-ghost btn-sm', 'copy', 'CSS', 'Copy CSS variables', function () { copy(paletteCss(p), 'palette as CSS variables'); });
      var hexBtn = iconButton('btn-ghost btn-sm', 'copy', 'HEX', 'Copy HEX list', function () { copy(p.colors.join(', '), 'HEX list'); });
      var del = iconButton('palette-delete', 'trash', '', 'Delete this palette', function () {
        if (del.dataset.armed) {
          state.palettes = state.palettes.filter(function (x) { return x.id !== p.id; });
          savePalettes();
        } else {
          // The first click only asks
          del.dataset.armed = '1';
          var ask = el('span', null, 'Delete?');
          del.appendChild(ask);
          del.setAttribute('aria-label', 'Click again to delete this palette');
          setTimeout(function () {
            delete del.dataset.armed;
            ask.remove();
            del.setAttribute('aria-label', 'Delete this palette');
          }, 2500);
        }
      });
      actions.appendChild(cssBtn); actions.appendChild(hexBtn); actions.appendChild(del);
      head.appendChild(actions);
      card.appendChild(head);
      var sw = el('div', 'palette-swatches');
      p.colors.forEach(function (c) {
        var s = el('button', 'palette-swatch');
        s.type = 'button';
        s.style.background = c;
        s.title = c + ' (click to copy, right-click for details)';
        s.addEventListener('click', function () { copy(c); });
        s.addEventListener('contextmenu', function (e) { e.preventDefault(); setColor(c); var panel = $('colorToolsPanel'); if (panel) panel.scrollIntoView({ behavior: 'smooth' }); });
        sw.appendChild(s);
      });
      card.appendChild(sw);
      list.appendChild(card);
    });
  }

  function initColors() {
    if ($('formatColorPick')) {
      $('formatColorPick').addEventListener('input', function () { setColor(this.value); });
      $('copyShadesCss').addEventListener('click', function () { if (state.color) copy(shadesCss(), 'shades as CSS variables'); });
      $('copyShadesTw').addEventListener('click', function () { if (state.color) copy(shadesTailwind(), 'shades for Tailwind'); });
      $('useAsText').addEventListener('click', function () { if (state.color) setContrast('fg', state.color); });
      $('useAsBg').addEventListener('click', function () { if (state.color) setContrast('bg', state.color); });
      chrome.storage.local.get({ lastPickedColor: null }, function (res) {
        setColor(res.lastPickedColor && res.lastPickedColor.hex ? res.lastPickedColor.hex : '#7c3aed');
      });
    }
    initContrast();
    if ($('paletteList')) {
      loadPalettes();
      $('saveHistoryPalette').addEventListener('click', function () {
        chrome.storage.local.get({ colorHistory: [] }, function (res) {
          var cols = (res.colorHistory || []).slice(0, 20).map(function (c) { return c.hex; });
          addPalette('Picked colors ' + new Date().toLocaleDateString(), cols);
        });
      });
      $('savePagePalette').addEventListener('click', function () {
        var d = opts.getDesign();
        if (!d.data || !d.data.colors || !d.data.colors.length) { status('Scan a page on the Design tab first.', 'error'); return; }
        addPalette(hostOf(d.url) + ' palette', d.data.colors.map(function (c) { return c.value; }));
      });
      chrome.storage.onChanged.addListener(function (ch, area) {
        if (area === 'local' && ch.savedPalettes) { state.palettes = ch.savedPalettes.newValue || []; renderPalettes(); }
      });
    }
  }

  // ================= DESIGN EXPORT =================

  var EXPORTS = {
    md: { ext: 'md', mime: 'text/markdown', name: 'design-system' },
    css: { ext: 'css', mime: 'text/css', name: 'design-tokens' },
    tailwind: { ext: 'js', mime: 'text/javascript', name: 'tailwind.config' },
    json: { ext: 'json', mime: 'application/json', name: 'design-tokens' }
  };

  function buildExport(format) {
    var d = opts.getDesign();
    if (!d.data) return null;
    var meta = { url: d.url, title: d.title };
    if (format === 'css') return DT.toCssVariables(d.data, meta);
    if (format === 'tailwind') return DT.toTailwindConfig(d.data, meta);
    if (format === 'json') return DT.toJsonTokens(d.data, meta);
    return opts.generateMarkdown ? opts.generateMarkdown(d.data, d.title, d.url) : null;
  }

  function exportDesign(format, mode) {
    var text = buildExport(format);
    if (!text) { status('No design system data yet.', 'error'); return; }
    if (mode === 'copy') { copy(text, EXPORTS[format].name + '.' + EXPORTS[format].ext); return; }
    var d = opts.getDesign();
    var e = EXPORTS[format] || EXPORTS.md;
    var file = format === 'tailwind' ? 'tailwind.config.js' : e.name + '-' + hostOf(d.url) + '.' + e.ext;
    SignInGate.run(function () {
      download(text, file, e.mime);
      status('Exported ' + file + '!', 'success');
    });
  }

  function exportFormat() { var s = $('designExportFormat'); return s ? s.value : 'md'; }

  function initDesignExport() {
    var sel = $('designExportFormat');
    if (!sel) return;
    try { var saved = localStorage.getItem('sitedna.exportFormat'); if (saved && EXPORTS[saved]) sel.value = saved; } catch (e) {}
    sel.addEventListener('change', function () { try { localStorage.setItem('sitedna.exportFormat', sel.value); } catch (e) {} });
    $('copyDesignExport').addEventListener('click', function () { exportDesign(exportFormat(), 'copy'); });
  }

  // ================= CAPTURE: element + responsive =================

  function startElementShot(format) {
    withTab(function (tab) {
      send(tab, { action: 'pt:start', mode: 'element-shot', format: format || 'png' }, function (r) {
        if (!r || !r.success) { status('Could not start element capture. Reload the page and try again.', 'error'); return; }
        window.close();
      });
    });
  }

  function initResponsive() {
    var b = $('openResponsive');
    if (!b) return;
    b.addEventListener('click', function () {
      // The preview page asks for site access itself: the popup can close while the browser asks
      withTab(function (tab) {
        chrome.tabs.create({ url: chrome.runtime.getURL('responsive.html') + '?url=' + encodeURIComponent(tab.url), index: tab.index + 1 });
        window.close();
      });
    });
  }

  // ================= INSPECT: page tools =================

  var PT_LABELS = {
    ruler: ['Measure Page', 'Stop Measuring'],
    edit: ['Edit Page', 'Stop Editing'],
    'copy-code': ['Pick an Element', 'Cancel Picking']
  };

  function syncPtButtons(mode) {
    document.querySelectorAll('[data-pt-mode]').forEach(function (b) {
      var m = b.dataset.ptMode;
      var l = PT_LABELS[m];
      if (l) b.textContent = mode === m ? l[1] : l[0];
      b.classList.toggle('is-on', mode === m);
    });
  }

  function initPageTools() {
    document.querySelectorAll('[data-pt-mode]').forEach(function (b) {
      b.addEventListener('click', function () {
        var m = b.dataset.ptMode;
        withTab(function (tab) {
          send(tab, { action: 'pt:start', mode: m, toggle: true }, function (r) {
            if (!r || !r.success) { status('Could not start the tool. Reload the page and try again.', 'error'); return; }
            syncPtButtons(r.mode);
            if (r.mode) setTimeout(function () { window.close(); }, 250);
          });
        });
      });
    });
    // element code result
    chrome.storage.local.get({ lastElementCode: null }, function (res) { if (res.lastElementCode) showElementCode(res.lastElementCode); });
    chrome.storage.onChanged.addListener(function (ch, area) {
      if (area === 'local' && ch.lastElementCode && ch.lastElementCode.newValue) showElementCode(ch.lastElementCode.newValue);
    });
    var bind = function (id, fn) { var n = $(id); if (n) n.addEventListener('click', fn); };
    bind('copyElementHtml', function () { if (state.elementCode) copy(state.elementCode.html, 'HTML'); });
    bind('copyElementCss', function () { if (state.elementCode) copy(state.elementCode.css, 'CSS'); });
    bind('copyElementBoth', function () { if (state.elementCode) copy(state.elementCode.html + '\n\n<style>\n' + state.elementCode.css + '\n</style>\n', 'HTML + CSS'); });
    bind('openCodepen', SignInGate.guard(openCodepen));
  }

  function showElementCode(code) {
    state.elementCode = code;
    var box = $('elementCodeResult');
    if (!box) return;
    box.hidden = false;
    $('elementCodeTitle').textContent = code.selector + (code.nodes ? '  \u00b7  ' + code.nodes + ' elements' : '');
    var preview = code.html.length > 1800 ? code.html.slice(0, 1800) + '\n\u2026' : code.html;
    var css = code.css.length > 1800 ? code.css.slice(0, 1800) + '\n\u2026' : code.css;
    $('elementCodePreview').textContent = preview + '\n\n/* CSS */\n' + css;
  }

  // CodePen export sends the copied element's HTML and CSS to codepen.io, so it takes a second
  // click to confirm. Firefox also asks for its "website content" data permission.
  var codepenArmed = 0;
  var dataConsent = { supported: false };
  try {
    chrome.permissions.getAll(function (p) {
      void chrome.runtime.lastError;
      dataConsent.supported = !!(p && p.data_collection);
    });
  } catch (e) {}

  function openCodepen() {
    var c = state.elementCode;
    if (!c) return;
    var b = $('openCodepen');
    if (!codepenArmed || Date.now() - codepenArmed > 6000) {
      codepenArmed = Date.now();
      if (b) setLabel(b, 'Send to CodePen?');
      status('This sends the element\'s HTML and CSS to codepen.io. Click again to continue.', 'info');
      setTimeout(function () { if (b && Date.now() - codepenArmed >= 6000) setLabel(b, 'CodePen'); }, 6100);
      return;
    }
    codepenArmed = 0;
    if (b) setLabel(b, 'CodePen');
    if (dataConsent.supported) {
      chrome.permissions.request({ data_collection: ['websiteContent'] }).then(function (ok) {
        if (ok) postToCodepen(c);
        else status('CodePen export needs permission to share website content.', 'error');
      }, function () { status('CodePen export needs permission to share website content.', 'error'); });
      return;
    }
    postToCodepen(c);
  }

  function postToCodepen(c) {
    var form = document.createElement('form');
    form.method = 'POST';
    form.action = 'https://codepen.io/pen/define';
    form.target = '_blank';
    var input = document.createElement('input');
    input.type = 'hidden';
    input.name = 'data';
    input.value = JSON.stringify({ title: c.selector + ' from ' + hostOf(c.url), html: c.html, css: c.css, editors: '110' });
    form.appendChild(input);
    document.body.appendChild(form);
    form.submit();
    form.remove();
  }

  // ================= ASSETS: filter =================

  function applyAssetFilter() {
    var counts = { all: 0 };
    var items = document.querySelectorAll('#imagePreview .image-item');
    items.forEach(function (item) {
      var k = item.dataset.kind || 'image';
      counts.all++;
      counts[k] = (counts[k] || 0) + 1;
    });
    // A remembered filter with nothing on this page shows everything instead
    var kind = state.assetKind === 'font' || counts[state.assetKind] ? state.assetKind : 'all';
    items.forEach(function (item) { item.hidden = !(kind === 'all' || kind === (item.dataset.kind || 'image')); });
    document.querySelectorAll('#images .asset-filter').forEach(function (b) {
      var k = b.dataset.kind;
      b.classList.toggle('active', k === kind);
      if (k === 'font') return; // counted by PopupInsights
      var base = b.dataset.label || b.textContent.replace(/\s*\(\d+\)$/, '');
      b.dataset.label = base;
      b.textContent = base + (counts[k] ? ' (' + counts[k] + ')' : '');
      b.disabled = k !== 'all' && !counts[k];
    });
  }

  function initAssets() {
    document.querySelectorAll('#images .asset-filter').forEach(function (b) {
      b.addEventListener('click', function () {
        state.assetKind = b.dataset.kind;
        PopupPrefs.set('assetKind', state.assetKind);
        applyAssetFilter();
        if (typeof PopupInsights !== 'undefined') PopupInsights.assetKind(state.assetKind);
      });
    });
  }

  // ================= AUDIT: SEO & accessibility =================

  function auditView(v) {
    state.audit.view = v;
    document.querySelectorAll('.audit-view').forEach(function (b) { b.classList.toggle('active', b.dataset.view === v); });
    $('seoView').hidden = v !== 'seo';
    $('a11yView').hidden = v !== 'a11y';
    if ($('perfView')) $('perfView').hidden = v !== 'perf';
    if (v === 'seo' && !state.audit.seo) scanSeo();
    if (v === 'a11y' && !state.audit.a11y) scanA11y();
    if (v === 'perf' && typeof PopupInsights !== 'undefined') PopupInsights.scanPerf(updateCopyAudit);
    updateCopyAudit();
  }

  function updateCopyAudit() {
    var b = $('copyAudit');
    if (!b) return;
    if (state.audit.view === 'perf') { b.disabled = !(typeof PopupInsights !== 'undefined' && PopupInsights.hasPerf()); return; }
    b.disabled = !(state.audit.view === 'seo' ? state.audit.seo : state.audit.a11y);
  }

  function scanSeo() {
    withTab(function (tab) {
      $('seoSummary').textContent = 'Scanning\u2026';
      var done = ScanLoader.start('auditRescan');
      send(tab, { action: 'pt:seo' }, function (r) {
        done(!!(r && r.success), r && r.success ? 'SEO report rescanned.' : '');
        if (!r || !r.success) { $('seoSummary').textContent = 'Could not read this page. Reload it and press Rescan.'; return; }
        state.audit.seo = r.data;
        renderSeo(r.data);
        updateCopyAudit();
      });
    });
  }

  function levelIcon(level) { return level === 'ok' ? '\u2713' : level === 'warn' ? '!' : '\u2717'; }

  function renderSeo(d) {
    var checks = DT.seoChecks(d);
    var bad = checks.filter(function (c) { return c.level === 'error'; }).length;
    var warn = checks.filter(function (c) { return c.level === 'warn'; }).length;
    $('seoSummary').textContent = checks.length - bad - warn + ' passed, ' + warn + ' to improve, ' + bad + ' missing \u00b7 ' + d.wordCount + ' words \u00b7 ' + d.links.internal + ' internal and ' + d.links.external + ' external links';

    var serp = $('serpPreview');
    serp.textContent = '';
    var top = el('div', 'serp-site');
    if (d.favicon) { var fi = el('img', 'serp-favicon'); fi.src = d.favicon; fi.alt = ''; fi.addEventListener('error', function () { fi.remove(); }); top.appendChild(fi); }
    var siteText = el('div', 'serp-site-text');
    siteText.appendChild(el('span', 'serp-name', (d.og['og:site_name'] || d.host)));
    siteText.appendChild(el('span', 'serp-url', d.url.replace(/^https?:\/\//, '').replace(/\?.*$/, '').slice(0, 70)));
    top.appendChild(siteText);
    serp.appendChild(top);
    serp.appendChild(el('div', 'serp-title', d.title ? (d.title.length > 60 ? d.title.slice(0, 58) + '\u2026' : d.title) : '(no title)'));
    serp.appendChild(el('div', 'serp-desc', d.description ? (d.description.length > 160 ? d.description.slice(0, 157) + '\u2026' : d.description) : 'No meta description. Google will pick text from the page.'));

    var social = $('socialPreview');
    social.textContent = '';
    var img = d.og['og:image'] || d.twitter['twitter:image'];
    var card = el('div', 'social-card');
    if (img) {
      var im = el('img', 'social-img'); im.src = img; im.alt = '';
      im.addEventListener('error', function () { im.replaceWith(el('div', 'social-img missing', 'Image could not load')); });
      card.appendChild(im);
    } else card.appendChild(el('div', 'social-img missing', 'No og:image: shares will have no picture'));
    var body = el('div', 'social-body');
    body.appendChild(el('div', 'social-host', d.host.toUpperCase()));
    body.appendChild(el('div', 'social-title', d.og['og:title'] || d.twitter['twitter:title'] || d.title || '(no title)'));
    body.appendChild(el('div', 'social-desc', d.og['og:description'] || d.twitter['twitter:description'] || d.description || ''));
    card.appendChild(body);
    social.appendChild(card);

    var list = $('seoChecks');
    list.textContent = '';
    checks.forEach(function (c) {
      var row = el('div', 'check-row ' + c.level);
      row.appendChild(el('span', 'check-icon', levelIcon(c.level)));
      var t = el('div', 'check-text');
      t.appendChild(el('span', 'check-label', c.label));
      t.appendChild(el('span', 'check-detail', c.detail));
      row.appendChild(t);
      list.appendChild(row);
    });

    var meta = $('seoMeta');
    meta.textContent = '';
    var pairs = [['title', d.title], ['description', d.description], ['canonical', d.canonical], ['robots', d.robots], ['lang', d.lang], ['viewport', d.viewport]];
    Object.keys(d.og).forEach(function (k) { pairs.push([k, d.og[k]]); });
    Object.keys(d.twitter).forEach(function (k) { pairs.push([k, d.twitter[k]]); });
    if (d.schemaTypes.length) pairs.push(['JSON-LD', d.schemaTypes.join(', ')]);
    pairs.forEach(function (p) {
      if (!p[1]) return;
      var dt = el('dt', null, p[0]);
      var dd = el('dd', null, p[1]);
      dd.title = 'Click to copy';
      dd.addEventListener('click', function () { copy(p[1], p[0]); });
      meta.appendChild(dt); meta.appendChild(dd);
    });

    var hs = $('seoHeadings');
    hs.textContent = '';
    if (!d.headings.length) hs.appendChild(el('p', 'empty-note', 'No headings on this page.'));
    d.headings.forEach(function (h) {
      var row = el('div', 'heading-row');
      row.style.paddingLeft = ((h.level - 1) * 14) + 'px';
      row.appendChild(el('span', 'heading-tag h' + h.level, 'H' + h.level));
      row.appendChild(el('span', 'heading-text', h.text || '(empty)'));
      hs.appendChild(row);
    });
  }

  function scanA11y() {
    withTab(function (tab) {
      $('a11ySummary').textContent = 'Checking\u2026';
      var done = ScanLoader.start('auditRescan');
      send(tab, { action: 'pt:a11y' }, function (r) {
        done(!!(r && r.success), r && r.success ? 'Accessibility report rescanned.' : '');
        if (!r || !r.success) { $('a11ySummary').textContent = 'Could not check this page. Reload it and press Rescan.'; return; }
        state.audit.a11y = r.data;
        renderA11y(r.data);
        updateCopyAudit();
      });
    });
  }

  function renderA11y(items) {
    var issues = items.filter(function (i) { return i.count; });
    var total = issues.reduce(function (s, i) { return s + i.count; }, 0);
    $('a11ySummary').textContent = issues.length ? total + ' possible issues in ' + issues.length + ' areas' : 'No issues found by the quick check.';
    var list = $('a11yChecks');
    list.textContent = '';
    items.forEach(function (it) {
      var row = el('div', 'check-row ' + it.severity);
      row.appendChild(el('span', 'check-icon', levelIcon(it.severity)));
      var t = el('div', 'check-text');
      t.appendChild(el('span', 'check-label', it.label + (it.count ? ' (' + it.count + ')' : '')));
      t.appendChild(el('span', 'check-detail', it.count ? it.hint : 'None found'));
      if (it.samples.length) {
        var ul = el('ul', 'check-samples');
        it.samples.forEach(function (s) { ul.appendChild(el('li', null, s)); });
        t.appendChild(ul);
      }
      row.appendChild(t);
      if (it.count && it.id !== 'lang') {
        var b = iconButton('btn-ghost btn-sm', 'eye', 'Show', 'Outline these on the page', function () {
          withTab(function (tab) { send(tab, { action: 'pt:highlight', category: it.id }, function () { window.close(); }); });
        });
        row.appendChild(b);
      }
      list.appendChild(row);
    });
  }

  function auditReport() {
    var d = state.audit.seo, a = state.audit.a11y;
    var lines = [];
    if (state.audit.view === 'perf') return typeof PopupInsights !== 'undefined' ? PopupInsights.perfReport() : '';
    if (state.audit.view === 'seo' && d) {
      lines.push('SEO report for ' + d.url, '');
      DT.seoChecks(d).forEach(function (c) { lines.push('[' + c.level.toUpperCase() + '] ' + c.label + ': ' + c.detail); });
      lines.push('', 'Title: ' + d.title, 'Description: ' + d.description, '', 'Headings:');
      d.headings.forEach(function (h) { lines.push(new Array(h.level).join('  ') + 'H' + h.level + ' ' + h.text); });
    } else if (a) {
      lines.push('Accessibility quick check', '');
      a.forEach(function (i) {
        lines.push('[' + i.severity.toUpperCase() + '] ' + i.label + ': ' + i.count + (i.count ? ' (' + i.hint + ')' : ''));
        i.samples.forEach(function (s) { lines.push('    - ' + s); });
      });
    }
    return lines.join('\n');
  }

  function syncPageState() {
    chrome.tabs.query({ active: true, currentWindow: true }, function (tabs) {
      var tab = tabs && tabs[0];
      if (!tab || !/^https?:/.test(tab.url || '')) return;
      peek(tab, { action: 'pt:state' }, function (r) {
        if (!r) return;
        syncPtButtons(r.mode);
        document.querySelectorAll('.sim-btn').forEach(function (b) { b.classList.toggle('active', b.dataset.sim === (r.sim || 'none')); });
        var f = $('toggleFocusOrder');
        if (f) { f.dataset.on = r.focus ? '1' : ''; setLabel(f, r.focus ? 'Hide' : 'Show on page'); }
      });
    });
  }

  function initAudit() {
    if (!$('audit')) return;
    document.querySelectorAll('.audit-view').forEach(function (b) { b.addEventListener('click', function () { PopupPrefs.set('auditView', b.dataset.view); auditView(b.dataset.view); }); });
    $('auditRescan').addEventListener('click', function () {
      if (state.audit.view === 'perf') { if (typeof PopupInsights !== 'undefined') { $('copyAudit').disabled = true; PopupInsights.scanPerf(updateCopyAudit, true); } }
      else if (state.audit.view === 'seo') { state.audit.seo = null; scanSeo(); } else { state.audit.a11y = null; scanA11y(); }
    });
    $('copyAudit').addEventListener('click', function () { var r = auditReport(); if (r) copy(r, 'report'); });
    document.querySelectorAll('.sim-btn').forEach(function (b) {
      b.addEventListener('click', function () {
        withTab(function (tab) {
          send(tab, { action: 'pt:simulate', type: b.dataset.sim }, function (r) {
            if (!r || !r.success) { status('Could not change the page view.', 'error'); return; }
            document.querySelectorAll('.sim-btn').forEach(function (x) { x.classList.toggle('active', x.dataset.sim === r.sim); });
          });
        });
      });
    });
    $('toggleFocusOrder').addEventListener('click', function () {
      var btn = this;
      var show = !btn.dataset.on;
      withTab(function (tab) {
        send(tab, { action: 'pt:focusOrder', show: show }, function (r) {
          if (!r || !r.success) { status('Could not show the focus order.', 'error'); return; }
          btn.dataset.on = show ? '1' : '';
          setLabel(btn, show ? 'Hide' : 'Show on page');
          if (show) status(r.count + ' focusable elements numbered on the page.', 'success');
        });
      });
    });
  }

  // ================= SHORTCUTS =================

  function renderShortcuts() {
    var list = $('shortcutList');
    if (!list || !chrome.commands) return;
    var ORDER = ['_execute_action', 'toggle-color-picker', 'toggle-font-identifier', 'capture-visible', 'element-screenshot', 'toggle-ruler', 'copy-element-code', 'toggle-edit-page'];
    chrome.commands.getAll(function (cmds) {
      list.textContent = '';
      (cmds || []).slice().sort(function (a, b) {
        var ia = ORDER.indexOf(a.name), ib = ORDER.indexOf(b.name);
        return (ia === -1 ? 99 : ia) - (ib === -1 ? 99 : ib);
      }).forEach(function (c) {
        var row = el('div', 'shortcut-row');
        row.appendChild(el('span', 'shortcut-desc', c.name === '_execute_action' ? 'Open Design Scanner' : (c.description || c.name)));
        var keys = el('span', 'shortcut-keys' + (c.shortcut ? '' : ' unset'));
        if (c.shortcut) {
          c.shortcut.split('+').forEach(function (k, i) {
            if (i) keys.appendChild(document.createTextNode(' + '));
            keys.appendChild(el('kbd', null, k));
          });
        } else keys.textContent = 'Not set';
        row.appendChild(keys);
        list.appendChild(row);
      });
    });
  }

  function initShortcuts() {
    var b = $('editShortcuts');
    if (b) b.addEventListener('click', function () { chrome.tabs.create({ url: 'chrome://extensions/shortcuts' }); });
  }

  // ================= public =================

  function init(options) {
    if (!DT) return;
    Object.keys(options || {}).forEach(function (k) { if (options[k]) opts[k] = options[k]; });
    initColors();
    initDesignExport();
    initResponsive();
    initPageTools();
    initAssets();
    initAudit();
    initShortcuts();
  }

  function show(tabName) {
    if (tabName === 'audit') auditView(state.audit.view);
    if (tabName === 'images') {
      applyAssetFilter();
      if (typeof PopupInsights !== 'undefined') PopupInsights.assetKind(state.assetKind);
    }
    if (tabName === 'shortcuts') renderShortcuts();
    if (tabName === 'inspector' || tabName === 'audit') syncPageState();
  }

  return {
    init: init,
    show: show,
    setColor: setColor,
    iconButton: iconButton,
    setLabel: setLabel,
    exportDesign: exportDesign,
    exportFormat: exportFormat,
    startElementShot: startElementShot,
    applyAssetFilter: applyAssetFilter
  };
})();
