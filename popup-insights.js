// SiteDNA popup: Motion inspector (Inspect tab), Fonts (Assets tab) and Performance (Audit tab).
// Talks to page-insights.js with "pi:" messages; formatting helpers come from insights-core.js.
var PopupInsights = (function () {
  'use strict';

  var IC = typeof InsightsCore !== 'undefined' ? InsightsCore : null;
  var opts = { showStatus: function () {}, sendToTab: null };
  var state = {
    motion: null, motionKind: PopupPrefs.get('motionKind', ['all', 'animation', 'transition', 'keyframes'], 'all'),
    fonts: null, fontsLoading: false,
    perf: null, perfLoading: false
  };

  function $(id) { return document.getElementById(id); }
  function el(tag, cls, text) {
    var n = document.createElement(tag);
    if (cls) n.className = cls;
    if (text !== undefined && text !== null) n.textContent = text;
    return n;
  }
  function btn(text, cls, title) {
    var b = el('button', cls, text);
    b.type = 'button';
    if (title) b.title = title;
    return b;
  }
  // The purple button with an icon used in every list
  function iconBtn(text, icon, title) { return PopupTools.iconButton('btn-ghost btn-sm', icon, text, title, function () {}); }
  function status(msg, type) { opts.showStatus(msg, type || 'success'); }

  function copy(text, label) {
    SignInGate.run(function () {
      navigator.clipboard.writeText(text).then(function () {
        status('Copied ' + (label || 'to the clipboard') + '!', 'success');
      }).catch(function () { status('Could not copy to the clipboard.', 'error'); });
    });
  }

  function saveBlob(blob, filename) {
    var url = URL.createObjectURL(blob);
    var a = document.createElement('a');
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(function () { URL.revokeObjectURL(url); }, 4000);
  }

  function hostOf(url) { try { return new URL(url).hostname.replace(/^www\./, ''); } catch (e) { return 'page'; } }

  function withTab(cb, quiet) {
    chrome.tabs.query({ active: true, currentWindow: true }, function (tabs) {
      var tab = tabs && tabs[0];
      if (!tab || !tab.url || !/^https?:/.test(tab.url)) {
        if (!quiet) status('This page does not support this tool. Open a website first.', 'error');
        cb(null);
        return;
      }
      cb(tab);
    });
  }

  function send(tab, msg, cb) {
    if (opts.sendToTab) opts.sendToTab(tab, msg, cb || function () {});
    else chrome.tabs.sendMessage(tab.id, msg, function (r) { if (chrome.runtime.lastError) r = null; (cb || function () {})(r); });
  }

  var SVG_NS = 'http://www.w3.org/2000/svg';
  function curve(easing) {
    var svg = document.createElementNS(SVG_NS, 'svg');
    svg.setAttribute('viewBox', '-2 -2 44 28');
    svg.setAttribute('class', 'motion-curve');
    svg.setAttribute('aria-hidden', 'true');
    var base = document.createElementNS(SVG_NS, 'path');
    base.setAttribute('d', 'M0,24 L40,0');
    base.setAttribute('class', 'motion-curve-base');
    var p = document.createElementNS(SVG_NS, 'path');
    p.setAttribute('d', IC.easingPath(easing || 'linear', 40, 24));
    p.setAttribute('class', 'motion-curve-line');
    svg.appendChild(base);
    svg.appendChild(p);
    return svg;
  }

  // ================= MOTION =================

  var STATE_LABEL = { running: 'Playing', paused: 'Paused', finished: 'Played once', idle: 'On hover / change', unused: 'Not used', pending: 'Starting' };
  var TYPE_LABEL = { animation: 'Animation', transition: 'Transition', script: 'JS animation', keyframes: '@keyframes' };

  function scanMotion() {
    withTab(function (tab) {
      if (!tab) return;
      $('motionSummary').hidden = false;
      $('motionSummary').textContent = 'Scanning\u2026';
      send(tab, { action: 'pi:motion' }, function (r) {
        if (!r || !r.success) { $('motionSummary').textContent = 'Could not read this page. Reload it and try again.'; return; }
        state.motion = r.data;
        renderMotion();
      });
    });
  }

  function motionTitle(it) {
    if (it.type === 'transition') return it.property === 'all' ? 'All properties' : it.property;
    return it.name || 'Animation';
  }

  function motionMeta(it) {
    var parts = [];
    if (it.selector) parts.push(it.selector + (it.count > 1 ? ' +' + (it.count - 1) + ' more' : ''));
    if (it.type !== 'keyframes') {
      parts.push(IC.formatMs(it.duration));
      if (it.easing) parts.push(it.easing);
      if (it.delay) parts.push('delay ' + IC.formatMs(it.delay));
      if (it.iterations === 'infinite') parts.push('loops');
      else if (it.iterations > 1) parts.push(it.iterations + '\u00d7');
    } else parts.push((it.frames || []).length + ' keyframes');
    return parts.join(' \u00b7 ');
  }

  function renderMotion() {
    var d = state.motion;
    if (!d) return;
    var items = d.items;
    var counts = { all: items.length, animation: 0, transition: 0, keyframes: 0 };
    items.forEach(function (it) {
      var k = it.type === 'script' ? 'animation' : it.type;
      counts[k] = (counts[k] || 0) + 1;
    });
    var live = items.filter(function (it) { return it.state === 'running'; }).length;
    $('motionSummary').textContent = items.length
      ? counts.animation + ' animations, ' + counts.transition + ' transitions' + (counts.keyframes ? ', ' + counts.keyframes + ' unused @keyframes' : '') + (live ? ' \u00b7 ' + live + ' playing now' : '')
      : 'No animations or transitions found on this page.';
    $('motionToolbar').hidden = !items.length;
    $('motionFilters').hidden = !items.length;
    $('motionCopyAll').disabled = !items.length;

    // A remembered filter with nothing on this page shows everything instead
    var kind = counts[state.motionKind] ? state.motionKind : 'all';
    document.querySelectorAll('.motion-filter').forEach(function (b) {
      var k = b.dataset.kind;
      var base = b.dataset.label || b.textContent.replace(/\s*\(\d+\)$/, '');
      b.dataset.label = base;
      b.textContent = base + (counts[k] ? ' (' + counts[k] + ')' : '');
      b.disabled = k !== 'all' && !counts[k];
      b.classList.toggle('active', k === kind);
    });

    var tokens = IC.motionTokens(items);
    var tk = $('motionTokens');
    tk.textContent = '';
    tk.hidden = !tokens.durations.length;
    if (tokens.durations.length) {
      var row1 = el('div', 'token-row');
      row1.appendChild(el('span', 'token-label', 'Durations'));
      tokens.durations.slice(0, 8).forEach(function (t) {
        var c = btn(t.value, 'token-chip', 'Used ' + t.count + '\u00d7. Click to copy');
        c.addEventListener('click', function () { copy(t.value, t.value); });
        row1.appendChild(c);
      });
      tk.appendChild(row1);
      var row2 = el('div', 'token-row');
      row2.appendChild(el('span', 'token-label', 'Easings'));
      tokens.easings.slice(0, 6).forEach(function (t) {
        var c = btn(t.value, 'token-chip', 'Used ' + t.count + '\u00d7. Click to copy');
        c.addEventListener('click', function () { copy(t.value, t.value); });
        row2.appendChild(c);
      });
      tk.appendChild(row2);
    }

    var list = $('motionList');
    list.textContent = '';
    var shown = items.filter(function (it) {
      var k = it.type === 'script' ? 'animation' : it.type;
      return kind === 'all' || kind === k;
    });
    shown.slice(0, 150).forEach(function (it) {
      var row = el('div', 'motion-row');
      row.appendChild(curve(it.type === 'keyframes' ? 'linear' : it.easing));
      var main = el('div', 'motion-main');
      var top = el('div', 'motion-top');
      top.appendChild(el('span', 'motion-name', motionTitle(it)));
      top.appendChild(el('span', 'motion-type', TYPE_LABEL[it.type] || it.type));
      var st = el('span', 'motion-state ' + (it.state || ''), STATE_LABEL[it.state] || it.state || '');
      top.appendChild(st);
      main.appendChild(top);
      main.appendChild(el('div', 'motion-meta', motionMeta(it)));
      row.appendChild(main);
      var actions = el('div', 'motion-actions');
      if (it.count) {
        var show = iconBtn('Show', 'eye', 'Outline the elements that use it');
        show.addEventListener('click', function () {
          withTab(function (tab) { if (tab) send(tab, { action: 'pi:motionShow', id: it.id }, function (r) { if (r && r.count) window.close(); }); });
        });
        actions.appendChild(show);
      }
      if (it.canReplay) {
        var rp = iconBtn('Replay', 'replay', 'Play it again on the page');
        rp.addEventListener('click', function () {
          withTab(function (tab) {
            if (!tab) return;
            send(tab, { action: 'pi:motionReplay', id: it.id }, function (r) {
              if (r && r.count) status('Replaying on ' + r.count + ' element' + (r.count > 1 ? 's' : '') + '.', 'success');
              else status('This animation can\u2019t be replayed. Try Rescan.', 'error');
            });
          });
        });
        actions.appendChild(rp);
      }
      var cp = iconBtn('CSS', 'copy', 'Copy as CSS');
      cp.addEventListener('click', function () { copy(IC.motionCss(it), 'CSS'); });
      actions.appendChild(cp);
      row.appendChild(actions);
      list.appendChild(row);
    });
    if (shown.length > 150) list.appendChild(el('p', 'empty-note', 'Showing the first 150 of ' + shown.length + '. Use Copy all CSS to get every one.'));
  }

  function motionControl(cmd) {
    withTab(function (tab) {
      if (!tab) return;
      send(tab, { action: 'pi:motionControl', cmd: cmd }, function (r) {
        if (!r || !r.success) { status('Could not change the page\u2019s animations.', 'error'); return; }
        document.querySelectorAll('[data-motion]').forEach(function (b) { b.classList.toggle('active', b.dataset.motion === cmd); });
        status(cmd === 'pause' ? 'Animations paused.' : cmd === 'slow' ? 'Animations at quarter speed.' : 'Animations back to normal speed.', 'success');
      });
    });
  }

  function initMotion() {
    if (!$('motionScan')) return;
    $('motionScan').addEventListener('click', scanMotion);
    $('motionCopyAll').addEventListener('click', function () {
      if (state.motion) copy(IC.motionStylesheet(state.motion.items), 'all motion CSS');
    });
    document.querySelectorAll('[data-motion]').forEach(function (b) {
      b.addEventListener('click', function () { motionControl(b.dataset.motion); });
    });
    document.querySelectorAll('.motion-filter').forEach(function (b) {
      b.addEventListener('click', function () { state.motionKind = b.dataset.kind; PopupPrefs.set('motionKind', state.motionKind); renderMotion(); });
    });
  }

  // ================= FONTS =================

  function fetchText(url) {
    return fetch(url, { credentials: 'omit' }).then(function (r) { return r.ok ? r.text() : ''; }).catch(function () { return ''; });
  }

  // Reads stylesheets the page couldn't (cross-origin), including one level of @import.
  function fetchBlockedFaces(urls) {
    var seen = {};
    function load(url, depth) {
      if (seen[url] || depth > 2) return Promise.resolve([]);
      seen[url] = 1;
      return fetchText(url).then(function (css) {
        var faces = IC.parseFontFaces(css, url);
        var imports = [], re = /@import\s+(?:url\(\s*)?['"]?([^'")\s;]+)['"]?\s*\)?/gi, m;
        while ((m = re.exec(css))) { try { imports.push(new URL(m[1], url).href); } catch (e) {} }
        return Promise.all(imports.slice(0, 10).map(function (u) { return load(u, depth + 1); })).then(function (more) {
          return more.reduce(function (a, b) { return a.concat(b); }, faces);
        });
      });
    }
    return Promise.all(urls.slice(0, 30).map(function (u) { return load(u, 0); })).then(function (lists) {
      return lists.reduce(function (a, b) { return a.concat(b); }, []);
    });
  }

  function headSize(url) {
    if (/^data:/i.test(url)) return Promise.resolve(Math.round((url.length - url.indexOf(',') - 1) * 0.75));
    return fetch(url, { method: 'HEAD', credentials: 'omit' }).then(function (r) {
      var n = parseInt(r.headers.get('content-length'), 10);
      return r.ok && n > 0 ? n : null;
    }).catch(function () { return null; });
  }

  function scanFonts(force) {
    if (state.fontsLoading || (state.fonts && !force)) { renderFonts(); return; }
    withTab(function (tab) {
      if (!tab) return;
      state.fontsLoading = true;
      var done = ScanLoader.start('fontsRescan');
      $('fontsSummary').textContent = 'Finding fonts\u2026';
      $('fontsList').textContent = '';
      send(tab, { action: 'pi:fonts' }, function (r) {
        if (!r || !r.success) {
          state.fontsLoading = false;
          done(false);
          $('fontsSummary').textContent = 'Could not read this page. Reload it and try again.';
          return;
        }
        var d = r.data;
        fetchBlockedFaces(d.blocked || []).then(function (extra) {
          var groups = IC.groupFonts(d.faces.concat(extra));
          // Families loaded with the FontFace API have no CSS file: list them without files.
          var known = {};
          groups.forEach(function (g) { known[g.family.toLowerCase()] = 1; });
          (d.loaded || []).forEach(function (f) {
            var k = f.family.toLowerCase();
            if (!known[k]) { known[k] = 1; groups.push({ family: f.family, faces: [], weights: [String(f.weight)], styles: [f.style], scriptOnly: true }); }
          });
          groups.forEach(function (g) {
            var u = d.usage[g.family.toLowerCase()];
            g.usedPrimary = u ? u.primary : 0;
            g.usedAny = u ? u.any : 0;
            var urls = [];
            g.faces.forEach(function (f) { (f.sources || []).forEach(function (s) { urls.push(s.url); }); });
            g.free = IC.freeAlternative(g.family, { urls: urls });
          });
          groups.sort(function (a, b) { return b.usedPrimary - a.usedPrimary || b.usedAny - a.usedAny || b.faces.length - a.faces.length; });
          state.fonts = { groups: groups, host: hostOf(tab.url) };
          state.fontsLoading = false;
          done(true, 'Fonts rescanned.');
          renderFonts();
          loadSizes();
        });
      });
    });
  }

  function loadSizes() {
    var faces = [];
    state.fonts.groups.forEach(function (g) { g.faces.forEach(function (f) { if (f.sources && f.sources[0] && f.size === undefined) faces.push(f); }); });
    var i = 0;
    function next() {
      if (i >= faces.length || i > 80) return Promise.resolve();
      var f = faces[i++];
      return headSize(f.sources[0].url).then(function (n) { f.size = n; }).then(next);
    }
    Promise.all([next(), next(), next(), next()]).then(function () { if (state.fonts) renderFonts(); });
  }

  function weightName(w) {
    var names = { 100: 'Thin', 200: 'ExtraLight', 300: 'Light', 400: 'Regular', 500: 'Medium', 600: 'SemiBold', 700: 'Bold', 800: 'ExtraBold', 900: 'Black' };
    return names[w] || w;
  }

  function fetchFont(face) {
    var src = face.sources[0];
    return fetch(src.url, { credentials: 'omit' }).then(function (r) {
      if (!r.ok) throw new Error('HTTP ' + r.status);
      return r.blob();
    });
  }

  function downloadFace(face, btnEl) {
    if (!face.sources || !face.sources[0]) return;
    if (btnEl) { btnEl.disabled = true; PopupTools.setLabel(btnEl, '\u2026'); }
    fetchFont(face).then(function (blob) {
      saveBlob(blob, IC.fontFileName(face));
      status('Downloading ' + IC.fontFileName(face), 'success');
    }).catch(function () {
      status('This font file could not be downloaded (the site may block it).', 'error');
    }).then(function () { if (btnEl) { btnEl.disabled = false; PopupTools.setLabel(btnEl, 'Download'); } });
  }

  function downloadAllFonts() {
    if (!state.fonts || typeof JSZip === 'undefined') return;
    var faces = [];
    state.fonts.groups.forEach(function (g) { g.faces.forEach(function (f) { if (f.sources && f.sources[0]) faces.push(f); }); });
    if (!faces.length) { status('No font files to download.', 'error'); return; }
    var b = $('fontsZip');
    b.disabled = true;
    var zip = new JSZip();
    var names = {}, ok = 0, done = 0;
    function progress() { b.textContent = 'Downloading ' + done + ' / ' + faces.length + '\u2026'; }
    progress();
    var queue = faces.slice(0, 200);
    function worker() {
      var f = queue.shift();
      if (!f) return Promise.resolve();
      return fetchFont(f).then(function (blob) {
        var name = IC.fontFileName(f), n = 1;
        while (names[name]) name = IC.fontFileName(f, ++n);
        names[name] = 1;
        zip.file(safeFolder(f.family) + '/' + name, blob);
        ok++;
      }).catch(function () {}).then(function () { done++; progress(); return worker(); });
    }
    Promise.all([worker(), worker(), worker(), worker()]).then(function () {
      if (!ok) throw new Error('none');
      return zip.generateAsync({ type: 'blob', compression: 'STORE' });
    }).then(function (blob) {
      saveBlob(blob, 'fonts-' + state.fonts.host + '.zip');
      status(ok + ' font files saved' + (ok < faces.length ? ' (' + (faces.length - ok) + ' could not be downloaded)' : '') + '.', ok < faces.length ? 'error' : 'success');
    }).catch(function () {
      status('The font files could not be downloaded.', 'error');
    }).then(function () { b.disabled = false; b.textContent = 'Download All Fonts as ZIP'; });
  }

  // ZIP folder names come from the page's font-family names: no path separators, no leading
  // dots (".." would climb out of the extract folder), no control characters.
  function safeFolder(s) {
    var name = String(s || 'font').replace(/[\\/:*?"<>|\u0000-\u001f\u007f]+/g, '-').replace(/^[.\s]+|[.\s]+$/g, '').slice(0, 80);
    return name || 'font';
  }

  function renderFonts() {
    var d = state.fonts;
    if (!d) return;
    var list = $('fontsList');
    list.textContent = '';
    var files = 0;
    d.groups.forEach(function (g) { files += g.faces.length; });
    $('fontsSummary').textContent = d.groups.length
      ? d.groups.length + ' font ' + (d.groups.length === 1 ? 'family' : 'families') + ', ' + files + ' font files'
      : 'No web fonts found. This page uses fonts already installed on your computer.';
    $('fontsZip').disabled = !files;
    var btnF = document.querySelector('.asset-filter[data-kind="font"]');
    if (btnF) { btnF.dataset.label = 'Fonts'; btnF.textContent = 'Fonts' + (d.groups.length ? ' (' + d.groups.length + ')' : ''); }

    d.groups.forEach(function (g) {
      var card = el('div', 'webfont-card');
      var head = el('div', 'webfont-head');
      var name = el('div', 'webfont-name', g.family);
      name.style.fontFamily = '"' + g.family.replace(/"/g, '') + '", system-ui, sans-serif';
      head.appendChild(name);
      var use = g.usedPrimary ? 'Used on ' + g.usedPrimary + ' element' + (g.usedPrimary > 1 ? 's' : '') : g.usedAny ? 'Fallback font' : 'Loaded, not used here';
      head.appendChild(el('span', 'webfont-use' + (g.usedPrimary ? '' : ' muted'), use));
      card.appendChild(head);

      var free = el('div', 'font-free');
      var f = g.free || {};
      if (f.status === 'google') {
        free.appendChild(el('span', 'font-free-badge ok', 'Free'));
        free.appendChild(document.createTextNode('Google Font: '));
        var a = el('a', null, f.name); a.href = f.url; a.target = '_blank'; a.rel = 'noopener';
        free.appendChild(a);
      } else if (f.suggestions && f.suggestions.length) {
        free.appendChild(el('span', 'font-free-badge ' + (f.status === 'system' ? 'sys' : 'paid'), f.status === 'system' ? 'System' : 'Likely paid'));
        free.appendChild(document.createTextNode('Free alternatives: '));
        f.suggestions.forEach(function (s, i) {
          if (i) free.appendChild(document.createTextNode(', '));
          var l = el('a', null, s.name); l.href = s.url; l.target = '_blank'; l.rel = 'noopener';
          free.appendChild(l);
        });
      } else if (f.status === 'system') {
        free.appendChild(el('span', 'font-free-badge sys', 'System'));
        free.appendChild(document.createTextNode('Installed on most computers.'));
      } else {
        free.appendChild(el('span', 'font-free-badge', 'Unknown'));
        free.appendChild(document.createTextNode('No free match in our list. Check the license before using it.'));
      }
      card.appendChild(free);

      if (g.scriptOnly) {
        card.appendChild(el('p', 'empty-note', 'Loaded by a script, so there is no file link to download.'));
      }
      var faces = g.faces.slice().sort(function (a, b) { return (parseInt(a.weight, 10) || 0) - (parseInt(b.weight, 10) || 0) || (a.style > b.style ? 1 : -1); });
      faces.slice(0, 40).forEach(function (face) {
        var row = el('div', 'font-face-row');
        var src = face.sources[0] || {};
        var label = weightName(face.weight) + ' ' + face.weight + (face.style !== 'normal' ? ' ' + face.style : '');
        var sample = el('span', 'font-face-sample', label);
        sample.style.fontFamily = '"' + g.family.replace(/"/g, '') + '", system-ui, sans-serif';
        sample.style.fontWeight = /^\d+$/.test(face.weight) ? face.weight : '';
        sample.style.fontStyle = face.style || 'normal';
        row.appendChild(sample);
        var meta = (src.format || '?').toUpperCase() + (face.size ? ' \u00b7 ' + IC.formatBytes(face.size) : '') + (face.unicodeRange ? ' \u00b7 subset' : '');
        row.appendChild(el('span', 'font-face-meta', meta));
        var b = iconBtn('Download', 'download', src.url && !/^data:/i.test(src.url) ? src.url : 'Embedded font file');
        b.disabled = !src.url;
        b.addEventListener('click', SignInGate.guard(function () { HostAccess.withAccess(function () { downloadFace(face, b); }); }));
        row.appendChild(b);
        card.appendChild(row);
      });
      if (faces.length > 40) card.appendChild(el('p', 'empty-note', '+' + (faces.length - 40) + ' more files (included in the ZIP).'));
      list.appendChild(card);
    });
  }

  // Called by PopupTools when an Assets filter is clicked.
  function assetKind(kind) {
    var fonts = kind === 'font';
    var panel = $('fontsPanel');
    if (!panel) return;
    panel.hidden = !fonts;
    ['imageCount', 'imagePreview', 'downloadAll'].forEach(function (id) { var n = $(id); if (n) n.hidden = fonts; });
    var fmt = document.querySelector('#images .format-select');
    if (fmt) fmt.hidden = fonts;
    if (fonts) scanFonts(false);
  }

  function initFonts() {
    if (!$('fontsPanel')) return;
    $('fontsZip').addEventListener('click', SignInGate.guard(function () { HostAccess.withAccess(downloadAllFonts); }));
    $('fontsRescan').addEventListener('click', function () { state.fonts = null; scanFonts(true); });
  }

  // ================= PERFORMANCE =================

  function scanPerf(done) {
    withTab(function (tab) {
      if (!tab) { if (done) done(); return; }
      state.perfLoading = true;
      var stopLoader = ScanLoader.start('auditRescan');
      $('perfSummary').textContent = 'Measuring\u2026';
      send(tab, { action: 'pi:perf' }, function (r) {
        state.perfLoading = false;
        stopLoader(!!(r && r.success), r && r.success ? 'Performance report rescanned.' : '');
        if (!r || !r.success) { $('perfSummary').textContent = 'Could not measure this page. Reload it and press Rescan.'; if (done) done(); return; }
        var d = r.data;
        d.resources = IC.summarizeResources(d.entries);
        state.perf = d;
        renderPerf();
        if (done) done();
      });
    });
  }

  var KIND_LABEL = { document: 'HTML', js: 'JavaScript', css: 'CSS', image: 'Images', font: 'Fonts', media: 'Video & audio', other: 'Other' };
  var RATE_LABEL = { good: 'Good', 'needs-improvement': 'Needs work', poor: 'Poor' };

  function renderPerf() {
    var d = state.perf;
    if (!d) return;
    var m = d.metrics;
    var rated = ['lcp', 'cls', 'inp'].map(function (k) { return IC.rate(k, m[k]); }).filter(Boolean);
    var poor = rated.filter(function (r) { return r === 'poor'; }).length;
    var mid = rated.filter(function (r) { return r === 'needs-improvement'; }).length;
    var issues = d.images.length;
    $('perfSummary').textContent = (poor ? poor + ' poor, ' : '') + (mid ? mid + ' need work, ' : '') +
      (rated.length - poor - mid) + ' good Core Web Vitals \u00b7 ' + IC.formatBytes(d.resources.total.bytes) + ' in ' + d.resources.total.count + ' requests \u00b7 ' +
      (issues ? issues + ' images to fix' : 'no image problems');

    var grid = $('perfMetrics');
    grid.textContent = '';
    [['lcp', 'LCP'], ['cls', 'CLS'], ['inp', 'INP'], ['fcp', 'FCP'], ['ttfb', 'TTFB'], ['load', 'Load']].forEach(function (p) {
      var k = p[0], v = m[k], r = IC.rate(k, v);
      var tile = el('div', 'perf-tile ' + (r || 'none'));
      tile.title = IC.METRIC_LABELS[k];
      tile.appendChild(el('span', 'perf-tile-label', p[1]));
      tile.appendChild(el('span', 'perf-tile-value', IC.metricValue(k, v)));
      var note = r ? RATE_LABEL[r] : k === 'load' ? (v ? 'Fully loaded' : 'Still loading') : k === 'inp' ? 'Click on the page first' : '\u2013';
      tile.appendChild(el('span', 'perf-tile-rate', note));
      grid.appendChild(tile);
    });

    var lcp = $('perfLcp');
    lcp.textContent = '';
    if (d.lcpElement) {
      lcp.appendChild(el('span', null, 'Largest element: '));
      lcp.appendChild(el('code', null, d.lcpElement));
      var s = iconBtn('Show', 'eye', 'Outline it on the page');
      s.addEventListener('click', function () {
        withTab(function (tab) { if (tab) send(tab, { action: 'pi:showLcp' }, function (r) { if (r && r.count) window.close(); }); });
      });
      lcp.appendChild(s);
    }
    lcp.hidden = !d.lcpElement;

    var w = $('perfWeight');
    w.textContent = '';
    var res = d.resources;
    var max = 1;
    res.order.forEach(function (k) { if (res.byKind[k].bytes > max) max = res.byKind[k].bytes; });
    res.order.forEach(function (k) {
      var b = res.byKind[k];
      if (!b.count) return;
      var row = el('div', 'weight-row');
      row.appendChild(el('span', 'weight-label', KIND_LABEL[k]));
      var bar = el('div', 'weight-bar');
      var fill = el('div', 'weight-fill kind-' + k);
      fill.style.width = Math.max(2, Math.round(b.bytes / max * 100)) + '%';
      bar.appendChild(fill);
      row.appendChild(bar);
      row.appendChild(el('span', 'weight-value', (b.bytes ? IC.formatBytes(b.bytes) : 'size unknown') + ' \u00b7 ' + b.count + (b.count === 1 ? ' file' : ' files')));
      w.appendChild(row);
    });
    $('perfWeightNote').textContent = res.total.unknown
      ? (res.total.unknown === 1 ? '1 file from another site doesn\u2019t report its size' : res.total.unknown + ' files from other sites don\u2019t report their size') + ', so the real total is higher.'
      : '';

    var list = $('perfImages');
    list.textContent = '';
    if (!d.images.length) {
      list.appendChild(el('p', 'empty-note', d.totalImages ? 'All ' + d.totalImages + ' visible images look fine.' : 'No images on this page.'));
    }
    var byCode = {};
    d.images.forEach(function (img) { img.issues.forEach(function (x) { (byCode[x.code] = byCode[x.code] || []).push({ img: img, issue: x }); }); });
    ['oversized', 'format', 'lazy', 'dimensions'].forEach(function (code) {
      var hits = byCode[code];
      if (!hits) return;
      var counted = {};
      var savings = hits.reduce(function (s, h) { if (counted[h.img.src]) return s; counted[h.img.src] = 1; return s + (h.issue.savings || 0); }, 0);
      var row = el('div', 'check-row ' + (code === 'oversized' || code === 'format' ? 'error' : 'warn'));
      row.appendChild(el('span', 'check-icon', code === 'oversized' || code === 'format' ? '\u2717' : '!'));
      var t = el('div', 'check-text');
      t.appendChild(el('span', 'check-label', IC.ISSUE_LABELS[code] + ' (' + hits.length + ')' + (savings ? ' \u00b7 save about ' + IC.formatBytes(savings) : '')));
      var ul = el('ul', 'check-samples');
      hits.slice(0, 4).forEach(function (h) {
        var li = el('li', null, h.issue.text + ' \u2013 ' + (h.img.src.split('/').pop().split('?')[0] || h.img.src).slice(0, 60));
        li.title = h.img.src;
        ul.appendChild(li);
      });
      if (hits.length > 4) ul.appendChild(el('li', null, '+' + (hits.length - 4) + ' more'));
      t.appendChild(ul);
      row.appendChild(t);
      var b = iconBtn('Show', 'eye', 'Outline these images on the page');
      b.addEventListener('click', function () {
        var ids = hits.map(function (h) { return h.img.id; });
        withTab(function (tab) { if (tab) send(tab, { action: 'pi:showImages', ids: ids }, function (r) { if (r && r.count) window.close(); }); });
      });
      row.appendChild(b);
      list.appendChild(row);
    });
    $('perfNote').textContent = 'Measured in your browser since the page loaded ' + IC.formatMs(d.sinceLoad) + ' ago. Results vary with your device and connection.';
  }

  // ================= public =================

  function init(options) {
    if (!IC) return;
    Object.keys(options || {}).forEach(function (k) { if (options[k]) opts[k] = options[k]; });
    initMotion();
    initFonts();
  }

  return {
    init: init,
    assetKind: assetKind,
    scanPerf: function (done, force) {
      if (!IC) return;
      if (force) state.perf = null;
      if (state.perf) { renderPerf(); if (done) done(); return; }
      if (!state.perfLoading) scanPerf(done);
    },
    hasPerf: function () { return !!state.perf; },
    perfReport: function () { return state.perf && IC ? IC.perfReport(state.perf) : ''; }
  };
})();
