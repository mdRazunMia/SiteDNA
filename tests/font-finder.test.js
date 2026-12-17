var test = require('node:test');
var assert = require('node:assert');
var ff = require('../font-finder.js');

test('parseFontStack splits quoted and unquoted families', function () {
  assert.deepStrictEqual(
    ff.parseFontStack('"Inter Variable", \'Helvetica Neue\', Arial,  sans-serif'),
    ['Inter Variable', 'Helvetica Neue', 'Arial', 'sans-serif']
  );
  assert.deepStrictEqual(ff.parseFontStack('"Foo, Bar", serif'), ['Foo, Bar', 'serif']);
  assert.deepStrictEqual(ff.parseFontStack(''), []);
});

test('isGenericFamily recognises CSS generic names', function () {
  assert.ok(ff.isGenericFamily('sans-serif'));
  assert.ok(ff.isGenericFamily('System-UI'));
  assert.ok(!ff.isGenericFamily('Roboto'));
});

test('rgbToHex converts computed colors', function () {
  assert.strictEqual(ff.rgbToHex('rgb(15, 23, 42)'), '#0f172a');
  assert.strictEqual(ff.rgbToHex('rgba(255, 255, 255, 0.5)'), '#ffffff80');
  assert.strictEqual(ff.rgbToHex('rgba(0, 0, 0, 1)'), '#000000');
  assert.strictEqual(ff.rgbToHex('rgb(0 128 255 / 50%)'), '#0080ff80');
});

test('weightLabel names numeric weights', function () {
  assert.strictEqual(ff.weightLabel('400'), '400 (Regular)');
  assert.strictEqual(ff.weightLabel('650'), '650 (Bold)');
  assert.strictEqual(ff.weightLabel('bold'), 'bold');
});

test('fontInfoToCSS builds a copyable snippet', function () {
  var info = ff.buildFontInfo({
    fontFamily: '"Inter Variable", Arial, sans-serif',
    fontSize: '16px',
    fontWeight: '600',
    lineHeight: '24px',
    letterSpacing: 'normal',
    fontStyle: 'italic',
    color: 'rgb(17, 24, 39)'
  }, 'Arial');
  assert.strictEqual(info.family, 'Arial');
  assert.strictEqual(
    ff.fontInfoToCSS(info),
    'font-family: "Inter Variable", Arial, sans-serif;\n' +
    'font-size: 16px;\nfont-weight: 600;\nline-height: 24px;\n' +
    'font-style: italic;\ncolor: #111827;'
  );
});
