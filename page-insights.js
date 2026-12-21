// SiteDNA page insights (content script, loaded after insights-core.js and page-tools.js, before content.js).
// Motion inspector (animations and transitions), font files on the page, and performance data
// (Core Web Vitals, page weight, image problems). Messages use the "pi:" prefix.
(function (root) {
  'use strict';
  if (root.dsaPageInsights) return; // already loaded in this page
  var IC = root.InsightsCore;
  var api = {};
  root.dsaPageInsights = api;

  var Z = '2147483646';

  function describe(node) {
    if (!node || !node.tagName) return '(unknown)';
    var s = node.tagName.toLowerCase();
    if (node.id) s += '#' + node.id;
    else if (node.classList && node.classList.length) s += '.' + Array.prototype.slice.call(node.classList, 0, 2).join('.');
    return s;
  }

  function isOurs(node) {
    return !!(node && node.closest && node.closest('[id^="sdna-"],[id^="dsa-"]'));
  }

  // ---- highlight elements on the page ----

  var hl = null, hlTimer = null;
  function highlight(list, label) {
    if (hl) { hl.remove(); hl = null; }
    clearTimeout(hlTimer);
    list = (list || []).filter(function (n) { return n && n.isConnected; }).slice(0, 200);
    if (!list.length) return 0;
    hl = document.createElement('div');
    hl.id = 'sdna-insights-highlight';
    hl.style.cssText = 'position:absolute;left:0;top:0;width:0;height:0;z-index:' + Z + ';pointer-events:none;';
    list.forEach(function (n, i) {
      var r = n.getBoundingClientRect();
      var b = document.createElement('div');
      b.style.cssText = 'position:absolute;box-sizing:border-box;border:2px solid #7c3aed;background:rgba(124,58,237,.12);border-radius:3px;left:' +
        (r.left + scrollX) + 'px;top:' + (r.top + scrollY) + 'px;width:' + Math.max(r.width, 4) + 'px;height:' + Math.max(r.height, 4) + 'px;';
      var badge = document.createElement('div');
      badge.style.cssText = 'position:absolute;left:-2px;top:-18px;background:#7c3aed;color:#fff;font:700 10px/16px system-ui,sans-serif;padding:0 5px;border-radius:4px;white-space:nowrap;';
      badge.textContent = label && i === 0 ? label : String(i + 1);
      b.appendChild(badge);
      hl.appendChild(b);
    });
    document.documentElement.appendChild(hl);
    var first = list[0].getBoundingClientRect();
    window.scrollTo({ top: Math.max(0, first.top + scrollY - 120), behavior: 'smooth' });
    hlTimer = setTimeout(function () { if (hl) { hl.remove(); hl = null; } }, 12000);
    return list.length;
  }

  // ---- stylesheets ----

  // Calls fn(rule, sheetHref) for every rule we can read; returns the URLs of stylesheets we can't (cross-origin).
  function walkRules(fn) {
    var blocked = [];
    function walkList(rules, href, depth) {
      if (!rules || depth > 6) return;
      for (var i = 0; i < rules.length; i++) {
        var r = rules[i];
        if (r.type === 3 /* IMPORT */) {
          walkSheet(r.styleSheet, depth + 1, r.href ? new URL(r.href, href || document.baseURI).href : null);
        } else {
          fn(r, href);
          if (r.cssRules && r.type !== 7 /* KEYFRAMES */) walkList(r.cssRules, href, depth + 1);
        }
      }
    }
    function walkSheet(sheet, depth, fallbackHref) {
      if (!sheet) { if (fallbackHref) blocked.push(fallbackHref); return; }
      var rules;
      try { rules = sheet.cssRules; } catch (e) { rules = null; }
      var href = sheet.href || fallbackHref || document.baseURI;
      if (!rules) { if (sheet.href || fallbackHref) blocked.push(sheet.href || fallbackHref); return; }
      walkList(rules, href, depth);
    }
    for (var i = 0; i < document.styleSheets.length; i++) walkSheet(document.styleSheets[i], 0, null);
    try { (document.adoptedStyleSheets || []).forEach(function (s) { walkSheet(s, 0, null); }); } catch (e) {}
    return blocked.filter(function (u, i, a) { return u && a.indexOf(u) === i; });
  }

  function styleProps(style) {
    var props = {};
    for (var i = 0; i < style.length; i++) {
      var k = style[i];
      props[k] = style.getPropertyValue(k).trim();
    }
    return props;
  }

  function keyframesMap() {
    var map = {};
    walkRules(function (r) {
      if (r.type !== 7 /* KEYFRAMES */ || map[r.name]) return;
      var frames = [];
      for (var i = 0; i < r.cssRules.length; i++) {
        var kr = r.cssRules[i];
        var props = styleProps(kr.style);
        String(kr.keyText).split(',').forEach(function (k) {
          k = k.trim();
          var off = k === 'from' ? 0 : k === 'to' ? 1 : parseFloat(k) / 100;
          if (!isNaN(off)) frames.push({ offset: off, props: props });
        });
      }
      frames.sort(function (a, b) { return a.offset - b.offset; });
      map[r.name] = frames;
    });
    return map;
  }

  // ================= MOTION =================

  var motion = { items: [], registry: [], rate: 1, listening: false };

  function splitList(v) {
    var out = [], depth = 0, cur = '';
    String(v || '').split('').forEach(function (ch) {
      if (ch === '(') depth++;
      if (ch === ')') depth--;
      if (ch === ',' && !depth) { out.push(cur.trim()); cur = ''; } else cur += ch;
    });
    if (cur.trim()) out.push(cur.trim());
    return out;
  }

  function timeToMs(v) {
    v = String(v || '0s').trim();
    var n = parseFloat(v);
    if (isNaN(n)) return 0;
    return /ms$/.test(v) ? n : n * 1000;
  }

  function at(list, i) { return list.length ? list[i % list.length] : ''; }

  function framesFromEffect(effect) {
    try {
      return effect.getKeyframes().map(function (k) {
        var props = {};
        Object.keys(k).forEach(function (p) {
          if (p === 'offset' || p === 'computedOffset' || p === 'easing' || p === 'composite') return;
          if (k[p] !== undefined && k[p] !== null && k[p] !== '') props[IC.kebab(p)] = String(k[p]);
        });
        return { offset: k.computedOffset !== undefined ? k.computedOffset : (k.offset || 0), props: props };
      });
    } catch (e) { return []; }
  }

  function collectMotion() {
    var kfMap = keyframesMap();
    var groups = {}, order = [];
    var usedNames = {};
    var live = new WeakMap(); // element -> names of its live animations

    function add(key, data, element, anim) {
      if (!groups[key]) { groups[key] = { data: data, els: [], anims: [] }; order.push(key); }
      var g = groups[key];
      if (element && g.els.indexOf(element) === -1 && g.els.length < 300) g.els.push(element);
      if (anim && g.anims.length < 300) g.anims.push(anim);
    }

    var anims = [];
    try { anims = document.getAnimations ? document.getAnimations() : []; } catch (e) { anims = []; }
    anims.forEach(function (a) {
      var eff = a.effect;
      if (!eff || !eff.getTiming) return;
      var target = eff.target;
      if (target && isOurs(target)) return;
      var t = eff.getTiming();
      var duration = typeof t.duration === 'number' ? t.duration : 0;
      var iterations = t.iterations === Infinity ? 'infinite' : t.iterations;
      if (a.animationName !== undefined) {
        var name = a.animationName;
        usedNames[name] = 1;
        var easing = t.easing;
        if (target && target.nodeType === 1) {
          try {
            var cs = getComputedStyle(target, eff.pseudoElement || null);
            var names = splitList(cs.animationName);
            var idx = Math.max(0, names.indexOf(name));
            easing = at(splitList(cs.animationTimingFunction), idx) || easing;
          } catch (e) {}
          if (!live.has(target)) live.set(target, {});
          live.get(target)[name] = 1;
        }
        var data = { type: 'animation', name: name, duration: duration, delay: t.delay || 0, easing: easing, iterations: iterations,
          direction: t.direction, fill: t.fill, state: a.playState, pseudo: eff.pseudoElement || '', frames: kfMap[name] || framesFromEffect(eff) };
        add(['a', name, duration, t.delay, easing, iterations].join('|'), data, target, a);
      } else if (a.transitionProperty !== undefined) {
        var tdata = { type: 'transition', property: a.transitionProperty, duration: duration, delay: t.delay || 0, easing: t.easing, state: a.playState };
        add(['t', a.transitionProperty, duration, t.delay, t.easing].join('|'), tdata, target, a);
      } else {
        var sdata = { type: 'script', name: a.id || 'Web Animation', duration: duration, delay: t.delay || 0, easing: t.easing, iterations: iterations,
          direction: t.direction, fill: t.fill, state: a.playState, frames: framesFromEffect(eff) };
        add(['s', a.id, duration, t.delay, t.easing, describe(target)].join('|'), sdata, target, a);
      }
    });

    // Transitions and animations declared in CSS but not running right now (hover effects, finished intros)
    var all = document.querySelectorAll('body *');
    var limit = Math.min(all.length, 5000);
    for (var i = 0; i < limit; i++) {
      var n = all[i];
      if (isOurs(n)) continue;
      var cs2;
      try { cs2 = getComputedStyle(n); } catch (e) { continue; }
      var td = cs2.transitionDuration;
      if (td && td !== '0s') {
        var props = splitList(cs2.transitionProperty), durs = splitList(td), dels = splitList(cs2.transitionDelay), eases = splitList(cs2.transitionTimingFunction);
        for (var p = 0; p < props.length; p++) {
          var d = timeToMs(at(durs, p));
          if (!d || props[p] === 'none') continue;
          var de = timeToMs(at(dels, p)), ea = at(eases, p);
          add(['t', props[p], d, de, ea].join('|'), { type: 'transition', property: props[p], duration: d, delay: de, easing: ea, state: 'idle' }, n, null);
        }
      }
      var an = cs2.animationName;
      if (an && an !== 'none') {
        var names2 = splitList(an), adurs = splitList(cs2.animationDuration), adels = splitList(cs2.animationDelay),
          aeases = splitList(cs2.animationTimingFunction), aiters = splitList(cs2.animationIterationCount),
          adirs = splitList(cs2.animationDirection), afills = splitList(cs2.animationFillMode);
        for (var q = 0; q < names2.length; q++) {
          var nm = names2[q];
          if (nm === 'none') continue;
          usedNames[nm] = 1;
          if (live.has(n) && live.get(n)[nm]) continue;
          var ad = timeToMs(at(adurs, q)), adl = timeToMs(at(adels, q)), ae = at(aeases, q), ai = at(aiters, q);
          ai = ai === 'infinite' ? 'infinite' : (parseFloat(ai) || 1);
          add(['a', nm, ad, adl, ae, ai].join('|'), { type: 'animation', name: nm, duration: ad, delay: adl, easing: ae, iterations: ai,
            direction: at(adirs, q), fill: at(afills, q), state: 'finished', frames: kfMap[nm] || [] }, n, null);
        }
      }
    }

    // @keyframes defined in CSS that nothing uses on this page
    Object.keys(kfMap).forEach(function (nm) {
      if (usedNames[nm]) return;
      add('k|' + nm, { type: 'keyframes', name: nm, duration: 0, delay: 0, easing: '', state: 'unused', frames: kfMap[nm] }, null, null);
    });

    motion.registry = [];
    motion.items = order.map(function (key, i) {
      var g = groups[key];
      var d = g.data;
      // An animation group can mix live and finished entries: prefer live state.
      if (g.anims.length && d.state === 'finished') d.state = g.anims[0].playState;
      motion.registry[i] = { els: g.els, anims: g.anims, data: d };
      var item = {};
      Object.keys(d).forEach(function (k) { item[k] = d[k]; });
      item.id = i;
      item.count = g.els.length;
      item.selector = g.els.length ? describe(g.els[0]) + (d.pseudo ? d.pseudo : '') : '';
      item.canReplay = d.type !== 'transition' && d.type !== 'keyframes' && (g.anims.length > 0 || (g.els.length > 0 && (d.frames || []).length > 0));
      if (d.duration === Infinity) item.duration = 0;
      return item;
    });

    // live first, then by how many elements use it
    var rank = { running: 0, paused: 1, finished: 2, idle: 3, unused: 4 };
    motion.items.sort(function (a, b) {
      var ra = rank[a.state] !== undefined ? rank[a.state] : 2, rb = rank[b.state] !== undefined ? rank[b.state] : 2;
      return ra - rb || b.count - a.count;
    });
    return { items: motion.items.slice(0, 400), total: motion.items.length, rate: motion.rate, paused: motion.paused || false };
  }

  function replay(id) {
    var reg = motion.registry[id];
    if (!reg) return 0;
    var count = 0;
    if (reg.anims.length) {
      reg.anims.slice(0, 100).forEach(function (a) {
        try { a.cancel(); a.playbackRate = motion.rate; a.play(); count++; } catch (e) {}
      });
      if (count) return count;
    }
    var d = reg.data;
    if (!d.frames || !d.frames.length) return 0;
    var frames = d.frames.map(function (f) {
      var o = { offset: f.offset };
      Object.keys(f.props).forEach(function (k) {
        if (k === 'animation-timing-function') { o.easing = f.props[k]; return; }
        o[k.replace(/-([a-z])/g, function (m, c) { return c.toUpperCase(); })] = f.props[k];
      });
      return o;
    });
    reg.els.slice(0, 30).forEach(function (el) {
      try {
        var a = el.animate(frames, {
          duration: d.duration || 600, delay: d.delay || 0, easing: d.easing || 'ease',
          iterations: d.iterations === 'infinite' ? 3 : Math.min(d.iterations || 1, 3), direction: d.direction || 'normal'
        });
        a.playbackRate = motion.rate;
        count++;
      } catch (e) {}
    });
    return count;
  }

  function applyRate(a) { try { a.playbackRate = motion.rate; if (motion.paused) a.pause(); } catch (e) {} }

  function onNewAnimation(e) {
    if (motion.rate === 1 && !motion.paused) return;
    var t = e.target;
    if (!t || !t.getAnimations) return;
    try { t.getAnimations().forEach(applyRate); } catch (err) {}
  }

  function control(cmd) {
    if (cmd === 'pause') motion.paused = true;
    if (cmd === 'slow') { motion.paused = false; motion.rate = 0.25; }
    if (cmd === 'resume') { motion.paused = false; motion.rate = 1; }
    if (!motion.listening && (motion.paused || motion.rate !== 1)) {
      motion.listening = true;
      ['animationstart', 'transitionrun'].forEach(function (t) { document.addEventListener(t, onNewAnimation, true); });
    }
    var n = 0;
    try {
      document.getAnimations().forEach(function (a) {
        try {
          a.playbackRate = motion.rate;
          if (motion.paused) a.pause();
          else if (a.playState === 'paused') a.play();
          n++;
        } catch (e) {}
      });
    } catch (e) {}
    return { count: n, rate: motion.rate, paused: !!motion.paused };
  }

  // ================= FONTS =================

  function collectFonts() {
    var faces = [];
    var blocked = walkRules(function (r, href) {
      if (r.type !== 5 /* FONT_FACE */) return;
      faces = faces.concat(IC.parseFontFaces(r.cssText, href || document.baseURI));
    });
    var loaded = [];
    try {
      document.fonts.forEach(function (f) {
        loaded.push({ family: String(f.family).replace(/^['"]|['"]$/g, ''), weight: String(f.weight), style: String(f.style), status: f.status });
      });
    } catch (e) {}
    var usage = {};
    var all = document.querySelectorAll('body, body *');
    var limit = Math.min(all.length, 4000);
    for (var i = 0; i < limit; i++) {
      var n = all[i];
      if (isOurs(n) || !n.firstChild) continue;
      var hasText = false;
      for (var c = n.firstChild; c; c = c.nextSibling) { if (c.nodeType === 3 && c.nodeValue.trim()) { hasText = true; break; } }
      if (!hasText && n.tagName !== 'I' && n.tagName !== 'SPAN') continue;
      var fam;
      try { fam = splitList(getComputedStyle(n).fontFamily); } catch (e) { continue; }
      fam.forEach(function (f, idx) {
        var k = f.replace(/^['"]|['"]$/g, '').toLowerCase();
        if (!usage[k]) usage[k] = { primary: 0, any: 0 };
        usage[k].any++;
        if (idx === 0) usage[k].primary++;
      });
    }
    return { faces: faces, blocked: blocked, loaded: loaded, usage: usage, base: document.baseURI };
  }

  // ================= PERFORMANCE =================

  var perf = { lcp: null, lcpEl: null, shifts: [], interactions: {}, fcp: null, observing: false };

  function observe(type, cb, extra) {
    try {
      var po = new PerformanceObserver(function (list) { list.getEntries().forEach(cb); });
      var opts = { type: type, buffered: true };
      Object.keys(extra || {}).forEach(function (k) { opts[k] = extra[k]; });
      po.observe(opts);
    } catch (e) { /* not supported */ }
  }

  function startObservers() {
    if (perf.observing || typeof PerformanceObserver === 'undefined') return;
    perf.observing = true;
    observe('largest-contentful-paint', function (e) { perf.lcp = e.renderTime || e.loadTime || e.startTime; perf.lcpEl = e.element || perf.lcpEl; perf.lcpUrl = e.url || ''; });
    observe('layout-shift', function (e) { perf.shifts.push({ value: e.value, startTime: e.startTime, hadRecentInput: e.hadRecentInput }); });
    observe('event', function (e) { if (e.interactionId) perf.interactions[e.interactionId] = Math.max(perf.interactions[e.interactionId] || 0, e.duration); }, { durationThreshold: 16 });
    observe('first-input', function (e) { var id = e.interactionId || 'first'; perf.interactions[id] = Math.max(perf.interactions[id] || 0, e.duration); });
    observe('paint', function (e) { if (e.name === 'first-contentful-paint') perf.fcp = e.startTime; });
  }

  var imageRegistry = [];

  function collectPerf() {
    startObservers();
    var nav = (performance.getEntriesByType('navigation') || [])[0];
    if (perf.fcp === null) {
      var p = (performance.getEntriesByType('paint') || []).filter(function (x) { return x.name === 'first-contentful-paint'; })[0];
      if (p) perf.fcp = p.startTime;
    }
    var interactions = Object.keys(perf.interactions).map(function (k) { return perf.interactions[k]; });
    var metrics = {
      lcp: perf.lcp,
      cls: IC.computeCls(perf.shifts),
      inp: IC.computeInp(interactions),
      fcp: perf.fcp,
      ttfb: nav ? Math.max(0, nav.responseStart - (nav.activationStart || 0)) : null,
      load: nav && nav.loadEventEnd ? nav.loadEventEnd : null,
      domContentLoaded: nav ? nav.domContentLoadedEventEnd : null,
      interactions: interactions.length
    };

    var entries = (performance.getEntriesByType('resource') || []).map(function (e) {
      return { name: e.name, initiatorType: e.initiatorType, transferSize: e.transferSize || 0, encodedBodySize: e.encodedBodySize || 0 };
    });
    if (nav) entries.unshift({ name: nav.name, initiatorType: 'navigation', transferSize: nav.transferSize || 0, encodedBodySize: nav.encodedBodySize || 0 });
    var sizeByUrl = {};
    entries.forEach(function (e) { var s = e.encodedBodySize || e.transferSize; if (s) sizeByUrl[e.name] = s; });

    imageRegistry = [];
    var images = [], totalImages = 0;
    var dpr = window.devicePixelRatio || 1;
    var vh = window.innerHeight;
    Array.prototype.forEach.call(document.images, function (img) {
      if (isOurs(img)) return;
      var r = img.getBoundingClientRect();
      if (r.width < 2 || r.height < 2) return;
      var cs = getComputedStyle(img);
      if (cs.visibility === 'hidden' || cs.display === 'none') return;
      totalImages++;
      var src = img.currentSrc || img.src || '';
      var hasDims = (img.hasAttribute('width') && img.hasAttribute('height')) ||
        (cs.aspectRatio && cs.aspectRatio !== 'auto') ||
        (img.style.width && img.style.height);
      var info = {
        src: src,
        naturalWidth: img.naturalWidth,
        naturalHeight: img.naturalHeight,
        renderedWidth: r.width,
        renderedHeight: r.height,
        dpr: dpr,
        loading: (img.getAttribute('loading') || '').toLowerCase(),
        hasDimensions: !!hasDims,
        offscreen: (r.top + scrollY) > vh * 1.2,
        bytes: sizeByUrl[src] || 0
      };
      var issues = IC.imageIssues(info);
      if (!issues.length) return;
      info.id = imageRegistry.length;
      imageRegistry.push(img);
      info.issues = issues;
      info.alt = (img.getAttribute('alt') || '').slice(0, 80);
      if (images.length < 300) images.push(info);
    });

    return {
      url: location.href,
      metrics: metrics,
      lcpElement: perf.lcpEl ? describe(perf.lcpEl) : '',
      lcpUrl: perf.lcpUrl || '',
      entries: entries,
      images: images,
      totalImages: totalImages,
      sinceLoad: Math.round(performance.now())
    };
  }

  startObservers();

  // ---- messages ----

  chrome.runtime.onMessage.addListener(function (req, sender, sendResponse) {
    if (!req || typeof req.action !== 'string' || req.action.indexOf('pi:') !== 0) return false;
    try {
      switch (req.action) {
        case 'pi:motion': sendResponse({ success: true, data: collectMotion() }); break;
        case 'pi:motionShow':
          var reg = motion.registry[req.id];
          sendResponse({ success: true, count: reg ? highlight(reg.els, reg.data.name || reg.data.property) : 0 });
          break;
        case 'pi:motionReplay': sendResponse({ success: true, count: replay(req.id) }); break;
        case 'pi:motionControl': sendResponse({ success: true, data: control(req.cmd) }); break;
        case 'pi:fonts': sendResponse({ success: true, data: collectFonts() }); break;
        case 'pi:perf': sendResponse({ success: true, data: collectPerf() }); break;
        case 'pi:showImages':
          var els = (req.ids || []).map(function (i) { return imageRegistry[i]; });
          sendResponse({ success: true, count: highlight(els) });
          break;
        case 'pi:showLcp': sendResponse({ success: true, count: perf.lcpEl ? highlight([perf.lcpEl], 'LCP') : 0 }); break;
        default: sendResponse({ success: false, error: 'Unknown action' });
      }
    } catch (err) {
      sendResponse({ success: false, error: err.message });
    }
    return false;
  });

  api.collectMotion = collectMotion;
  api.collectFonts = collectFonts;
  api.collectPerf = collectPerf;
  api.control = control;
  api.replay = replay;
})(typeof globalThis !== 'undefined' ? globalThis : this);
