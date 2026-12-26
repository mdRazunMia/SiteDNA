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
  var undoStack = [];
  var baseImage = null;
  var currentFormat = 'png';
  var drawingState = { drawing: false, startX: 0, startY: 0, snapshot: null, penPoints: [] };
  // The latest annotation, while its tool is still selected, so the color, size and blur
  // controls can redraw it live
  var lastEdit = null;
  var editFrame = 0;
  // Annotations that were not downloaded or copied yet; closing then needs a second Esc or right-click
  var unsaved = false;
  var historyTrimmed = false;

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
      ctx.drawImage(img, 0, 0);
      baseImage = ctx.getImageData(0, 0, canvas.width, canvas.height);
      undoStack = [baseImage];
      lastEdit = null;
      unsaved = false;
      historyTrimmed = false;
      setTool('none');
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
    flushEdit();
    lastEdit = null;
    currentTool = tool;
    document.querySelectorAll('.tool-btn[data-tool]').forEach(function(btn) {
      btn.classList.toggle('active', btn.dataset.tool === tool);
    });
    canvas.style.cursor = tool === 'none' ? 'default' : 'crosshair';
    // Only show the blur intensity slider while the blur tool is selected
    if (blurRow) blurRow.hidden = tool !== 'blur';
  }

  function getBlurIntensity(scale) {
    return Math.max(1, Math.round((blurInput ? parseInt(blurInput.value, 10) : 10) / scale));
  }

  // Draw an annotation with the current color, size and blur settings, at the zoom it was made at
  function renderEdit(edit) {
    var size = getSize(edit.scale);
    if (edit.tool === 'blur') applyBlur(edit.area, getBlurIntensity(edit.scale));
    else if (edit.tool === 'text') renderText(edit.text, edit.start, size, edit.scale);
    else if (edit.tool === 'pen') {
      for (var i = 1; i < edit.points.length; i++) drawPenSegment(edit.points[i - 1], edit.points[i], size);
    } else drawShape(ctx, edit.start.x, edit.start.y, edit.end.x, edit.end.y, getColor(), size);
  }

  function redrawLastEdit() {
    editFrame = 0;
    if (!lastEdit) return;
    restoreState(lastEdit.snapshot);
    renderEdit(lastEdit);
  }

  // Redraw at most once per frame while a control is dragged
  function scheduleRedraw() {
    if (lastEdit) unsaved = true;
    if (lastEdit && !editFrame) editFrame = requestAnimationFrame(redrawLastEdit);
  }

  // Apply a control change that is still waiting for its frame
  function flushEdit() {
    if (!editFrame) return;
    cancelAnimationFrame(editFrame);
    redrawLastEdit();
  }

  if (colorInput) colorInput.addEventListener('input', scheduleRedraw);
  if (sizeInput) sizeInput.addEventListener('input', scheduleRedraw);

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
      scheduleRedraw();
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
    return (sizeInput ? parseInt(sizeInput.value, 10) : 4) / (scale || viewScale());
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

  function saveState() {
    var data = ctx.getImageData(0, 0, canvas.width, canvas.height);
    undoStack.push(data);
    // Full-page screenshots are huge; keep the undo history under ~400 MB (always at least 3 steps)
    var maxStates = Math.max(3, Math.min(30, Math.floor(400e6 / (data.data.length || 1))));
    while (undoStack.length > maxStates) {
      undoStack.splice(1, 1); // keep the original image at index 0
      historyTrimmed = true;
    }
  }

  function restoreState(data) {
    if (!data) return;
    ctx.putImageData(data, 0, 0);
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

  function drawShape(ctx, startX, startY, endX, endY, color, size) {
    var x = Math.min(startX, endX);
    var y = Math.min(startY, endY);
    var w = Math.abs(endX - startX);
    var h = Math.abs(endY - startY);

    if (currentTool === 'rect') {
      ctx.save();
      ctx.strokeStyle = color;
      ctx.lineWidth = size;
      ctx.lineCap = 'round';
      ctx.lineJoin = 'round';
      ctx.strokeRect(x, y, w, h);
      ctx.restore();
    } else if (currentTool === 'ellipse') {
      ctx.save();
      ctx.strokeStyle = color;
      ctx.lineWidth = size;
      ctx.lineCap = 'round';
      ctx.lineJoin = 'round';
      ctx.beginPath();
      ctx.ellipse(x + w / 2, y + h / 2, w / 2, h / 2, 0, 0, 2 * Math.PI);
      ctx.stroke();
      ctx.restore();
    } else if (currentTool === 'highlight') {
      ctx.save();
      ctx.fillStyle = hexToRgba(color, 0.35);
      ctx.fillRect(x, y, w, h);
      ctx.restore();
    } else if (currentTool === 'arrow') {
      drawArrow(ctx, startX, startY, endX, endY, color, size);
    } else if (currentTool === 'blur') {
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

  function applyBlur(area, radius) {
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
    src.getContext('2d').drawImage(canvas, sx, sy, sw, sh, 0, 0, sw, sh);
    var off = document.createElement('canvas');
    off.width = sw;
    off.height = sh;
    var octx = off.getContext('2d');
    octx.filter = 'blur(' + radius + 'px)';
    octx.drawImage(src, 0, 0);
    ctx.drawImage(off, x - sx, y - sy, w, h, x, y, w, h);
  }

  function drawText(e) {
    var text = window.prompt('Enter annotation text:');
    if (!text) return;
    flushEdit();
    saveState();
    unsaved = true;
    lastEdit = {
      tool: 'text', text: text, start: getPoint(e), scale: viewScale(),
      snapshot: undoStack[undoStack.length - 1]
    };
    renderEdit(lastEdit);
  }

  function renderText(text, point, lineSize, scale) {
    var size = Math.max(lineSize * 3, 14 / scale);
    ctx.save();
    ctx.fillStyle = getColor();
    ctx.font = 'bold ' + size + 'px "Segoe UI", system-ui, sans-serif';
    ctx.textBaseline = 'top';
    var lines = text.split('\n');
    var lineHeight = size * 1.2;
    lines.forEach(function(line, i) {
      ctx.fillText(line, point.x, point.y + i * lineHeight);
    });
    ctx.restore();
  }

  function drawPenSegment(from, to, size) {
    ctx.save();
    ctx.strokeStyle = getColor();
    ctx.lineWidth = size;
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    ctx.beginPath();
    ctx.moveTo(from.x, from.y);
    ctx.lineTo(to.x, to.y);
    ctx.stroke();
    ctx.restore();
  }

  // ===== Canvas events =====
  canvas.addEventListener('mousedown', function(e) {
    if (currentTool === 'none' || e.button !== 0) return;
    e.preventDefault();
    if (currentTool === 'text') {
      drawText(e);
      return;
    }
    var point = getPoint(e);
    drawingState.drawing = true;
    drawingState.startX = point.x;
    drawingState.startY = point.y;
    drawingState.penPoints = [point];
    flushEdit();
    saveState();
    drawingState.snapshot = undoStack[undoStack.length - 1];
  });

  canvas.addEventListener('mousemove', function(e) {
    if (!drawingState.drawing) return;
    var point = getPoint(e);
    if (currentTool === 'pen') {
      drawPenSegment(drawingState.penPoints[drawingState.penPoints.length - 1], point, getSize());
      drawingState.penPoints.push(point);
    } else {
      restoreState(drawingState.snapshot);
      drawShape(ctx, drawingState.startX, drawingState.startY, point.x, point.y, getColor(), getSize());
    }
  });

  function finishStroke(e) {
    if (!drawingState.drawing || (e.type === 'mouseup' && e.button !== 0)) return;
    drawingState.drawing = false;
    var point = getPoint(e);
    var edit = {
      tool: currentTool,
      start: { x: drawingState.startX, y: drawingState.startY },
      end: point,
      points: drawingState.penPoints,
      scale: viewScale(),
      snapshot: drawingState.snapshot
    };
    var tiny = Math.max(Math.abs(point.x - edit.start.x), Math.abs(point.y - edit.start.y)) * edit.scale < 3;
    if (edit.tool === 'blur') edit.area = blurArea(edit.start.x, edit.start.y, point.x, point.y);
    if (edit.tool === 'pen' ? edit.points.length < 2 : edit.tool === 'blur' ? !edit.area : tiny) {
      // A plain click (e.g. to close the color picker) adds nothing, so the previous annotation
      // stays adjustable
      restoreState(undoStack.pop());
      return;
    }
    lastEdit = edit;
    unsaved = true;
    if (edit.tool === 'pen') return; // already drawn while moving
    restoreState(edit.snapshot);
    renderEdit(edit);
  }

  canvas.addEventListener('mouseup', finishStroke);
  canvas.addEventListener('mouseleave', finishStroke);

  // ===== Undo / Clear =====
  // Each entry after index 0 is the image as it was just before an annotation was added,
  // so restoring the newest entry removes exactly the last annotation
  function undo() {
    if (drawingState.drawing || undoStack.length <= 1) return;
    lastEdit = null;
    restoreState(undoStack.pop());
    // Back at the original screenshot there is nothing left to lose
    unsaved = undoStack.length > 1 || historyTrimmed;
  }

  if (undoBtn) undoBtn.addEventListener('click', undo);

  if (clearBtn) {
    clearBtn.addEventListener('click', function() {
      if (baseImage) {
        restoreState(baseImage);
        undoStack = [baseImage];
        lastEdit = null;
        unsaved = false;
        historyTrimmed = false;
      }
    });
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
    downloadBtn.addEventListener('click', function() {
      var format = formatSelect ? formatSelect.value : 'png';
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
    });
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
    copyBtn.addEventListener('click', function() {
      var format = formatSelect ? formatSelect.value : 'png';
      unsaved = true; // until the file or the copy is ready
      // Make sure this window has focus; the clipboard rejects writes from an unfocused document
      // (e.g. after the text prompt dialog closes).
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
    });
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
      restoreState(undoStack.pop());
      return;
    }
    if (!unsaved || closeNotice) { closeEditor(); return; }
    closeNotice = document.createElement('div');
    closeNotice.className = 'close-notice';
    closeNotice.setAttribute('role', 'alert');
    closeNotice.textContent = 'Your changes are not saved. Press Esc or right-click again to close.';
    document.body.appendChild(closeNotice);
    closeTimer = setTimeout(hideCloseNotice, 4000);
  }

  document.addEventListener('contextmenu', function(e) {
    e.preventDefault();
    requestClose();
  });

  // Going back to work withdraws the warning
  document.addEventListener('mousedown', function(e) { if (e.button === 0) hideCloseNotice(); }, true);

  document.addEventListener('keydown', function(e) {
    if (e.key !== 'Escape' || e.repeat) return;
    // In the format menu, Esc only closes the menu
    if (e.target && e.target.tagName === 'SELECT') { e.target.blur(); return; }
    e.preventDefault();
    requestClose();
  });

  // Keyboard shortcuts
  document.addEventListener('keydown', function(e) {
    if ((e.ctrlKey || e.metaKey) && e.key === 'z') {
      e.preventDefault();
      undo();
    }
  });
}

function showSignInRequired() {
  document.body.innerHTML = '';
  document.body.style.cssText = 'margin:0;display:flex;align-items:center;justify-content:center;height:100vh;background:#0f172a;color:#e2e8f0;font-family:system-ui,-apple-system,Segoe UI,sans-serif;text-align:center;';
  var box = document.createElement('div');
  var h = document.createElement('h1');
  h.textContent = 'Sign in required';
  h.style.cssText = 'font-size:22px;margin:0 0 8px;';
  var p = document.createElement('p');
  p.textContent = 'Please sign in from the extension popup to use the screenshot editor.';
  p.style.cssText = 'margin:0;color:#94a3b8;font-size:14px;';
  box.appendChild(h);
  box.appendChild(p);
  document.body.appendChild(box);
}

document.addEventListener('DOMContentLoaded', function() {
  Promise.resolve().then(function() { return SiteAuth.getSession(); }).then(function(session) {
    if (session) initEditor(); else showSignInRequired();
  }, function() {
    showSignInRequired();
  });
});
