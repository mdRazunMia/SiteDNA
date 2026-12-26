'use strict';
const test = require('node:test');
const assert = require('node:assert');
const ScanLoader = require('../popup-scan-loader.js');

function fakePage() {
  let bar = null;
  const head = { querySelector: () => bar, appendChild: (b) => { bar = b; } };
  const btn = { disabled: false, textContent: 'Rescan', classList: { toggle() {} }, closest: () => head };
  global.document = { getElementById: (id) => (id === 'x' ? btn : null), createElement: () => ({ setAttribute() {} }) };
  return { btn, bar: () => bar };
}

test('the loader shows during a scan and stays long enough to be seen', (t) => {
  t.mock.timers.enable({ apis: ['setTimeout', 'Date'] });
  const page = fakePage();
  const done = ScanLoader.start('x');
  assert.deepStrictEqual([page.btn.disabled, page.btn.textContent, page.bar().hidden], [true, 'Scanning\u2026', false]);
  done();
  t.mock.timers.tick(600);
  assert.strictEqual(page.bar().hidden, false);
  t.mock.timers.tick(100);
  assert.deepStrictEqual([page.btn.disabled, page.btn.textContent, page.bar().hidden], [false, 'Rescan', true]);
});

test('the loader waits for the last of two scans', (t) => {
  t.mock.timers.enable({ apis: ['setTimeout', 'Date'] });
  const page = fakePage();
  const first = ScanLoader.start('x');
  const second = ScanLoader.start('x');
  first();
  first();
  t.mock.timers.tick(5000);
  assert.strictEqual(page.btn.disabled, true);
  second();
  t.mock.timers.tick(0);
  assert.strictEqual(page.btn.disabled, false);
});

test('a page that never answers does not leave the button off', (t) => {
  t.mock.timers.enable({ apis: ['setTimeout', 'Date'] });
  const page = fakePage();
  ScanLoader.start('x');
  t.mock.timers.tick(30001);
  assert.strictEqual(page.btn.disabled, false);
});
