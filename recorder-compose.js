// SiteDNA recorder: draws the front camera as a round picture on top of the screen.
// Used by recorder-camera-worker.js (Chrome, Edge, Opera, Brave) and by recorder.js (Firefox).
// out: the canvas the video is made from. makeCanvas: returns an empty canvas for in-between steps.
function createComposer(out, makeCanvas, position) {
  var screen = makeCanvas();
  var face = makeCanvas();
  var screenCtx = screen.getContext('2d', { alpha: false });
  var faceCtx = face.getContext('2d', { alpha: false });
  var outCtx = out.getContext('2d', { alpha: false });
  var hasScreen = false;
  var hasFace = false;

  // picture: a video frame or a video element, w and h: its size
  function drawScreen(picture, w, h) {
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
    screenCtx.drawImage(picture, Math.round((screen.width - dw) / 2), Math.round((screen.height - dh) / 2), dw, dh);
  }

  function drawFace(picture, w, h) {
    if (!hasScreen) return;
    // Center square of the camera picture
    var side = Math.min(w, h);
    faceCtx.drawImage(picture, (w - side) / 2, (h - side) / 2, side, side, 0, 0, face.width, face.height);
    hasFace = true;
  }

  function paint() {
    outCtx.drawImage(screen, 0, 0);
    if (!hasFace) return;
    var size = face.width;
    var margin = Math.round(size * 0.12);
    var x = /left/.test(position) ? margin : out.width - size - margin;
    var y = /top/.test(position) ? margin : out.height - size - margin;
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

  return {
    drawScreen: drawScreen,
    drawFace: drawFace,
    removeFace: function () { hasFace = false; },
    hasScreen: function () { return hasScreen; },
    hasFace: function () { return hasFace; },
    paint: paint
  };
}

// The format to record in. Firefox never finishes a recording whose format names a sound codec
// when there is no sound, so the sound codec is only named when there is some.
function recorderMime(mime, hasAudio) {
  return hasAudio ? mime : mime.replace(/,(opus|mp4a[^,]*)$/, '');
}
if (typeof module !== 'undefined' && module.exports) module.exports = { recorderMime: recorderMime };
