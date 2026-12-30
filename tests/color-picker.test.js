'use strict';
const test = require('node:test');
const assert = require('node:assert');
const { loadPage, openPopup } = require('./page-popup-harness.js');

test('page: the picker stays on until something turns it off', async () => {
  const page = loadPage();
  assert.strictEqual(await page.active(), false);
  assert.deepStrictEqual(await page.ask('enableColorPicker'), { success: true, active: true });
  page.document.fire('mousemove', { clientX: 5, clientY: 5 });
  page.document.fire('keydown', { key: 'a' });
  assert.strictEqual(await page.active(), true);
});

test('page: picking a color turns the picker off', async () => {
  const page = loadPage();
  await page.ask('enableColorPicker');
  page.document.fire('click', { clientX: 5, clientY: 5 });
  assert.strictEqual(await page.active(), false);
  assert.strictEqual(page.sent.find((m) => m.action === 'colorPicked').color.hex, '#ff0000');
});

test('page: Esc turns the picker off without picking', async () => {
  const page = loadPage();
  await page.ask('enableColorPicker');
  page.document.fire('keydown', { key: 'Escape' });
  assert.strictEqual(await page.active(), false);
  assert.ok(!page.sent.some((m) => m.action === 'colorPicked'));
});

test('page: right-click turns the picker off, and only then hides the browser menu', async () => {
  const page = loadPage();
  await page.ask('enableColorPicker');
  assert.strictEqual(page.document.fire('contextmenu', { isTrusted: false }).prevented, false);
  assert.strictEqual(await page.active(), true, 'a page script cannot turn it off');
  assert.strictEqual(page.document.fire('contextmenu').prevented, true);
  assert.strictEqual(await page.active(), false);
  assert.ok(!page.sent.some((m) => m.action === 'colorPicked'));
  assert.strictEqual(page.document.fire('contextmenu').prevented, false, 'the next right-click is normal');
});

test('page: a failed screenshot is reported as not active', async () => {
  const page = loadPage({ capture: false });
  assert.strictEqual((await page.ask('enableColorPicker')).active, false);
});

const OLD = { hex: '#123456', rgb: 'rgb(18, 52, 86)' };

test('popup: reopened while the picker is active, the button is on, even with an earlier color saved', async () => {
  const popup = await openPopup({ active: true }, { lastPickedColor: OLD });
  assert.strictEqual(popup.button(), 'Disable Picker');
  assert.match(popup.status(), / on$/);
  assert.strictEqual(popup.hex(), '#123456');
  popup.click();
  assert.ok(popup.sent.includes('disableColorPicker'), 'the first click turns it off');
  assert.strictEqual(popup.button(), 'Enable Picker');
});

test('popup: the button is off when the page picker is off or the page has no picker', async () => {
  for (const active of [false, undefined]) {
    const popup = await openPopup({ active }, { lastPickedColor: OLD });
    assert.match(popup.status(), / off$/);
    assert.strictEqual(popup.button(), 'Enable Picker');
  }
});

test('popup: while open, the button follows the page', async () => {
  const page = { active: true };
  const popup = await openPopup(page, {});
  page.active = false; // Esc, right-click or a pick
  popup.poll();
  assert.strictEqual(popup.button(), 'Enable Picker');
  page.active = true; // keyboard shortcut
  popup.poll();
  assert.strictEqual(popup.button(), 'Disable Picker');
  page.active = undefined; // the page was reloaded
  popup.poll();
  assert.strictEqual(popup.button(), 'Enable Picker');
});

test('popup: a color picked earlier on this page does not turn the button back on', async () => {
  const page = { active: true, color: { hex: '#00ff00', rgb: 'rgb(0, 255, 0)' } };
  const popup = await openPopup(page, { lastPickedColor: OLD });
  page.active = false;
  popup.poll();
  assert.strictEqual(popup.button(), 'Enable Picker');
  popup.storageChanged({ lastPickedColor: { newValue: page.color } });
  assert.strictEqual(popup.hex(), '#00ff00');
  assert.strictEqual(popup.button(), 'Enable Picker');
});

test('popup: Esc in the popup turns an active picker off', async () => {
  const page = { active: true };
  const popup = await openPopup(page, {});
  popup.key('Escape');
  assert.strictEqual(page.active, false);
});

test('popup: Enable closes the popup only if the picker really started', async () => {
  const good = await openPopup({ active: false }, {});
  good.click();
  assert.strictEqual(good.closed(), true);
  const bad = await openPopup({ active: false, captureFails: true }, {});
  bad.click();
  assert.strictEqual(bad.closed(), false);
  assert.strictEqual(bad.button(), 'Enable Picker');
});
