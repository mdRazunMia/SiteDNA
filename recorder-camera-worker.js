// SiteDNA recorder: draws the front camera as a round picture on top of the screen recording.
// It runs in a worker because the recorder window is minimized while recording, and browsers slow
// down timers and drawing in hidden windows but not in workers.
self.onmessage = function (e) {
  var msg = e.data;
  var writer = msg.output.getWriter();
  var screen = new OffscreenCanvas(2, 2);
  var screenCtx = screen.getContext('2d', { alpha: false });
  var face = new OffscreenCanvas(2, 2);
  var faceCtx = face.getContext('2d', { alpha: false });
  var out = new OffscreenCanvas(2, 2);
  var outCtx = out.getContext('2d', { alpha: false });
  var hasScreen = false;
  var hasFace = false;
  var writing = false;
  var lastEmit = 0;

  function drawScreen(frame) {
    var w = frame.displayWidth;
    var h = frame.displayHeight;
    if (!hasScreen) {
      // The first frame sets the video size; video encoders need even numbers
      out.width = screen.width = Math.max(2, w - (w % 2));
      out.height = screen.height = Math.max(2, h - (h % 2));
      face.width = face.height = Math.max(2, Math.round(Math.min(screen.width, screen.height) * 0.26));
      hasScreen = true;
    }
    // A shared window can change size: fit it into the video instead of stretching it
    var scale = Math.min(screen.width / w, screen.height / h);
    if (Math.abs(screen.width - w) < 2 && Math.abs(screen.height - h) < 2) scale = 1;
    var dw = w * scale;
    var dh = h * scale;
    screenCtx.fillStyle = '#000';
    screenCtx.fillRect(0, 0, screen.width, screen.height);
    screenCtx.drawImage(frame, Math.round((screen.width - dw) / 2), Math.round((screen.height - dh) / 2), dw, dh);
  }

  function drawFace(frame) {
    if (!hasScreen) return;
    // Center square of the camera picture
    var side = Math.min(frame.displayWidth, frame.displayHeight);
    faceCtx.drawImage(frame, (frame.displayWidth - side) / 2, (frame.displayHeight - side) / 2, side, side, 0, 0, face.width, face.height);
    hasFace = true;
  }

  function emit() {
    var now = performance.now();
    if (!hasScreen || writing || (hasFace && now - lastEmit < 30)) return;
    lastEmit = now;
    outCtx.drawImage(screen, 0, 0);
    if (hasFace) {
      var size = face.width;
      var margin = Math.round(size * 0.12);
      var x = /left/.test(msg.position) ? margin : out.width - size - margin;
      var y = /top/.test(msg.position) ? margin : out.height - size - margin;
      var r = size / 2;
      outCtx.save();
      outCtx.shadowColor = 'rgba(0, 0, 0, 0.45)';
      outCtx.shadowBlur = size * 0.08;
      outCtx.fillStyle = '#fff';
      outCtx.beginPath();
      outCtx.arc(x + r, y + r, r + Math.max(2, size * 0.02), 0, Math.PI * 2);
      outCtx.fill();
      outCtx.restore();
      outCtx.save();
      outCtx.beginPath();
      outCtx.arc(x + r, y + r, r, 0, Math.PI * 2);
      outCtx.clip();
      outCtx.drawImage(face, x, y);
      outCtx.restore();
    }
    writing = true;
    writer.write(new VideoFrame(out, { timestamp: Math.round(now * 1000) }))
      .catch(function () {})
      .then(function () { writing = false; });
  }

  async function read(stream, draw, onEnd) {
    var reader = stream.getReader();
    try {
      for (;;) {
        var next = await reader.read();
        if (next.done) break;
        try { draw(next.value); } finally { next.value.close(); }
        emit();
      }
    } catch (err) {}
    onEnd();
  }

  read(msg.screen, drawScreen, function () {});
  // If the camera is unplugged, the screen recording goes on without it
  read(msg.camera, drawFace, function () { hasFace = false; emit(); });
};
