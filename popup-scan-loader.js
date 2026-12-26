// Shows that a scan is running: a spinner on the Rescan button and a moving bar under the title.
// start(id) shows it and turns the button off; call the function it returns when the scan ends:
// done(true, 'Fonts rescanned.') or done(false, 'What went wrong'). The message only shows after a
// click on Rescan, not after the first scan that starts by itself.
var ScanLoader = (function () {
  'use strict';

  var MIN_MS = 700; // most scans take a few milliseconds, which is too short to see
  var MAX_MS = 30000; // a page that never answers must not leave the button off
  var IDS = ['designRescan', 'fontsRescan', 'techRescan', 'jsRescan', 'auditRescan'];
  var FAILED = 'Could not scan this page. Reload it and press Rescan.';
  var running = {};
  var clicked = {};
  var showStatus = function () {};

  function init(options) {
    showStatus = options.showStatus;
    IDS.forEach(function (id) {
      var btn = document.getElementById(id);
      if (btn) btn.addEventListener('click', function () { clicked[id] = true; });
    });
  }

  function show(id, on) {
    var btn = document.getElementById(id);
    if (!btn) return;
    var head = btn.closest('.page-head, .fonts-head');
    var bar = head.querySelector('.scan-loader');
    if (!bar) {
      bar = document.createElement('div');
      bar.className = 'scan-loader';
      bar.setAttribute('role', 'progressbar');
      bar.setAttribute('aria-label', 'Scanning the page');
      head.appendChild(bar);
    }
    bar.hidden = !on;
    btn.disabled = on;
    btn.classList.toggle('scanning', on);
    btn.textContent = on ? 'Scanning\u2026' : 'Rescan';
  }

  function start(id) {
    running[id] = (running[id] || 0) + 1;
    show(id, true);
    var began = Date.now();
    var ended = false;
    var timer = setTimeout(done, MAX_MS);

    function done(ok, message) {
      if (ended) return;
      ended = true;
      clearTimeout(timer);
      setTimeout(function () {
        running[id]--;
        if (running[id]) return; // another scan is still running
        show(id, false);
        if (clicked[id]) showStatus(message || FAILED, ok ? 'success' : 'error');
        clicked[id] = false;
      }, Math.max(0, MIN_MS - (Date.now() - began)));
    }
    return done;
  }

  return { init: init, start: start };
})();

if (typeof module !== 'undefined' && module.exports) module.exports = ScanLoader;
