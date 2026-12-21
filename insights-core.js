// SiteDNA: pure helpers for the Motion inspector, Font downloader and Performance report.
// Used by the content script (page-insights.js), the popup (window.InsightsCore) and the unit tests (module.exports).
(function (root) {
  'use strict';

  // ================= shared =================

  function formatBytes(n) {
    if (n === null || n === undefined || isNaN(n)) return '?';
    if (n < 1024) return Math.round(n) + ' B';
    if (n < 1024 * 1024) return (n / 1024).toFixed(n < 10240 ? 1 : 0) + ' KB';
    return (n / 1024 / 1024).toFixed(n < 10 * 1024 * 1024 ? 2 : 1) + ' MB';
  }

  function formatMs(ms) {
    if (ms === null || ms === undefined || isNaN(ms)) return '?';
    if (ms === Infinity) return 'infinite';
    if (ms < 1000) return Math.round(ms) + 'ms';
    return (Math.round(ms / 10) / 100).toString() + 's';
  }

  // ================= MOTION =================

  var EASINGS = {
    linear: [0, 0, 1, 1],
    ease: [0.25, 0.1, 0.25, 1],
    'ease-in': [0.42, 0, 1, 1],
    'ease-out': [0, 0, 0.58, 1],
    'ease-in-out': [0.42, 0, 0.58, 1]
  };

  // Returns { kind: 'bezier', points: [x1,y1,x2,y2] } | { kind: 'steps', steps: n, position } | { kind: 'other' }, always with label.
  function parseEasing(input) {
    var s = String(input || 'ease').trim().toLowerCase();
    if (EASINGS[s]) return { kind: 'bezier', points: EASINGS[s].slice(), label: s };
    var m = s.match(/^cubic-bezier\(\s*([-\d.e]+)\s*,\s*([-\d.e]+)\s*,\s*([-\d.e]+)\s*,\s*([-\d.e]+)\s*\)$/);
    if (m) return { kind: 'bezier', points: [+m[1], +m[2], +m[3], +m[4]], label: s };
    if (s === 'step-start') return { kind: 'steps', steps: 1, position: 'start', label: s };
    if (s === 'step-end') return { kind: 'steps', steps: 1, position: 'end', label: s };
    m = s.match(/^steps\(\s*(\d+)\s*(?:,\s*([a-z-]+))?\s*\)$/);
    if (m) return { kind: 'steps', steps: +m[1], position: m[2] || 'end', label: s };
    return { kind: 'other', label: s };
  }

  // SVG path (in a w x h box, y grows down) that draws the easing curve.
  function easingPath(input, w, h) {
    var e = typeof input === 'string' ? parseEasing(input) : input;
    w = w || 40; h = h || 24;
    function X(v) { return Math.round(v * w * 10) / 10; }
    function Y(v) { return Math.round((1 - v) * h * 10) / 10; }
    if (e.kind === 'bezier') {
      var p = e.points;
      return 'M0,' + h + ' C' + X(p[0]) + ',' + Y(p[1]) + ' ' + X(p[2]) + ',' + Y(p[3]) + ' ' + w + ',0';
    }
    if (e.kind === 'steps') {
      var n = Math.max(1, e.steps), d = 'M0,' + h, startJump = e.position === 'start' || e.position === 'jump-start';
      for (var i = 0; i < n; i++) {
        var x0 = X(i / n), x1 = X((i + 1) / n);
        var level = Y((i + (startJump ? 1 : 0)) / n);
        d += ' L' + x0 + ',' + level + ' L' + x1 + ',' + level;
      }
      return d + ' L' + w + ',0';
    }
    return 'M0,' + h + ' L' + w + ',0';
  }

  function kebab(prop) {
    if (prop === 'cssFloat') return 'float';
    return String(prop).replace(/[A-Z]/g, function (c) { return '-' + c.toLowerCase(); });
  }

  function pct(offset) {
    var v = Math.round(offset * 10000) / 100;
    return v + '%';
  }

  // frames: [{ offset: 0..1, props: { opacity: '0', transform: '...' } }] (props may be camelCase)
  function keyframesCss(name, frames) {
    var lines = ['@keyframes ' + name + ' {'];
    (frames || []).forEach(function (f) {
      var decl = Object.keys(f.props || {}).map(function (k) { return kebab(k) + ': ' + f.props[k] + ';'; }).join(' ');
      lines.push('  ' + pct(f.offset) + ' { ' + decl + ' }');
    });
    lines.push('}');
    return lines.join('\n');
  }

  // item: { type: 'animation'|'transition', name, property, duration, delay, easing, iterations, direction, fill }
  function motionDeclaration(item) {
    var dur = (Math.round(item.duration || 0) / 1000) + 's';
    var delay = (Math.round(item.delay || 0) / 1000) + 's';
    if (item.type === 'transition') {
      return 'transition: ' + (item.property || 'all') + ' ' + dur + ' ' + (item.easing || 'ease') + (item.delay ? ' ' + delay : '') + ';';
    }
    var it = item.iterations === Infinity || item.iterations === 'infinite' ? 'infinite' : (item.iterations === undefined ? 1 : item.iterations);
    var parts = [item.name || 'none', dur, item.easing || 'ease', delay, it];
    if (item.direction && item.direction !== 'normal') parts.push(item.direction);
    if (item.fill && item.fill !== 'none' && item.fill !== 'auto') parts.push(item.fill);
    return 'animation: ' + parts.join(' ') + ';';
  }

  // CSS for one item: its rule plus (for animations) its @keyframes block.
  function motionCss(item) {
    var out = [];
    if (item.type === 'animation' && item.frames && item.frames.length) out.push(keyframesCss(item.name, item.frames));
    if (item.type === 'keyframes') return keyframesCss(item.name, item.frames || []);
    out.push((item.selector || '.element') + ' {\n  ' + motionDeclaration(item) + '\n}');
    return out.join('\n\n');
  }

  // All items as one stylesheet; each @keyframes is written once.
  function motionStylesheet(items) {
    var seen = {}, kf = [], rules = [];
    (items || []).forEach(function (it) {
      if ((it.type === 'animation' || it.type === 'keyframes') && it.name && it.frames && it.frames.length && !seen[it.name]) {
        seen[it.name] = 1;
        kf.push(keyframesCss(it.name, it.frames));
      }
      if (it.type !== 'keyframes') rules.push((it.selector || '.element') + ' {\n  ' + motionDeclaration(it) + '\n}');
    });
    return kf.concat(rules).join('\n\n');
  }

  // Durations and easings used on the page, most common first (motion tokens).
  function motionTokens(items) {
    var d = {}, e = {};
    (items || []).forEach(function (it) {
      if (it.type === 'keyframes') return;
      if (it.duration > 0) { var k = formatMs(it.duration); d[k] = (d[k] || 0) + (it.count || 1); }
      if (it.easing) e[it.easing] = (e[it.easing] || 0) + (it.count || 1);
    });
    function sorted(o) { return Object.keys(o).sort(function (a, b) { return o[b] - o[a]; }).map(function (k) { return { value: k, count: o[k] }; }); }
    return { durations: sorted(d), easings: sorted(e) };
  }

  // ================= FONTS =================

  var GENERIC = { 'serif': 1, 'sans-serif': 1, 'monospace': 1, 'cursive': 1, 'fantasy': 1, 'system-ui': 1, 'ui-sans-serif': 1, 'ui-serif': 1, 'ui-monospace': 1, 'ui-rounded': 1, '-apple-system': 1, 'blinkmacsystemfont': 1, 'emoji': 1, 'math': 1, 'fangsong': 1, 'inherit': 1, 'initial': 1 };

  // Fonts that ship with Windows or macOS: nothing to download.
  var SYSTEM = ['arial', 'helvetica', 'times new roman', 'times', 'georgia', 'verdana', 'tahoma', 'trebuchet ms', 'courier new', 'courier',
    'segoe ui', 'calibri', 'cambria', 'consolas', 'sf pro', 'sf pro text', 'sf pro display', 'sf mono', 'menlo', 'monaco', 'lucida grande',
    'apple color emoji', 'segoe ui emoji', 'segoe ui symbol', 'noto color emoji', 'impact', 'palatino', 'garamond', 'book antiqua',
    'lucida console', 'candara', 'franklin gothic medium', 'century gothic', 'gill sans', 'optima', 'avenir next'];

  // Popular free Google Fonts (lower case). A font loaded from fonts.gstatic.com counts too.
  var GOOGLE = ['inter', 'roboto', 'open sans', 'lato', 'montserrat', 'poppins', 'raleway', 'nunito', 'nunito sans', 'oswald', 'source sans pro',
    'source sans 3', 'source serif pro', 'source serif 4', 'source code pro', 'pt sans', 'pt serif', 'merriweather', 'playfair display', 'ubuntu', 'rubik', 'work sans',
    'noto sans', 'noto serif', 'mulish', 'fira sans', 'fira code', 'quicksand', 'barlow', 'manrope', 'dm sans', 'dm serif display', 'karla',
    'ibm plex sans', 'ibm plex serif', 'ibm plex mono', 'heebo', 'libre baskerville', 'libre franklin', 'josefin sans', 'archivo', 'cabin',
    'bitter', 'arimo', 'tinos', 'cousine', 'figtree', 'plus jakarta sans', 'outfit', 'space grotesk', 'space mono', 'jetbrains mono',
    'lexend', 'sora', 'urbanist', 'epilogue', 'be vietnam pro', 'red hat display', 'red hat text', 'public sans', 'jost', 'eb garamond',
    'cormorant garamond', 'crimson text', 'crimson pro', 'lora', 'spectral', 'zilla slab', 'roboto slab', 'roboto mono', 'roboto condensed',
    'roboto flex', 'inconsolata', 'oxygen', 'hind', 'asap', 'overpass', 'exo 2', 'titillium web', 'kanit', 'prompt', 'sarabun', 'cairo',
    'tajawal', 'almarai', 'hind siliguri', 'noto sans bengali', 'baloo da 2', 'mukta', 'teko', 'bebas neue', 'anton', 'archivo black', 'abril fatface',
    'dancing script', 'pacifico', 'caveat', 'satisfy', 'lobster', 'comfortaa', 'varela round', 'albert sans', 'onest', 'instrument sans',
    'instrument serif', 'geist', 'geist mono', 'bricolage grotesque', 'schibsted grotesk', 'hanken grotesk', 'familjen grotesk', 'chivo',
    'fraunces', 'newsreader', 'literata', 'young serif', 'gloock', 'syne', 'unbounded', 'righteous', 'alegreya', 'alegreya sans', 'mona sans',
    'hubot sans', 'atkinson hyperlegible', 'material icons', 'material symbols outlined', 'material symbols rounded', 'material icons outlined'];

  // Paid or proprietary fonts -> closest free Google Fonts (first is the best match).
  var ALTERNATIVES = {
    'helvetica neue': ['Inter', 'Arimo'], 'helvetica': ['Inter', 'Arimo'], 'arial': ['Arimo', 'Inter'], 'neue haas grotesk': ['Inter', 'Arimo'],
    'neue haas unica': ['Inter', 'Hanken Grotesk'], 'aktiv grotesk': ['Inter', 'Hanken Grotesk'], 'suisse int\'l': ['Inter', 'Hanken Grotesk'],
    'suisse intl': ['Inter', 'Hanken Grotesk'], 'graphik': ['Inter', 'Schibsted Grotesk'], 'founders grotesk': ['Hanken Grotesk', 'Archivo'],
    'untitled sans': ['Inter', 'Hanken Grotesk'], 'sf pro': ['Inter', 'Roboto'], 'sf pro display': ['Inter', 'Roboto'], 'sf pro text': ['Inter', 'Roboto'],
    'san francisco': ['Inter', 'Roboto'], 'segoe ui': ['Open Sans', 'Noto Sans'], 'proxima nova': ['Montserrat', 'Figtree'], 'gotham': ['Montserrat', 'Outfit'],
    'gotham rounded': ['Nunito', 'Varela Round'], 'avenir': ['Nunito Sans', 'Figtree'], 'avenir next': ['Nunito Sans', 'Mulish'],
    'futura': ['Jost', 'Outfit'], 'futura pt': ['Jost', 'Outfit'], 'brandon grotesque': ['Josefin Sans', 'Outfit'], 'circular': ['DM Sans', 'Plus Jakarta Sans'],
    'circular std': ['DM Sans', 'Plus Jakarta Sans'], 'circular xx': ['DM Sans', 'Plus Jakarta Sans'], 'gt walsheim': ['DM Sans', 'Outfit'],
    'gt america': ['Inter', 'Public Sans'], 'gt eesti': ['Albert Sans', 'Figtree'], 'gt sectra': ['Fraunces', 'Newsreader'], 'gt super': ['Fraunces', 'Playfair Display'],
    'gt alpina': ['Newsreader', 'Literata'], 'gt flexa': ['Space Grotesk', 'Archivo'], 'gt maru': ['Nunito', 'Varela Round'],
    'sofia pro': ['Figtree', 'Nunito Sans'], 'museo sans': ['Mulish', 'Nunito Sans'], 'museo': ['Zilla Slab', 'Bitter'], 'museo slab': ['Zilla Slab', 'Roboto Slab'],
    'gilroy': ['Plus Jakarta Sans', 'Outfit'], 'tt commons': ['Figtree', 'Albert Sans'], 'tt norms': ['Outfit', 'Lexend'], 'tt hoves': ['Inter', 'Albert Sans'],
    'eina': ['Outfit', 'Figtree'], 'apercu': ['Work Sans', 'DM Sans'], 'calibre': ['Hanken Grotesk', 'Work Sans'], 'national': ['Hanken Grotesk', 'Work Sans'],
    'akzidenz grotesk': ['Inter', 'Archivo'], 'univers': ['Roboto', 'Hanken Grotesk'], 'frutiger': ['Hind', 'Open Sans'], 'myriad pro': ['PT Sans', 'Source Sans 3'],
    'myriad': ['PT Sans', 'Source Sans 3'], 'din': ['Barlow', 'Roboto Condensed'], 'din pro': ['Barlow', 'Roboto Condensed'], 'din next': ['Barlow', 'Roboto'],
    'ff din': ['Barlow', 'Roboto Condensed'], 'din 2014': ['Barlow', 'Roboto Condensed'], 'trade gothic': ['Archivo', 'Roboto Condensed'],
    'franklin gothic': ['Libre Franklin', 'Archivo'], 'news gothic': ['Archivo', 'Libre Franklin'], 'gill sans': ['Lato', 'Cabin'], 'gill sans nova': ['Lato', 'Cabin'],
    'optima': ['Marcellus', 'Lato'], 'century gothic': ['Questrial', 'Poppins'], 'avant garde': ['Questrial', 'Poppins'], 'itc avant garde gothic': ['Questrial', 'Poppins'],
    'eurostile': ['Michroma', 'Orbitron'], 'bauhaus': ['Righteous', 'Comfortaa'], 'filson pro': ['Figtree', 'Nunito Sans'], 'cera pro': ['Outfit', 'Manrope'],
    'neutraface': ['Josefin Sans', 'Raleway'], 'acumin pro': ['Public Sans', 'Libre Franklin'], 'acumin': ['Public Sans', 'Libre Franklin'],
    'freight sans': ['Source Sans 3', 'Lato'], 'freight text': ['Libre Baskerville', 'Lora'], 'freight display': ['Playfair Display', 'Cormorant Garamond'],
    'adobe garamond': ['EB Garamond', 'Cormorant Garamond'], 'garamond premier': ['EB Garamond', 'Cormorant Garamond'], 'garamond': ['EB Garamond', 'Cormorant Garamond'],
    'minion pro': ['Crimson Pro', 'Source Serif 4'], 'minion': ['Crimson Pro', 'Source Serif 4'], 'caslon': ['Libre Caslon Text', 'Libre Baskerville'],
    'adobe caslon': ['Libre Caslon Text', 'Libre Baskerville'], 'baskerville': ['Libre Baskerville', 'Baskervville'], 'mrs eaves': ['Libre Baskerville', 'Cormorant'],
    'didot': ['Playfair Display', 'Bodoni Moda'], 'bodoni': ['Bodoni Moda', 'Playfair Display'], 'times new roman': ['Tinos', 'Source Serif 4'],
    'times': ['Tinos', 'Source Serif 4'], 'georgia': ['Gelasio', 'Lora'], 'tiempos': ['Newsreader', 'Source Serif 4'], 'tiempos text': ['Newsreader', 'Source Serif 4'],
    'tiempos headline': ['Fraunces', 'Playfair Display'], 'publico': ['Newsreader', 'Literata'], 'canela': ['Fraunces', 'Cormorant Garamond'],
    'chronicle display': ['Playfair Display', 'Libre Caslon Display'], 'mercury': ['Literata', 'Source Serif 4'], 'lyon': ['Newsreader', 'Source Serif 4'],
    'lyon text': ['Newsreader', 'Source Serif 4'], 'ogg': ['Fraunces', 'Gloock'], 'recoleta': ['Fraunces', 'Young Serif'], 'cooper': ['Young Serif', 'Fraunces'],
    'rockwell': ['Roboto Slab', 'Zilla Slab'], 'clarendon': ['Zilla Slab', 'Bitter'], 'sentinel': ['Zilla Slab', 'Bitter'], 'archer': ['Zilla Slab', 'Bitter'],
    'akkurat': ['Inter', 'Hanken Grotesk'], 'akkurat mono': ['IBM Plex Mono', 'JetBrains Mono'], 'sf mono': ['JetBrains Mono', 'Roboto Mono'],
    'menlo': ['JetBrains Mono', 'Source Code Pro'], 'monaco': ['JetBrains Mono', 'Source Code Pro'], 'consolas': ['Inconsolata', 'Source Code Pro'],
    'operator mono': ['JetBrains Mono', 'Fira Code'], 'dank mono': ['Fira Code', 'JetBrains Mono'], 'courier new': ['Cousine', 'Courier Prime'],
    'berkeley mono': ['JetBrains Mono', 'IBM Plex Mono'], 'gt america mono': ['IBM Plex Mono', 'Roboto Mono'], 'söhne': ['Inter', 'Hanken Grotesk'],
    'sohne': ['Inter', 'Hanken Grotesk'], 'söhne mono': ['IBM Plex Mono', 'Roboto Mono'], 'sohne mono': ['IBM Plex Mono', 'Roboto Mono'],
    'aeonik': ['Manrope', 'Outfit'], 'satoshi': ['Manrope', 'Outfit'], 'general sans': ['Manrope', 'Albert Sans'], 'clash display': ['Syne', 'Space Grotesk'],
    'cabinet grotesk': ['Bricolage Grotesque', 'Albert Sans'], 'neue montreal': ['Inter', 'Hanken Grotesk'], 'pp neue montreal': ['Inter', 'Hanken Grotesk'],
    'pp mori': ['Manrope', 'Inter'], 'pp editorial new': ['Instrument Serif', 'Fraunces'], 'object sans': ['Plus Jakarta Sans', 'Manrope'],
    'basier circle': ['DM Sans', 'Figtree'], 'basis grotesque': ['Work Sans', 'Hanken Grotesk'], 'larsseit': ['Figtree', 'DM Sans'],
    'whitney': ['Source Sans 3', 'Lato'], 'ideal sans': ['Raleway', 'Lato'], 'mark pro': ['Figtree', 'Montserrat'], 'ff mark': ['Figtree', 'Montserrat'],
    'fakt': ['Inter', 'Hanken Grotesk'], 'lineto circular': ['DM Sans', 'Plus Jakarta Sans'], 'google sans': ['Outfit', 'Figtree'],
    'product sans': ['Outfit', 'Poppins'], 'google sans text': ['Figtree', 'Roboto'], 'amazon ember': ['Figtree', 'Nunito Sans'],
    'uber move': ['Manrope', 'DM Sans'], 'airbnb cereal': ['Nunito Sans', 'Figtree'], 'cereal': ['Nunito Sans', 'Figtree'],
    'netflix sans': ['Inter', 'Roboto'], 'spotify mix': ['DM Sans', 'Figtree'], 'calibri': ['Carlito', 'Open Sans'], 'cambria': ['Caladea', 'Merriweather'],
    'verdana': ['Noto Sans', 'Open Sans'], 'tahoma': ['Noto Sans', 'PT Sans'], 'trebuchet ms': ['Fira Sans', 'Ubuntu']
  };

  var WEIGHT_WORDS = /\s+(thin|hairline|extralight|extra light|ultralight|light|book|regular|normal|roman|medium|semibold|semi bold|demibold|demi|bold|extrabold|extra bold|ultrabold|heavy|black|italic|oblique|webfont|web|variable|var|vf|subset|buch|leicht|kräftig|halbfett|dreiviertelfett|fett|extrafett)$/;

  // "ProximaNova-Bold", "'proxima-nova'", "Proxima Nova W01 Regular" -> "proxima nova"
  function normalizeFamily(name) {
    var s = String(name || '').trim().replace(/^['"]|['"]$/g, '');
    s = s.replace(/([a-z])([A-Z])/g, '$1 $2');
    s = s.toLowerCase().replace(/[_-]+/g, ' ').replace(/\s+/g, ' ').trim();
    var prev;
    do {
      prev = s;
      s = s.replace(WEIGHT_WORDS, '').replace(/\s+\d{3}$/, '').replace(/\s+(w0\d|w\d\d|lt|mt|ms|web pro|pro web)$/, function (m) { return /pro/.test(m) ? ' pro' : ''; }).trim();
    } while (s !== prev && s);
    return s;
  }

  function titleCase(s) { return s.replace(/\b[a-z]/g, function (c) { return c.toUpperCase(); }); }

  function googleFontsUrl(name) { return 'https://fonts.google.com/specimen/' + encodeURIComponent(name).replace(/%20/g, '+'); }

  // How to get this font for free. info.urls: font file URLs it was loaded from (optional).
  function freeAlternative(family, info) {
    var key = normalizeFamily(family);
    var urls = (info && info.urls) || [];
    var raw = String(family || '').trim().replace(/^['"]|['"]$/g, '').toLowerCase();
    if (!key || GENERIC[key] || GENERIC[raw]) return { status: 'generic', name: family };
    var fromGoogle = urls.some(function (u) { return /fonts\.gstatic\.com|fonts\.googleapis\.com/.test(u); });
    var googleName = null;
    if (GOOGLE.indexOf(key) !== -1) googleName = titleCase(key).replace(/\bDm\b/, 'DM').replace(/\bIbm\b/, 'IBM').replace(/\bPt\b/, 'PT').replace(/\bEb\b/, 'EB');
    if (fromGoogle && !googleName) googleName = titleCase(key);
    if (googleName) return { status: 'google', name: googleName, url: googleFontsUrl(googleName) };
    var alts = ALTERNATIVES[key] || ALTERNATIVES[key.replace(/ pro$/, '')] || ALTERNATIVES[key.replace(/ (display|text|std|next)$/, '')];
    var isSystem = SYSTEM.indexOf(key) !== -1 && !urls.length;
    if (alts) {
      return {
        status: isSystem ? 'system' : 'alternative',
        name: family,
        suggestions: alts.map(function (n) { return { name: n, url: googleFontsUrl(n) }; })
      };
    }
    if (isSystem) return { status: 'system', name: family, suggestions: [] };
    return { status: 'unknown', name: family, suggestions: [] };
  }

  function stripComments(css) { return String(css || '').replace(/\/\*[\s\S]*?\*\//g, ''); }

  function resolveUrl(u, base) {
    try { return new URL(u, base || undefined).href; } catch (e) { return u; }
  }

  function fontFormat(url, hint) {
    var h = String(hint || '').toLowerCase();
    if (h) {
      if (h.indexOf('woff2') !== -1) return 'woff2';
      if (h.indexOf('woff') !== -1) return 'woff';
      if (h.indexOf('truetype') !== -1 || h.indexOf('ttf') !== -1) return 'ttf';
      if (h.indexOf('opentype') !== -1 || h.indexOf('otf') !== -1) return 'otf';
      if (h.indexOf('embedded-opentype') !== -1 || h.indexOf('eot') !== -1) return 'eot';
      if (h.indexOf('svg') !== -1) return 'svg';
    }
    var u = String(url || '');
    var dm = u.match(/^data:(?:font|application)\/(?:x-)?(?:font-)?([a-z0-9-]+)/i);
    if (dm) { var t = dm[1].toLowerCase(); return t === 'truetype' || t === 'sfnt' ? 'ttf' : t === 'opentype' ? 'otf' : t; }
    var m = u.split(/[?#]/)[0].match(/\.(woff2|woff|ttf|otf|eot|svg)$/i);
    return m ? m[1].toLowerCase() : 'unknown';
  }

  var FORMAT_RANK = { woff2: 0, woff: 1, ttf: 2, otf: 3, svg: 4, eot: 5, unknown: 6 };

  function parseSrc(src, base) {
    var out = [];
    var re = /url\(\s*(['"]?)(.*?)\1\s*\)\s*(?:format\(\s*(['"]?)(.*?)\3\s*\))?/g, m;
    while ((m = re.exec(src))) {
      if (!m[2]) continue;
      var url = /^data:/i.test(m[2]) ? m[2] : resolveUrl(m[2], base);
      out.push({ url: url, format: fontFormat(url, m[4]) });
    }
    return out.sort(function (a, b) { return FORMAT_RANK[a.format] - FORMAT_RANK[b.format]; });
  }

  function cleanValue(v) { return String(v || '').trim().replace(/^['"]|['"]$/g, '').trim(); }

  // Reads every @font-face block in a stylesheet's text. base resolves relative URLs.
  function parseFontFaces(cssText, base) {
    var css = stripComments(cssText);
    var faces = [];
    var re = /@font-face\s*\{([^}]*)\}/gi, m;
    while ((m = re.exec(css))) {
      var body = m[1], props = {};
      body.split(/;(?![^(]*\))/).forEach(function (decl) {
        var i = decl.indexOf(':');
        if (i === -1) return;
        props[decl.slice(0, i).trim().toLowerCase()] = decl.slice(i + 1).trim();
      });
      if (!props['font-family'] || !props.src) continue;
      faces.push({
        family: cleanValue(props['font-family']),
        weight: normalizeWeight(props['font-weight']),
        style: cleanValue(props['font-style'] || 'normal').toLowerCase(),
        unicodeRange: props['unicode-range'] || '',
        sources: parseSrc(props.src, base)
      });
    }
    return faces;
  }

  function normalizeWeight(w) {
    var s = cleanValue(w || '400').toLowerCase();
    if (s === 'normal') return '400';
    if (s === 'bold') return '700';
    return s;
  }

  // Groups faces by family, removing duplicates (same weight, style and file).
  function groupFonts(faces) {
    var map = {}, order = [];
    (faces || []).forEach(function (f) {
      var fam = cleanValue(f.family);
      if (!fam) return;
      var key = fam.toLowerCase();
      if (!map[key]) { map[key] = { family: fam, faces: [], weights: [], styles: [], seen: {} }; order.push(key); }
      var g = map[key];
      var best = (f.sources || [])[0];
      var id = f.weight + '|' + f.style + '|' + (best ? best.url : '') + '|' + (f.unicodeRange || '');
      if (g.seen[id]) return;
      g.seen[id] = 1;
      g.faces.push(f);
      if (g.weights.indexOf(f.weight) === -1) g.weights.push(f.weight);
      if (g.styles.indexOf(f.style) === -1) g.styles.push(f.style);
    });
    return order.map(function (k) {
      var g = map[k];
      delete g.seen;
      g.weights.sort(function (a, b) { return (parseInt(a, 10) || 0) - (parseInt(b, 10) || 0); });
      return g;
    });
  }

  function safeName(s) { return String(s || 'font').replace(/[^a-z0-9]+/gi, '-').replace(/^-+|-+$/g, '') || 'font'; }

  // "Proxima Nova", 700, italic, woff2 -> "Proxima-Nova-700-italic.woff2"
  function fontFileName(face, index) {
    var src = (face.sources || [])[0] || {};
    var ext = /^(woff2|woff|ttf|otf|eot|svg)$/.test(src.format) ? src.format : 'woff2';
    var name = safeName(face.family) + '-' + safeName(face.weight) + (face.style && face.style !== 'normal' ? '-' + safeName(face.style) : '');
    return name + (index ? '-' + index : '') + '.' + ext;
  }

  // ================= PERFORMANCE =================

  // Google's Core Web Vitals thresholds: [good up to, needs improvement up to]
  var THRESHOLDS = { lcp: [2500, 4000], cls: [0.1, 0.25], inp: [200, 500], fcp: [1800, 3000], ttfb: [800, 1800] };

  function rate(metric, value) {
    var t = THRESHOLDS[metric];
    if (!t || value === null || value === undefined || isNaN(value)) return null;
    return value <= t[0] ? 'good' : value <= t[1] ? 'needs-improvement' : 'poor';
  }

  // INP: the slowest interaction, ignoring one outlier per 50 interactions (as Chrome does).
  function computeInp(durations) {
    var d = (durations || []).filter(function (x) { return x > 0; }).sort(function (a, b) { return b - a; });
    if (!d.length) return null;
    return d[Math.min(d.length - 1, Math.floor(d.length / 50))];
  }

  // CLS: the largest burst of layout shifts (shifts <1s apart, burst at most 5s long), ignoring shifts after input.
  function computeCls(shifts) {
    var max = 0, cur = 0, first = 0, last = 0;
    (shifts || []).forEach(function (s) {
      if (s.hadRecentInput) return;
      if (cur && s.startTime - last < 1000 && s.startTime - first < 5000) { cur += s.value; last = s.startTime; }
      else { cur = s.value; first = last = s.startTime; }
      if (cur > max) max = cur;
    });
    return Math.round(max * 1000) / 1000;
  }

  function resourceKind(entry) {
    var url = String(entry.name || '').split(/[?#]/)[0].toLowerCase();
    var t = entry.initiatorType || '';
    if (t === 'navigation' || t === 'iframe') return 'document';
    if (/\.(woff2?|ttf|otf|eot)$/.test(url) || /fonts\.gstatic\.com/.test(url)) return 'font';
    if (/\.(png|jpe?g|gif|webp|avif|svg|ico|bmp)$/.test(url) || t === 'img' || t === 'image') return 'image';
    if (/\.(mp4|webm|mov|mp3|m4a|ogg|wav|m3u8)$/.test(url) || t === 'video' || t === 'audio') return 'media';
    if (/\.(js|mjs)$/.test(url) || t === 'script') return 'js';
    if (/\.css$/.test(url) || /fonts\.googleapis\.com\/css/.test(url) || t === 'link') return 'css';
    return 'other';
  }

  // entries: [{ name, initiatorType, transferSize, encodedBodySize }] -> totals per kind.
  // Cross-origin files without Timing-Allow-Origin report 0 bytes: they are counted as "unknown size".
  function summarizeResources(entries) {
    var kinds = ['document', 'js', 'css', 'image', 'font', 'media', 'other'];
    var by = {}, total = { count: 0, bytes: 0, unknown: 0 };
    kinds.forEach(function (k) { by[k] = { count: 0, bytes: 0, unknown: 0 }; });
    (entries || []).forEach(function (e) {
      var k = e.kind || resourceKind(e);
      var size = e.transferSize || e.encodedBodySize || 0;
      by[k].count++; total.count++;
      if (size > 0) { by[k].bytes += size; total.bytes += size; }
      else { by[k].unknown++; total.unknown++; }
    });
    return { total: total, byKind: by, order: kinds };
  }

  function imageFormat(url, mime) {
    var m = String(mime || '').match(/image\/([a-z0-9+.-]+)/i);
    if (m) return m[1].toLowerCase().replace('jpeg', 'jpg').replace('svg+xml', 'svg');
    var dm = String(url || '').match(/^data:image\/([a-z0-9+.-]+)/i);
    if (dm) return dm[1].toLowerCase().replace('jpeg', 'jpg').replace('svg+xml', 'svg');
    var e = String(url || '').split(/[?#]/)[0].match(/\.(png|jpe?g|gif|webp|avif|svg|ico|bmp)$/i);
    return e ? e[1].toLowerCase().replace('jpeg', 'jpg') : 'unknown';
  }

  // img: { src, naturalWidth, naturalHeight, renderedWidth, renderedHeight, dpr, loading, hasDimensions, offscreen, bytes }
  // -> [{ code: 'oversized'|'lazy'|'dimensions'|'format', text, savings? }]
  function imageIssues(img) {
    var issues = [];
    var fmt = imageFormat(img.src, img.mime);
    var dpr = Math.min(img.dpr || 1, 2);
    var needW = Math.ceil((img.renderedWidth || 0) * dpr), needH = Math.ceil((img.renderedHeight || 0) * dpr);
    var bytes = img.bytes || 0;
    if (fmt !== 'svg' && img.naturalWidth && needW > 0 && needH > 0 &&
        img.naturalWidth > needW * 1.5 && img.naturalWidth - needW > 100) {
      var ratio = (needW * needH) / (img.naturalWidth * img.naturalHeight);
      issues.push({
        code: 'oversized',
        text: 'File is ' + img.naturalWidth + '\u00d7' + img.naturalHeight + ' but shown at ' + Math.round(img.renderedWidth) + '\u00d7' + Math.round(img.renderedHeight),
        savings: bytes ? Math.round(bytes * (1 - ratio)) : 0
      });
    }
    if (img.offscreen && img.loading !== 'lazy') issues.push({ code: 'lazy', text: 'Below the first screen but not lazy-loaded (add loading="lazy")' });
    if (!img.hasDimensions) issues.push({ code: 'dimensions', text: 'No width and height set, so the layout can jump while it loads' });
    if ((fmt === 'jpg' || fmt === 'png' || fmt === 'gif' || fmt === 'bmp') && bytes > 100 * 1024) {
      var factor = fmt === 'jpg' ? 0.3 : 0.45;
      issues.push({ code: 'format', text: fmt.toUpperCase() + ' file of ' + formatBytes(bytes) + '; WebP or AVIF would be smaller', savings: Math.round(bytes * factor) });
    }
    return issues;
  }

  var ISSUE_LABELS = {
    oversized: 'Larger than shown',
    lazy: 'Not lazy-loaded',
    dimensions: 'Missing width and height',
    format: 'Old image format'
  };

  var METRIC_LABELS = { lcp: 'Largest Contentful Paint', cls: 'Cumulative Layout Shift', inp: 'Interaction to Next Paint', fcp: 'First Contentful Paint', ttfb: 'Server response (TTFB)', load: 'Page load' };

  function metricValue(metric, v) {
    if (v === null || v === undefined || isNaN(v)) return '\u2013';
    if (metric === 'cls') return String(Math.round(v * 1000) / 1000);
    return formatMs(v);
  }

  // Plain-text report for the "Copy report" button.
  function perfReport(data) {
    var lines = ['Performance report for ' + (data.url || 'this page'), ''];
    ['lcp', 'cls', 'inp', 'fcp', 'ttfb', 'load'].forEach(function (k) {
      var v = data.metrics ? data.metrics[k] : null;
      var r = rate(k, v);
      lines.push(METRIC_LABELS[k] + ': ' + metricValue(k, v) + (r ? ' (' + r.replace('-', ' ') + ')' : ''));
    });
    var s = data.resources;
    if (s) {
      lines.push('', 'Page weight: ' + formatBytes(s.total.bytes) + ' in ' + s.total.count + ' requests' + (s.total.unknown ? ' (' + s.total.unknown + ' with unknown size)' : ''));
      s.order.forEach(function (k) { var b = s.byKind[k]; if (b.count) lines.push('  ' + k + ': ' + formatBytes(b.bytes) + ', ' + b.count + ' files'); });
    }
    var imgs = (data.images || []).filter(function (i) { return i.issues && i.issues.length; });
    if (imgs.length) {
      lines.push('', 'Image issues (' + imgs.length + ' images):');
      imgs.forEach(function (i) {
        lines.push('  ' + i.src.slice(0, 120));
        i.issues.forEach(function (x) { lines.push('    - ' + x.text + (x.savings ? ' (save about ' + formatBytes(x.savings) + ')' : '')); });
      });
    }
    return lines.join('\n');
  }

  var api = {
    formatBytes: formatBytes,
    formatMs: formatMs,
    parseEasing: parseEasing,
    easingPath: easingPath,
    keyframesCss: keyframesCss,
    motionDeclaration: motionDeclaration,
    motionCss: motionCss,
    motionStylesheet: motionStylesheet,
    motionTokens: motionTokens,
    kebab: kebab,
    normalizeFamily: normalizeFamily,
    freeAlternative: freeAlternative,
    googleFontsUrl: googleFontsUrl,
    parseFontFaces: parseFontFaces,
    fontFormat: fontFormat,
    groupFonts: groupFonts,
    fontFileName: fontFileName,
    THRESHOLDS: THRESHOLDS,
    rate: rate,
    computeInp: computeInp,
    computeCls: computeCls,
    resourceKind: resourceKind,
    summarizeResources: summarizeResources,
    imageFormat: imageFormat,
    imageIssues: imageIssues,
    ISSUE_LABELS: ISSUE_LABELS,
    METRIC_LABELS: METRIC_LABELS,
    metricValue: metricValue,
    perfReport: perfReport
  };

  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.InsightsCore = api;
})(typeof globalThis !== 'undefined' ? globalThis : this);
