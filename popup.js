function initApp() {
  // "Inspector is <strong>ON</strong>" without innerHTML
  function setOnOff(el, label, on) {
    el.textContent = label + ' is ';
    var strong = document.createElement('strong');
    strong.textContent = on ? 'ON' : 'OFF';
    el.appendChild(strong);
  }
  const tabBtns = document.querySelectorAll('.tab-btn');
  const downloadBtn = document.getElementById('downloadAll');
  const downloadDSBtn = document.getElementById('downloadDesignSystem');
  const statusDiv = document.getElementById('status');

  let extractedData = null;
  let pageUrl = '';
  let pageTitle = '';

  var statusTimeout = null;
  function showStatus(msg, type) {
    if (!statusDiv) return;
    if (statusTimeout) {
      clearTimeout(statusTimeout);
      statusTimeout = null;
    }
    statusDiv.textContent = msg;
    statusDiv.className = 'status show ' + type;
    statusDiv.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
    if (type === 'success') {
      statusTimeout = setTimeout(function() { statusDiv.textContent = ''; statusDiv.className = 'status'; }, 3000);
    }
  }

  // Copies a result (after sign-in) and says so
  function copyResult(text, message, done) {
    SignInGate.run(function() {
      navigator.clipboard.writeText(text).then(function() {
        showStatus(message, 'success');
        if (done) done();
      }, function() {
        showStatus('Could not copy to the clipboard.', 'error');
      });
    });
  }

  // Shared main-area references (used by tab switching and design detail views)
  var mainEl = document.querySelector('.main');
  var dsOverview = document.getElementById('dsOverview');
  var dsDetail = document.getElementById('dsDetail');

  // Click the toast to dismiss it
  if (statusDiv) {
    statusDiv.addEventListener('click', function() {
      if (statusTimeout) { clearTimeout(statusTimeout); statusTimeout = null; }
      statusDiv.textContent = '';
      statusDiv.className = 'status';
    });
  }

  ScanLoader.init({ showStatus: showStatus });
  if (typeof PopupDevtools !== 'undefined') PopupDevtools.init({ showStatus: showStatus });
  if (typeof PopupTools !== 'undefined') {
    PopupTools.init({
      showStatus: showStatus,
      sendToTab: sendToTab,
      getDesign: function() { return { data: extractedData, title: pageTitle, url: pageUrl }; },
      generateMarkdown: generateMarkdown
    });
  }
  if (typeof PopupInsights !== 'undefined') PopupInsights.init({ showStatus: showStatus, sendToTab: sendToTab });

  // Tab switching
  function activateTab(tabName) {
    var target = document.getElementById(tabName);
    if (!target) return false;
    tabBtns.forEach(function(b) { b.classList.toggle('active', b.dataset.tab === tabName); });
    document.querySelectorAll('.tab-content').forEach(function(c) { c.classList.remove('active'); });
    target.classList.add('active');
    if (tabName === 'design') restoreDesignView();
    if (typeof PopupDevtools !== 'undefined') PopupDevtools.show(tabName);
    if (typeof PopupTools !== 'undefined') PopupTools.show(tabName);
    if (mainEl) mainEl.scrollTop = 0;
    return true;
  }

  // Remember the selected tab so the popup always reopens on it, for every tab.
  // localStorage is synchronous, so the saved tab is shown immediately without flashing the Design tab.
  var ACTIVE_TAB_KEY = 'sitedna.activeTab';

  function saveActiveTab(tabName) {
    try { localStorage.setItem(ACTIVE_TAB_KEY, tabName); } catch (e) {}
    chrome.storage.local.set({ popupActiveTab: tabName });
  }

  tabBtns.forEach(function(btn) {
    btn.addEventListener('click', function() {
      // Clicking Design again while it is open leads back to its overview
      if (btn.dataset.tab === 'design' && btn.classList.contains('active')) PopupPrefs.set('designSection', 'overview');
      activateTab(btn.dataset.tab);
      saveActiveTab(btn.dataset.tab);
    });
  });

  var savedTab = null;
  try { savedTab = localStorage.getItem(ACTIVE_TAB_KEY); } catch (e) {}
  if (savedTab && savedTab !== 'design' && !activateTab(savedTab)) {
    savedTab = null; // the saved tab no longer exists
  }
  if (!savedTab || savedTab === 'design') restoreDesignView();

  // The background script asks for a specific tab with popupOpenTab (e.g. the color picker opens
  // the Colors tab after a pick). It is one-shot: it becomes the remembered tab and is then cleared.
  chrome.storage.local.get({ popupOpenTab: null, popupActiveTab: null }, function(res) {
    if (res.popupOpenTab) {
      chrome.storage.local.remove('popupOpenTab');
      if (activateTab(res.popupOpenTab)) saveActiveTab(res.popupOpenTab);
    } else if (!savedTab && res.popupActiveTab && res.popupActiveTab !== 'design') {
      // Migrate a tab saved by the previous version
      if (activateTab(res.popupActiveTab)) saveActiveTab(res.popupActiveTab);
    }
  });

  // Clear the fallback badge shown when the popup could not be reopened automatically
  try { chrome.action.setBadgeText({ text: '' }); } catch (e) {}

  // Design overview cards <-> detail views

  function showDesignOverview() {
    if (dsOverview) dsOverview.hidden = false;
    if (dsDetail) dsDetail.hidden = true;
  }

  function showDesignDetail(key) {
    if (!dsOverview || !dsDetail) return;
    dsDetail.querySelectorAll('.ds-section[data-section]').forEach(function(section) {
      section.hidden = section.dataset.section !== key;
    });
    dsOverview.hidden = true;
    dsDetail.hidden = false;
    if (mainEl) mainEl.scrollTop = 0;
  }

  function restoreDesignView() {
    var sections = Array.prototype.map.call(document.querySelectorAll('.token-card[data-detail]'), function(card) { return card.dataset.detail; });
    var section = PopupPrefs.get('designSection', sections, null);
    if (section) showDesignDetail(section);
    else showDesignOverview();
  }

  document.querySelectorAll('.token-card[data-detail]').forEach(function(card) {
    card.addEventListener('click', function() {
      PopupPrefs.set('designSection', card.dataset.detail);
      showDesignDetail(card.dataset.detail);
    });
  });
  var dsBackBtn = document.getElementById('dsBack');
  if (dsBackBtn) {
    dsBackBtn.addEventListener('click', function() {
      PopupPrefs.set('designSection', 'overview');
      showDesignOverview();
      if (mainEl) mainEl.scrollTop = 0;
    });
  }

  // Hostname chip in the top bar
  // Current page chip: shows the host; clicking it copies the full page link
  var pageLink = '';
  var pageChipTimer = null;

  function updatePageHost(url) {
    var chip = document.getElementById('pageHost');
    if (!chip) return;
    var label = chip.querySelector('.chip-label');
    var host = PopupCards.hostnameOf(url);
    if (label) label.textContent = host; else chip.textContent = host;
    chip.classList.remove('chip-copied');
    if (url && host !== 'No page') {
      pageLink = url;
      chip.disabled = false;
      chip.title = 'Copy link: ' + url;
      chip.setAttribute('aria-label', 'Copy link to ' + host);
      chip.classList.remove('chip-disabled');
    } else {
      pageLink = '';
      chip.disabled = true;
      chip.title = 'No page link to copy';
      chip.removeAttribute('aria-label');
      chip.classList.add('chip-disabled');
    }
  }

  (function() {
    var chip = document.getElementById('pageHost');
    if (!chip) return;
    chip.addEventListener('click', SignInGate.guard(function() {
      if (!pageLink) return;
      navigator.clipboard.writeText(pageLink).then(function() {
        var label = chip.querySelector('.chip-label');
        var host = PopupCards.hostnameOf(pageLink);
        chip.classList.add('chip-copied');
        if (label) label.textContent = 'Link copied!';
        clearTimeout(pageChipTimer);
        pageChipTimer = setTimeout(function() {
          chip.classList.remove('chip-copied');
          if (label) label.textContent = host;
        }, 1500);
      }).catch(function() {
        showStatus('Could not copy the link.', 'error');
      });
    }));
  })();

  function sendToTab(tab, msg, callback, retries) {
    retries = retries || 2;
    chrome.tabs.sendMessage(tab.id, msg, function(response) {
      if (chrome.runtime.lastError) {
        if (retries > 0) {
          if (retries === 2) {
            chrome.scripting.executeScript({
              target: { tabId: tab.id },
              files: ['copy-gate.js', 'design-tools.js', 'font-finder.js', 'page-tools.js', 'insights-core.js', 'page-insights.js', 'content.js']
            }, function() {});
          }
          setTimeout(function() { sendToTab(tab, msg, callback, retries - 1); }, 300);
        } else {
          if (callback) callback(null);
        }
        return;
      }
      if (callback) callback(response);
    });
  }

  function ensureContentScript(tab, callback, attempts) {
    attempts = attempts || 3;
    if (!tab.url || (!tab.url.startsWith('http://') && !tab.url.startsWith('https://') && !tab.url.startsWith('file://'))) {
      showStatus('This page does not support extraction.', 'error');
      emptyRender();
      return;
    }
    chrome.tabs.sendMessage(tab.id, { action: 'ping' }, function(response) {
      if (chrome.runtime.lastError || !response) {
        if (attempts <= 1) {
          chrome.scripting.executeScript({
            target: { tabId: tab.id },
            files: ['copy-gate.js', 'design-tools.js', 'font-finder.js', 'page-tools.js', 'insights-core.js', 'page-insights.js', 'content.js']
          }, function() {
            if (chrome.runtime.lastError) {
              showStatus('Could not inject content script.', 'error');
              emptyRender();
              return;
            }
            setTimeout(function() {
              chrome.tabs.sendMessage(tab.id, { action: 'ping' }, function(resp) {
                if (chrome.runtime.lastError || !resp) {
                  showStatus('Content script not responding.', 'error');
                  emptyRender();
                  return;
                }
                callback(tab);
              });
            }, 150);
          });
        } else {
          setTimeout(function() { ensureContentScript(tab, callback, attempts - 1); }, 200);
        }
        return;
      }
      callback(tab);
    });
  }

  // The design scan that is running, if any
  var designDone = null;
  function startDesignScan() {
    if (designDone) designDone();
    designDone = ScanLoader.start('designRescan');
  }
  function endDesignScan(ok, message) {
    if (designDone) designDone(ok, message);
    designDone = null;
  }

  function emptyRender() {
    endDesignScan(false, 'This page can\u2019t be scanned. Reload it, or open a website and try again.');
    renderDesignSystem(getEmptyDesignSystem());
    renderImages([]);
  }

  function extractDesign(tab) {
    sendToTab(tab, { action: 'extractDesignSystem' }, function(response) {
      if (!response || !response.success) {
        var problem = 'Design System: ' + (response && response.error ? response.error : 'No response');
        showStatus(problem, 'error');
        endDesignScan(false, problem);
        renderDesignSystem(getEmptyDesignSystem());
        return;
      }
      extractedData = response.data || getEmptyDesignSystem();
      renderDesignSystem(extractedData);
      endDesignScan(true, 'Design system rescanned.');
    });
  }

  // Design tab: Rescan re-extracts the design system from the current page
  var designRescanBtn = document.getElementById('designRescan');
  if (designRescanBtn) {
    designRescanBtn.addEventListener('click', function() {
      chrome.tabs.query({ active: true, currentWindow: true }, function(tabs) {
        if (!tabs || !tabs[0]) {
          showStatus('Could not access current tab.', 'error');
          return;
        }
        var tab = tabs[0];
        pageUrl = tab.url || '';
        pageTitle = tab.title || '';
        updatePageHost(pageUrl);
        startDesignScan();
        ensureContentScript(tab, function() {
          extractDesign(tab);
        });
      });
    });
  }

  // Extract everything via content script messaging
  chrome.tabs.query({ active: true, currentWindow: true }, function(tabs) {
    if (!tabs || !tabs[0]) {
      showStatus('Could not access current tab.', 'error');
      return;
    }
    const tab = tabs[0];
    pageUrl = tab.url || '';
    pageTitle = tab.title || '';
    updatePageHost(pageUrl);

    startDesignScan();
    ensureContentScript(tab, function() {
      // 1. Design System
      extractDesign(tab);

      // 2. Images
      sendToTab(tab, { action: 'extractImages' }, function(response) {
        const images = (response && response.success) ? response.data : [];
        renderImages(images);
      });
    });
  });

  // Download Design System as .md
  if (downloadDSBtn) {
    downloadDSBtn.addEventListener('click', SignInGate.guard(function() {
      var exportFmt = typeof PopupTools !== 'undefined' ? PopupTools.exportFormat() : 'md';
      if (exportFmt !== 'md') {
        PopupTools.exportDesign(exportFmt, 'download');
        return;
      }
      if (!extractedData) {
        showStatus('No design system data yet.', 'error');
        return;
      }
      var md = generateMarkdown(extractedData, pageTitle, pageUrl);
      var blob = new Blob([md], { type: 'text/markdown' });
      var url = URL.createObjectURL(blob);
      var a = document.createElement('a');
      a.href = url;
      a.download = 'design-system.md';
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      URL.revokeObjectURL(url);
      showStatus('Design system exported as .md!', 'success');
    }));
  }

  // Element Inspector
  var inspectorBtn = document.getElementById('toggleInspector');
  var inspectorStatus = document.getElementById('inspectorStatus');
  var inspectorStylesPanel = document.getElementById('inspectorStyles');
  var inspectorCode = document.getElementById('inspectorCode');
  var copyInspectorBtn = document.getElementById('copyInspectorStyles');
  var inspectorActive = false;
  var lastPickedCSS = '';

  function updateInspectorUI(active, css) {
    inspectorActive = active;
    if (inspectorStatus) {
      setOnOff(inspectorStatus, 'Inspector', active);
      inspectorStatus.className = 'inspector-status ' + (active ? 'on' : 'off');
    }
    if (inspectorBtn) inspectorBtn.textContent = active ? 'Disable Inspector' : 'Enable Inspector';
    if (css && inspectorCode) {
      inspectorCode.textContent = css;
      if (inspectorStylesPanel) inspectorStylesPanel.style.display = 'block';
      lastPickedCSS = css;
    }
  }

  if (inspectorBtn) {
    inspectorBtn.addEventListener('click', function() {
      chrome.tabs.query({ active: true, currentWindow: true }, function(tabs) {
        if (!tabs || !tabs[0]) return;
        var tab = tabs[0];
        if (!tab.url || (!tab.url.startsWith('http://') && !tab.url.startsWith('https://'))) {
          showStatus('This page does not support inspection.', 'error');
          return;
        }
        var action = inspectorActive ? 'disableInspector' : 'enableInspector';
        sendToTab(tab, { action: action }, function(response) {
          if (!response || !response.success) {
            showStatus('Inspector error.', 'error');
            return;
          }
          updateInspectorUI(action === 'enableInspector', '');
          if (action === 'enableInspector') window.close(); // the page is free to hover, like with the color picker
        });
      });
    });
  }

  if (copyInspectorBtn) {
    copyInspectorBtn.addEventListener('click', function() {
      if (!lastPickedCSS) return;
      copyResult(lastPickedCSS, 'CSS copied to clipboard!', stopInspector); // like Copy CSS on the page
    });
  }

  function stopInspector() {
    if (!inspectorActive) return;
    chrome.tabs.query({ active: true, currentWindow: true }, function(tabs) {
      if (tabs && tabs[0]) sendToTab(tabs[0], { action: 'disableInspector' }, syncInspectorState);
    });
  }

  // The page knows whether the inspector is on: it outlives the popup, and a copy, Esc, a right-click
  // or another tool turns it off. So the button always shows the page's answer, like the color picker's.
  function syncInspectorState() {
    chrome.tabs.query({ active: true, currentWindow: true }, function(tabs) {
      if (!tabs || !tabs[0]) return;
      chrome.tabs.sendMessage(tabs[0].id, { action: 'getInspectorState' }, function(response) {
        // No answer means our scripts aren't on the page, so no inspector is either
        var active = !chrome.runtime.lastError && !!(response && response.active);
        var css = (active || inspectorActive) && response && response.css !== lastPickedCSS ? response.css : '';
        if (active !== inspectorActive || css) updateInspectorUI(active, css);
      });
    });
  }
  updateInspectorUI(false, '');
  syncInspectorState();
  setInterval(syncInspectorState, 500);

  // ===== FONT IDENTIFIER =====
  var fontFinderBtn = document.getElementById('toggleFontFinder');
  var fontFinderStatus = document.getElementById('fontFinderStatus');
  var fontFinderResult = document.getElementById('fontFinderResult');
  var fontFinderName = document.getElementById('fontFinderName');
  var fontFinderDetails = document.getElementById('fontFinderDetails');
  var copyFontFinderBtn = document.getElementById('copyFontFinderCSS');
  var fontFinderActive = false;
  var lastFontCSS = '';

  function updateFontFinderUI(active) {
    fontFinderActive = !!active;
    if (fontFinderStatus) {
      setOnOff(fontFinderStatus, 'Font Identifier', fontFinderActive);
      fontFinderStatus.className = 'inspector-status ' + (fontFinderActive ? 'on' : 'off');
    }
    if (fontFinderBtn) fontFinderBtn.textContent = fontFinderActive ? 'Stop Identifying' : 'Identify Fonts';
  }

  function showIdentifiedFont(font) {
    if (!font || !font.css || !fontFinderResult) return;
    lastFontCSS = font.css;
    fontFinderName.textContent = font.family;
    fontFinderName.style.fontFamily = '"' + String(font.family).replace(/"/g, '') + '", system-ui, sans-serif';
    fontFinderDetails.textContent = '';
    var rows = [
      ['Stack', (font.stack || []).join(', ')],
      ['Size', font.size],
      ['Weight', font.weightLabel],
      ['Line height', font.lineHeight],
      ['Letter spacing', font.letterSpacing],
      ['Color', font.color]
    ];
    rows.forEach(function(r) {
      if (!r[1]) return;
      var dt = document.createElement('dt');
      dt.textContent = r[0];
      var dd = document.createElement('dd');
      if (r[0] === 'Color') {
        var sw = document.createElement('span');
        sw.className = 'font-finder-swatch';
        sw.style.background = r[1];
        dd.appendChild(sw);
      }
      dd.appendChild(document.createTextNode(r[1]));
      fontFinderDetails.appendChild(dt);
      fontFinderDetails.appendChild(dd);
    });
    fontFinderResult.hidden = false;
  }

  // Show the last font identified on any page, then sync with the current tab
  chrome.storage.local.get('lastIdentifiedFont', function(res) {
    if (res && res.lastIdentifiedFont) showIdentifiedFont(res.lastIdentifiedFont);
  });
  chrome.storage.onChanged.addListener(function(changes, area) {
    if (area === 'local' && changes.lastIdentifiedFont && changes.lastIdentifiedFont.newValue) {
      showIdentifiedFont(changes.lastIdentifiedFont.newValue);
    }
  });
  chrome.tabs.query({ active: true, currentWindow: true }, function(tabs) {
    var tab = tabs && tabs[0];
    if (!tab || !tab.url || !/^https?:/.test(tab.url)) return;
    chrome.tabs.sendMessage(tab.id, { action: 'getFontFinderState' }, function(response) {
      if (chrome.runtime.lastError || !response) return;
      updateFontFinderUI(response.active);
    });
  });

  if (fontFinderBtn) {
    fontFinderBtn.addEventListener('click', function() {
      chrome.tabs.query({ active: true, currentWindow: true }, function(tabs) {
        if (!tabs || !tabs[0]) return;
        var tab = tabs[0];
        if (!tab.url || (!tab.url.startsWith('http://') && !tab.url.startsWith('https://'))) {
          showStatus('This page does not support font identification.', 'error');
          return;
        }
        var action = fontFinderActive ? 'disableFontFinder' : 'enableFontFinder';
        sendToTab(tab, { action: action }, function(response) {
          if (!response || !response.success) {
            showStatus('Font identifier error. Reload the page and try again.', 'error');
            return;
          }
          var nowActive = action === 'enableFontFinder';
          updateFontFinderUI(nowActive);
          if (nowActive) {
            // The tools exclude each other on the page
            if (typeof updateInspectorUI === 'function' && inspectorActive) updateInspectorUI(false, '');
            showStatus('Hover text on the page to identify fonts. Esc to stop.', 'success');
            setTimeout(function() { window.close(); }, 700);
          }
        });
      });
    });
  }

  if (copyFontFinderBtn) {
    copyFontFinderBtn.addEventListener('click', function() {
      if (lastFontCSS) copyResult(lastFontCSS, 'Font CSS copied to clipboard!');
    });
  }

  // ===== COLOR PICKER =====
  var pickerBtn = document.getElementById('togglePicker');
  var pickerStatus = document.getElementById('pickerStatus');
  var pickedColorDiv = document.getElementById('pickedColor');
  var pickedSwatch = document.getElementById('pickedSwatch');
  var pickedHex = document.getElementById('pickedHex');
  var pickedRGB = document.getElementById('pickedRGB');
  var copyPickedBtn = document.getElementById('copyPickedColor');
  var colorHistoryDiv = document.getElementById('colorHistory');
  var colorHistoryList = document.getElementById('colorHistoryList');
  var clearHistoryBtn = document.getElementById('clearColorHistory');
  var pickerActive = false;
  var lastPickedColor = null;
  var colorHistory = [];
  var COLOR_HISTORY_LIMIT = 20; // same as in background.js, which saves the history
  var colorHistoryCount = document.getElementById('colorHistoryCount');
  var colorHistoryHint = document.getElementById('colorHistoryHint');

  function updatePickerUI(active, color) {
    pickerActive = active;
    if (pickerStatus) {
      setOnOff(pickerStatus, 'Picker', active);
      pickerStatus.className = 'inspector-status ' + (active ? 'on' : 'off');
    }
    if (pickerBtn) pickerBtn.textContent = active ? 'Disable Picker' : 'Enable Picker';
    if (color && pickedColorDiv) {
      pickedColorDiv.style.display = 'block';
      if (pickedSwatch) pickedSwatch.style.backgroundColor = color.hex;
      if (pickedHex) pickedHex.textContent = color.hex;
      if (pickedRGB) pickedRGB.textContent = color.rgb;
      lastPickedColor = color.hex;
      if (typeof PopupTools !== 'undefined') PopupTools.setColor(color.hex);
    }
  }

  function copyColorValue(value, btn) {
    SignInGate.run(function() {
      navigator.clipboard.writeText(value).then(function() {
        showStatus('Copied ' + value + ' to clipboard!', 'success');
        if (btn) {
          btn.classList.add('copied');
          setTimeout(function() { btn.classList.remove('copied'); }, 1200);
        }
      }).catch(function() {
        showStatus('Could not copy ' + value + '.', 'error');
      });
    });
  }

  function isSafeColor(hex) {
    return typeof hex === 'string' && /^#[0-9a-fA-F]{3,8}$/.test(hex);
  }

  function renderColorHistory() {
    if (!colorHistoryList || !colorHistoryDiv) return;
    // A history saved before the limit was lowered can still be longer
    colorHistory = colorHistory.slice(0, COLOR_HISTORY_LIMIT);
    if (colorHistoryCount) {
      colorHistoryCount.textContent = colorHistory.length + ' of ' + COLOR_HISTORY_LIMIT;
    }
    if (colorHistoryHint) {
      colorHistoryHint.textContent = 'Keeps your last ' + COLOR_HISTORY_LIMIT + ' colors. When it is full, a new color replaces the oldest one.';
    }
    colorHistoryDiv.style.display = colorHistory.length > 0 ? 'block' : 'none';
    colorHistoryList.innerHTML = '';
    colorHistory.forEach(function(c) {
      if (!c || !isSafeColor(c.hex)) return;
      var row = document.createElement('div');
      row.className = 'history-row';

      var swatch = document.createElement('div');
      swatch.className = 'history-swatch';
      swatch.style.background = c.hex;
      swatch.title = 'Click to copy ' + c.hex;
      swatch.addEventListener('click', function() {
        copyColorValue(c.hex);
        if (typeof PopupTools !== 'undefined') PopupTools.setColor(c.hex);
      });

      var info = document.createElement('div');
      info.className = 'history-info';
      var hexEl = document.createElement('span');
      hexEl.className = 'history-hex';
      hexEl.textContent = c.hex;
      info.appendChild(hexEl);
      if (c.rgb) {
        var rgbEl = document.createElement('span');
        rgbEl.className = 'history-rgb';
        rgbEl.textContent = c.rgb;
        info.appendChild(rgbEl);
      }

      var actions = document.createElement('div');
      actions.className = 'history-actions';
      var copyHex = PopupTools.iconButton('btn-ghost btn-sm', 'copy', 'HEX', 'Copy ' + c.hex, function() { copyColorValue(c.hex, copyHex); });
      actions.appendChild(copyHex);
      if (c.rgb) {
        var copyRgb = PopupTools.iconButton('btn-ghost btn-sm', 'copy', 'RGB', 'Copy ' + c.rgb, function() { copyColorValue(c.rgb, copyRgb); });
        actions.appendChild(copyRgb);
      }

      row.appendChild(swatch);
      row.appendChild(info);
      row.appendChild(actions);
      colorHistoryList.appendChild(row);
    });
  }

  // Load saved history and the last picked color; copy a freshly picked color again
  chrome.storage.local.get({ colorHistory: [], lastPickedColor: null, pendingColorCopy: null }, function(res) {
    colorHistory = res.colorHistory || [];
    renderColorHistory();
    if (res.lastPickedColor && isSafeColor(res.lastPickedColor.hex)) {
      updatePickerUI(pickerActive, res.lastPickedColor);
    }
    if (res.pendingColorCopy && isSafeColor(res.pendingColorCopy)) {
      chrome.storage.local.remove('pendingColorCopy');
      // Re-copy from the popup in case the page blocked the copy. Signed out, a pick is only shown.
      if (SignInGate.signedIn()) copyColorValue(res.pendingColorCopy);
    }
  });

  // Keep the history in sync if it changes while the popup is open
  chrome.storage.onChanged.addListener(function(changes, area) {
    if (area !== 'local') return;
    if (changes.colorHistory) {
      colorHistory = changes.colorHistory.newValue || [];
      renderColorHistory();
    }
    if (changes.lastPickedColor && changes.lastPickedColor.newValue) {
      updatePickerUI(pickerActive, changes.lastPickedColor.newValue);
    }
  });


  if (pickerBtn) {
    pickerBtn.addEventListener('click', function() {
      chrome.tabs.query({ active: true, currentWindow: true }, function(tabs) {
        if (!tabs || !tabs[0]) return;
        var tab = tabs[0];
        if (!tab.url || (!tab.url.startsWith('http://') && !tab.url.startsWith('https://'))) {
          showStatus('This page does not support the color picker.', 'error');
          return;
        }
        var action = pickerActive ? 'disableColorPicker' : 'enableColorPicker';
        sendToTab(tab, { action: action }, function(response) {
          if (!response || !response.success) {
            showStatus('Color picker error.', 'error');
            return;
          }
          updatePickerUI(!!response.active, null);
          if (action === 'enableColorPicker') {
            if (response.active) window.close();
            else showStatus('Could not start the color picker on this page.', 'error');
          }
        });
      });
    });
  }

  if (copyPickedBtn) {
    copyPickedBtn.addEventListener('click', function() {
      if (lastPickedColor) {
        copyColorValue(lastPickedColor, copyPickedBtn);
      }
    });
  }

  if (clearHistoryBtn) {
    var clearLabel = clearHistoryBtn.querySelector('span');
    var clearTimer = 0;
    var disarmClear = function() {
      clearTimeout(clearTimer);
      delete clearHistoryBtn.dataset.armed;
      clearLabel.textContent = 'Clear';
    };
    clearHistoryBtn.addEventListener('click', function() {
      if (!clearHistoryBtn.dataset.armed) {
        // The first click only asks, like deleting a palette
        clearHistoryBtn.dataset.armed = '1';
        clearLabel.textContent = 'Clear all?';
        clearTimer = setTimeout(disarmClear, 2500);
        return;
      }
      disarmClear();
      colorHistory = [];
      renderColorHistory();
      chrome.storage.local.remove(['colorHistory', 'lastPickedColor']);
      if (pickedColorDiv) pickedColorDiv.style.display = 'none';
      lastPickedColor = null;
    });
  }

  // The page knows whether the picker is on: it outlives the popup, and a pick, Esc, a right-click,
  // another tool or the keyboard shortcut can change it. So the button always shows the page's answer.
  // Picked colors arrive through storage.onChanged above.
  function syncPickerState() {
    chrome.tabs.query({ active: true, currentWindow: true }, function(tabs) {
      if (!tabs || !tabs[0]) return;
      chrome.tabs.sendMessage(tabs[0].id, { action: 'getPickerState' }, function(response) {
        // No answer means our scripts aren't on the page, so no picker is either
        var active = !chrome.runtime.lastError && !!(response && response.active);
        if (active !== pickerActive) updatePickerUI(active, null);
      });
    });
  }
  updatePickerUI(false, null);
  syncPickerState();
  setInterval(syncPickerState, 500);

  // Esc closes the popup; it also stops a picker or inspector that is still on in the page
  document.addEventListener('keydown', function(e) {
    if (e.key !== 'Escape') return;
    stopInspector();
    if (!pickerActive) return;
    chrome.tabs.query({ active: true, currentWindow: true }, function(tabs) {
      if (tabs && tabs[0]) sendToTab(tabs[0], { action: 'disableColorPicker' }, function() { syncPickerState(); });
    });
  });

  // Download Images as ZIP
  if (downloadBtn) {
    downloadBtn.addEventListener('click', SignInGate.guard(function() {
      HostAccess.withAccess(downloadImagesZip);
    }));
    function downloadImagesZip(hasAccess) {
      if (!hasAccess) showStatus('Without access to all sites, images from other domains may be skipped.', 'info');
      var formatEl = document.getElementById('imageFormat');
      var format = formatEl ? formatEl.value : 'original';
      showStatus('Preparing ZIP...', 'info');

      chrome.tabs.query({ active: true, currentWindow: true }, function(tabs) {
        if (!tabs || !tabs[0]) return;
        var tab = tabs[0];
        sendToTab(tab, { action: 'extractImages' }, function(response) {
          if (!response || !response.success) {
              showStatus('Could not fetch images.', 'error');
              return;
            }
            var images = response.data || [];
            if (images.length === 0) {
              showStatus('No images found.', 'error');
              return;
            }

            var zip = new JSZip();
            var completed = 0;
            var failed = 0;

            function sanitizeExt(ext) {
              if (!ext || ext.length > 10 || ext.indexOf('/') !== -1 || ext.indexOf(':') !== -1) {
                return 'bin';
              }
              ext = ext.replace(/[^a-z0-9]/g, '');
              return ext || 'bin';
            }

            function processNext(i) {
              if (i >= images.length) {
                if (completed === 0) {
                  showStatus('No images could be fetched. This may be a CORS issue.', 'error');
                  return;
                }
                zip.generateAsync({ type: 'blob', mimeType: 'application/zip', compression: 'STORE' })
                  .then(function(content) {
                    if (typeof saveAs !== 'undefined') {
                      try {
                        saveAs(content, 'images.zip');
                        showStatus('Downloaded ' + completed + ' images as ZIP!', 'success');
                      } catch (err) {
                        console.error('[ZIP] saveAs failed:', err);
                        fallbackDownload(content);
                      }
                    } else {
                      fallbackDownload(content);
                    }
                  })
                  .catch(function(err) {
                    console.error('[ZIP] Generation failed:', err);
                    showStatus('ZIP generation failed: ' + err.message, 'error');
                  });
                return;
              }
              var itemFormat = images[i].kind === 'video' ? 'original' : format;
              fetchImageAsBlob(images[i].src, itemFormat).then(function(blob) {
                var ext = itemFormat === 'original' ? sanitizeExt(images[i].ext) : sanitizeExt(itemFormat);
                if (ext === 'jpeg') ext = 'jpg';
                var prefix = images[i].kind === 'video' ? 'video_' : images[i].kind === 'icon' ? 'icon_' : 'image_';
                zip.file(prefix + String(i + 1).padStart(3, '0') + '.' + ext, blob);
                completed++;
                showStatus('Zipping ' + completed + '/' + images.length + '...', 'info');
                processNext(i + 1);
              }).catch(function(err) {
                failed++;
                console.error('Failed image ' + (i + 1) + ':', images[i].src, err);
                processNext(i + 1);
              });
            }

            function fallbackDownload(blob) {
              var url = URL.createObjectURL(blob);
              var a = document.createElement('a');
              a.href = url;
              a.download = 'images.zip';
              document.body.appendChild(a);
              a.click();
              document.body.removeChild(a);
              setTimeout(function() { URL.revokeObjectURL(url); }, 30000);
              showStatus('Downloaded ' + completed + ' images as ZIP!', 'success');
            }

            processNext(0);
          });
        });
    }
  }
  // ===== SCREEN RECORDING =====
  // Opens the recorder in its own window (it must stay open while recording, which the popup can't).
  var openRecorderBtn = document.getElementById('openRecorder');
  if (openRecorderBtn) {
    openRecorderBtn.addEventListener('click', function() {
      var recorderUrl = chrome.runtime.getURL('recorder.html');
      chrome.tabs.query({ url: recorderUrl }, function(tabs) {
        if (tabs && tabs.length) {
          // Reuse an open recorder instead of starting a second one
          chrome.windows.update(tabs[0].windowId, { focused: true, state: 'normal' });
          window.close();
          return;
        }
        chrome.windows.create({ url: recorderUrl, type: 'popup', width: 500, height: 780 }, function() {
          if (chrome.runtime.lastError) {
            showStatus('Could not open the recorder: ' + chrome.runtime.lastError.message, 'error');
            return;
          }
          window.close();
        });
      });
    });
  }

  // ===== SCREENSHOT =====

  var captureBtn = document.getElementById('captureScreenshot');
  var screenshotFormat = document.getElementById('screenshotFormat');
  var screenshotProgress = document.getElementById('screenshotProgress');
  var progressFill = document.getElementById('progressFill');
  var progressText = document.getElementById('progressText');
  var isCapturing = false;

  document.querySelectorAll('input[name="screenshotMode"]').forEach(function(radio) {
    if (radio.value === PopupPrefs.get('screenshotMode', ['visible', 'fullpage', 'region', 'element'], 'visible')) radio.checked = true;
    radio.addEventListener('change', function() { PopupPrefs.set('screenshotMode', radio.value); });
  });

  function getScreenshotMode() {
    var checked = document.querySelector('input[name="screenshotMode"]:checked');
    return checked ? checked.value : 'visible';
  }

  function showScreenshotProgress(show) {
    if (!screenshotProgress) return;
    screenshotProgress.style.display = show ? 'block' : 'none';
  }

  function setScreenshotProgress(pct, text) {
    if (progressFill) progressFill.style.width = pct + '%';
    if (progressText) progressText.textContent = text || '';
  }

  if (captureBtn) {
    captureBtn.addEventListener('click', function() {
      if (isCapturing) return;

      var mode = getScreenshotMode();

      if (mode === 'element') {
        if (typeof PopupTools !== 'undefined') PopupTools.startElementShot(screenshotFormat ? screenshotFormat.value : 'png');
        return;
      }

      if (mode === 'region') {
        var fmt = screenshotFormat ? screenshotFormat.value : 'png';
        chrome.tabs.query({ active: true, currentWindow: true }, function(tabs) {
          if (!tabs || !tabs[0]) { window.close(); return; }
          var tab = tabs[0];
          ensureContentScript(tab, function() {
            chrome.tabs.sendMessage(tab.id, { action: 'startRegionSelect', format: fmt }, function() {
              window.close();
            });
          });
        });
        return;
      }

      isCapturing = true;
      captureBtn.disabled = true;
      captureBtn.textContent = 'Capturing...';

      if (mode === 'visible') {
        captureVisibleScreenshot();
      } else {
        captureFullPageScreenshot();
      }
    });
  }

  function captureVisibleScreenshot() {
    chrome.tabs.query({ active: true, currentWindow: true }, function(tabs) {
      if (!tabs || !tabs[0]) {
        showStatus('Could not access tab.', 'error');
        resetCaptureBtn();
        return;
      }
      var fmt = screenshotFormat ? screenshotFormat.value : 'png';
      chrome.tabs.captureVisibleTab(null, { format: 'png' }, function(dataUrl) {
        if (chrome.runtime.lastError) {
          showStatus('Screenshot failed: ' + chrome.runtime.lastError.message, 'error');
          resetCaptureBtn();
          return;
        }
        if (fmt !== 'png') {
          convertDataUrl(dataUrl, fmt, function(converted) {
            openScreenshotEditor(converted, fmt);
            resetCaptureBtn();
          });
        } else {
          openScreenshotEditor(dataUrl, fmt);
          resetCaptureBtn();
        }
      });
    });
  }

  function captureFullPageScreenshot() {
    var fmt = screenshotFormat ? screenshotFormat.value : 'png';
    chrome.tabs.query({ active: true, currentWindow: true }, function(tabs) {
      if (!tabs || !tabs[0]) {
        showStatus('Could not access tab.', 'error');
        resetCaptureBtn();
        return;
      }
      var tab = tabs[0];

      ensureContentScript(tab, function() {
        chrome.tabs.sendMessage(tab.id, { action: 'getPageDimensions' }, function(dims) {
          if (chrome.runtime.lastError || !dims || !dims.success) {
            showStatus('Could not get page dimensions.', 'error');
            resetCaptureBtn();
            return;
          }

          var cols = Math.ceil(dims.width / dims.viewportWidth);
          var rows = Math.ceil(dims.height / dims.viewportHeight);
          var total = cols * rows;
          var captured = 0;
          var segments = [];

          showScreenshotProgress(true);
          setScreenshotProgress(0, 'Preparing capture...');

          function captureSegment(col, row) {
            var x = col * dims.viewportWidth;
            var y = row * dims.viewportHeight;

            chrome.tabs.sendMessage(tab.id, { action: 'scrollTo', x: x, y: y }, function() {
              setTimeout(function() {
                chrome.tabs.captureVisibleTab(null, { format: 'png' }, function(dataUrl) {
                  if (chrome.runtime.lastError) {
                    showStatus('Capture failed at segment ' + (captured + 1), 'error');
                    resetCaptureBtn();
                    showScreenshotProgress(false);
                    return;
                  }

                  segments.push({
                    dataUrl: dataUrl,
                    x: x,
                    y: y,
                    width: dims.viewportWidth,
                    height: dims.viewportHeight
                  });
                  captured++;
                  var pct = Math.round((captured / total) * 100);
                  setScreenshotProgress(pct, 'Capturing ' + captured + '/' + total + '...');

                  if (captured >= total) {
                    stitchFullPageScreenshot(segments, dims, fmt);
                  } else {
                    var nextCol = col + 1;
                    var nextRow = row;
                    if (nextCol >= cols) {
                      nextCol = 0;
                      nextRow = row + 1;
                    }
                    setTimeout(function() {
                      captureSegment(nextCol, nextRow);
                    }, 200);
                  }
                });
              }, 250);
            });
          }

          captureSegment(0, 0);
        });
      });
    });
  }

  function stitchFullPageScreenshot(segments, dims, fmt) {
    setScreenshotProgress(95, 'Stitching...');
    var loadPromises = segments.map(function(seg) {
      return new Promise(function(resolve) {
        var img = new Image();
        img.onload = function() { resolve({ img: img, seg: seg }); };
        img.onerror = function() { resolve(null); };
        img.src = seg.dataUrl;
      });
    });

    Promise.all(loadPromises).then(function(results) {
      var validResults = results.filter(function(r) { return r !== null; });
      if (validResults.length === 0) {
        showStatus('Failed to process screenshot segments.', 'error');
        resetCaptureBtn();
        showScreenshotProgress(false);
        return;
      }

      var canvas = document.createElement('canvas');
      canvas.width = dims.width * dims.devicePixelRatio;
      canvas.height = dims.height * dims.devicePixelRatio;
      var ctx = canvas.getContext('2d');
      var dpr = dims.devicePixelRatio;

      validResults.forEach(function(r) {
        var img = r.img;
        var seg = r.seg;
        ctx.drawImage(img, seg.x * dpr, seg.y * dpr, img.width, img.height);
      });

      var scaledCanvas = document.createElement('canvas');
      scaledCanvas.width = dims.width;
      scaledCanvas.height = dims.height;
      var sCtx = scaledCanvas.getContext('2d');
      sCtx.drawImage(canvas, 0, 0, dims.width, dims.height);

      var dataUrl = scaledCanvas.toDataURL('image/png');
      if (fmt && fmt !== 'png') {
        convertDataUrl(dataUrl, fmt, function(converted) {
          showScreenshotProgress(false);
          openScreenshotEditor(converted, fmt);
          resetCaptureBtn();
        });
      } else {
        showScreenshotProgress(false);
        openScreenshotEditor(dataUrl, fmt);
        resetCaptureBtn();
      }
    });
  }

  function openScreenshotEditor(dataUrl, format) {
    chrome.runtime.sendMessage({ action: 'openEditor' }, function(response) {
      if (!response || !response.id) {
        showStatus('Could not open editor.', 'error');
        return;
      }
      chrome.runtime.sendMessage({
        action: 'loadScreenshot',
        targetId: response.id,
        dataUrl: dataUrl,
        format: format
      }, function() {
        if (chrome.runtime.lastError) {
          showStatus('Could not send screenshot to editor.', 'error');
        } else {
          showStatus('Screenshot opened in editor.', 'success');
        }
      });
    });
  }

  function resetCaptureBtn() {
    isCapturing = false;
    if (captureBtn) {
      captureBtn.disabled = false;
      captureBtn.innerHTML = '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M23 19a2 2 0 0 1-2 2H3a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h4l2-3h6l2 3h4a2 2 0 0 1 2 2z"/><circle cx="12" cy="13" r="4"/></svg>\n          Capture Screenshot';
    }
    showScreenshotProgress(false);
  }

  function convertToSvg(dataUrl, callback) {
    var img = new Image();
    img.onload = function() {
      var w = img.naturalWidth;
      var h = img.naturalHeight;
      var svgString = '<?xml version="1.0" encoding="UTF-8"?>\n' +
        '<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" width="' + w + '" height="' + h + '">\n' +
        '  <image width="' + w + '" height="' + h + '" xlink:href="' + dataUrl + '"/>\n' +
        '</svg>';
      var svgBlob = new Blob([svgString], { type: 'image/svg+xml' });
      var reader = new FileReader();
      reader.onload = function() { callback(reader.result); };
      reader.onerror = function() { callback(null); };
      reader.readAsDataURL(svgBlob);
    };
    img.onerror = function() { callback(null); };
    img.src = dataUrl;
  }

  function convertDataUrl(dataUrl, format, callback) {
    if (format === 'svg') {
      convertToSvg(dataUrl, callback);
      return;
    }
    var img = new Image();
    img.onload = function() {
      var canvas = document.createElement('canvas');
      canvas.width = img.width;
      canvas.height = img.height;
      var ctx = canvas.getContext('2d');
      ctx.drawImage(img, 0, 0);
      var mimeType = format === 'jpg' ? 'image/jpeg' : format === 'webp' ? 'image/webp' : 'image/png';
      canvas.toBlob(function(blob) {
        if (!blob) { callback(null); return; }
        var reader = new FileReader();
        reader.onload = function() { callback(reader.result); };
        reader.readAsDataURL(blob);
      }, mimeType, format === 'jpg' ? 0.9 : undefined);
    };
    img.src = dataUrl;
  }

  // ===== RENDERERS =====

  function renderDesignSystem(data) {
    if (!data) data = getEmptyDesignSystem();

    var colorCount = document.getElementById('colorCount');
    var typographyCount = document.getElementById('typographyCount');
    var fontCount = document.getElementById('fontCount');
    var spacingCount = document.getElementById('spacingCount');
    var shadowCount = document.getElementById('shadowCount');
    var radiusCount = document.getElementById('radiusCount');

    if (colorCount) colorCount.textContent = (data.colors || []).length + ' colors';
    if (typographyCount) typographyCount.textContent = (data.typography || []).length + ' styles';
    if (fontCount) fontCount.textContent = (data.fonts || []).length + ' fonts';
    if (spacingCount) spacingCount.textContent = (data.spacing || []).length + ' values';
    if (shadowCount) shadowCount.textContent = (data.shadows || []).length + ' values';
    if (radiusCount) radiusCount.textContent = (data.radius || []).length + ' values';

    // Every value below comes from the scanned page, so it is written with textContent and
    // element.style only, never with innerHTML (a page could name a font "<form ...>").
    function node(tag, className, text) {
      var n = document.createElement(tag);
      if (className) n.className = className;
      if (text !== undefined && text !== null) n.textContent = String(text);
      return n;
    }
    function emptyNote(container, text) {
      container.textContent = '';
      var p = node('p', 'empty-note', text);
      p.style.fontSize = '12px';
      p.style.color = '#94a3b8';
      container.appendChild(p);
    }
    function str(v) { return v === undefined || v === null ? '' : String(v); }

    // Colors
    var colorsContainer = document.getElementById('colors');
    if (colorsContainer) {
      colorsContainer.textContent = '';
      var colors = data.colors || [];
      if (colors.length > 0) {
        colors.forEach(function(item) {
          var hex = toHex(item.value);
          var div = node('div', 'color-card');
          var swatch = node('div', 'color-swatch');
          swatch.style.backgroundColor = str(item.value);
          div.appendChild(swatch);
          div.appendChild(node('span', 'color-hex', hex));
          div.appendChild(node('span', 'color-role', item.role || 'color'));
          div.addEventListener('click', function() {
            copyResult(hex, 'Copied ' + hex + ' to clipboard!');
          });
          colorsContainer.appendChild(div);
        });
      } else {
        emptyNote(colorsContainer, 'No colors found.');
      }
    }

    // Typography
    var typographyContainer = document.getElementById('typography');
    if (typographyContainer) {
      typographyContainer.textContent = '';
      var typography = data.typography || [];
      if (typography.length > 0) {
        typography.forEach(function(t) {
          var div = node('div', 'type-card');
          var family = str(t.fontFamily || 'sans-serif').split(',')[0];
          var header = node('div', 'type-header');
          header.appendChild(node('span', 'type-tag', t.tag));
          var preview = node('div', 'type-preview', 'The quick brown fox');
          preview.style.fontFamily = str(t.fontFamily || 'sans-serif');
          preview.style.fontSize = str(t.fontSize || 'inherit');
          preview.style.fontWeight = str(t.fontWeight || 'normal');
          preview.style.color = str(t.color || '#000');
          preview.style.lineHeight = str(t.lineHeight || 'normal');
          preview.style.letterSpacing = str(t.letterSpacing || 'normal');
          header.appendChild(preview);
          div.appendChild(header);
          var meta = node('div', 'type-meta');
          [t.fontSize, t.fontWeight, t.lineHeight, t.letterSpacing].forEach(function(v) {
            meta.appendChild(node('span', null, v || '-'));
          });
          meta.appendChild(node('span', null, family));
          div.appendChild(meta);
          typographyContainer.appendChild(div);
        });
      } else {
        emptyNote(typographyContainer, 'No typography found.');
      }
    }

    // Fonts
    var fontsContainer = document.getElementById('fonts');
    if (fontsContainer) {
      fontsContainer.textContent = '';
      var fonts = data.fonts || [];
      if (fonts.length > 0) {
        fonts.forEach(function(font) {
          font = str(font);
          var div = node('div', 'font-card');
          var preview = node('span', 'font-preview', 'Aa');
          preview.style.fontFamily = '"' + font.replace(/["\\]/g, '') + '"';
          div.appendChild(preview);
          div.appendChild(node('span', 'font-name', font));
          div.addEventListener('click', function() {
            copyResult(font, 'Copied ' + font);
          });
          fontsContainer.appendChild(div);
        });
      } else {
        emptyNote(fontsContainer, 'No fonts found.');
      }
    }

    // Spacing
    var spacingContainer = document.getElementById('spacing');
    if (spacingContainer) {
      spacingContainer.textContent = '';
      var spacing = data.spacing || [];
      if (spacing.length > 0) {
        spacing.forEach(function(val) {
          var span = node('span', 'spacing-chip', val);
          span.addEventListener('click', function() {
            copyResult(str(val), 'Copied ' + val);
          });
          spacingContainer.appendChild(span);
        });
      } else {
        emptyNote(spacingContainer, 'No spacing found.');
      }
    }

    // Shadows
    var shadowContainer = document.getElementById('shadows');
    if (shadowContainer) {
      shadowContainer.textContent = '';
      var shadows = data.shadows || [];
      if (shadows.length > 0) {
        shadows.forEach(function(s) {
          var div = node('div', 'shadow-card');
          var preview = node('div', 'shadow-preview');
          preview.style.boxShadow = str(s);
          div.appendChild(preview);
          div.appendChild(node('span', 'shadow-text', s));
          shadowContainer.appendChild(div);
        });
      } else {
        emptyNote(shadowContainer, 'No shadows found.');
      }
    }

    // Radius
    var radiusContainer = document.getElementById('radius');
    if (radiusContainer) {
      radiusContainer.textContent = '';
      var radius = data.radius || [];
      if (radius.length > 0) {
        radius.forEach(function(r) {
          var div = node('div', 'radius-card');
          var visual = node('div', 'radius-visual');
          visual.style.borderRadius = str(r);
          div.appendChild(visual);
          div.appendChild(node('span', 'radius-value', r));
          radiusContainer.appendChild(div);
        });
      } else {
        emptyNote(radiusContainer, 'No border radius found.');
      }
    }

    renderCards(data);
  }

  // Compact previews on the Design overview cards. DOM nodes and textContent only:
  // every value here comes from the scanned page.
  function el(tag, className, text) {
    var node = document.createElement(tag);
    if (className) node.className = className;
    if (text !== undefined && text !== null) node.textContent = String(text);
    return node;
  }

  function moreChip(more) {
    return el('span', 'pv-chip pv-more', '+' + more);
  }

  function emptyLine() {
    return el('span', 'pv-empty', 'None found');
  }

  function renderCards(data) {
    if (!data) data = getEmptyDesignSystem();
    var box, list, i;

    // Colors: up to 6 swatches, then +N
    box = document.getElementById('pvColors');
    if (box) {
      box.textContent = '';
      list = PopupCards.previewList(data.colors || [], 6);
      if (!list.shown.length) {
        box.appendChild(emptyLine());
      } else {
        var row = el('span', 'pv-row pv-row-swatches');
        list.shown.forEach(function(item) {
          var sw = el('span', 'pv-swatch');
          sw.style.backgroundColor = item && item.value ? item.value : '';
          sw.title = item && item.value ? toHex(item.value) : '';
          row.appendChild(sw);
        });
        if (list.more > 0) row.appendChild(moreChip(list.more));
        box.appendChild(row);
      }
    }

    // Typography: big Aa in the first style's family, pangram, tag/size/weight chips
    box = document.getElementById('pvTypography');
    if (box) {
      box.textContent = '';
      var styles = data.typography || [];
      if (!styles.length) {
        box.appendChild(emptyLine());
      } else {
        var first = styles[0] || {};
        var wrap = el('span', 'pv-type');
        var big = el('span', 'pv-type-aa', 'Aa');
        if (first.fontFamily) big.style.fontFamily = first.fontFamily;
        wrap.appendChild(big);
        var side = el('span', 'pv-type-side');
        side.appendChild(el('span', 'pv-pangram', 'The quick brown fox jumps over the lazy dog.'));
        var chips = el('span', 'pv-row pv-row-tight');
        [first.tag ? String(first.tag).toUpperCase() : '', first.fontSize, first.fontWeight].forEach(function(v) {
          if (v) chips.appendChild(el('span', 'pv-chip', v));
        });
        if (chips.childNodes.length) side.appendChild(chips);
        wrap.appendChild(side);
        box.appendChild(wrap);
      }
    }

    // Fonts: Aa tile and the first 4 names
    box = document.getElementById('pvFonts');
    if (box) {
      box.textContent = '';
      list = PopupCards.previewList(data.fonts || [], 4);
      if (!list.shown.length) {
        box.appendChild(emptyLine());
      } else {
        var fontWrap = el('span', 'pv-fonts');
        var tile = el('span', 'pv-font-tile', 'Aa');
        tile.style.fontFamily = String(list.shown[0]);
        fontWrap.appendChild(tile);
        var names = el('span', 'pv-font-names', list.shown.join(', '));
        names.title = (data.fonts || []).join(', ');
        fontWrap.appendChild(names);
        box.appendChild(fontWrap);
      }
    }

    // Spacing: up to 4 chips, then +N
    box = document.getElementById('pvSpacing');
    if (box) {
      box.textContent = '';
      list = PopupCards.previewList(data.spacing || [], 4);
      if (!list.shown.length) {
        box.appendChild(emptyLine());
      } else {
        var spRow = el('span', 'pv-row');
        for (i = 0; i < list.shown.length; i++) spRow.appendChild(el('span', 'pv-chip', list.shown[i]));
        if (list.more > 0) spRow.appendChild(moreChip(list.more));
        box.appendChild(spRow);
      }
    }

    // Shadows: up to 3 boxes
    box = document.getElementById('pvShadows');
    if (box) {
      box.textContent = '';
      list = PopupCards.previewList(data.shadows || [], 3);
      if (!list.shown.length) {
        box.appendChild(emptyLine());
      } else {
        var shRow = el('span', 'pv-row pv-row-spread');
        list.shown.forEach(function(s) {
          var b = el('span', 'pv-shadow');
          b.style.boxShadow = String(s);
          b.title = String(s);
          shRow.appendChild(b);
        });
        box.appendChild(shRow);
      }
    }

    // Radius: up to 4 outlined boxes
    box = document.getElementById('pvRadius');
    if (box) {
      box.textContent = '';
      list = PopupCards.previewList(data.radius || [], 4);
      if (!list.shown.length) {
        box.appendChild(emptyLine());
      } else {
        var rRow = el('span', 'pv-row pv-row-spread');
        list.shown.forEach(function(r) {
          var b = el('span', 'pv-radius');
          b.style.borderRadius = String(r);
          b.title = String(r);
          rRow.appendChild(b);
        });
        box.appendChild(rRow);
      }
    }
  }

  function renderImages(images) {
    var countDiv = document.getElementById('imageCount');
    var previewDiv = document.getElementById('imagePreview');
    if (!previewDiv) return;
    previewDiv.innerHTML = '';

    if (!images || images.length === 0) {
      if (countDiv) countDiv.textContent = '0 images found';
      previewDiv.innerHTML = '<p style="font-size:12px;color:#94a3b8;">No images found.</p>';
      return;
    }

    if (countDiv) countDiv.textContent = images.length + ' images found';

    images.forEach(function(img, index) {
      var div = document.createElement('div');
      div.className = 'image-item';
      var kind = img.kind || (img.ext === 'svg' ? 'svg' : 'image');
      div.dataset.kind = kind;
      var imgEl;
      if (kind === 'video') {
        imgEl = document.createElement('video');
        imgEl.muted = true;
        imgEl.preload = 'metadata';
        imgEl.playsInline = true;
        imgEl.addEventListener('mouseenter', function() { imgEl.play().catch(function() {}); });
        imgEl.addEventListener('mouseleave', function() { imgEl.pause(); });
      } else {
        imgEl = document.createElement('img');
        imgEl.alt = '';
        imgEl.loading = 'lazy';
      }
      imgEl.src = img.src;
      imgEl.addEventListener('error', function() { imgEl.style.display = 'none'; });
      div.appendChild(imgEl);
      if (kind !== 'image') {
        var kindBadge = document.createElement('span');
        kindBadge.className = 'asset-kind asset-kind-' + kind;
        kindBadge.textContent = { svg: 'SVG', icon: 'Icon', social: 'Social', video: 'Video' }[kind] || kind;
        div.appendChild(kindBadge);
      }
      var actionsDiv = document.createElement('div');
      actionsDiv.className = 'image-actions';
      actionsDiv.innerHTML =
        '<select class="image-format-select" title="Choose format">' +
        '<option value="global">Global</option>' +
        '<option value="original">Original</option>' +
        '<option value="png">PNG</option>' +
        '<option value="jpg">JPG</option>' +
        '<option value="webp">WebP</option>' +
        '<option value="svg">SVG</option>' +
        '</select>' +
        '<button class="btn-download-img" title="Download image">' +
        '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"><path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/><polyline points="7 10 12 15 17 10"/><line x1="12" y1="15" x2="12" y2="3"/></svg>' +
        '</button>';
      div.appendChild(actionsDiv);
      var btn = div.querySelector('.btn-download-img');
      var sel = div.querySelector('.image-format-select');
      if (kind === 'video') sel.style.display = 'none';
      btn.addEventListener('click', function(e) {
        e.stopPropagation();
        SignInGate.run(function() {
          HostAccess.withAccess(function() {
            downloadSingleImage(img.src, img.ext, index, kind === 'video' ? null : sel, kind);
          });
        });
      });
      previewDiv.appendChild(div);
    });
    if (typeof PopupTools !== 'undefined') PopupTools.applyAssetFilter();
  }

  function downloadSingleImage(src, originalExt, index, formatSelect, kind) {
    var perImageFormat = formatSelect ? formatSelect.value : 'global';
    var formatEl = document.getElementById('imageFormat');
    var format = perImageFormat === 'global' ? (formatEl ? formatEl.value : 'original') : perImageFormat;
    if (kind === 'video') format = 'original';
    showStatus('Downloading image ' + (index + 1) + ' (' + format + ')...', 'info');
    fetchImageAsBlob(src, format).then(function(blob) {
      var ext = format === 'original' ? originalExt : format;
      if (ext === 'jpeg') ext = 'jpg';
      var url = URL.createObjectURL(blob);
      var a = document.createElement('a');
      a.href = url;
      a.download = (kind === 'video' ? 'video_' : kind === 'icon' ? 'icon_' : 'image_') + String(index + 1).padStart(3, '0') + '.' + ext;
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      URL.revokeObjectURL(url);
      showStatus('Image ' + (index + 1) + ' downloaded!', 'success');
    }).catch(function(err) {
      console.error('Failed to download image:', err);
      showStatus('Failed to download image ' + (index + 1) + '.', 'error');
    });
  }

  // Page-supplied asset URLs: only web and inline data/blob URLs, fetched without cookies
  function isFetchableUrl(src) {
    return typeof src === 'string' && /^(https?:|data:|blob:)/i.test(src);
  }
  function fetchAsset(src) {
    if (!isFetchableUrl(src)) return Promise.reject(new Error('Unsupported address'));
    return fetch(src, { credentials: 'omit' });
  }

  function fetchImageAsBlob(src, format) {
    if (!isFetchableUrl(src)) return Promise.reject(new Error('Unsupported address'));
    if (format === 'svg') {
      return fetchImageAsSvg(src);
    }
    if (format === 'original') {
      return fetchAsset(src).then(function(r) {
        if (!r.ok) throw new Error('Failed to fetch');
        return r.blob();
      });
    }
    return new Promise(function(resolve, reject) {
      var img = new Image();
      img.crossOrigin = 'anonymous';
      img.onload = function() {
        var canvas = document.createElement('canvas');
        canvas.width = img.naturalWidth;
        canvas.height = img.naturalHeight;
        var ctx = canvas.getContext('2d');
        ctx.drawImage(img, 0, 0);
        var mimeType = 'image/png';
        if (format === 'jpg' || format === 'jpeg') mimeType = 'image/jpeg';
        else if (format === 'webp') mimeType = 'image/webp';
        canvas.toBlob(function(blob) {
          if (blob) resolve(blob);
          else reject(new Error('Canvas toBlob failed'));
        }, mimeType, 0.92);
      };
      img.onerror = function() { reject(new Error('Failed to load image')); };
      img.src = src;
    });
  }

  // SVG files are kept as they are. Other images are embedded in an SVG
  // wrapper at their natural size (same approach as screenshot SVG export).
  function fetchImageAsSvg(src) {
    return fetchAsset(src).then(function(r) {
      if (!r.ok) throw new Error('Failed to fetch');
      return r.blob();
    }).then(function(blob) {
      if (blob.type === 'image/svg+xml') return blob;
      if (blob.type.indexOf('image/') !== 0) throw new Error('Not an image');
      return new Promise(function(resolve, reject) {
        var reader = new FileReader();
        reader.onload = function() {
          convertToSvg(reader.result, function(svgDataUrl) {
            if (!svgDataUrl) { reject(new Error('SVG conversion failed')); return; }
            fetch(svgDataUrl).then(function(r) { return r.blob(); }).then(resolve, reject);
          });
        };
        reader.onerror = function() { reject(new Error('Failed to read image')); };
        reader.readAsDataURL(blob);
      });
    });
  }

  // ===== MARKDOWN GENERATOR =====

  function generateMarkdown(data, title, url) {
    var now = new Date().toLocaleString();
    var md = '# Design System Analysis\n\n';
    md += '> **Source:** [' + (title || 'Unknown') + '](' + (url || '') + ')\n';
    md += '> **Extracted:** ' + now + '\n\n';
    md += '---\n\n';

    var colors = data.colors || [];
    md += '## Color Palette\n\n';
    md += '| Role | Color | Hex / Value |\n';
    md += '|------|-------|-------------|\n';
    if (colors.length > 0) {
      colors.forEach(function(c) {
        md += '| ' + (c.role || '-') + ' | `' + c.value + '` | `' + c.value + '` |\n';
      });
    } else {
      md += '| - | - | No colors detected |\n';
    }
    md += '\n';

    var typography = data.typography || [];
    md += '## Typography\n\n';
    md += '| Tag | Font Size | Weight | Line Height | Letter Spacing | Font Family | Color |\n';
    md += '|-----|-----------|--------|-------------|----------------|-------------|-------|\n';
    if (typography.length > 0) {
      typography.forEach(function(t) {
        var fam = (t.fontFamily || '').split(',')[0] || '-';
        md += '| ' + (t.tag || '-') + ' | ' + (t.fontSize || '-') + ' | ' + (t.fontWeight || '-') + ' | ' + (t.lineHeight || '-') + ' | ' + (t.letterSpacing || '-') + ' | ' + fam + ' | ' + (t.color || '-') + ' |\n';
      });
    } else {
      md += '| - | - | - | - | - | - | - |\n';
    }
    md += '\n';

    var fonts = data.fonts || [];
    md += '## Font Families\n\n';
    if (fonts.length > 0) {
      fonts.forEach(function(f) { md += '- `' + f + '`\n'; });
    } else {
      md += '- No fonts detected\n';
    }
    md += '\n';

    var spacing = data.spacing || [];
    md += '## Spacing Scale\n\n';
    md += 'Unique margin and padding values used across the site.\n\n';
    if (spacing.length > 0) {
      md += '| Token | Value |\n';
      md += '|-------|-------|\n';
      spacing.forEach(function(s, i) {
        md += '| spacing-' + (i + 1) + ' | ' + s + ' |\n';
      });
    } else {
      md += 'No spacing values detected.\n';
    }
    md += '\n';

    var shadows = data.shadows || [];
    md += '## Shadows & Effects\n\n';
    if (shadows.length > 0) {
      shadows.forEach(function(s, i) {
        md += '### Shadow ' + (i + 1) + '\n\n';
        md += '```css\n' + s + '\n```\n\n';
      });
    } else {
      md += 'No shadows detected.\n';
    }
    md += '\n';

    var radius = data.radius || [];
    md += '## Border Radius\n\n';
    if (radius.length > 0) {
      radius.forEach(function(r) { md += '- `' + r + '`\n'; });
    } else {
      md += 'No border radius values detected.\n';
    }
    md += '\n';

    md += '---\n\n';
    md += '*Generated by Design Scanner Chrome Extension*\n';

    return md;
  }

  function toHex(color) {
    var ctx = document.createElement('canvas').getContext('2d');
    ctx.fillStyle = color;
    var normalized = ctx.fillStyle;
    if (normalized.charAt(0) === '#') return normalized;
    var rgb = normalized.match(/^rgba?\((\d+),\s*(\d+),\s*(\d+)/);
    if (!rgb) return color;
    var r = parseInt(rgb[1], 10);
    var g = parseInt(rgb[2], 10);
    var b = parseInt(rgb[3], 10);
    return '#' + ((1 << 24) + (r << 16) + (g << 8) + b).toString(16).slice(1);
  }

  function getEmptyDesignSystem() {
    return { colors: [], fonts: [], typography: [], spacing: [], shadows: [], radius: [] };
  }
}
