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

  function render() {
    row.textContent = '';
    if (!/^https?:\/\//i.test(currentUrl)) {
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
  }

  function start() {
    // Let pages that forbid framing (X-Frame-Options / CSP frame-ancestors) load in this tab only
    chrome.runtime.sendMessage({ action: 'responsive:allowFrames' }, function () {
      void chrome.runtime.lastError;
      toggles();
      render();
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
