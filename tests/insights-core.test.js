var test = require('node:test');
var assert = require('node:assert');
var ic = require('../insights-core.js');

// ---- motion ----

test('parseEasing reads keywords, cubic-bezier and steps', function () {
  assert.deepStrictEqual(ic.parseEasing('ease-out').points, [0, 0, 0.58, 1]);
  assert.deepStrictEqual(ic.parseEasing('cubic-bezier(0.4, 0, 0.2, 1)').points, [0.4, 0, 0.2, 1]);
  var s = ic.parseEasing('steps(4, start)');
  assert.strictEqual(s.kind, 'steps');
  assert.strictEqual(s.steps, 4);
  assert.strictEqual(s.position, 'start');
  assert.strictEqual(ic.parseEasing('linear(0, 0.5, 1)').kind, 'other');
});

test('easingPath draws a curve from bottom-left to top-right', function () {
  assert.strictEqual(ic.easingPath('linear', 40, 24), 'M0,24 C0,24 40,0 40,0');
  assert.match(ic.easingPath('steps(2)', 40, 24), /^M0,24 L0,24 L20,24 L20,12 L40,12 L40,0$/);
});

test('formatMs and formatBytes', function () {
  assert.strictEqual(ic.formatMs(300), '300ms');
  assert.strictEqual(ic.formatMs(1250), '1.25s');
  assert.strictEqual(ic.formatBytes(512), '512 B');
  assert.strictEqual(ic.formatBytes(2048), '2.0 KB');
  assert.strictEqual(ic.formatBytes(3 * 1024 * 1024), '3.00 MB');
});

test('motionCss writes @keyframes and the animation shorthand', function () {
  var css = ic.motionCss({
    type: 'animation', name: 'fadeIn', selector: '.hero', duration: 600, delay: 100, easing: 'ease-out', iterations: 1, fill: 'both',
    frames: [{ offset: 0, props: { opacity: '0', transform: 'translateY(8px)' } }, { offset: 1, props: { opacity: '1', transform: 'none' } }]
  });
  assert.strictEqual(css, '@keyframes fadeIn {\n  0% { opacity: 0; transform: translateY(8px); }\n  100% { opacity: 1; transform: none; }\n}\n\n' +
    '.hero {\n  animation: fadeIn 0.6s ease-out 0.1s 1 both;\n}');
});

test('motionDeclaration writes transitions and infinite loops', function () {
  assert.strictEqual(ic.motionDeclaration({ type: 'transition', property: 'opacity', duration: 200, easing: 'ease' }), 'transition: opacity 0.2s ease;');
  assert.strictEqual(ic.motionDeclaration({ type: 'animation', name: 'spin', duration: 1000, easing: 'linear', iterations: 'infinite' }), 'animation: spin 1s linear 0s infinite;');
  assert.strictEqual(ic.keyframesCss('x', [{ offset: 0.5, props: { backgroundColor: 'red' } }]), '@keyframes x {\n  50% { background-color: red; }\n}');
});

