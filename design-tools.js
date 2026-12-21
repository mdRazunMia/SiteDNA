// SiteDNA: pure helpers for colors, contrast, design-token export and SEO checks.
// Used by the popup (window.DesignTools) and by the unit tests (module.exports).
(function (root) {
  'use strict';

  // ---- Color parsing and conversion ----

  function clamp(v, lo, hi) { return Math.min(hi, Math.max(lo, v)); }

  // Accepts #rgb, #rgba, #rrggbb, #rrggbbaa, rgb()/rgba(), returns {r,g,b,a} (0-255, a 0-1) or null.
  function parseColor(input) {
    if (!input) return null;
    var s = String(input).trim().toLowerCase();
    var m;
    if ((m = s.match(/^#([0-9a-f]{3,8})$/))) {
      var h = m[1];
      if (h.length === 3 || h.length === 4) h = h.split('').map(function (c) { return c + c; }).join('');
      if (h.length !== 6 && h.length !== 8) return null;
      return {
        r: parseInt(h.slice(0, 2), 16),
        g: parseInt(h.slice(2, 4), 16),
        b: parseInt(h.slice(4, 6), 16),
        a: h.length === 8 ? Math.round(parseInt(h.slice(6, 8), 16) / 255 * 1000) / 1000 : 1
      };
    }
    if ((m = s.match(/^rgba?\(\s*([\d.]+)[\s,]+([\d.]+)[\s,]+([\d.]+)(?:[\s,/]+([\d.]+%?))?\s*\)$/))) {
      var a = 1;
      if (m[4] !== undefined) a = m[4].slice(-1) === '%' ? parseFloat(m[4]) / 100 : parseFloat(m[4]);
      return { r: clamp(Math.round(+m[1]), 0, 255), g: clamp(Math.round(+m[2]), 0, 255), b: clamp(Math.round(+m[3]), 0, 255), a: clamp(a, 0, 1) };
    }
    return null;
  }

  function hex2(n) { var v = clamp(Math.round(n), 0, 255); return (v < 16 ? '0' : '') + v.toString(16); }

  function toHex(c) { return '#' + hex2(c.r) + hex2(c.g) + hex2(c.b) + (c.a !== undefined && c.a < 1 ? hex2(c.a * 255) : ''); }

  function toRgbString(c) {
    return c.a !== undefined && c.a < 1
      ? 'rgba(' + c.r + ', ' + c.g + ', ' + c.b + ', ' + (Math.round(c.a * 100) / 100) + ')'
      : 'rgb(' + c.r + ', ' + c.g + ', ' + c.b + ')';
  }

  function rgbToHsl(c) {
    var r = c.r / 255, g = c.g / 255, b = c.b / 255;
    var max = Math.max(r, g, b), min = Math.min(r, g, b);
    var h = 0, s = 0, l = (max + min) / 2;
    if (max !== min) {
      var d = max - min;
      s = l > 0.5 ? d / (2 - max - min) : d / (max + min);
      if (max === r) h = (g - b) / d + (g < b ? 6 : 0);
      else if (max === g) h = (b - r) / d + 2;
      else h = (r - g) / d + 4;
      h *= 60;
    }
    return { h: Math.round(h), s: Math.round(s * 100), l: Math.round(l * 100) };
  }

  function hslToRgb(h, s, l) {
    s /= 100; l /= 100;
    var k = function (n) { return (n + h / 30) % 12; };
    var a = s * Math.min(l, 1 - l);
    var f = function (n) { return l - a * Math.max(-1, Math.min(k(n) - 3, Math.min(9 - k(n), 1))); };
    return { r: Math.round(f(0) * 255), g: Math.round(f(8) * 255), b: Math.round(f(4) * 255), a: 1 };
  }

  function toHslString(c) {
    var hsl = rgbToHsl(c);
    return 'hsl(' + hsl.h + ', ' + hsl.s + '%, ' + hsl.l + '%)';
  }

  function srgbToLinear(v) { v /= 255; return v <= 0.04045 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4); }
  function linearToSrgb(v) { var x = v <= 0.0031308 ? 12.92 * v : 1.055 * Math.pow(v, 1 / 2.4) - 0.055; return clamp(Math.round(x * 255), 0, 255); }

  function rgbToOklch(c) {
    var r = srgbToLinear(c.r), g = srgbToLinear(c.g), b = srgbToLinear(c.b);
    var l = Math.cbrt(0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b);
    var m = Math.cbrt(0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b);
    var s = Math.cbrt(0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b);
    var L = 0.2104542553 * l + 0.7936177850 * m - 0.0040720468 * s;
    var A = 1.9779984951 * l - 2.4285922050 * m + 0.4505937099 * s;
    var B = 0.0259040371 * l + 0.7827717662 * m - 0.8086757660 * s;
    var C = Math.sqrt(A * A + B * B);
    var H = Math.atan2(B, A) * 180 / Math.PI;
    if (H < 0) H += 360;
    return { l: L, c: C, h: C < 0.0001 ? 0 : H };
  }

  function oklchToRgb(L, C, H) {
    var hr = H * Math.PI / 180;
    var A = C * Math.cos(hr), B = C * Math.sin(hr);
    var l = Math.pow(L + 0.3963377774 * A + 0.2158037573 * B, 3);
    var m = Math.pow(L - 0.1055613458 * A - 0.0638541728 * B, 3);
    var s = Math.pow(L - 0.0894841775 * A - 1.2914855480 * B, 3);
    return {
      r: linearToSrgb(4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s),
      g: linearToSrgb(-1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s),
      b: linearToSrgb(-0.0041960863 * l - 0.7034186147 * m + 1.7076147010 * s),
      a: 1
    };
  }

  function toOklchString(c) {
    var o = rgbToOklch(c);
    return 'oklch(' + (Math.round(o.l * 1000) / 10) + '% ' + (Math.round(o.c * 1000) / 1000) + ' ' + Math.round(o.h) + ')';
  }

  // All copyable formats of one color.
  function colorFormats(input) {
    var c = parseColor(input);
    if (!c) return null;
    return { hex: toHex(c), rgb: toRgbString(c), hsl: toHslString(c), oklch: toOklchString(c) };
  }

  // Tailwind-style 50..950 scale around the given color (keeps its hue and chroma, varies lightness in OKLCH).
  var SHADE_STEPS = [50, 100, 200, 300, 400, 500, 600, 700, 800, 900, 950];
  var SHADE_LIGHTNESS = [0.97, 0.935, 0.885, 0.81, 0.71, 0.62, 0.53, 0.45, 0.38, 0.32, 0.24];

  function shadeScale(input) {
    var c = parseColor(input);
    if (!c) return [];
    var o = rgbToOklch(c);
    return SHADE_STEPS.map(function (step, i) {
      var L = SHADE_LIGHTNESS[i];
      // Very light and very dark shades cannot hold much chroma; reduce it so they stay in gamut
      var edge = Math.min(1, Math.min(L, 1 - L) / 0.25);
      var C = o.c * (0.35 + 0.65 * edge);
      return { step: step, hex: toHex(oklchToRgb(L, C, o.h)) };
    });
  }

  // ---- Contrast (WCAG 2.x) ----

  function relativeLuminance(c) {
    return 0.2126 * srgbToLinear(c.r) + 0.7152 * srgbToLinear(c.g) + 0.0722 * srgbToLinear(c.b);
  }

  // Composite a translucent color over an opaque background.
  function blend(fg, bg) {
    var a = fg.a === undefined ? 1 : fg.a;
    return { r: Math.round(fg.r * a + bg.r * (1 - a)), g: Math.round(fg.g * a + bg.g * (1 - a)), b: Math.round(fg.b * a + bg.b * (1 - a)), a: 1 };
  }

  function contrastRatio(fgInput, bgInput) {
    var fg = typeof fgInput === 'string' ? parseColor(fgInput) : fgInput;
    var bg = typeof bgInput === 'string' ? parseColor(bgInput) : bgInput;
    if (!fg || !bg) return null;
    if (bg.a !== undefined && bg.a < 1) bg = blend(bg, { r: 255, g: 255, b: 255 });
    if (fg.a !== undefined && fg.a < 1) fg = blend(fg, bg);
    var l1 = relativeLuminance(fg), l2 = relativeLuminance(bg);
    var hi = Math.max(l1, l2), lo = Math.min(l1, l2);
    return Math.round(((hi + 0.05) / (lo + 0.05)) * 100) / 100;
  }

  function wcagRating(ratio) {
    return {
      ratio: ratio,
      aaNormal: ratio >= 4.5,
      aaLarge: ratio >= 3,
      aaaNormal: ratio >= 7,
      aaaLarge: ratio >= 4.5,
      ui: ratio >= 3
    };
  }

  // Nearest text color (same hue) that reaches the target ratio against bg, by moving lightness.
  function suggestTextColor(fgInput, bgInput, target) {
    target = target || 4.5;
    var fg = parseColor(fgInput), bg = parseColor(bgInput);
    if (!fg || !bg) return null;
    if (contrastRatio(fg, bg) >= target) return toHex(fg);
    var o = rgbToOklch(fg);
    var bgLight = relativeLuminance(bg) > 0.18;
    var best = null;
    // Search toward darker (on light bg) or lighter (on dark bg) first, then the other way
    var dirs = bgLight ? [-1, 1] : [1, -1];
    for (var d = 0; d < dirs.length && !best; d++) {
      for (var i = 1; i <= 100; i++) {
        var L = clamp(o.l + dirs[d] * i * 0.01, 0, 1);
        var cand = oklchToRgb(L, o.c * (1 - i / 140), o.h);
        if (contrastRatio(cand, bg) >= target) { best = cand; break; }
        if (L === 0 || L === 1) break;
      }
    }
    return toHex(best || (bgLight ? { r: 0, g: 0, b: 0 } : { r: 255, g: 255, b: 255 }));
  }

  // ---- Design-token export ----

  function slug(s) {
    return String(s || '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '') || 'token';
  }

  function firstFamily(stack) {
    return String(stack || '').split(',')[0].replace(/["']/g, '').trim();
  }

  // Normalized token set from the Design tab's extracted data.
  function buildTokens(data) {
    data = data || {};
    var colors = {};
    var roleCount = {};
    (data.colors || []).forEach(function (c) {
      var p = parseColor(c.value);
      var value = p ? toHex(p) : c.value;
      var role = slug(c.role || 'color');
      roleCount[role] = (roleCount[role] || 0) + 1;
      colors[role + '-' + roleCount[role]] = value;
    });
    var fonts = {};
    var seenFonts = {};
    (data.fonts || []).forEach(function (f, i) {
      var name = firstFamily(f);
      if (!name || seenFonts[name]) return;
      seenFonts[name] = true;
      fonts[i === 0 ? 'primary' : (Object.keys(fonts).length === 1 ? 'secondary' : 'font-' + (Object.keys(fonts).length + 1))] = f;
    });
    var fontSizes = {};
    var sizes = [];
    (data.typography || []).forEach(function (t) {
      if (t.fontSize && sizes.indexOf(t.fontSize) === -1) sizes.push(t.fontSize);
    });
    sizes.sort(function (a, b) { return parseFloat(a) - parseFloat(b); });
    sizes.forEach(function (s, i) { fontSizes[String(i + 1)] = s; });
    var spacing = {};
    (data.spacing || []).forEach(function (s, i) { spacing[String(i + 1)] = s; });
    var radius = {};
    (data.radius || []).forEach(function (r, i) { radius[String(i + 1)] = r; });
    var shadows = {};
    (data.shadows || []).forEach(function (s, i) { shadows[String(i + 1)] = s; });
    return { color: colors, font: fonts, fontSize: fontSizes, spacing: spacing, radius: radius, shadow: shadows };
  }

  var CSS_PREFIX = { color: 'color', font: 'font', fontSize: 'font-size', spacing: 'space', radius: 'radius', shadow: 'shadow' };

  function toCssVariables(data, meta) {
    var t = buildTokens(data);
    var out = '/* Design tokens' + (meta && meta.url ? ' from ' + meta.url : '') + ' - generated by Design Scanner */\n:root {\n';
    Object.keys(CSS_PREFIX).forEach(function (group) {
      var keys = Object.keys(t[group]);
      if (!keys.length) return;
      out += '  /* ' + group + ' */\n';
      keys.forEach(function (k) { out += '  --' + CSS_PREFIX[group] + '-' + k + ': ' + t[group][k] + ';\n'; });
    });
    return out + '}\n';
  }

  function jsString(s) { return "'" + String(s).replace(/\\/g, '\\\\').replace(/'/g, "\\'") + "'"; }

  function jsObject(obj, indent) {
    var keys = Object.keys(obj);
    if (!keys.length) return '{}';
    var pad = new Array(indent + 1).join(' ');
    return '{\n' + keys.map(function (k) {
      var key = /^[a-z_$][a-z0-9_$]*$/i.test(k) ? k : jsString(k);
      var v = obj[k];
      return pad + '  ' + key + ': ' + (Array.isArray(v) ? '[' + v.map(jsString).join(', ') + ']' : jsString(v));
    }).join(',\n') + '\n' + pad + '}';
  }

  function toTailwindConfig(data, meta) {
    var t = buildTokens(data);
    var fontFamily = {};
    Object.keys(t.font).forEach(function (k) {
      fontFamily[k] = String(t.font[k]).split(',').map(function (f) { return f.replace(/["']/g, '').trim(); }).filter(Boolean);
    });
    return '// Tailwind CSS theme' + (meta && meta.url ? ' from ' + meta.url : '') + ' - generated by Design Scanner\n' +
      '/** @type {import(\'tailwindcss\').Config} */\n' +
      'module.exports = {\n' +
      '  theme: {\n' +
      '    extend: {\n' +
      '      colors: ' + jsObject(t.color, 6) + ',\n' +
      '      fontFamily: ' + jsObject(fontFamily, 6) + ',\n' +
      '      fontSize: ' + jsObject(t.fontSize, 6) + ',\n' +
      '      spacing: ' + jsObject(t.spacing, 6) + ',\n' +
      '      borderRadius: ' + jsObject(t.radius, 6) + ',\n' +
      '      boxShadow: ' + jsObject(t.shadow, 6) + '\n' +
      '    }\n' +
      '  }\n' +
      '};\n';
  }

  // W3C Design Tokens Community Group format.
  function toJsonTokens(data, meta) {
    var t = buildTokens(data);
    var types = { color: 'color', font: 'fontFamily', fontSize: 'dimension', spacing: 'dimension', radius: 'dimension', shadow: 'shadow' };
    var out = { $description: 'Design tokens' + (meta && meta.url ? ' from ' + meta.url : '') + ', generated by Design Scanner' };
    Object.keys(types).forEach(function (group) {
      var keys = Object.keys(t[group]);
      if (!keys.length) return;
      out[group] = {};
      keys.forEach(function (k) { out[group][k] = { $type: types[group], $value: t[group][k] }; });
    });
    return JSON.stringify(out, null, 2) + '\n';
  }

  // ---- SEO checks on data collected from the page ----

  function seoChecks(info) {
    info = info || {};
    var checks = [];
    function add(level, label, detail) { checks.push({ level: level, label: label, detail: detail || '' }); }
    var tl = (info.title || '').length;
    if (!tl) add('error', 'Title', 'Missing <title>');
    else if (tl < 30 || tl > 60) add('warn', 'Title', tl + ' characters (aim for 30 to 60)');
    else add('ok', 'Title', tl + ' characters');
    var dl = (info.description || '').length;
    if (!dl) add('error', 'Meta description', 'Missing');
    else if (dl < 70 || dl > 160) add('warn', 'Meta description', dl + ' characters (aim for 70 to 160)');
    else add('ok', 'Meta description', dl + ' characters');
    var h1 = (info.headings || []).filter(function (h) { return h.level === 1; }).length;
    if (!h1) add('error', 'H1 heading', 'No <h1> on the page');
    else if (h1 > 1) add('warn', 'H1 heading', h1 + ' <h1> elements (one is best)');
    else add('ok', 'H1 heading', 'One <h1>');
    var skipped = false;
    var prev = 0;
    (info.headings || []).forEach(function (h) { if (prev && h.level > prev + 1) skipped = true; prev = h.level; });
    add(skipped ? 'warn' : 'ok', 'Heading order', skipped ? 'Some heading levels are skipped' : 'No skipped levels');
    add(info.canonical ? 'ok' : 'warn', 'Canonical URL', info.canonical || 'Missing');
    add(info.lang ? 'ok' : 'warn', 'Language', info.lang ? 'lang="' + info.lang + '"' : 'No lang on <html>');
    add(info.viewport ? 'ok' : 'error', 'Mobile viewport', info.viewport ? 'Set' : 'Missing <meta name="viewport">');
    var robots = (info.robots || '').toLowerCase();
    add(robots.indexOf('noindex') !== -1 ? 'warn' : 'ok', 'Indexing', robots ? 'robots: ' + info.robots : 'Indexable');
    var og = info.og || {};
    var ogMissing = ['og:title', 'og:description', 'og:image'].filter(function (k) { return !og[k]; });
    add(ogMissing.length ? 'warn' : 'ok', 'Open Graph', ogMissing.length ? 'Missing ' + ogMissing.join(', ') : 'Title, description and image set');
    var tw = info.twitter || {};
    add(tw['twitter:card'] ? 'ok' : 'warn', 'Twitter card', tw['twitter:card'] || 'Missing twitter:card');
    var imgs = info.images || { total: 0, missingAlt: 0 };
    add(imgs.missingAlt ? 'warn' : 'ok', 'Image alt text', imgs.missingAlt ? imgs.missingAlt + ' of ' + imgs.total + ' images have no alt' : 'All ' + imgs.total + ' images have alt');
    add((info.schemaTypes || []).length ? 'ok' : 'warn', 'Structured data', (info.schemaTypes || []).length ? info.schemaTypes.join(', ') : 'No JSON-LD found');
    add(info.favicon ? 'ok' : 'warn', 'Favicon', info.favicon ? 'Found' : 'No <link rel="icon">');
    return checks;
  }

  var api = {
    parseColor: parseColor,
    toHex: toHex,
    colorFormats: colorFormats,
    rgbToHsl: rgbToHsl,
    hslToRgb: hslToRgb,
    rgbToOklch: rgbToOklch,
    oklchToRgb: oklchToRgb,
    shadeScale: shadeScale,
    contrastRatio: contrastRatio,
    wcagRating: wcagRating,
    suggestTextColor: suggestTextColor,
    buildTokens: buildTokens,
    toCssVariables: toCssVariables,
    toTailwindConfig: toTailwindConfig,
    toJsonTokens: toJsonTokens,
    seoChecks: seoChecks
  };

  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.DesignTools = api;
})(typeof globalThis !== 'undefined' ? globalThis : this);
