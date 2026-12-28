// SiteDNA popup: Tech Stack and JS Inspector tabs.
// Page data is only ever written with textContent; nothing from the page goes into innerHTML.
var PopupDevtools = (function () {
  var AVATAR_COLORS = ['#8b5cf6', '#ec4899', '#f59e0b', '#10b981', '#3b82f6', '#ef4444', '#14b8a6', '#6366f1'];
  var VIEW_LIMIT = 300000; // characters shown in the code viewer

  var opts = { showStatus: function () {} };
  var state = {
    pageUrl: '',
    scanPromise: null,
    loaded: { techstack: false, jsinspector: false },
    scripts: [],
    filter: PopupPrefs.get('jsFilter', ['all', 'first', 'third', 'inline'], 'all'),
    sources: {},
    current: null,
    view: 'pretty'
  };

  // ---- formatting (un-minify) ----
  // js-beautify runs in a Web Worker so large bundles don't freeze the popup.
  var VIEW_KEY = 'sitedna.jsView';
  try { if (localStorage.getItem(VIEW_KEY) === 'raw') state.view = 'raw'; } catch (e) {}
  var worker = null;
  var workerJobs = {};
  var workerSeq = 0;

  function getWorker() {
    if (worker) return worker;
    worker = new Worker('lib/js-beautify-worker.js');
    worker.onmessage = function (e) {
      var job = workerJobs[e.data.id];
      if (!job) return;
      delete workerJobs[e.data.id];
      if (e.data.error) job.reject(new Error(e.data.error)); else job.resolve(e.data.text);
    };
    worker.onerror = function (e) {
      // Fail all pending jobs and start a fresh worker next time
      Object.keys(workerJobs).forEach(function (id) { workerJobs[id].reject(new Error(e.message || 'Formatter crashed')); });
      workerJobs = {};
      worker.terminate();
      worker = null;
    };
    return worker;
  }

  function formatSource(sc, text) {
    if (sc.pretty !== undefined && sc.prettyOf === text) return Promise.resolve(sc.pretty);
    return new Promise(function (resolve, reject) {
      var id = ++workerSeq;
      workerJobs[id] = { resolve: resolve, reject: reject };
      try {
        getWorker().postMessage({ id: id, text: text });
      } catch (err) {
        delete workerJobs[id];
        reject(err);
      }
    }).then(function (pretty) {
      sc.pretty = pretty;
      sc.prettyOf = text;
      return pretty;
    });
  }

  // The text for the current view: formatted when "Formatted" is selected (falls back to the original)
  function viewText(sc) {
    return fetchSource(sc).then(function (text) {
      if (state.view !== 'pretty') return text;
      return formatSource(sc, text).catch(function () { return text; });
    });
  }

  function $(id) { return document.getElementById(id); }

  function el(tag, className, text) {
    var node = document.createElement(tag);
    if (className) node.className = className;
    if (text !== undefined && text !== null) node.textContent = text;
    return node;
  }

  function status(msg, type) { opts.showStatus(msg, type); }

  function pageHost() {
    try { return new URL(state.pageUrl).hostname || 'this page'; } catch (e) { return 'this page'; }
  }

  // ---- scanning ----

  function scan(force) {
    if (state.scanPromise && !force) return state.scanPromise;
    state.scanPromise = new Promise(function (resolve, reject) {
      chrome.tabs.query({ active: true, currentWindow: true }, function (tabs) {
        var tab = tabs && tabs[0];
        if (!tab) { reject(new Error('Could not access the current tab.')); return; }
        state.pageUrl = tab.url || '';
        if (!/^(https?|file):/i.test(state.pageUrl)) {
          reject(new Error('This page can’t be scanned. Open a website and try again.'));
          return;
        }
        chrome.scripting.executeScript({
          target: { tabId: tab.id },
          world: 'MAIN',
          func: PageScan.collectPageSignals
        }, function (results) {
          if (chrome.runtime.lastError) {
            reject(new Error('Could not scan this page: ' + chrome.runtime.lastError.message));
            return;
          }
          var data = results && results[0] && results[0].result;
          if (!data) { reject(new Error('The page returned no data.')); return; }
          resolve(data);
        });
      });
    });
    state.scanPromise.catch(function () { state.scanPromise = null; });
    return state.scanPromise;
  }

  function show(tabName) {
    if (tabName === 'techstack' && !state.loaded.techstack) loadTech(false);
    if (tabName === 'jsinspector' && !state.loaded.jsinspector) loadJs(false);
  }

  // Both pages use the same scan. The page with the button always reloads, also after a failed scan.
  function rescan(tabName) {
    state.sources = {};
    var wasTech = state.loaded.techstack || tabName === 'techstack';
    var wasJs = state.loaded.jsinspector || tabName === 'jsinspector';
    state.scanPromise = null;
    if (wasTech) loadTech(true);
    if (wasJs) loadJs(!wasTech); // share the scan that Tech Stack just started
  }

  // ---- Tech Stack ----

  function loadTech(force) {
    state.loaded.techstack = true;
    var summary = $('techSummary');
    var groupsEl = $('techGroups');
    var copyBtn = $('copyTech');
    summary.textContent = 'Scanning the page…';
    groupsEl.textContent = '';
    copyBtn.disabled = true;
    var done = ScanLoader.start('techRescan');
    scan(force).then(function (signals) {
      renderTech(PageScan.detectTech(signals));
      done(true, 'Tech stack rescanned.');
    }).catch(function (err) {
      state.loaded.techstack = false;
      summary.textContent = err.message;
      done(false, err.message);
    });
  }

  function avatarColor(name) {
    var h = 0;
    for (var i = 0; i < name.length; i++) h = (h * 31 + name.charCodeAt(i)) >>> 0;
    return AVATAR_COLORS[h % AVATAR_COLORS.length];
  }

  function renderTech(list) {
    var summary = $('techSummary');
    var groupsEl = $('techGroups');
    var copyBtn = $('copyTech');
    groupsEl.textContent = '';
    state.tech = list;

    if (!list.length) {
      summary.textContent = 'No known technologies detected on ' + pageHost() + '.';
      groupsEl.appendChild(el('div', 'scan-empty', 'The site may use custom code, or render everything on the server.'));
      copyBtn.disabled = true;
      return;
    }

    summary.textContent = PageScan.isPlain(list)
      ? 'No known framework or library found on ' + pageHost() + '.'
      : list.length + (list.length === 1 ? ' technology' : ' technologies') + ' detected on ' + pageHost();
    copyBtn.disabled = false;

    PageScan.groupTech(list).forEach(function (group) {
      var section = el('section', 'tech-group');
      var head = el('div', 'tech-group-head');
      head.appendChild(el('h3', 'tech-group-title', group.category));
      head.appendChild(el('span', 'tech-group-count', String(group.items.length)));
      section.appendChild(head);

      var grid = el('div', 'tech-grid');
      group.items.forEach(function (t) {
        var item = el('div', 'tech-item');
        var avatar = el('span', 'tech-avatar', t.name.charAt(0).toUpperCase());
        avatar.style.background = avatarColor(t.name);
        item.appendChild(avatar);

        var text = el('div', 'tech-text');
        text.appendChild(el('span', 'tech-name', t.name));
        text.appendChild(el('span', 'tech-version', t.detail || (t.version ? 'v' + t.version.replace(/^v/, '') : 'Version unknown')));
        item.appendChild(text);

        var tag = el('span', 'tech-tag tech-tag-' + t.confidence, t.confidence === 'likely' ? 'Likely' : 'Confirmed');
        tag.title = t.confidence === 'likely' ? 'A best guess' : 'Found in the page’s code, resources or address';
        item.appendChild(tag);
        grid.appendChild(item);
      });
      section.appendChild(grid);
      groupsEl.appendChild(section);
    });
  }

  function copyTech() {
    if (!state.tech || !state.tech.length) return;
    navigator.clipboard.writeText(PageScan.techAsText(state.tech, pageHost())).then(function () {
      status('Tech stack copied!', 'success');
    }, function () {
      status('Could not copy to the clipboard.', 'error');
    });
  }

  // ---- JS Inspector ----

  function loadJs(force) {
    state.loaded.jsinspector = true;
    closeViewer();
    var list = $('jsList');
    list.textContent = '';
    list.appendChild(el('div', 'scan-empty', 'Scanning the page…'));
    $('jsZip').disabled = true;
    ['jsTotal', 'jsSize', 'jsThird', 'jsInline'].forEach(function (id) { $(id).textContent = '–'; });

    var done = ScanLoader.start('jsRescan');
    scan(force).then(function (signals) {
      state.scripts = (signals.scriptList || []).map(function (sc, i) {
        var copy = {};
        for (var k in sc) if (Object.prototype.hasOwnProperty.call(sc, k)) copy[k] = sc[k];
        copy.index = i;
        return copy;
      });
      var inlineNo = 0;
      state.scripts.forEach(function (sc) { if (sc.kind === 'inline') sc.inlineNo = ++inlineNo; });
      renderJsStats();
      renderJsList();
      $('jsZip').disabled = state.scripts.length === 0;
      fillUnknownSizes();
      done(true, 'Scripts rescanned.');
    }).catch(function (err) {
      state.loaded.jsinspector = false;
      list.textContent = '';
      list.appendChild(el('div', 'scan-empty', err.message));
      done(false, err.message);
    });
  }

  function renderJsStats() {
    var s = PageScan.summarizeScripts(state.scripts, state.pageUrl);
    $('jsTotal').textContent = String(s.total);
    $('jsSize').textContent = PageScan.formatBytes(s.totalBytes) + (s.unknownSizes ? '+' : '');
    $('jsSize').title = s.unknownSizes ? s.unknownSizes + ' script(s) still measuring or unavailable' : '';
    $('jsThird').textContent = String(s.thirdParty);
    $('jsInline').textContent = String(s.inline);
  }

  function hostLabel(src) {
    try { return new URL(src).hostname; } catch (e) { return ''; }
  }

  function scriptTitle(sc) {
    return sc.kind === 'inline' ? 'Inline script #' + sc.inlineNo : PageScan.scriptName(sc.src);
  }

  function renderJsList() {
    var list = $('jsList');
    list.textContent = '';
    var shown = PageScan.filterScripts(state.scripts, state.filter, state.pageUrl);
    if (!shown.length) {
      list.appendChild(el('div', 'scan-empty', state.scripts.length ? 'No scripts match this filter.' : 'This page loads no scripts.'));
      return;
    }
    shown.forEach(function (sc) {
      var third = sc.kind !== 'inline' && PageScan.isThirdParty(sc.src, state.pageUrl);
      var row = el('button', 'js-row');
      row.type = 'button';
      row.title = sc.kind === 'inline' ? 'Inline script' : sc.src;

      var kind = el('span', 'js-kind js-kind-' + (sc.kind === 'inline' ? 'inline' : third ? 'third' : 'first'), sc.kind === 'inline' ? '{ }' : 'JS');
      row.appendChild(kind);

      var main = el('span', 'js-main');
      main.appendChild(el('span', 'js-name', scriptTitle(sc)));
      var sub = sc.kind === 'inline' ? (PageScan.firstLine(sc.text) || '(empty)') : hostLabel(sc.src);
      main.appendChild(el('span', 'js-sub' + (sc.kind === 'inline' ? ' js-sub-code' : ''), sub));
      row.appendChild(main);

      var tags = el('span', 'js-tags');
      if (third) tags.appendChild(el('span', 'js-tag js-tag-third', '3rd-party'));
      if (sc.module) tags.appendChild(el('span', 'js-tag', 'module'));
      if (sc.async) tags.appendChild(el('span', 'js-tag', 'async'));
      if (sc.defer) tags.appendChild(el('span', 'js-tag', 'defer'));
      if (sc.nomodule) tags.appendChild(el('span', 'js-tag', 'nomodule'));
      if (sc.dynamic) tags.appendChild(el('span', 'js-tag', 'injected'));
      row.appendChild(tags);

      var size = el('span', 'js-size', sizeText(sc));
      sc.sizeEl = size;
      row.appendChild(size);

      row.addEventListener('click', function () { HostAccess.withAccess(function () { openViewer(sc); }); });
      list.appendChild(row);
    });
  }

  function sizeText(sc) {
    if (typeof sc.size === 'number') return PageScan.formatBytes(sc.size);
    return sc.fetchError ? 'n/a' : '…';
  }

  function fetchSource(sc) {
    if (sc.kind === 'inline') return Promise.resolve(sc.text || '');
    if (Object.prototype.hasOwnProperty.call(state.sources, sc.src)) return Promise.resolve(state.sources[sc.src]);
    return fetch(sc.src, { credentials: 'omit', cache: 'force-cache' }).then(function (res) {
      if (!res.ok) throw new Error('HTTP ' + res.status);
      return res.text();
    }).then(function (text) {
      state.sources[sc.src] = text;
      if (typeof sc.size !== 'number') sc.size = new Blob([text]).size;
      sc.fetchError = '';
      return text;
    }, function (err) {
      sc.fetchError = err && err.message ? err.message : 'Network error';
      throw err;
    });
  }

  function runPool(items, limit, worker) {
    var i = 0;
    function next() {
      if (i >= items.length) return Promise.resolve();
      var item = items[i++];
      return Promise.resolve().then(function () { return worker(item); }).catch(function () {}).then(next);
    }
    var runners = [];
    for (var n = 0; n < Math.min(limit, items.length); n++) runners.push(next());
    return Promise.all(runners);
  }

  function fillUnknownSizes() {
    var scripts = state.scripts;
    var pending = scripts.filter(function (sc) { return sc.kind !== 'inline' && typeof sc.size !== 'number'; });
    runPool(pending, 6, function (sc) {
      return fetchSource(sc).then(function () { done(sc); }, function () { done(sc); });
    });
    function done(sc) {
      if (scripts !== state.scripts) return; // a rescan replaced the list
      if (sc.sizeEl) sc.sizeEl.textContent = sizeText(sc);
      renderJsStats();
    }
  }

  function setFilter(filter) {
    state.filter = filter;
    document.querySelectorAll('.js-filter').forEach(function (b) {
      b.classList.toggle('active', b.dataset.filter === filter);
    });
    renderJsList();
  }

  function openViewer(sc) {
    state.current = sc;
    $('jsListView').hidden = true;
    $('jsViewer').hidden = false;
    var main = document.querySelector('.main');
    if (main) main.scrollTop = 0;

    $('jsViewerName').textContent = scriptTitle(sc);
    var hostLink = $('jsViewerHost');
    if (sc.kind === 'inline') {
      hostLink.textContent = 'Inline on ' + pageHost();
      hostLink.removeAttribute('href');
    } else {
      hostLink.textContent = sc.src;
      if (/^https?:\/\//i.test(sc.src)) hostLink.href = sc.src; else hostLink.removeAttribute('href');
    }

    renderViewer(sc);
  }

  function syncViewButtons() {
    document.querySelectorAll('.js-view-btn').forEach(function (b) {
      var on = b.dataset.view === state.view;
      b.classList.toggle('active', on);
      b.setAttribute('aria-pressed', on ? 'true' : 'false');
    });
  }

  function setView(view) {
    if (view !== 'pretty' && view !== 'raw') return;
    state.view = view;
    try { localStorage.setItem(VIEW_KEY, view); } catch (e) {}
    syncViewButtons();
    if (state.current) renderViewer(state.current);
  }

  function renderViewer(sc) {
    var note = $('jsViewerNote');
    var code = $('jsCode');
    var view = state.view;
    syncViewButtons();
    note.hidden = true;
    code.classList.toggle('pretty', view === 'pretty');
    code.textContent = 'Loading…';
    $('jsCopy').disabled = true;
    $('jsDownload').disabled = true;

    fetchSource(sc).then(function (text) {
      if (state.current !== sc || state.view !== view) return;
      if (sc.sizeEl) sc.sizeEl.textContent = sizeText(sc);
      if (view !== 'pretty' || !text) return { text: text, notes: [] };
      if (sc.pretty === undefined || sc.prettyOf !== text) code.textContent = 'Formatting…';
      return formatSource(sc, text).then(function (pretty) {
        return { text: pretty, notes: [] };
      }, function () {
        return { text: text, notes: ['Could not format this script, so it is shown as served.'] };
      });
    }).then(function (res) {
      if (!res || state.current !== sc || state.view !== view) return;
      var notes = res.notes;
      var text = res.text;
      if (sc.truncated) notes.push('This inline script was very large; only the first part was captured.');
      if (text.length > VIEW_LIMIT) {
        notes.push('Showing the first 300,000 characters. Copy or Download gets the whole file.');
        code.textContent = text.slice(0, VIEW_LIMIT);
      } else {
        code.textContent = text || '(empty script)';
      }
      code.scrollTop = 0;
      code.scrollLeft = 0;
      if (notes.length) { note.textContent = notes.join(' '); note.hidden = false; }
      $('jsCopy').disabled = false;
      $('jsDownload').disabled = false;
    }, function (err) {
      if (state.current !== sc) return;
      code.textContent = 'Could not load this script (' + (err && err.message ? err.message : 'network error') +
        '). The server may block downloads from extensions, or the file needs a login.';
    });
  }

  function closeViewer() {
    state.current = null;
    if ($('jsViewer')) $('jsViewer').hidden = true;
    if ($('jsListView')) $('jsListView').hidden = false;
  }

  function downloadName(sc) {
    return PageScan.zipName(sc, sc.index).replace(/^\d+-/, '');
  }

  function saveBlob(blob, name) {
    if (typeof saveAs !== 'undefined') { saveAs(blob, name); return; }
    var url = URL.createObjectURL(blob);
    chrome.downloads.download({ url: url, filename: name, saveAs: false }, function () {
      setTimeout(function () { URL.revokeObjectURL(url); }, 10000);
    });
  }

  function copyCurrent() {
    var sc = state.current;
    if (!sc) return;
    viewText(sc).then(function (text) { return navigator.clipboard.writeText(text); }).then(function () {
      status(state.view === 'pretty' ? 'Formatted script copied!' : 'Script copied!', 'success');
    }, function () {
      status('Could not copy the script.', 'error');
    });
  }

  function downloadCurrent() {
    var sc = state.current;
    if (!sc) return;
    viewText(sc).then(function (text) {
      saveBlob(new Blob([text], { type: 'text/javascript' }), downloadName(sc));
      status('Downloading ' + downloadName(sc), 'success');
    }, function () {
      status('Could not download this script.', 'error');
    });
  }

  function downloadZip() {
    var scripts = state.scripts.slice();
    if (!scripts.length) return;
    if (typeof JSZip === 'undefined') { status('ZIP library is missing.', 'error'); return; }
    var btn = $('jsZip');
    btn.disabled = true;
    status('Collecting ' + scripts.length + ' scripts…', 'info');
    var zip = new JSZip();
    var failed = [];
    var added = 0;
    runPool(scripts, 6, function (sc) {
      return fetchSource(sc).then(function (text) {
        zip.file(PageScan.zipName(sc, sc.index), text);
        added++;
      }, function (err) {
        failed.push(sc.src + ' — ' + (err && err.message ? err.message : 'failed'));
      });
    }).then(function () {
      if (!added) throw new Error('No scripts could be downloaded.');
      var index = scripts.map(function (sc) {
        return PageScan.zipName(sc, sc.index) + '  ←  ' + (sc.kind === 'inline' ? 'inline script' : sc.src);
      }).join('\n');
      zip.file('_index.txt', 'Scripts from ' + state.pageUrl + '\n\n' + index + '\n');
      if (failed.length) zip.file('_failed.txt', failed.join('\n') + '\n');
      return zip.generateAsync({ type: 'blob', mimeType: 'application/zip', compression: 'DEFLATE' });
    }).then(function (blob) {
      saveBlob(blob, 'scripts-' + pageHost().replace(/[^a-z0-9.-]+/gi, '_') + '.zip');
      status('Downloaded ' + added + ' scripts as ZIP' + (failed.length ? ' (' + failed.length + ' could not be fetched)' : '') + '.', failed.length ? 'info' : 'success');
    }).catch(function (err) {
      status(err.message || 'ZIP failed.', 'error');
    }).then(function () {
      btn.disabled = false;
      renderJsStats();
      state.scripts.forEach(function (sc) { if (sc.sizeEl) sc.sizeEl.textContent = sizeText(sc); });
    });
  }

  function init(options) {
    if (options && typeof options.showStatus === 'function') opts.showStatus = options.showStatus;
    var bind = function (id, fn) { var node = $(id); if (node) node.addEventListener('click', fn); };
    bind('techRescan', function () { rescan('techstack'); });
    bind('jsRescan', function () { rescan('jsinspector'); });
    bind('copyTech', SignInGate.guard(copyTech));
    bind('jsBack', closeViewer);
    bind('jsCopy', SignInGate.guard(copyCurrent));
    bind('jsDownload', SignInGate.guard(downloadCurrent));
    bind('jsZip', SignInGate.guard(function () { HostAccess.withAccess(function () { downloadZip(); }); }));
    document.querySelectorAll('.js-filter').forEach(function (b) {
      b.classList.toggle('active', b.dataset.filter === state.filter);
      b.addEventListener('click', function () { PopupPrefs.set('jsFilter', b.dataset.filter); setFilter(b.dataset.filter); });
    });
    document.querySelectorAll('.js-view-btn').forEach(function (b) {
      b.addEventListener('click', function () { setView(b.dataset.view); });
    });
    syncViewButtons();
  }

  return { init: init, show: show };
})();
