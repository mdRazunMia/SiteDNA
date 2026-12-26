// SiteDNA Responsive Preview: the page at several viewport widths side by side.
(function () {
  'use strict';
  var DEVICES = [
    { id: 'phone', name: 'Phone', w: 375, h: 812 },
    { id: 'phone-lg', name: 'Large phone', w: 430, h: 932 },
    { id: 'tablet', name: 'Tablet', w: 768, h: 1024 },
    { id: 'laptop', name: 'Laptop', w: 1280, h: 800 },
    { id: 'desktop', name: 'Desktop', w: 1440, h: 900 }
  ];
  var KEY = 'sitedna.responsive';
  var prefs = { on: ['phone', 'tablet', 'laptop'], zoom: '0.5', rotated: false };
  try { var saved = JSON.parse(localStorage.getItem(KEY) || 'null'); if (saved) prefs = Object.assign(prefs, saved); } catch (e) {}
  function save() { try { localStorage.setItem(KEY, JSON.stringify(prefs)); } catch (e) {} }

  var $ = function (id) { return document.getElementById(id); };
  var row = $('row'), urlInput = $('url'), zoomSel = $('zoom');
  var currentUrl = new URLSearchParams(location.search).get('url') || '';
  urlInput.value = currentUrl;
  zoomSel.value = prefs.zoom;

  function el(tag, cls, text) { var n = document.createElement(tag); if (cls) n.className = cls; if (text !== undefined) n.textContent = text; return n; }

  function toggles() {
    var box = $('deviceToggles');
    box.textContent = '';
    DEVICES.forEach(function (d) {
      var b = el('button', 'dev-toggle' + (prefs.on.indexOf(d.id) !== -1 ? ' on' : ''), d.name);
      b.type = 'button';
      b.addEventListener('click', function () {
        var i = prefs.on.indexOf(d.id);
        if (i === -1) prefs.on.push(d.id); else prefs.on.splice(i, 1);
        save(); toggles(); render();
      });
      box.appendChild(b);
    });
  }

  // ---- site access ----
  // Without it, sites that forbid framing show only the browser's error inside each device.
  var access = false;
  var skipped = false;

  function warn(text, canAllow) {
    $('warning').hidden = !text;
    $('warningText').textContent = text || '';
    $('warningAllow').hidden = !canAllow;
  }

  function allowAccess() {
    // Straight from the click: browsers only ask during a user gesture
    HostAccess.request().then(function (ok) {
      access = ok;
      $('allowDenied').hidden = ok;
      if (ok) prepareFrames(render);
    });
  }

  // Lets pages that forbid framing (X-Frame-Options / CSP frame-ancestors) load in this tab only
  function prepareFrames(done) {
    chrome.runtime.sendMessage({ action: 'responsive:allowFrames' }, function () {
      void chrome.runtime.lastError;
      done();
    });
  }

  // A frame can't tell why it stayed empty, so ask the site directly and explain a failure
  var checkId = 0;
  function checkSite() {
    var id = ++checkId;
    if (!access) {
      warn('Without site access, some websites refuse to load here.', true);
      return;
    }
    warn('');
    var host = '';
    try { host = new URL(currentUrl).host; } catch (e) {}
    fetch(currentUrl, { credentials: 'omit', cache: 'no-store' }).then(function (r) {
      if (r.body) r.body.cancel().catch(function () {});
      if (id === checkId && r.status >= 400) {
        warn(host + ' answered with error ' + r.status + '. The site may block previews or need you to sign in.');
      }
    }, function () {
      if (id === checkId) warn(host + ' could not be reached. Check the address and your connection, then click Reload all.');
    });
  }

  function openInWindow(w, h) {
    chrome.windows.create({ url: currentUrl, type: 'popup', width: w, height: Math.min(h, screen.availHeight) });
  }

  function render() {
    row.textContent = '';
    var ask = !access && !skipped && /^https?:\/\//i.test(currentUrl);
    $('allow').hidden = !ask;
    row.hidden = ask;
    if (ask) { checkId++; warn(''); return; }
    if (!/^https?:\/\//i.test(currentUrl)) {
      checkId++;
      warn('');
      row.appendChild(el('p', 'empty', 'Enter a web address above to preview it.'));
      return;
    }
    var z = parseFloat(prefs.zoom) || 0.5;
    DEVICES.filter(function (d) { return prefs.on.indexOf(d.id) !== -1; }).forEach(function (d) {
      var w = prefs.rotated ? d.h : d.w, h = prefs.rotated ? d.w : d.h;
      var wrap = el('div', 'device');
      var head = el('div', 'device-head');
      head.appendChild(el('strong', null, d.name));
      head.appendChild(el('span', null, w + ' \u00d7 ' + h));
      var open = el('button', 'device-open', 'Open');
      open.type = 'button';
      open.title = 'Open this page in its own window at this width';
      open.addEventListener('click', function () { openInWindow(w, h); });
      head.appendChild(open);
      wrap.appendChild(head);
      var box = el('div', 'frame-box');
      box.style.width = Math.round(w * z) + 'px';
      box.style.height = Math.round(h * z) + 'px';
      var f = document.createElement('iframe');
      f.width = w;
      f.height = h;
      f.style.width = w + 'px';
      f.style.height = h + 'px';
      f.style.transform = 'scale(' + z + ')';
      // No allow-top-navigation: pages cannot break out of the preview
      f.setAttribute('sandbox', 'allow-scripts allow-same-origin allow-forms allow-popups allow-modals');
      f.setAttribute('loading', 'lazy');
      f.title = d.name + ' preview';
      f.src = currentUrl;
      box.appendChild(f);
      wrap.appendChild(box);
      row.appendChild(wrap);
    });
    if (!row.children.length) row.appendChild(el('p', 'empty', 'Choose at least one device above.'));
    checkSite();
  }

  function start() {
    toggles();
    HostAccess.has().then(function (ok) {
      access = ok;
      prepareFrames(render);
    });
  }

  $('urlForm').addEventListener('submit', function (e) {
    e.preventDefault();
    var v = urlInput.value.trim();
    if (v && !/^https?:\/\//i.test(v)) v = 'https://' + v;
    currentUrl = v;
    urlInput.value = v;
    history.replaceState(null, '', '?url=' + encodeURIComponent(v));
    render();
  });
  zoomSel.addEventListener('change', function () { prefs.zoom = zoomSel.value; save(); render(); });
  $('rotate').addEventListener('click', function () { prefs.rotated = !prefs.rotated; save(); render(); });
  $('reload').addEventListener('click', render);
  $('allowBtn').addEventListener('click', allowAccess);
  $('warningAllow').addEventListener('click', allowAccess);
  $('skipAllow').addEventListener('click', function () { skipped = true; render(); });
  $('shot').addEventListener('click', function () {
    var btn = this;
    btn.disabled = true;
    chrome.runtime.sendMessage({ action: 'captureViewport' }, function (resp) {
      btn.disabled = false;
      if (chrome.runtime.lastError || !resp || !resp.success) { alert('Screenshot failed.'); return; }
      chrome.runtime.sendMessage({ action: 'openEditor' }, function (r) {
        if (!r || !r.id) return;
        chrome.runtime.sendMessage({ action: 'loadScreenshot', targetId: r.id, dataUrl: resp.dataUrl, format: 'png' });
      });
    });
  });

  start();
})();
