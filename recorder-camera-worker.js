// SiteDNA recorder: puts the front camera on top of the screen recording (see recorder-compose.js).
// It runs in a worker because the recorder window is minimized while recording, and browsers slow
// down timers and drawing in hidden windows but not in workers.
importScripts('recorder-compose.js');

self.onmessage = function (e) {
  var msg = e.data;
  // Browsers without video frame streams (Firefox) draw on the page and only need a steady clock
  if (msg.ticks) {
    setInterval(function () { self.postMessage('tick'); }, 1000 / msg.ticks);
    return;
  }

  var writer = msg.output.getWriter();
  var out = new OffscreenCanvas(2, 2);
  var composer = createComposer(out, function () { return new OffscreenCanvas(2, 2); }, msg.position);
  var writing = false;
  var lastEmit = 0;

  function emit() {
    var now = performance.now();
    if (!composer.hasScreen() || writing || (composer.hasFace() && now - lastEmit < 30)) return;
    lastEmit = now;
    composer.paint();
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
        try { draw(next.value, next.value.displayWidth, next.value.displayHeight); } finally { next.value.close(); }
        emit();
      }
    } catch (err) {}
    onEnd();
  }

  read(msg.screen, composer.drawScreen, function () {});
  // If the camera is unplugged, the screen recording goes on without it
  read(msg.camera, composer.drawFace, function () { composer.removeFace(); emit(); });
};