test('motionStylesheet writes each @keyframes once', function () {
  var frames = [{ offset: 0, props: { opacity: '0' } }, { offset: 1, props: { opacity: '1' } }];
  var css = ic.motionStylesheet([
    { type: 'animation', name: 'fade', selector: '.a', duration: 300, frames: frames },
    { type: 'animation', name: 'fade', selector: '.b', duration: 500, frames: frames },
    { type: 'transition', property: 'color', selector: '.c', duration: 150, easing: 'ease' }
  ]);
  assert.strictEqual(css.match(/@keyframes fade/g).length, 1);
  assert.match(css, /\.b \{\n  animation: fade 0\.5s/);
  assert.match(css, /\.c \{\n  transition: color 0\.15s ease;/);
});

test('motionTokens counts durations and easings', function () {
  var t = ic.motionTokens([
    { type: 'transition', duration: 200, easing: 'ease', count: 5 },
    { type: 'transition', duration: 300, easing: 'ease-out', count: 1 },
    { type: 'keyframes', name: 'x' }
  ]);
  assert.deepStrictEqual(t.durations[0], { value: '200ms', count: 5 });
  assert.strictEqual(t.easings[0].value, 'ease');
});

// ---- fonts ----

test('normalizeFamily strips weights, quotes and foundry suffixes', function () {
  assert.strictEqual(ic.normalizeFamily('ProximaNova-Bold'), 'proxima nova');
  assert.strictEqual(ic.normalizeFamily("'proxima-nova'"), 'proxima nova');
  assert.strictEqual(ic.normalizeFamily('Proxima Nova W01 Regular'), 'proxima nova');
  assert.strictEqual(ic.normalizeFamily('HelveticaNeue-Light'), 'helvetica neue');
  assert.strictEqual(ic.normalizeFamily('Inter var'), 'inter');
});

test('freeAlternative finds Google Fonts and free lookalikes', function () {
  var g = ic.freeAlternative('Inter');
  assert.strictEqual(g.status, 'google');
  assert.strictEqual(g.url, 'https://fonts.google.com/specimen/Inter');
  assert.strictEqual(ic.freeAlternative('DM Sans').name, 'DM Sans');
  var p = ic.freeAlternative('ProximaNova-Regular', { urls: ['https://cdn.example.com/pn.woff2'] });
  assert.strictEqual(p.status, 'alternative');
  assert.strictEqual(p.suggestions[0].name, 'Montserrat');
  assert.strictEqual(ic.freeAlternative('Gotham Rounded').suggestions[0].name, 'Nunito');
  assert.strictEqual(ic.freeAlternative('sans-serif').status, 'generic');
  assert.strictEqual(ic.freeAlternative('Arial').status, 'system');
  assert.strictEqual(ic.freeAlternative('MyBrand Sans', { urls: ['https://fonts.gstatic.com/s/mybrand.woff2'] }).status, 'google');
  assert.strictEqual(ic.freeAlternative('Totally Custom Face').status, 'unknown');
});

test('parseFontFaces reads families, weights and sources (best format first)', function () {
  var css = '/* c */ @font-face { font-family: "Brand Sans"; font-weight: bold; font-style: italic;' +
    ' src: url(fonts/brand.woff) format("woff"), url("fonts/brand.woff2") format("woff2"); unicode-range: U+0000-00FF; }' +
    '@font-face{font-family:Other;src:url(data:font/woff2;base64,AAAA) format("woff2")}' +
    '.x { color: red }';
  var faces = ic.parseFontFaces(css, 'https://example.com/css/site.css');
  assert.strictEqual(faces.length, 2);
  assert.strictEqual(faces[0].family, 'Brand Sans');
  assert.strictEqual(faces[0].weight, '700');
  assert.strictEqual(faces[0].style, 'italic');
  assert.strictEqual(faces[0].sources[0].url, 'https://example.com/css/fonts/brand.woff2');
  assert.strictEqual(faces[0].sources[0].format, 'woff2');
  assert.strictEqual(faces[0].sources[1].format, 'woff');
  assert.strictEqual(faces[1].weight, '400');
  assert.strictEqual(faces[1].sources[0].format, 'woff2');
  assert.match(faces[1].sources[0].url, /^data:font\/woff2/);
});

test('fontFormat guesses from the URL when there is no format()', function () {
  assert.strictEqual(ic.fontFormat('https://x.com/a.woff2?v=3'), 'woff2');
  assert.strictEqual(ic.fontFormat('https://x.com/a.ttf'), 'ttf');
  assert.strictEqual(ic.fontFormat('https://x.com/a', 'truetype'), 'ttf');
  assert.strictEqual(ic.fontFormat('data:application/font-woff;base64,AA'), 'woff');
  assert.strictEqual(ic.fontFormat('https://x.com/font'), 'unknown');
});

test('groupFonts merges duplicates and sorts weights', function () {
  var f = function (w, url) { return { family: 'Brand', weight: w, style: 'normal', sources: [{ url: url, format: 'woff2' }] }; };
  var g = ic.groupFonts([f('700', 'b.woff2'), f('400', 'r.woff2'), f('400', 'r.woff2'), { family: 'Other', weight: '400', style: 'normal', sources: [] }]);
  assert.strictEqual(g.length, 2);
  assert.strictEqual(g[0].faces.length, 2);
  assert.deepStrictEqual(g[0].weights, ['400', '700']);
});

test('fontFileName builds a readable file name', function () {
  assert.strictEqual(ic.fontFileName({ family: 'Proxima Nova', weight: '700', style: 'italic', sources: [{ format: 'woff2' }] }), 'Proxima-Nova-700-italic.woff2');
  assert.strictEqual(ic.fontFileName({ family: 'Brand', weight: '400', style: 'normal', sources: [{ format: 'unknown' }] }, 2), 'Brand-400-2.woff2');
});

// ---- performance ----

test('rate uses the Core Web Vitals thresholds', function () {
  assert.strictEqual(ic.rate('lcp', 2400), 'good');
  assert.strictEqual(ic.rate('lcp', 3000), 'needs-improvement');
  assert.strictEqual(ic.rate('lcp', 4500), 'poor');
  assert.strictEqual(ic.rate('cls', 0.1), 'good');
  assert.strictEqual(ic.rate('cls', 0.3), 'poor');
  assert.strictEqual(ic.rate('inp', 350), 'needs-improvement');
  assert.strictEqual(ic.rate('inp', null), null);
  assert.strictEqual(ic.rate('load', 1000), null);
});

test('computeCls takes the worst burst and ignores shifts after input', function () {
  var cls = ic.computeCls([
    { value: 0.05, startTime: 100 }, { value: 0.05, startTime: 600 },   // burst 1 = 0.10
    { value: 0.2, startTime: 3000, hadRecentInput: true },               // ignored
    { value: 0.08, startTime: 5000 }                                       // burst 2 = 0.08
  ]);
  assert.strictEqual(cls, 0.1);
  assert.strictEqual(ic.computeCls([]), 0);
});

test('computeInp ignores one outlier per 50 interactions', function () {
  assert.strictEqual(ic.computeInp([]), null);
  assert.strictEqual(ic.computeInp([40, 120, 80]), 120);
  var many = [];
  for (var i = 0; i < 60; i++) many.push(50);
  many.push(900);
  assert.strictEqual(ic.computeInp(many), 50);
});

test('resourceKind and summarizeResources group page weight', function () {
  assert.strictEqual(ic.resourceKind({ name: 'https://x.com/app.js?v=1', initiatorType: 'script' }), 'js');
  assert.strictEqual(ic.resourceKind({ name: 'https://x.com/site.css', initiatorType: 'link' }), 'css');
  assert.strictEqual(ic.resourceKind({ name: 'https://fonts.gstatic.com/s/inter/v1/abc', initiatorType: 'css' }), 'font');
  assert.strictEqual(ic.resourceKind({ name: 'https://x.com/bg.webp', initiatorType: 'css' }), 'image');
  assert.strictEqual(ic.resourceKind({ name: 'https://x.com/', initiatorType: 'navigation' }), 'document');
  assert.strictEqual(ic.resourceKind({ name: 'https://x.com/api/data', initiatorType: 'fetch' }), 'other');
  var s = ic.summarizeResources([
    { name: 'a.js', initiatorType: 'script', transferSize: 1000 },
    { name: 'b.js', initiatorType: 'script', transferSize: 0, encodedBodySize: 0 },
    { name: 'c.png', initiatorType: 'img', transferSize: 500 }
  ]);
  assert.deepStrictEqual(s.total, { count: 3, bytes: 1500, unknown: 1 });
  assert.deepStrictEqual(s.byKind.js, { count: 2, bytes: 1000, unknown: 1 });
});

test('imageIssues flags oversized, lazy, missing size and old formats', function () {
  var issues = ic.imageIssues({
    src: 'https://x.com/hero.jpg', naturalWidth: 3000, naturalHeight: 2000, renderedWidth: 600, renderedHeight: 400,
    dpr: 1, loading: '', hasDimensions: false, offscreen: true, bytes: 800 * 1024
  });
  var codes = issues.map(function (i) { return i.code; });
  assert.deepStrictEqual(codes, ['oversized', 'lazy', 'dimensions', 'format']);
  assert.ok(issues[0].savings > 700 * 1024);
  assert.strictEqual(issues[3].savings, Math.round(800 * 1024 * 0.3));
});

test('imageIssues leaves well-sized images alone', function () {
  assert.deepStrictEqual(ic.imageIssues({
    src: 'https://x.com/a.webp', naturalWidth: 1200, naturalHeight: 800, renderedWidth: 600, renderedHeight: 400,
    dpr: 2, loading: 'lazy', hasDimensions: true, offscreen: true, bytes: 300 * 1024
  }), []);
  // SVGs are never "oversized"
  assert.deepStrictEqual(ic.imageIssues({ src: 'logo.svg', naturalWidth: 2000, naturalHeight: 2000, renderedWidth: 40, renderedHeight: 40, hasDimensions: true }), []);
});

test('perfReport summarises metrics, weight and image problems', function () {
  var r = ic.perfReport({
    url: 'https://x.com/',
    metrics: { lcp: 1800, cls: 0.02, inp: null, fcp: 900, ttfb: 200, load: 2500 },
    resources: ic.summarizeResources([{ name: 'a.js', initiatorType: 'script', transferSize: 2048 }]),
    images: [{ src: 'https://x.com/big.png', issues: [{ code: 'format', text: 'PNG file', savings: 1024 }] }]
  });
  assert.match(r, /Largest Contentful Paint: 1\.8s \(good\)/);
  assert.match(r, /Interaction to Next Paint: \u2013/);
  assert.match(r, /Page weight: 2\.0 KB in 1 requests/);
  assert.match(r, /PNG file \(save about 1\.0 KB\)/);
});
