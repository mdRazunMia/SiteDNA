// ===== Text geometry (no DOM; tested in tests/editor-text.test.js) =====
var TEXT_LINE_HEIGHT = 1.2;

// Font size in image pixels for a Size slider value, at the given zoom
function textSizeFor(slider, scale) {
  return Math.max(slider * 3, 14) / scale;
}

function textBox(op) {
  return { x: op.x, y: op.y, w: op.widthEm * op.size, h: op.lines.length * op.size * TEXT_LINE_HEIGHT };
}

// The topmost text under a point, or null. `pad` makes small text easier to hit.
function textAt(ops, point, pad) {
  for (var i = ops.length - 1; i >= 0; i--) {
    if (ops[i].tool !== 'text') continue;
    var b = textBox(ops[i]);
    if (point.x >= b.x - pad && point.x <= b.x + b.w + pad &&
        point.y >= b.y - pad && point.y <= b.y + b.h + pad) return ops[i];
  }
  return null;
}

// Moves a text, always leaving at least `keep` pixels of it on the image so it can be grabbed again
function movedText(op, dx, dy, imgW, imgH, keep) {
  var b = textBox(op);
  var kx = Math.min(keep, b.w), ky = Math.min(keep, b.h);
  return Object.assign({}, op, {
    x: Math.min(imgW - kx, Math.max(kx - b.w, op.x + dx)),
    y: Math.min(imgH - ky, Math.max(ky - b.h, op.y + dy))
  });
}

// Scales a text by dragging one corner ('nw', 'ne', 'sw', 'se'); the opposite corner stays put
function resizedText(op, corner, dx, dy, minSize, maxSize) {
  var b = textBox(op);
  var sx = corner.charAt(1) === 'e' ? 1 : -1;
  var sy = corner.charAt(0) === 's' ? 1 : -1;
  var factor = 1 + (dx * sx * b.w + dy * sy * b.h) / (b.w * b.w + b.h * b.h);
  var size = Math.min(maxSize, Math.max(minSize, op.size * factor));
  factor = size / op.size;
  return Object.assign({}, op, {
    size: size,
    x: sx > 0 ? op.x : op.x + b.w * (1 - factor),
    y: sy > 0 ? op.y : op.y + b.h * (1 - factor)
  });
}

