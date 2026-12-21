// SiteDNA screen recorder: records a screen, window or tab with getDisplayMedia + MediaRecorder
// and saves the video locally through chrome.downloads (Downloads/SiteDNA/...).
function initRecorder() {
  var $ = function(id) { return document.getElementById(id); };

  var setupView = $('setupView');
  var recordingView = $('recordingView');
  var doneView = $('doneView');
  var dot = $('recDot');
  var errorEl = $('recError');
  var timerEl = $('recTimer');
  var stateEl = $('recState');
  var pauseBtn = $('pauseBtn');
  var stopBtn = $('stopBtn');
  var startBtn = $('startBtn');
  var preview = $('preview');
  var savedInfo = $('savedInfo');
  var formatSelect = $('optFormat');

  var FORMATS = [
    { id: 'webm', label: 'WebM (VP9)', mime: 'video/webm;codecs=vp9,opus', ext: 'webm' },
    { id: 'webm8', label: 'WebM (VP8)', mime: 'video/webm;codecs=vp8,opus', ext: 'webm' },
    { id: 'mp4', label: 'MP4 (H.264)', mime: 'video/mp4;codecs=avc1,mp4a.40.2', ext: 'mp4' }
  ];
  var supported = FORMATS.filter(function(f) {
    return window.MediaRecorder && MediaRecorder.isTypeSupported(f.mime);
  });
  if (!supported.length) supported = [{ id: 'webm-default', label: 'WebM', mime: 'video/webm', ext: 'webm' }];
  supported.forEach(function(f) {
    var opt = document.createElement('option');
    opt.value = f.id;
    opt.textContent = f.label;
    formatSelect.appendChild(opt);
  });

  // Remember the user's choices
  var PREFS_KEY = 'sitedna.recorderPrefs';
  try {
    var prefs = JSON.parse(localStorage.getItem(PREFS_KEY) || '{}');
    if (typeof prefs.systemAudio === 'boolean') $('optSystemAudio').checked = prefs.systemAudio;
    if (typeof prefs.mic === 'boolean') $('optMic').checked = prefs.mic;
    if (prefs.quality) $('optQuality').value = prefs.quality;
    if (prefs.format && supported.some(function(f) { return f.id === prefs.format; })) formatSelect.value = prefs.format;
  } catch (e) {}
  function savePrefs() {
    try {
      localStorage.setItem(PREFS_KEY, JSON.stringify({
        systemAudio: $('optSystemAudio').checked,
        mic: $('optMic').checked,
        quality: $('optQuality').value,
        format: formatSelect.value
      }));
    } catch (e) {}
  }

  var state = {
    recorder: null,
    streams: [],
    audioCtx: null,
    chunks: [],
    format: null,
    startedAt: 0,
    pausedTotal: 0,
    pausedAt: 0,
    timer: null,
    blob: null,
    blobUrl: null,
    filename: '',
    sizeText: '',
    saved: false,
    downloadId: null
  };

  // Hide the recorder while recording (so its timer isn't in the video) and bring it back after
  function setOwnWindowState(windowState) {
    return new Promise(function(resolve) {
      if (!chrome.windows || !chrome.windows.getCurrent) { resolve(); return; }
      chrome.windows.getCurrent(function(win) {
        if (chrome.runtime.lastError || !win) { resolve(); return; }
        var update = windowState === 'minimized'
          ? { state: 'minimized' }
          : { state: 'normal', focused: true, drawAttention: true };
        chrome.windows.update(win.id, update, function() {
          void chrome.runtime.lastError;
          resolve();
        });
      });
    });
  }

  function show(view) {
    [setupView, recordingView, doneView].forEach(function(v) { v.hidden = v !== view; });
  }

  function showError(msg) {
    errorEl.textContent = msg;
    errorEl.hidden = !msg;
  }

  function pad(n) { return (n < 10 ? '0' : '') + n; }

  function elapsedMs() {
    var now = state.pausedAt || Date.now();
    return now - state.startedAt - state.pausedTotal;
  }

  function updateTimer() {
    var s = Math.floor(elapsedMs() / 1000);
    var h = Math.floor(s / 3600);
    var m = Math.floor((s % 3600) / 60);
    timerEl.textContent = (h ? h + ':' + pad(m) : pad(m)) + ':' + pad(s % 60);
  }

  function stopTracks() {
    state.streams.forEach(function(st) { st.getTracks().forEach(function(t) { t.stop(); }); });
    state.streams = [];
    if (state.audioCtx) { state.audioCtx.close().catch(function() {}); state.audioCtx = null; }
  }

  function videoConstraints() {
    var q = $('optQuality').value;
    var c = { frameRate: { ideal: 30, max: 60 } };
    if (q === '720') { c.width = { max: 1280 }; c.height = { max: 720 }; }
    else if (q === '1080') { c.width = { max: 1920 }; c.height = { max: 1080 }; }
    return c;
  }

  function timestamp() {
    var d = new Date();
    return d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate()) + '_' +
      pad(d.getHours()) + '-' + pad(d.getMinutes()) + '-' + pad(d.getSeconds());
  }

  async function start() {
    showError('');
    savePrefs();
    var wantSystemAudio = $('optSystemAudio').checked;
    var wantMic = $('optMic').checked;
    state.format = supported.find(function(f) { return f.id === formatSelect.value; }) || supported[0];

    var display;
    try {
      display = await navigator.mediaDevices.getDisplayMedia({
        video: videoConstraints(),
        audio: wantSystemAudio,
        // Offer the whole screen first; tabs and windows are still available
        monitorTypeSurfaces: 'include',
        systemAudio: wantSystemAudio ? 'include' : 'exclude',
        selfBrowserSurface: 'exclude'
      });
    } catch (err) {
      if (err && err.name === 'NotAllowedError') return; // user cancelled the picker
      showError('Could not start screen capture: ' + (err && err.message ? err.message : err));
      return;
    }
    state.streams.push(display);

    var mic = null;
    if (wantMic) {
      try {
        mic = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true } });
        state.streams.push(mic);
      } catch (err) {
        showError('Microphone not available (' + (err && err.message ? err.message : err) + '). Recording without it.');
      }
    }

    // Combine video with the available audio sources (mixing them if there are two)
    var tracks = display.getVideoTracks().slice();
    var audioSources = [display, mic].filter(function(s) { return s && s.getAudioTracks().length; });
    if (audioSources.length === 1) {
      tracks = tracks.concat(audioSources[0].getAudioTracks());
    } else if (audioSources.length > 1) {
      var ctx = new AudioContext();
      var dest = ctx.createMediaStreamDestination();
      audioSources.forEach(function(s) { ctx.createMediaStreamSource(s).connect(dest); });
      state.audioCtx = ctx;
      tracks = tracks.concat(dest.stream.getAudioTracks());
    }
    var mixed = new MediaStream(tracks);

    var recorder;
    try {
      recorder = new MediaRecorder(mixed, { mimeType: state.format.mime, videoBitsPerSecond: 6000000 });
    } catch (err) {
      stopTracks();
      showError('This format is not supported here. Pick another format and try again.');
      return;
    }
    state.recorder = recorder;
    state.chunks = [];
    recorder.ondataavailable = function(e) { if (e.data && e.data.size) state.chunks.push(e.data); };
    recorder.onstop = finish;
    recorder.onerror = function(e) {
      showError('Recording error: ' + (e.error && e.error.message ? e.error.message : 'unknown'));
    };

    // Chrome's "Stop sharing" button ends the video track: treat it as Stop
    display.getVideoTracks()[0].addEventListener('ended', stop);

    // Minimize this window first so it doesn't appear in the recording, then start
    show(recordingView);
    await setOwnWindowState('minimized');
    await new Promise(function(r) { setTimeout(r, 350); }); // let the minimize animation finish
    if (display.getVideoTracks()[0].readyState === 'ended') {
      // Sharing was stopped during the delay
      stopTracks();
      state.recorder = null;
      show(setupView);
      setOwnWindowState('normal');
      return;
    }
    recorder.start(1000); // collect data every second so nothing is lost on a crash
    state.startedAt = Date.now();
    state.pausedTotal = 0;
    state.pausedAt = 0;
    updateTimer();
    state.timer = setInterval(updateTimer, 250);
    pauseBtn.textContent = 'Pause';
    stateEl.textContent = 'Recording…';
    dot.className = 'rec-dot live';
    document.title = '● Recording – Design Scanner';
    show(recordingView);
  }

  function togglePause() {
    var r = state.recorder;
    if (!r) return;
    if (r.state === 'recording') {
      r.pause();
      state.pausedAt = Date.now();
      pauseBtn.textContent = 'Resume';
      stateEl.textContent = 'Paused';
      dot.className = 'rec-dot paused';
    } else if (r.state === 'paused') {
      r.resume();
      state.pausedTotal += Date.now() - state.pausedAt;
      state.pausedAt = 0;
      pauseBtn.textContent = 'Pause';
      stateEl.textContent = 'Recording…';
      dot.className = 'rec-dot live';
    }
  }

  function stop() {
    var r = state.recorder;
    if (r && r.state !== 'inactive') {
      if (state.pausedAt) { state.pausedTotal += Date.now() - state.pausedAt; state.pausedAt = 0; }
      stopBtn.disabled = true;
      pauseBtn.disabled = true;
      stateEl.textContent = 'Saving…';
      r.stop();
    }
  }

  function finish() {
    clearInterval(state.timer);
    stopTracks();
    dot.className = 'rec-dot';
    document.title = 'Design Scanner Screen Recorder';
    stopBtn.disabled = false;
    pauseBtn.disabled = false;
    state.recorder = null;

    if (!state.chunks.length) {
      setOwnWindowState('normal');
      showError('Nothing was recorded.');
      show(setupView);
      return;
    }
    // Bring the recorder back to the front so the save options are visible
    setOwnWindowState('normal');
    var blob = new Blob(state.chunks, { type: state.format.mime.split(';')[0] });
    state.chunks = [];
    if (state.blobUrl) URL.revokeObjectURL(state.blobUrl);
    state.blob = blob;
    state.blobUrl = URL.createObjectURL(blob);
    state.filename = 'screen-recording_' + timestamp() + '.' + state.format.ext;
    state.sizeText = (blob.size / (1024 * 1024)).toFixed(1) + ' MB';
    state.saved = false;
    state.downloadId = null;
    preview.src = state.blobUrl;
    // Nothing is saved automatically: the user previews it and chooses where to save
    setSaveUi();
    show(doneView);
  }

  function setSaveUi(savedTo) {
    var saveBtn = $('saveBtn');
    var showBtn = $('showBtn');
    if (state.saved) {
      savedInfo.className = 'rec-sub rec-saved';
      savedInfo.textContent = 'Saved' + (savedTo ? ' to ' + savedTo : '') + ' (' + state.sizeText + ').';
      saveBtn.textContent = 'Save another copy…';
      saveBtn.className = 'rec-btn';
      $('againBtn').className = 'rec-btn rec-btn-primary';
    } else {
      savedInfo.className = 'rec-sub';
      savedInfo.textContent = 'Recording ready (' + state.sizeText + '). Choose where to save it.';
      saveBtn.textContent = 'Save recording…';
      saveBtn.className = 'rec-btn rec-btn-primary';
      $('againBtn').className = 'rec-btn';
    }
    showBtn.hidden = state.downloadId === null;
  }

  function mimeAccept() {
    var type = state.format.mime.split(';')[0];
    var accept = {};
    accept[type] = ['.' + state.format.ext];
    return [{ description: state.format.ext.toUpperCase() + ' video', accept: accept }];
  }

  // "Save recording…": the system Save dialog, so the user picks folder and file name
  async function saveWithPicker() {
    if (!state.blob) return;
    showError('');
    if (window.showSaveFilePicker) {
      var handle;
      try {
        handle = await window.showSaveFilePicker({ suggestedName: state.filename, types: mimeAccept() });
      } catch (err) {
        if (err && err.name === 'AbortError') return; // user closed the dialog
        // Fall back to Chrome's download Save As dialog
        return saveWithDownloads(true);
      }
      try {
        var writable = await handle.createWritable();
        await writable.write(state.blob);
        await writable.close();
        state.saved = true;
        setSaveUi(handle.name);
      } catch (err) {
        showError('Could not save the recording: ' + (err && err.message ? err.message : err));
      }
      return;
    }
    saveWithDownloads(true);
  }

  // "Save to Downloads" (or Chrome's Save As dialog when saveAs is true)
  function saveWithDownloads(saveAs) {
    if (!state.blobUrl) return;
    showError('');
    chrome.downloads.download({
      url: state.blobUrl,
      filename: 'Design Scanner/' + state.filename,
      saveAs: !!saveAs,
      conflictAction: 'uniquify'
    }, function(id) {
      var err = chrome.runtime.lastError;
      if (err || id === undefined) {
        if (!(err && /cancel/i.test(err.message))) showError('Could not save the recording' + (err ? ': ' + err.message : '.'));
        return;
      }
      state.downloadId = id;
      state.saved = true;
      setSaveUi(saveAs ? '' : 'Downloads/Design Scanner/' + state.filename);
    });
  }

  function clearRecording() {
    preview.removeAttribute('src');
    preview.load();
    if (state.blobUrl) URL.revokeObjectURL(state.blobUrl);
    state.blob = null;
    state.blobUrl = null;
    state.saved = false;
    state.downloadId = null;
    showError('');
    show(setupView);
  }

  function confirmDiscard() {
    return state.saved || !state.blob || window.confirm('This recording has not been saved. Discard it?');
  }

  startBtn.addEventListener('click', start);
  pauseBtn.addEventListener('click', togglePause);
  stopBtn.addEventListener('click', stop);
  $('saveBtn').addEventListener('click', saveWithPicker);
  $('quickSaveBtn').addEventListener('click', function() { saveWithDownloads(false); });
  $('showBtn').addEventListener('click', function() {
    if (state.downloadId !== null) chrome.downloads.show(state.downloadId);
  });
  $('discardBtn').addEventListener('click', function() {
    if (confirmDiscard()) clearRecording();
  });
  $('againBtn').addEventListener('click', function() {
    if (confirmDiscard()) clearRecording();
  });

  window.addEventListener('beforeunload', function(e) {
    // Warn before closing while recording or with an unsaved recording
    var recording = state.recorder && state.recorder.state !== 'inactive';
    if (recording || (state.blob && !state.saved)) {
      e.preventDefault();
      e.returnValue = '';
    }
  });
}

function showRecorderSignIn() {
  document.body.innerHTML = '';
  document.body.style.cssText = 'margin:0;display:flex;align-items:center;justify-content:center;height:100vh;background:#0f172a;color:#e2e8f0;font-family:system-ui,-apple-system,Segoe UI,sans-serif;text-align:center;';
  var box = document.createElement('div');
  var h = document.createElement('h1');
  h.textContent = 'Sign in required';
  h.style.cssText = 'font-size:22px;margin:0 0 8px;';
  var p = document.createElement('p');
  p.textContent = 'Please sign in from the extension popup to use the screen recorder.';
  p.style.cssText = 'margin:0;color:#94a3b8;font-size:14px;';
  box.appendChild(h);
  box.appendChild(p);
  document.body.appendChild(box);
}

document.addEventListener('DOMContentLoaded', function() {
  Promise.resolve().then(function() { return SiteAuth.getSession(); }).then(function(session) {
    if (session) initRecorder(); else showRecorderSignIn();
  }, function() {
    showRecorderSignIn();
  });
});
