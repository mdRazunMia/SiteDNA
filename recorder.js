// SiteDNA screen recorder: records a screen, window or tab, the front camera, or both
// (getDisplayMedia / getUserMedia + MediaRecorder; recorder-camera-worker.js combines the two)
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

  function modeInput(mode) { return document.querySelector('input[name="recMode"][value="' + mode + '"]'); }
  function getMode() { return document.querySelector('input[name="recMode"]:checked').value; }

  // Combining the screen and the camera: Chrome, Edge, Opera and Brave can do it frame by frame in
  // a worker; Firefox draws both on a canvas
  var frameStreams = !!(window.MediaStreamTrackProcessor && window.MediaStreamTrackGenerator && window.OffscreenCanvas);
  var canCombine = frameStreams || !!HTMLCanvasElement.prototype.captureStream;
  if (!canCombine) {
    modeInput('both').disabled = true;
    modeInput('both').parentNode.title = 'This browser cannot record the screen and the camera together';
  }
  var cameraId = '';

  // Remember the user's choices
  var PREFS_KEY = 'sitedna.recorderPrefs';
  try {
    var prefs = JSON.parse(localStorage.getItem(PREFS_KEY) || '{}');
    if (typeof prefs.systemAudio === 'boolean') $('optSystemAudio').checked = prefs.systemAudio;
    if (typeof prefs.mic === 'boolean') $('optMic').checked = prefs.mic;
    if (prefs.mode && modeInput(prefs.mode) && !modeInput(prefs.mode).disabled) modeInput(prefs.mode).checked = true;
    if (prefs.position) $('optPosition').value = prefs.position;
    if (prefs.camera) cameraId = prefs.camera;
    if (prefs.quality) $('optQuality').value = prefs.quality;
    if (prefs.format && supported.some(function(f) { return f.id === prefs.format; })) formatSelect.value = prefs.format;
  } catch (e) {}
  function savePrefs() {
    try {
      localStorage.setItem(PREFS_KEY, JSON.stringify({
        mode: getMode(),
        position: $('optPosition').value,
        camera: cameraId,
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
    camera: null,
    worker: null,
    videos: [],
    mode: 'screen',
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
    $('cameraSettings').hidden = true;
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
    stopCamera();
    if (state.worker) { state.worker.terminate(); state.worker = null; }
    state.videos.forEach(function(v) { v.srcObject = null; });
    state.videos = [];
    if (state.audioCtx) { state.audioCtx.close().catch(function() {}); state.audioCtx = null; }
  }

  function videoConstraints() {
    var q = $('optQuality').value;
    var c = { frameRate: { ideal: 30, max: 60 } };
    if (q === '720') { c.width = { max: 1280 }; c.height = { max: 720 }; }
    else if (q === '1080') { c.width = { max: 1920 }; c.height = { max: 1080 }; }
    return c;
  }

  // ===== Front camera =====

  function cameraLive() {
    return !!state.camera && state.camera.getVideoTracks()[0].readyState === 'live';
  }

  function stopCamera() {
    if (state.camera) state.camera.getTracks().forEach(function(t) { t.stop(); });
    state.camera = null;
    ['cameraPreview', 'liveCamera'].forEach(function(id) { $(id).srcObject = null; $(id).hidden = true; });
    $('cameraAllow').hidden = false;
  }

  function cameraError(err) {
    var name = err && err.name;
    var blockedBySystem = /system/i.test((err && err.message) || '');
    if (name === 'NotAllowedError' && blockedBySystem) {
      showError('Your computer is blocking the camera. Allow camera access for this browser in the system privacy settings, then try again.');
    } else if (name === 'NotAllowedError') {
      showError('The camera is not allowed yet. Allow it for Design Scanner and try again, or choose Screen to record without it.');
      $('cameraSettings').hidden = location.protocol !== 'chrome-extension:';
    } else if (name === 'NotFoundError' || name === 'OverconstrainedError') {
      showError('No camera was found. Connect one and try again, or choose Screen to record without it.');
    } else if (name === 'NotReadableError' || name === 'AbortError') {
      showError('The camera did not start. Check these, then click ' + (setupView.hidden ? 'Start recording' : 'Turn on camera preview') + ' again:\n' +
        '\u2022 Close other apps and browsers that use the camera, such as a video call or a recorder window in another browser.\n' +
        '\u2022 On Windows, open Settings, Privacy & security, Camera, and turn on "Let desktop apps access your camera".\n' +
        '\u2022 Open the camera cover, or press the camera key if your laptop has one.\n' +
        'Browser message: ' + name + (err.message ? ' (' + err.message + ')' : ''));
    } else {
      showError('Could not start the camera: ' + (err && err.message ? err.message : err));
    }
  }

  // Opens the camera. A camera that is there but does not start (still being released by another
  // window, a size it can't do, or a second camera such as an infrared one that was picked first)
  // gets another try with the simplest settings, then the other cameras are tried.
  async function openCamera(isCurrent) {
    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) throw new Error('not supported in this browser');
    var size = $('optQuality').value === '720' ? [1280, 720] : [1920, 1080];
    var video = { width: { ideal: size[0] }, height: { ideal: size[1] }, frameRate: { ideal: 30 } };
    if (cameraId) video.deviceId = { ideal: cameraId };
    else video.facingMode = 'user';
    var firstError;
    try {
      return await navigator.mediaDevices.getUserMedia({ video: video });
    } catch (err) {
      if (!/^(NotReadableError|AbortError|OverconstrainedError)$/.test(err && err.name)) throw err;
      firstError = err;
    }
    await new Promise(function(r) { setTimeout(r, 600); });
    var tries = [cameraId ? { deviceId: { ideal: cameraId } } : true];
    try {
      // Names are only listed once the camera is allowed, so this does not ask again and again
      (await navigator.mediaDevices.enumerateDevices()).forEach(function(d) {
        if (d.kind === 'videoinput' && d.label && d.deviceId) tries.push({ deviceId: { exact: d.deviceId } });
      });
    } catch (e) {}
    for (var i = 0; i < tries.length && isCurrent(); i++) {
      try {
        return await navigator.mediaDevices.getUserMedia({ video: tries[i] });
      } catch (err) {
        if (err && err.name === 'NotAllowedError') break; // the question was closed: keep the first reason
      }
    }
    throw firstError;
  }

  // Turns the camera on and shows the preview. Resolves to false when it is not available.
  // While the browser is still asking, a second click waits for the same answer: opening the
  // camera twice at once can make it fail.
  var cameraRequest = 0;
  var pendingCamera = null;
  function startCamera() {
    if (cameraLive()) return Promise.resolve(true);
    if (pendingCamera && pendingCamera.request === cameraRequest) return pendingCamera.result;
    var request = ++cameraRequest;
    var pending = { request: request, result: requestCamera(request) };
    pendingCamera = pending;
    var clear = function() { if (pendingCamera === pending) pendingCamera = null; };
    pending.result.then(clear, clear);
    return pending.result;
  }

  async function requestCamera(request) {
    var stream;
    try {
      stream = await openCamera(function() { return request === cameraRequest; });
    } catch (err) {
      if (request === cameraRequest && getMode() !== 'screen') cameraError(err);
      return false;
    }
    if (request !== cameraRequest || getMode() === 'screen') {
      // Another choice was made while the browser was asking
      stream.getTracks().forEach(function(t) { t.stop(); });
      return false;
    }
    showError('');
    state.camera = stream;
    var track = stream.getVideoTracks()[0];
    track.addEventListener('ended', function() {
      // Unplugged: a camera recording ends here, a screen recording goes on without it
      if (state.camera !== stream) return;
      if (state.recorder) { if (state.mode === 'camera') stop(); return; }
      stopCamera();
      showError('The camera was disconnected.');
    });
    $('cameraPreview').srcObject = stream;
    $('cameraPreview').hidden = false;
    $('cameraAllow').hidden = true;
    listCameras(track);
    return true;
  }

  async function listCameras(track) {
    var devices = [];
    try { devices = await navigator.mediaDevices.enumerateDevices(); } catch (e) {}
    var cameras = devices.filter(function(d) { return d.kind === 'videoinput' && d.deviceId; });
    var select = $('optCamera');
    select.textContent = '';
    cameras.forEach(function(d, i) {
      var opt = document.createElement('option');
      opt.value = d.deviceId;
      opt.textContent = d.label || 'Camera ' + (i + 1);
      select.appendChild(opt);
    });
    var current = track.getSettings().deviceId;
    if (current) select.value = current;
    $('cameraRow').hidden = cameras.length < 2;
  }

  var MODE_NOTES = {
    screen: 'Records your screen, a window or a browser tab. After you click Start, the browser asks what to share.',
    both: 'Records your screen with your front camera in a round picture in the corner.',
    camera: 'Records only your front camera. Turn on the microphone to record your voice.'
  };

  function syncMode() {
    var mode = getMode();
    $('modeNote').textContent = MODE_NOTES[mode];
    $('cameraPanel').hidden = mode === 'screen';
    $('positionRow').hidden = mode !== 'both';
    $('systemAudioRow').hidden = mode === 'camera';
    if (mode === 'screen') { cameraRequest++; stopCamera(); }
  }

  // Shows the preview without asking when the camera is already allowed
  async function resumeCamera() {
    if (getMode() === 'screen') return;
    try {
      var permission = await navigator.permissions.query({ name: 'camera' });
      if (permission.state === 'granted' && !setupView.hidden) startCamera();
    } catch (e) {} // not supported: the button and Start still ask
  }

  // The screen and the camera as one video track
  async function combine(display) {
    if (!frameStreams) return combineOnCanvas(display);
    var screenFrames = new MediaStreamTrackProcessor({ track: display.getVideoTracks()[0] }).readable;
    var cameraFrames = new MediaStreamTrackProcessor({ track: state.camera.getVideoTracks()[0] }).readable;
    var output = new MediaStreamTrackGenerator({ kind: 'video' });
    state.worker = new Worker('recorder-camera-worker.js');
    state.worker.postMessage(
      { screen: screenFrames, camera: cameraFrames, output: output.writable, position: $('optPosition').value },
      [screenFrames, cameraFrames, output.writable]
    );
    state.streams.push(new MediaStream([output]));
    return output;
  }

  // The same for browsers without video frame streams (Firefox): both are drawn on a canvas, and a
  // worker keeps the time because timers in the minimized recorder window are slowed down
  async function combineOnCanvas(display) {
    var play = function(stream) {
      var v = document.createElement('video');
      v.muted = true;
      v.playsInline = true;
      v.srcObject = new MediaStream(stream.getVideoTracks());
      state.videos.push(v);
      return v.play().then(function() { return v; });
    };
    var pictures = await Promise.all([play(display), play(state.camera)]);
    var screenVideo = pictures[0];
    var cameraVideo = pictures[1];
    var cameraTrack = state.camera.getVideoTracks()[0];
    var canvas = document.createElement('canvas');
    var composer = createComposer(canvas, function() { return document.createElement('canvas'); }, $('optPosition').value);
    var draw = function() {
      if (screenVideo.videoWidth) composer.drawScreen(screenVideo, screenVideo.videoWidth, screenVideo.videoHeight);
      // If the camera is unplugged, the screen recording goes on without it
      if (cameraTrack.readyState !== 'live') composer.removeFace();
      else if (cameraVideo.videoWidth) composer.drawFace(cameraVideo, cameraVideo.videoWidth, cameraVideo.videoHeight);
      composer.paint();
    };
    draw(); // sets the video size before the recording starts
    var output = canvas.captureStream(30);
    state.worker = new Worker('recorder-camera-worker.js');
    state.worker.onmessage = draw;
    state.worker.postMessage({ ticks: 30 });
    state.streams.push(output);
    return output.getVideoTracks()[0];
  }

  function timestamp() {
    var d = new Date();
    return d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate()) + '_' +
      pad(d.getHours()) + '-' + pad(d.getMinutes()) + '-' + pad(d.getSeconds());
  }

  async function start() {
    startBtn.disabled = true;
    try { await startRecording(); } finally { startBtn.disabled = false; }
  }

  async function startRecording() {
    showError('');
    savePrefs();
    var mode = getMode();
    var wantSystemAudio = mode !== 'camera' && $('optSystemAudio').checked;
    var wantMic = $('optMic').checked;
    state.format = supported.find(function(f) { return f.id === formatSelect.value; }) || supported[0];

    // Ask for the camera first, so a blocked camera is known before anything is shared
    if (mode !== 'screen' && !(await startCamera())) return;
    state.mode = mode;

    var display = null;
    if (mode !== 'camera') try {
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
      if (err && err.name === 'InvalidStateError' && mode === 'both') {
        // The browser only opens the picker right after a click, and the camera question took a while
        showError('The camera is ready. Click Start recording again to choose what to share.');
        return;
      }
      showError('Could not start screen capture: ' + (err && err.message ? err.message : err));
      return;
    }
    if (display) state.streams.push(display);

    var mic = null;
    if (wantMic) {
      try {
        mic = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true } });
        state.streams.push(mic);
      } catch (err) {
        showError('Microphone not available (' + (err && err.message ? err.message : err) + '). Recording without it.');
      }
    }

    var source = (display || state.camera).getVideoTracks()[0];
    var tracks;
    try {
      tracks = [mode === 'both' ? await combine(display) : source];
    } catch (err) {
      stopTracks();
      showError('Could not add the camera to the recording: ' + (err && err.message ? err.message : err));
      return;
    }

    // Add the available audio sources (mixing them if there are two)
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
    if (display) source.addEventListener('ended', stop);

    // Minimize this window first so it doesn't appear in the recording, then start
    // (a camera recording keeps the window open, to see yourself)
    $('recordingNote').textContent = mode === 'camera'
      ? 'Keep this window open while recording. Click Stop & save when you are done.'
      : 'This window hides itself while recording and comes back when you stop. To stop, use the browser\'s "Stop sharing" button or reopen this window from the taskbar.';
    show(recordingView);
    if (mode === 'camera') {
      $('liveCamera').srcObject = state.camera;
      $('liveCamera').hidden = false;
    } else {
      await setOwnWindowState('minimized');
      await new Promise(function(r) { setTimeout(r, 350); }); // let the minimize animation finish
    }
    if (source.readyState === 'ended') {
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
    state.filename = (state.mode === 'camera' ? 'camera' : 'screen') + '-recording_' + timestamp() + '.' + state.format.ext;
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
    resumeCamera();
  }

  function confirmDiscard() {
    return state.saved || !state.blob || window.confirm('This recording has not been saved. Discard it?');
  }

  document.querySelectorAll('input[name="recMode"]').forEach(function(input) {
    input.addEventListener('change', function() {
      showError('');
      syncMode();
      savePrefs();
      if (getMode() !== 'screen') startCamera();
    });
  });
  $('cameraAllow').addEventListener('click', startCamera);
  $('optCamera').addEventListener('change', function() {
    cameraId = this.value;
    savePrefs();
    cameraRequest++;
    stopCamera();
    startCamera();
  });
  $('cameraSettings').addEventListener('click', function() {
    chrome.tabs.create({ url: 'chrome://settings/content/siteDetails?site=' + encodeURIComponent(location.origin + '/') });
  });
  // Let other apps and browsers use the camera while this window is out of sight. Only where the
  // camera is always allowed, so that the preview comes back without asking.
  document.addEventListener('visibilitychange', async function() {
    if (setupView.hidden || startBtn.disabled) return;
    if (!document.hidden) { resumeCamera(); return; }
    try {
      var permission = await navigator.permissions.query({ name: 'camera' });
      if (permission.state === 'granted' && document.hidden && !setupView.hidden && !startBtn.disabled) stopCamera();
    } catch (e) {}
  });
  syncMode();
  resumeCamera();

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