function initEditor() {
  var editorId = new URLSearchParams(window.location.search).get('id') || 'default';

  var canvas = document.getElementById('editorCanvas');
  var ctx = canvas.getContext('2d', { willReadFrequently: true });
  var canvasWrap = document.getElementById('canvasWrap');
  var editorSize = document.getElementById('editorSize');

  var toolbar = document.querySelector('.tool-grid');
  var colorInput = document.getElementById('annotationColor');
  var sizeInput = document.getElementById('annotationSize');
  var blurRow = document.getElementById('blurIntensityRow');
  var blurInput = document.getElementById('blurIntensity');
  var blurValue = document.getElementById('blurIntensityValue');
  var undoBtn = document.getElementById('annotationUndo');
  var clearBtn = document.getElementById('annotationClear');
  var formatSelect = document.getElementById('editorFormat');
  var downloadBtn = document.getElementById('downloadScreenshot');
  var copyBtn = document.getElementById('copyScreenshot');

  var canvasArea = document.querySelector('.canvas-area');
  var zoomLevelEl = document.getElementById('zoomLevel');
  var zoom = 1;
  // Screenshots are captured in device pixels (e.g. 1.25x or 2x on high-DPI screens).
  // 100% zoom shows one image pixel per screen pixel, so text is as sharp and as big as on the page.
  var pxScale = window.devicePixelRatio || 1;
  // CSS pixels on screen per image pixel at the current zoom
  function viewScale() { return zoom / pxScale; }
  var ZOOM_MIN = 0.05;
  var ZOOM_MAX = 4;

  var currentTool = 'none';
  // The picture is the original screenshot plus a list of annotations drawn in order. Annotations
  // are never changed in place (a changed one replaces the old object), so undo only has to keep
  // the earlier lists.
  var baseImage = null; // canvas holding the original screenshot
  var ops = [];
  var history = [];
  var nextId = 1;
  var currentFormat = 'png';
  var drawingState = { drawing: false, startX: 0, startY: 0, penPoints: [] };
  // Id of the latest shape, while its tool is still selected, so the color, size and blur
  // controls can redraw it live
  var lastEdit = null;
  var editFrame = 0;
  // Annotations that were not downloaded or copied yet; closing then needs a second Esc or right-click
  var unsaved = false;

  // ===== Communication with popup / background =====
  chrome.runtime.onMessage.addListener(function(request) {
    if (request.action === 'loadScreenshot' && request.targetId === editorId) {
      loadScreenshot(request.dataUrl, request.format || 'png');
    }
  });

  chrome.runtime.sendMessage({ action: 'editorReady', id: editorId });

  // ===== Loading =====
  function loadScreenshot(dataUrl, format) {
    currentFormat = format || 'png';
    if (formatSelect) formatSelect.value = currentFormat;
    var img = new Image();
    img.onload = function() {
      canvas.width = img.naturalWidth;
      canvas.height = img.naturalHeight;
      baseImage = newLayer();
      baseImage.getContext('2d').drawImage(img, 0, 0);
      closeTextEditor();
      deselectText();
      ops = [];
      history = [];
      below = null;
      lastEdit = null;
      unsaved = false;
      setTool('none');
      redraw();
      updateSizeLabel();
      fitInitialZoom();
    };
    img.onerror = function() {
      alert('Failed to load screenshot.');
    };
    img.src = dataUrl;
  }

  function updateSizeLabel() {
    if (editorSize) editorSize.textContent = canvas.width + ' × ' + canvas.height + ' px';
  }

  // ===== Resizable tools panel =====
  var sidebar = document.getElementById('editorSidebar');
  var resizer = document.getElementById('sidebarResizer');
  var SIDEBAR_KEY = 'sitedna.editorSidebarWidth.v2';
  var SIDEBAR_DEFAULT = 380;
  var SIDEBAR_MIN = 340;

  function clampSidebarWidth(w) {
    var max = Math.max(SIDEBAR_MIN, Math.round(window.innerWidth * 0.6));
    w = Math.min(max, Math.max(SIDEBAR_MIN, w));
    // Snap to whole device pixels so the panel's text isn't placed between pixels (blurry)
    var dpr = window.devicePixelRatio || 1;
    return Math.round(w * dpr) / dpr;
  }

  function setSidebarWidth(w, save) {
    if (!sidebar) return;
    w = clampSidebarWidth(w);
    sidebar.style.width = w + 'px';
    if (save) { try { localStorage.setItem(SIDEBAR_KEY, String(w)); } catch (e) {} }
  }

  try {
    var savedSidebar = parseInt(localStorage.getItem(SIDEBAR_KEY), 10);
    if (savedSidebar) setSidebarWidth(savedSidebar, false);
  } catch (e) {}

  if (resizer && sidebar) {
    resizer.addEventListener('mousedown', function(e) {
      e.preventDefault();
      var startX = e.clientX;
      var startW = sidebar.getBoundingClientRect().width;
      resizer.classList.add('dragging');
      document.body.classList.add('resizing-sidebar');
      function onMove(ev) {
        // The panel is on the right, so dragging left makes it wider
        setSidebarWidth(startW + (startX - ev.clientX), false);
      }
      function onUp() {
        document.removeEventListener('mousemove', onMove);
        document.removeEventListener('mouseup', onUp);
        resizer.classList.remove('dragging');
        document.body.classList.remove('resizing-sidebar');
        setSidebarWidth(sidebar.getBoundingClientRect().width, true);
      }
      document.addEventListener('mousemove', onMove);
      document.addEventListener('mouseup', onUp);
    });
    resizer.addEventListener('dblclick', function() { setSidebarWidth(SIDEBAR_DEFAULT, true); });
    resizer.addEventListener('keydown', function(e) {
      var w = sidebar.getBoundingClientRect().width;
      if (e.key === 'ArrowLeft') { e.preventDefault(); setSidebarWidth(w + 20, true); }
      else if (e.key === 'ArrowRight') { e.preventDefault(); setSidebarWidth(w - 20, true); }
    });
    window.addEventListener('resize', function() {
      setSidebarWidth(sidebar.getBoundingClientRect().width, false);
    });
  }

  // ===== Zoom =====
  // The canvas always holds the full-resolution image; zoom only changes its displayed size.
  // Tall full-page screenshots open at "fit width" and scroll vertically instead of being
  // squeezed into the window. Annotation sizes are in screen pixels, so they look the same
  // at any zoom (see getSize).
  function availableArea() {
    var style = canvasArea ? getComputedStyle(canvasArea) : null;
    var padX = style ? parseFloat(style.paddingLeft) + parseFloat(style.paddingRight) : 0;
    var padY = style ? parseFloat(style.paddingTop) + parseFloat(style.paddingBottom) : 0;
    var w = (canvasArea ? canvasArea.clientWidth : window.innerWidth) - padX;
    var h = (canvasArea ? canvasArea.clientHeight : window.innerHeight) - padY;
    return { width: Math.max(50, w), height: Math.max(50, h) };
  }

  function setZoom(newZoom, anchor) {
    if (!canvas.width) return;
    newZoom = Math.min(ZOOM_MAX, Math.max(ZOOM_MIN, newZoom));
    // Keep the point under the cursor (or the view centre) in place while zooming
    var area = canvasArea;
    var rect = canvas.getBoundingClientRect();
    var ax, ay, imgX, imgY;
    if (area) {
      var areaRect = area.getBoundingClientRect();
      ax = anchor ? anchor.clientX : areaRect.left + area.clientWidth / 2;
      ay = anchor ? anchor.clientY : areaRect.top + area.clientHeight / 2;
      imgX = (ax - rect.left) / viewScale();
      imgY = (ay - rect.top) / viewScale();
    }
    zoom = newZoom;
    // Whole CSS pixels keep the layout on the pixel grid (fractional sizes blur nearby text)
    canvas.style.width = Math.round(canvas.width * viewScale()) + 'px';
    canvas.style.height = Math.round(canvas.height * viewScale()) + 'px';
    if (zoomLevelEl) zoomLevelEl.textContent = Math.round(zoom * 100) + '%';
    if (area) {
      var newRect = canvas.getBoundingClientRect();
      area.scrollLeft += (newRect.left + imgX * viewScale()) - ax;
      area.scrollTop += (newRect.top + imgY * viewScale()) - ay;
    }
    layoutTextUi();
  }

  // Fit zooms never enlarge past 100% (that would only make the image blurry)
  function fitWidthZoom() {
    return Math.min(1, availableArea().width * pxScale / canvas.width);
  }

  function fitPageZoom() {
    var a = availableArea();
    return Math.min(1, a.width * pxScale / canvas.width, a.height * pxScale / canvas.height);
  }

  function fitInitialZoom() {
    // A tall page (much taller than the window) is shown at full width and scrolls;
    // anything else is shown whole.
    var a = availableArea();
    var tall = canvas.height / canvas.width > (a.height / a.width) * 1.5;
    setZoom(tall ? fitWidthZoom() : fitPageZoom());
    if (canvasArea) { canvasArea.scrollTop = 0; canvasArea.scrollLeft = 0; }
  }

  function bindZoom(id, fn) {
    var el = document.getElementById(id);
    if (el) el.addEventListener('click', fn);
  }
  bindZoom('zoomIn', function() { setZoom(zoom * 1.25); });
  bindZoom('zoomOut', function() { setZoom(zoom / 1.25); });
  bindZoom('zoomFitWidth', function() { setZoom(fitWidthZoom()); });
  bindZoom('zoomFitPage', function() { setZoom(fitPageZoom()); });
  bindZoom('zoomActual', function() { setZoom(1); });

  // Ctrl/Cmd + mouse wheel zooms around the cursor; a plain wheel scrolls the image
  if (canvasArea) {
    canvasArea.addEventListener('wheel', function(e) {
      if (!(e.ctrlKey || e.metaKey)) return;
      e.preventDefault();
      setZoom(zoom * (e.deltaY < 0 ? 1.1 : 1 / 1.1), e);
    }, { passive: false });
  }

  document.addEventListener('keydown', function(e) {
    if (!(e.ctrlKey || e.metaKey)) return;
    if (e.key === '=' || e.key === '+') { e.preventDefault(); setZoom(zoom * 1.25); }
    else if (e.key === '-') { e.preventDefault(); setZoom(zoom / 1.25); }
    else if (e.key === '0') { e.preventDefault(); setZoom(fitPageZoom()); }
  });

  // ===== Tools =====
  function setTool(tool) {
    // Choosing a tool finishes the latest annotation; the controls then apply to the next one
    finishText(true);
    // A text stays selected only while no drawing tool needs the clicks
    if (tool !== 'text' && tool !== 'none') deselectText();
    flushEdit();
    lastEdit = null;
    currentTool = tool;
    document.querySelectorAll('.tool-btn[data-tool]').forEach(function(btn) {
      btn.classList.toggle('active', btn.dataset.tool === tool);
    });
    setCursor(null);
    // Only show the blur intensity slider while the blur tool is selected
    if (blurRow) blurRow.hidden = tool !== 'blur';
    syncTextHint();
  }

  function setCursor(point) {
    var overText = point && textToolsActive() && textAt(ops, point, textPad());
    canvas.style.cursor = overText ? 'move'
      : currentTool === 'none' ? 'default' : currentTool === 'text' ? 'text' : 'crosshair';
  }

  function getBlurIntensity(scale) {
    return Math.max(1, Math.round((blurInput ? parseInt(blurInput.value, 10) : 10) / scale));
  }

  // ===== Annotation list =====
  function newLayer() {
    var c = document.createElement('canvas');
    c.width = canvas.width;
    c.height = canvas.height;
    // Same kind of canvas as the visible one, so copying between them stays fast
    c.getContext('2d', { willReadFrequently: true });
    return c;
  }

  function indexOfOp(id) {
    return ops.findIndex(function(op) { return op.id === id; });
  }

  function getOp(id) {
    return ops[indexOfOp(id)] || null;
  }

  // Everything that changes the list as one undo step goes through here
  function commit(newOps) {
    history.push(ops);
    ops = newOps;
    unsaved = true;
  }

  function withOp(op) {
    return ops.map(function(o) { return o.id === op.id ? op : o; });
  }

  function renderOp(target, op) {
    if (op.tool === 'blur') applyBlur(target, op.area, op.blur);
    else if (op.tool === 'text') renderText(target, op);
    else if (op.tool === 'pen') {
      for (var i = 1; i < op.points.length; i++) drawPenSegment(target, op.points[i - 1], op.points[i], op.color, op.size);
    } else drawShape(target, op.tool, op.start.x, op.start.y, op.end.x, op.end.y, op.color, op.size);
  }

  // The picture below the annotation being changed, kept so that dragging it or a slider only
  // redraws that annotation and what is on top of it
  var below = null;

  function layerBelow(count) {
    var valid = below && below.ops.length === count &&
      below.ops.every(function(op, i) { return op === ops[i]; });
    if (!valid) {
      var layer = below ? below.canvas : newLayer();
      var lctx = layer.getContext('2d');
      lctx.clearRect(0, 0, layer.width, layer.height);
      lctx.drawImage(baseImage, 0, 0);
      below = { canvas: layer, ops: ops.slice(0, count) };
      below.ops.forEach(function(op) { renderOp(lctx, op); });
    }
    return below.canvas;
  }

  function redraw() {
    if (editFrame) cancelAnimationFrame(editFrame);
    editFrame = 0;
    if (!baseImage) return;
    var hiddenId = editing ? editing.op.id : null;
    var active = indexOfOp(hiddenId || selectedId || lastEdit);
    if (active < 0) active = ops.length;
    var layer = layerBelow(active);
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    ctx.drawImage(layer, 0, 0);
    ops.slice(active).forEach(function(op) {
      // The text being typed is shown by the text box instead
      if (op.id !== hiddenId) renderOp(ctx, op);
    });
    layoutTextUi();
  }

  // Redraw at most once per frame while something is dragged
  function scheduleRedraw() {
    if (!editFrame) editFrame = requestAnimationFrame(redraw);
  }

  // Apply a change that is still waiting for its frame
  function flushEdit() {
    if (editFrame) redraw();
  }

  // A control was moved: change the text being typed, the selected text, or the latest shape
  function applyControl(name) {
    if (controlsBefore) { // chosen by the user, so it stays for the next annotation
      if (name === 'color') controlsBefore.color = getColor();
      if (name === 'size') controlsBefore.size = getSliderSize();
    }
    if (editing) {
      if (name === 'color') editing.op.color = getColor();
      if (name === 'size') {
        editing.op.size = textSizeFor(getSliderSize(), viewScale());
        if (editing.fitToImage) editing.op.wrapEm = wrapFor(editing.op);
      }
      layoutTextUi();
      return;
    }
    var op = getOp(selectedId || lastEdit);
    if (!op) return;
    var next = Object.assign({}, op);
    if (name === 'color') next.color = getColor();
    else if (name === 'size') next.size = op.tool === 'text' ? textSizeFor(getSliderSize(), viewScale()) : getSize(op.scale);
    else if (name === 'blur') next.blur = getBlurIntensity(op.scale);
    if (op.tool === 'text' && !controlStep) {
      // One undo step for the whole slider drag or color choice
      commit(withOp(next));
      controlStep = true;
    } else {
      ops = withOp(next);
      unsaved = true;
    }
    scheduleRedraw();
  }

  function endControlStep() { controlStep = false; }

  if (colorInput) {
    colorInput.addEventListener('input', function() { applyControl('color'); });
    colorInput.addEventListener('change', function() { endControlStep(); refocusText(); });
  }
  if (sizeInput) {
    sizeInput.addEventListener('input', function() { applyControl('size'); });
    sizeInput.addEventListener('change', endControlStep);
    sizeInput.addEventListener('pointerup', refocusText);
  }

  if (blurInput) {
    try {
      var savedBlur = localStorage.getItem('sitedna.blurIntensity');
      if (savedBlur) blurInput.value = savedBlur;
    } catch (e) {}
    var syncBlurLabel = function() {
      if (blurValue) blurValue.textContent = blurInput.value + 'px';
    };
    syncBlurLabel();
    blurInput.addEventListener('input', function() {
      syncBlurLabel();
      applyControl('blur');
      try { localStorage.setItem('sitedna.blurIntensity', blurInput.value); } catch (e) {}
    });
  }

  if (toolbar) {
    toolbar.querySelectorAll('.tool-btn[data-tool]').forEach(function(btn) {
      btn.addEventListener('click', function() {
        // Clicking the active tool again turns drawing off
        setTool(btn.dataset.tool === currentTool ? 'none' : btn.dataset.tool);
      });
    });
  }

  function getColor() {
    return colorInput ? colorInput.value : '#ef4444';
  }

  // Sizes are chosen in screen pixels; convert to image pixels for the current zoom
  function getSize(scale) {
    return getSliderSize() / (scale || viewScale());
  }

  function getSliderSize() {
    return sizeInput ? parseInt(sizeInput.value, 10) : 4;
  }

  function getPoint(e) {
    var rect = canvas.getBoundingClientRect();
    var scaleX = canvas.width / rect.width;
    var scaleY = canvas.height / rect.height;
    return {
      x: (e.clientX - rect.left) * scaleX,
      y: (e.clientY - rect.top) * scaleY
    };
  }

  function hexToRgba(hex, alpha) {
    var r = parseInt(hex.slice(1, 3), 16);
    var g = parseInt(hex.slice(3, 5), 16);
    var b = parseInt(hex.slice(5, 7), 16);
    return 'rgba(' + r + ', ' + g + ', ' + b + ', ' + alpha + ')';
  }

  // A sharp arrow drawn as one filled shape: a thin tail that widens towards a pointed,
  // swept-back head whose tip is exactly at (toX, toY)
  function drawArrow(ctx, fromX, fromY, toX, toY, color, width) {
    var length = Math.hypot(toX - fromX, toY - fromY);
    if (!length) return;
    var head = Math.max(width * 4.5, 12);
    // Shrink the whole head on short arrows so some of the tail stays visible
    var fit = Math.min(1, length / (head * 1.4));
    head *= fit;
    var wing = head * 0.4;                // half the head's width
    var neck = length - head * 0.8;       // where the tail meets the head, inside the wings
    var neckHalf = width * fit * 0.55;
    var tailHalf = Math.min(neckHalf, Math.max(width * fit * 0.12, 0.75)); // never too faint to see
    ctx.save();
    ctx.translate(fromX, fromY);
    ctx.rotate(Math.atan2(toY - fromY, toX - fromX));
    ctx.fillStyle = color;
    ctx.beginPath();
    ctx.moveTo(0, -tailHalf);
    ctx.lineTo(neck, -neckHalf);
    ctx.lineTo(length - head, -wing);
    ctx.lineTo(length, 0);
    ctx.lineTo(length - head, wing);
    ctx.lineTo(neck, neckHalf);
    ctx.lineTo(0, tailHalf);
    ctx.closePath();
    ctx.fill();
    ctx.restore();
  }

  function drawShape(ctx, tool, startX, startY, endX, endY, color, size) {
    var x = Math.min(startX, endX);
    var y = Math.min(startY, endY);
    var w = Math.abs(endX - startX);
    var h = Math.abs(endY - startY);

    if (tool === 'rect') {
      ctx.save();
      ctx.strokeStyle = color;
      ctx.lineWidth = size;
      ctx.lineCap = 'round';
      ctx.lineJoin = 'round';
      ctx.strokeRect(x, y, w, h);
      ctx.restore();
    } else if (tool === 'ellipse') {
      ctx.save();
      ctx.strokeStyle = color;
      ctx.lineWidth = size;
      ctx.lineCap = 'round';
      ctx.lineJoin = 'round';
      ctx.beginPath();
      ctx.ellipse(x + w / 2, y + h / 2, w / 2, h / 2, 0, 0, 2 * Math.PI);
      ctx.stroke();
      ctx.restore();
    } else if (tool === 'highlight') {
      ctx.save();
      ctx.fillStyle = hexToRgba(color, 0.35);
      ctx.fillRect(x, y, w, h);
      ctx.restore();
    } else if (tool === 'arrow') {
      drawArrow(ctx, startX, startY, endX, endY, color, size);
    } else if (tool === 'blur') {
      ctx.save();
      ctx.strokeStyle = '#94a3b8';
      ctx.lineWidth = Math.max(1, 1 / viewScale());
      ctx.setLineDash([6 / viewScale(), 4 / viewScale()]);
      ctx.strokeRect(x, y, w, h);
      ctx.restore();
    }
  }

  // The selected area in whole image pixels, or null when it is too small to blur
  function blurArea(x1, y1, x2, y2) {
    var x = Math.max(0, Math.round(Math.min(x1, x2)));
    var y = Math.max(0, Math.round(Math.min(y1, y2)));
    var w = Math.min(canvas.width - x, Math.round(Math.abs(x2 - x1)));
    var h = Math.min(canvas.height - y, Math.round(Math.abs(y2 - y1)));
    if (w < 4 || h < 4) return null;
    return { x: x, y: y, w: w, h: h };
  }

  function applyBlur(ctx, area, radius) {
    var x = area.x, y = area.y, w = area.w, h = area.h;
    // Blur a slightly larger area so the edges of the selection are not washed out
    var pad = radius * 2;
    var sx = Math.max(0, x - pad);
    var sy = Math.max(0, y - pad);
    var sw = Math.min(canvas.width, x + w + pad) - sx;
    var sh = Math.min(canvas.height, y + h + pad) - sy;
    var src = document.createElement('canvas');
    src.width = sw;
    src.height = sh;
    src.getContext('2d').drawImage(ctx.canvas, sx, sy, sw, sh, 0, 0, sw, sh);
    var off = document.createElement('canvas');
    off.width = sw;
    off.height = sh;
    var octx = off.getContext('2d');
    octx.filter = 'blur(' + radius + 'px)';
    octx.drawImage(src, 0, 0);
    ctx.drawImage(off, x - sx, y - sy, w, h, x, y, w, h);
  }

  function drawPenSegment(ctx, from, to, color, size) {
    ctx.save();
    ctx.strokeStyle = color;
    ctx.lineWidth = size;
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    ctx.beginPath();
    ctx.moveTo(from.x, from.y);
    ctx.lineTo(to.x, to.y);
    ctx.stroke();
    ctx.restore();
  }

  // ===== Text =====
  // Text is typed into a transparent text box placed over the image, in the same font, size and
  // color as the final result. While no drawing tool is active, a click selects a text: drag it
  // to move, drag a corner to resize, click it again to edit, Delete to remove.
  var TEXT_FONT = '"Segoe UI", system-ui, sans-serif';
  var textHint = document.getElementById('textHint');
  var selectedId = null;
  var editing = null;        // { op, original, fitToImage } while a text box is open
  var textDrag = null;       // moving or resizing the selected text
  var controlStep = false;   // a control is changing the selected text (one undo step)
  var controlsBefore = null; // color and size to go back to when a text is deselected

  var textInput = document.createElement('textarea');
  textInput.className = 'text-input';
  textInput.spellcheck = false;
  textInput.placeholder = 'Type here';
  textInput.setAttribute('aria-label', 'Annotation text');
  textInput.hidden = true;
  // Same text and font as the text box; tells its size and where the lines wrap
  var textMirror = document.createElement('div');
  textMirror.className = 'text-mirror';
  textMirror.setAttribute('aria-hidden', 'true');
  var textFrame = document.createElement('div');
  textFrame.className = 'text-frame';
  textFrame.hidden = true;
  ['nw', 'ne', 'sw', 'se'].forEach(function(corner) {
    var handle = document.createElement('span');
    handle.className = 'text-handle ' + corner;
    handle.addEventListener('mousedown', function(e) {
      if (e.button !== 0) return;
      e.preventDefault();
      startTextDrag(e, corner, false);
    });
    textFrame.appendChild(handle);
  });
  canvasWrap.append(textMirror, textInput, textFrame);

  function textToolsActive() { return currentTool === 'none' || currentTool === 'text'; }

  function textPad() { return 5 / viewScale(); }

  function setTextFont(ctx, size) {
    ctx.font = 'bold ' + size + 'px ' + TEXT_FONT;
    ctx.textRendering = 'geometricPrecision'; // widths scale evenly with the size
  }

  function renderText(ctx, op) {
    ctx.save();
    ctx.fillStyle = op.color;
    setTextFont(ctx, op.size);
    ctx.textBaseline = 'alphabetic';
    // Put the baseline where the text box has it, so nothing jumps when typing ends
    var m = ctx.measureText('x');
    var lineHeight = op.size * TEXT_LINE_HEIGHT;
    var baseline = (lineHeight + m.fontBoundingBoxAscent - m.fontBoundingBoxDescent) / 2;
    op.lines.forEach(function(line, i) {
      ctx.fillText(line.text, op.x, op.y + i * lineHeight + baseline);
    });
    ctx.restore();
  }

  function measureEm(text) {
    ctx.save();
    setTextFont(ctx, 100);
    var w = ctx.measureText(text).width / 100;
    ctx.restore();
    return w;
  }

  // Room for text (in font sizes) between its left edge and the right edge of the image
  function wrapFor(op) {
    return Math.max(2, (canvas.width - op.x) / op.size);
  }

  // Reads the lines exactly as the browser wrapped them
  function readLines(text) {
    var node = textMirror.firstChild;
    var range = document.createRange();
    var half = parseFloat(textMirror.style.lineHeight) / 2;
    var lines = [];
    var start = 0;
    var top = null;
    for (var i = 0; i < text.length;) {
      if (text[i] === '\n') {
        lines.push({ text: text.slice(start, i), start: start });
        start = ++i;
        top = null;
        continue;
      }
      var len = text.codePointAt(i) > 0xffff ? 2 : 1;
      range.setStart(node, i);
      range.setEnd(node, i + len);
      var rect = range.getClientRects()[0];
      if (rect && top !== null && rect.top - top > half) {
        lines.push({ text: text.slice(start, i), start: start });
        start = i;
        top = rect.top;
      } else if (rect && top === null) top = rect.top;
      i += len;
    }
    lines.push({ text: text.slice(start), start: start });
    return lines;
  }

  // Places the text box or the selection frame over the image, at the current zoom
  function layoutTextUi() {
    var scale = canvas.width ? canvas.getBoundingClientRect().width / canvas.width : 1;
    textInput.hidden = !editing;
    if (editing) {
      var op = editing.op;
      var wrap = op.wrapEm * op.size * scale;
      var lineHeight = op.size * TEXT_LINE_HEIGHT * scale;
      [textMirror, textInput].forEach(function(el) {
        el.style.fontSize = op.size * scale + 'px';
        el.style.lineHeight = lineHeight + 'px';
      });
      textMirror.style.maxWidth = wrap + 'px';
      // The extra zero-width character gives an empty last line its height
      textMirror.textContent = textInput.value + '\u200b';
      var size = textMirror.getBoundingClientRect();
      var min = textInput.value ? 0 : op.size * scale * 5.5; // room for the placeholder
      textInput.style.left = op.x * scale + 'px';
      textInput.style.top = op.y * scale + 'px';
      textInput.style.width = Math.max(min, Math.min(wrap, size.width + 2)) + 'px';
      textInput.style.height = size.height + 'px';
      textInput.style.color = op.color;
    }
    var selected = editing ? null : getOp(selectedId);
    textFrame.hidden = !selected;
    if (selected) {
      var b = textBox(selected);
      textFrame.style.left = b.x * scale + 'px';
      textFrame.style.top = b.y * scale + 'px';
      textFrame.style.width = b.w * scale + 'px';
      textFrame.style.height = b.h * scale + 'px';
    }
  }

  function syncTextHint() {
    if (!textHint) return;
    textHint.hidden = !(currentTool === 'text' || selectedId || editing);
    textHint.textContent = editing
      ? 'Enter adds a line. Click outside or press Esc when you are done.'
      : selectedId
        ? 'Drag to move, drag a corner to resize, click again to edit, Delete to remove.'
        : 'Click the image to type. Click a text to change it.';
  }

  // Show a text's own color and size in the controls, and remember what was there
  function loadControls(op) {
    if (!controlsBefore) controlsBefore = { color: getColor(), size: getSliderSize() };
    if (colorInput) colorInput.value = op.color;
    if (sizeInput) sizeInput.value = Math.round(op.size * viewScale() / 3);
  }

  function selectText(op) {
    endControlStep();
    lastEdit = null;
    selectedId = op.id;
    loadControls(op);
    syncTextHint();
    redraw();
  }

  function deselectText() {
    endControlStep();
    textDrag = null;
    if (controlsBefore) {
      if (colorInput) colorInput.value = controlsBefore.color;
      if (sizeInput) sizeInput.value = controlsBefore.size;
      controlsBefore = null;
    }
    selectedId = null;
    syncTextHint();
    layoutTextUi();
  }

  function newText(point) {
    var size = textSizeFor(getSliderSize(), viewScale());
    var op = {
      id: null, tool: 'text', color: getColor(), size: size,
      // Close to the right edge, start further left so there is room for a few words
      x: Math.max(0, Math.min(point.x, canvas.width - size * 6)),
      y: point.y - size * TEXT_LINE_HEIGHT / 2 // the click is the middle of the first line
    };
    openTextEditor(op, null, 0);
  }

  function openTextEditor(op, original, caret) {
    lastEdit = null;
    // Text that never wrapped may use the space up to the edge; wrapped text keeps its shape
    var fit = !original || original.lines.length === original.text.split('\n').length;
    editing = { op: Object.assign({}, op), original: original, fitToImage: fit };
    if (fit) editing.op.wrapEm = wrapFor(editing.op);
    textInput.value = original ? original.text : '';
    syncTextHint();
    redraw();
    textInput.focus({ preventScroll: true });
    textInput.setSelectionRange(caret, caret);
  }

  function closeTextEditor() {
    editing = null;
    textInput.value = '';
    textInput.hidden = true;
  }

  // Puts what was typed on the image. Emptying a text removes it.
  function finishText(keepSelected) {
    if (!editing) return;
    layoutTextUi();
    var original = editing.original;
    var op = editing.op;
    op.text = textInput.value;
    var empty = !op.text.trim();
    if (!empty) {
      op.lines = readLines(op.text);
      op.widthEm = Math.max.apply(null, op.lines.map(function(l) { return measureEm(l.text.trimEnd()); }));
    }
    closeTextEditor();
    if (empty) {
      if (original) commit(ops.filter(function(o) { return o.id !== original.id; }));
    } else if (!original) {
      op.id = nextId++;
      commit(ops.concat(op));
    } else if (op.text !== original.text || op.size !== original.size || op.color !== original.color) {
      commit(withOp(op));
    }
    if (keepSelected && !empty) selectText(op);
    else {
      deselectText();
      redraw();
    }
  }

  // Using a control takes the focus out of the text box; give it back to go on typing
  function refocusText() {
    if (editing) textInput.focus({ preventScroll: true });
  }

  function caretAt(op, point) {
    var row = Math.floor((point.y - op.y) / (op.size * TEXT_LINE_HEIGHT));
    var line = op.lines[Math.max(0, Math.min(op.lines.length - 1, row))];
    var x = (point.x - op.x) / op.size;
    var best = 0;
    for (var i = 1; i <= line.text.length; i++) {
      if (Math.abs(measureEm(line.text.slice(0, i)) - x) < Math.abs(measureEm(line.text.slice(0, best)) - x)) best = i;
    }
    return line.start + best;
  }

  function startTextDrag(e, corner, editOnClick) {
    endControlStep();
    textDrag = { from: getPoint(e), op: getOp(selectedId), corner: corner, editOnClick: editOnClick, before: ops, moved: false };
  }

  function cancelTextDrag() {
    if (textDrag.moved) {
      ops = textDrag.before;
      history.pop();
      unsaved = textDrag.wasUnsaved;
    }
    textDrag = null;
    redraw();
  }

  document.addEventListener('mousemove', function(e) {
    if (!textDrag) return;
    var p = getPoint(e);
    var dx = p.x - textDrag.from.x;
    var dy = p.y - textDrag.from.y;
    if (!textDrag.moved) {
      if (Math.max(Math.abs(dx), Math.abs(dy)) * viewScale() < 3) return; // still a click
      textDrag.moved = true;
      textDrag.wasUnsaved = unsaved;
      commit(ops);
    }
    var next = textDrag.corner
      ? resizedText(textDrag.op, textDrag.corner, dx, dy, 6 / viewScale(), canvas.height)
      : movedText(textDrag.op, dx, dy, canvas.width, canvas.height, 24 / viewScale());
    ops = withOp(next);
    scheduleRedraw();
  });

  document.addEventListener('mouseup', function(e) {
    if (!textDrag || e.button !== 0) return;
    var drag = textDrag;
    textDrag = null;
    flushEdit();
    var op = getOp(selectedId);
    if (drag.moved) loadControls(op);
    else if (drag.editOnClick) openTextEditor(op, op, caretAt(op, drag.from));
  });

  // A click while typing only finishes the text; the next click starts a new one
  function textMouseDown(e) {
    var point = getPoint(e);
    var wasEditing = !!editing;
    finishText(false);
    var hit = textAt(ops, point, textPad());
    if (hit) {
      var again = hit.id === selectedId;
      if (!again) {
        deselectText();
        selectText(hit);
      }
      startTextDrag(e, null, again);
    } else {
      var wasSelected = !!selectedId;
      deselectText();
      if (currentTool === 'text' && !wasEditing && !wasSelected) newText(point);
    }
  }

  textInput.addEventListener('input', layoutTextUi);

  textInput.addEventListener('keydown', function(e) {
    if (e.isComposing) return;
    if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) {
      e.preventDefault();
      finishText(true);
    }
  });

  document.addEventListener('keydown', function(e) {
    if (e.key !== 'Delete' && e.key !== 'Backspace') return;
    if (!selectedId || editing || textDrag) return;
    e.preventDefault();
    var id = selectedId;
    deselectText();
    commit(ops.filter(function(op) { return op.id !== id; }));
    redraw();
  });

  // ===== Canvas events =====
  canvas.addEventListener('mousedown', function(e) {
    if (e.button !== 0 || !baseImage) return;
    e.preventDefault();
    if (textToolsActive()) {
      textMouseDown(e);
      return;
    }
    var point = getPoint(e);
    flushEdit();
    drawingState.drawing = true;
    drawingState.lastEdit = lastEdit;
    drawingState.startX = point.x;
    drawingState.startY = point.y;
    drawingState.penPoints = [point];
  });

  canvas.addEventListener('mousemove', function(e) {
    var point = getPoint(e);
    if (!drawingState.drawing) {
      if (!textDrag) setCursor(point);
      return;
    }
    if (currentTool === 'pen') {
      drawPenSegment(ctx, drawingState.penPoints[drawingState.penPoints.length - 1], point, getColor(), getSize());
      drawingState.penPoints.push(point);
    } else {
      lastEdit = null;
      redraw();
      drawShape(ctx, currentTool, drawingState.startX, drawingState.startY, point.x, point.y, getColor(), getSize());
    }
  });

  function finishStroke(e) {
    if (!drawingState.drawing || (e.type === 'mouseup' && e.button !== 0)) return;
    drawingState.drawing = false;
    var point = getPoint(e);
    var op = {
      id: nextId++,
      tool: currentTool,
      start: { x: drawingState.startX, y: drawingState.startY },
      end: point,
      points: drawingState.penPoints,
      scale: viewScale(),
      color: getColor(),
      size: getSize(),
      blur: getBlurIntensity(viewScale())
    };
    var tiny = Math.max(Math.abs(point.x - op.start.x), Math.abs(point.y - op.start.y)) * op.scale < 3;
    if (op.tool === 'blur') op.area = blurArea(op.start.x, op.start.y, point.x, point.y);
    if (op.tool === 'pen' ? op.points.length < 2 : op.tool === 'blur' ? !op.area : tiny) {
      // A plain click (e.g. to close the color picker) adds nothing, so the previous annotation
      // stays adjustable
      lastEdit = drawingState.lastEdit;
      redraw();
      return;
    }
    commit(ops.concat(op));
    lastEdit = op.id;
    redraw();
  }

  canvas.addEventListener('mouseup', finishStroke);
  canvas.addEventListener('mouseleave', finishStroke);

  // ===== Undo / Clear =====
  // Each history entry is the annotation list as it was before one change
  function undo() {
    finishText(true);
    if (drawingState.drawing || textDrag || !history.length) return;
    lastEdit = null;
    endControlStep();
    ops = history.pop();
    // Back at the original screenshot there is nothing left to lose
    unsaved = ops.length > 0;
    var selected = getOp(selectedId);
    if (selected) loadControls(selected);
    else deselectText();
    redraw();
  }

  if (undoBtn) undoBtn.addEventListener('click', undo);

  if (clearBtn) {
    clearBtn.addEventListener('click', function() {
      if (!baseImage) return;
      closeTextEditor();
      deselectText();
      ops = [];
      history = [];
      lastEdit = null;
      unsaved = false;
      redraw();
    });
  }

  // Everything on screen, including text still being typed, belongs in the exported image
  function finishEdits() {
    finishText(true);
    flushEdit();
  }

  // ===== Export helpers =====
  function mimeFromFormat(format) {
    if (format === 'jpg' || format === 'jpeg') return 'image/jpeg';
    if (format === 'webp') return 'image/webp';
    return 'image/png';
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

  function getAnnotatedDataUrl(format, callback) {
    var fmt = format || currentFormat || 'png';
    if (fmt === 'svg') {
      var pngUrl = canvas.toDataURL('image/png');
      convertToSvg(pngUrl, callback);
      return;
    }
    var mime = mimeFromFormat(fmt);
    canvas.toBlob(function(blob) {
      if (!blob) { callback(null); return; }
      var reader = new FileReader();
      reader.onload = function() { callback(reader.result); };
      reader.readAsDataURL(blob);
    }, mime, fmt === 'jpg' ? 0.92 : undefined);
  }

  function downloadDataUrl(dataUrl, filename, format) {
    if (format === 'png' || format === 'svg') {
      var a = document.createElement('a');
      a.href = dataUrl;
      a.download = filename;
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      unsaved = false;
      return;
    }
    var mimeType = format === 'jpg' ? 'image/jpeg' : 'image/webp';
    var img = new Image();
    img.onload = function() {
      var c = document.createElement('canvas');
      c.width = img.naturalWidth;
      c.height = img.naturalHeight;
      var cCtx = c.getContext('2d');
      cCtx.drawImage(img, 0, 0);
      c.toBlob(function(blob) {
        if (!blob) return;
        var url = URL.createObjectURL(blob);
        var a = document.createElement('a');
        a.href = url;
        a.download = filename;
        document.body.appendChild(a);
        a.click();
        document.body.removeChild(a);
        URL.revokeObjectURL(url);
        unsaved = false;
      }, mimeType, 0.92);
    };
    img.onerror = function() { alert('Failed to process image.'); };
    img.src = dataUrl;
  }

  // ===== PDF export =====
  // Builds a one-page PDF (page size = image size) with the edited screenshot embedded as a JPEG.
  // No library needed: JPEG data can be placed in a PDF directly with the DCTDecode filter.
  function buildPdfFromCanvas(callback) {
    // JPEG has no transparency, so flatten onto white first
    var flat = document.createElement('canvas');
    flat.width = canvas.width;
    flat.height = canvas.height;
    var fctx = flat.getContext('2d');
    fctx.fillStyle = '#ffffff';
    fctx.fillRect(0, 0, flat.width, flat.height);
    fctx.drawImage(canvas, 0, 0);
    flat.toBlob(function(jpegBlob) {
      if (!jpegBlob) { callback(null); return; }
      jpegBlob.arrayBuffer().then(function(buf) {
        callback(makeImagePdf(new Uint8Array(buf), flat.width, flat.height));
      }, function() { callback(null); });
    }, 'image/jpeg', 0.92);
  }

  function makeImagePdf(jpegBytes, imgW, imgH) {
    // 96 CSS px = 72 pt, so the PDF prints at the screenshot's on-screen size
    var pageW = +(imgW * 0.75).toFixed(2);
    var pageH = +(imgH * 0.75).toFixed(2);
    var enc = new TextEncoder();
    var parts = [];
    var offsets = [];
    var length = 0;
    function push(data) {
      var bytes = typeof data === 'string' ? enc.encode(data) : data;
      parts.push(bytes);
      length += bytes.length;
    }
    function obj(num, body) {
      offsets[num] = length;
      push(num + ' 0 obj\n' + body + '\nendobj\n');
    }
    var content = 'q\n' + pageW + ' 0 0 ' + pageH + ' 0 0 cm\n/Im0 Do\nQ\n';

    push('%PDF-1.4\n%\u00e2\u00e3\u00cf\u00d3\n');
    obj(1, '<< /Type /Catalog /Pages 2 0 R >>');
    obj(2, '<< /Type /Pages /Kids [3 0 R] /Count 1 >>');
    obj(3, '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ' + pageW + ' ' + pageH + '] ' +
      '/Resources << /XObject << /Im0 4 0 R >> >> /Contents 5 0 R >>');
    offsets[4] = length;
    push('4 0 obj\n<< /Type /XObject /Subtype /Image /Width ' + imgW + ' /Height ' + imgH +
      ' /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length ' + jpegBytes.length + ' >>\nstream\n');
    push(jpegBytes);
    push('\nendstream\nendobj\n');
    obj(5, '<< /Length ' + enc.encode(content).length + ' >>\nstream\n' + content + 'endstream');

    var xrefStart = length;
    var xref = 'xref\n0 6\n0000000000 65535 f \n';
    for (var i = 1; i <= 5; i++) {
      xref += String(offsets[i]).padStart(10, '0') + ' 00000 n \n';
    }
    push(xref + 'trailer\n<< /Size 6 /Root 1 0 R >>\nstartxref\n' + xrefStart + '\n%%EOF\n');
    return new Blob(parts, { type: 'application/pdf' });
  }

  function downloadBlob(blob, filename) {
    var url = URL.createObjectURL(blob);
    var a = document.createElement('a');
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    unsaved = false;
    setTimeout(function() { URL.revokeObjectURL(url); }, 1000);
  }

  if (downloadBtn) {
    downloadBtn.addEventListener('click', SignInGate.guard(function() {
      var format = formatSelect ? formatSelect.value : 'png';
      finishEdits();
      unsaved = true; // until the file or the copy is ready
      if (format === 'pdf') {
        buildPdfFromCanvas(function(pdfBlob) {
          if (!pdfBlob) { alert('Failed to create PDF.'); return; }
          downloadBlob(pdfBlob, 'screenshot.pdf');
        });
        return;
      }
      getAnnotatedDataUrl(format, function(url) {
        if (!url) { alert('Failed to prepare image.'); return; }
        downloadDataUrl(url, 'screenshot.' + format, format);
      });
    }));
  }

  function flashCopied() {
    unsaved = false;
    copyBtn.textContent = 'Copied!';
    setTimeout(function() { copyBtn.textContent = 'Copy'; }, 1500);
  }

  function canvasToPngBlob() {
    return new Promise(function(resolve, reject) {
      canvas.toBlob(function(blob) {
        if (blob) resolve(blob); else reject(new Error('Failed to export image'));
      }, 'image/png');
    });
  }

  if (copyBtn) {
    copyBtn.addEventListener('click', SignInGate.guard(function() {
      var format = formatSelect ? formatSelect.value : 'png';
      finishEdits();
      unsaved = true; // until the file or the copy is ready
      // Make sure this window has focus; the clipboard rejects writes from an unfocused document
      window.focus();
      if (format === 'svg') {
        // Start the clipboard write right away, inside the click, with the text resolved later
        var svgText = new Promise(function(resolve, reject) {
          getAnnotatedDataUrl('svg', function(url) {
            if (!url) { reject(new Error('Failed to prepare SVG')); return; }
            fetch(url).then(function(resp) { return resp.text(); })
              .then(function(text) { resolve(new Blob([text], { type: 'text/plain' })); }, reject);
          });
        });
        navigator.clipboard.write([new ClipboardItem({ 'text/plain': svgText })])
          .then(flashCopied)
          .catch(function(err) { alert('Could not copy to clipboard: ' + (err && err.message ? err.message : err)); });
        return;
      }
      // Browsers only accept PNG images on the clipboard, so always copy the current canvas as PNG.
      // The ClipboardItem is created synchronously in the click handler with a promised blob, so the
      // write keeps the user's click activation even when exporting a large, edited canvas takes a while.
      navigator.clipboard.write([new ClipboardItem({ 'image/png': canvasToPngBlob() })])
        .then(flashCopied)
        .catch(function(err) {
          // Fallback: export first, then write the finished blob
          canvasToPngBlob().then(function(blob) {
            return navigator.clipboard.write([new ClipboardItem({ 'image/png': blob })]);
          }).then(flashCopied).catch(function(err2) {
            var e2 = err2 || err;
            alert('Could not copy to clipboard: ' + (e2 && e2.message ? e2.message : e2));
          });
        });
    }));
  }

  // ===== Closing: Esc or right-click, like the native screenshot tools =====
  var closeNotice = null;
  var closeTimer = 0;

  function closeEditor() {
    chrome.tabs.getCurrent(function(tab) {
      if (tab) chrome.tabs.remove(tab.id);
      else window.close();
    });
  }

  function hideCloseNotice() {
    clearTimeout(closeTimer);
    if (closeNotice) closeNotice.remove();
    closeNotice = null;
  }

  function requestClose() {
    if (drawingState.drawing) {
      // Halfway through a drag, only that annotation is cancelled
      drawingState.drawing = false;
      lastEdit = drawingState.lastEdit;
      redraw();
      return;
    }
    if (textDrag) { cancelTextDrag(); return; }
    // Then the text being typed is finished, and the selected one let go
    if (editing) { finishText(true); return; }
    if (selectedId) { deselectText(); return; }
    if (!unsaved || closeNotice) { closeEditor(); return; }
    closeNotice = document.createElement('div');
    closeNotice.className = 'close-notice';
    closeNotice.setAttribute('role', 'alert');
    closeNotice.textContent = 'Your changes are not saved. Press Esc or right-click again to close.';
    document.body.appendChild(closeNotice);
    closeTimer = setTimeout(hideCloseNotice, 4000);
  }

  document.addEventListener('contextmenu', function(e) {
    if (e.target === textInput) return; // keep the browser's paste menu while typing
    e.preventDefault();
    requestClose();
  });

  // Going back to work withdraws the warning
  document.addEventListener('mousedown', function(e) { if (e.button === 0) hideCloseNotice(); }, true);

  document.addEventListener('keydown', function(e) {
    if (e.key !== 'Escape' || e.repeat || e.isComposing) return;
    // In the format menu, Esc only closes the menu
    if (e.target && e.target.tagName === 'SELECT') { e.target.blur(); return; }
    e.preventDefault();
    requestClose();
  });

  // Keyboard shortcuts
  document.addEventListener('keydown', function(e) {
    if (e.target === textInput) return; // undoes typing, handled by the text box
    if ((e.ctrlKey || e.metaKey) && e.key === 'z') {
      e.preventDefault();
      undo();
    }
  });
}

document.addEventListener('DOMContentLoaded', function() {
  // Works without an account; only copying and saving ask for sign-in
  SignInGate.init({ prompt: SignInDialog.open }).catch(function() {});
  initEditor();
});
