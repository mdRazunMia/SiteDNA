var test = require('node:test');
var assert = require('node:assert');
var dt = require('../design-tools.js');

test('parseColor reads hex and rgb forms', function () {
  assert.deepStrictEqual(dt.parseColor('#fff'), { r: 255, g: 255, b: 255, a: 1 });
  assert.deepStrictEqual(dt.parseColor('#3b82f6'), { r: 59, g: 130, b: 246, a: 1 });
  assert.deepStrictEqual(dt.parseColor('rgba(0, 0, 0, 0.5)'), { r: 0, g: 0, b: 0, a: 0.5 });
  assert.deepStrictEqual(dt.parseColor('rgb(10 20 30 / 50%)'), { r: 10, g: 20, b: 30, a: 0.5 });
  assert.strictEqual(dt.parseColor('banana'), null);
});

test('colorFormats gives hex, rgb, hsl and oklch', function () {
  var f = dt.colorFormats('#ff0000');
  assert.strictEqual(f.hex, '#ff0000');
  assert.strictEqual(f.rgb, 'rgb(255, 0, 0)');
  assert.strictEqual(f.hsl, 'hsl(0, 100%, 50%)');
  assert.match(f.oklch, /^oklch\(62\.8% 0\.25[78] 29\)$/);
});

test('oklch round-trips back to the same color', function () {
  ['#3b82f6', '#111827', '#f59e0b', '#ffffff', '#000000'].forEach(function (hex) {
    var o = dt.rgbToOklch(dt.parseColor(hex));
    assert.strictEqual(dt.toHex(dt.oklchToRgb(o.l, o.c, o.h)), hex);
  });
});

test('shadeScale returns 11 steps from light to dark', function () {
  var s = dt.shadeScale('#3b82f6');
  assert.strictEqual(s.length, 11);
  assert.strictEqual(s[0].step, 50);
  assert.strictEqual(s[10].step, 950);
  var lum = s.map(function (x) { return dt.rgbToOklch(dt.parseColor(x.hex)).l; });
  for (var i = 1; i < lum.length; i++) assert.ok(lum[i] < lum[i - 1]);
});

test('contrastRatio matches WCAG reference values', function () {
  assert.strictEqual(dt.contrastRatio('#000000', '#ffffff'), 21);
  assert.strictEqual(dt.contrastRatio('#ffffff', '#ffffff'), 1);
  assert.strictEqual(dt.contrastRatio('#767676', '#ffffff'), 4.54);
  var r = dt.wcagRating(4.54);
  assert.ok(r.aaNormal && r.aaLarge && !r.aaaNormal && r.aaaLarge);
});

test('suggestTextColor reaches the target ratio', function () {
  var fix = dt.suggestTextColor('#9ca3af', '#ffffff', 4.5);
  assert.ok(dt.contrastRatio(fix, '#ffffff') >= 4.5);
  var fixDark = dt.suggestTextColor('#4b5563', '#111827', 4.5);
  assert.ok(dt.contrastRatio(fixDark, '#111827') >= 4.5);
  assert.strictEqual(dt.suggestTextColor('#000000', '#ffffff'), '#000000');
});

var SAMPLE = {
  colors: [{ value: 'rgb(17, 24, 39)', role: 'text' }, { value: 'rgb(255, 255, 255)', role: 'background' }, { value: 'rgb(59, 130, 246)', role: 'text' }],
  fonts: ['Inter, sans-serif', '"Roboto Mono", monospace'],
  typography: [{ fontSize: '16px' }, { fontSize: '32px' }, { fontSize: '16px' }],
  spacing: ['4px', '8px'],
  radius: ['8px'],
  shadows: ['0 1px 2px rgba(0,0,0,0.1)']
};

test('toCssVariables writes a :root block', function () {
  var css = dt.toCssVariables(SAMPLE, { url: 'https://example.com' });
  assert.match(css, /:root \{/);
  assert.match(css, /--color-text-1: #111827;/);
  assert.match(css, /--color-text-2: #3b82f6;/);
  assert.match(css, /--color-background-1: #ffffff;/);
  assert.match(css, /--font-primary: Inter, sans-serif;/);
  assert.match(css, /--font-size-2: 32px;/);
  assert.match(css, /--space-1: 4px;/);
  assert.match(css, /--radius-1: 8px;/);
});

test('toTailwindConfig is valid JavaScript with the tokens', function () {
  var src = dt.toTailwindConfig(SAMPLE, {});
  var m = { exports: {} };
  new Function('module', src)(m);
  assert.strictEqual(m.exports.theme.extend.colors['text-1'], '#111827');
  assert.deepStrictEqual(m.exports.theme.extend.fontFamily.secondary, ['Roboto Mono', 'monospace']);
  assert.strictEqual(m.exports.theme.extend.spacing['2'], '8px');
});

test('toJsonTokens uses the design-token format', function () {
  var json = JSON.parse(dt.toJsonTokens(SAMPLE, {}));
  assert.deepStrictEqual(json.color['background-1'], { $type: 'color', $value: '#ffffff' });
  assert.strictEqual(json.fontSize['1'].$value, '16px');
});

test('seoChecks flags missing basics', function () {
  var checks = dt.seoChecks({ title: '', headings: [{ level: 2 }, { level: 4 }], images: { total: 3, missingAlt: 1 } });
  var by = {};
  checks.forEach(function (c) { by[c.label] = c.level; });
  assert.strictEqual(by['Title'], 'error');
  assert.strictEqual(by['H1 heading'], 'error');
  assert.strictEqual(by['Heading order'], 'warn');
  assert.strictEqual(by['Image alt text'], 'warn');
  var good = dt.seoChecks({ title: 'A good page title that is long enough', description: new Array(100).join('x'), headings: [{ level: 1 }, { level: 2 }], viewport: true, lang: 'en', canonical: 'https://x', og: { 'og:title': 1, 'og:description': 1, 'og:image': 1 }, twitter: { 'twitter:card': 'summary' }, images: { total: 1, missingAlt: 0 }, schemaTypes: ['Organization'], favicon: '/f.ico' });
  assert.ok(good.every(function (c) { return c.level === 'ok'; }));
});
