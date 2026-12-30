'use strict';
const test = require('node:test');
const assert = require('node:assert');
const { loadPage, openPopup, tick } = require('./page-popup-harness.js');

// ---- the page (content.js) ----

// Turns the inspector on and hovers a button, so its styles show in the box on the page
async function inspect(options) {
  const page = loadPage(options);
  await page.ask('enableInspector');
  const target = page.document.body.appendChild(page.element('button'));
  page.document.fire('mouseover', { target });
  page.box = () => page.document.getElementById('dsa-inspector-tooltip');
  page.copyButton = page.box().find((el) => el.textContent === 'Copy CSS');
  return page;
}

test('page: hovering and clicking an element keep the inspector on', async () => {
  const page = await inspect();
  page.document.fire('click', { target: page.document.body.children[2] });
  page.window.fire('keydown', { key: 'a' });
  assert.strictEqual(await page.inspecting(), true);
  assert.ok(page.box());
});

test('page: Copy CSS copies, then turns the inspector off', async () => {
  const page = await inspect();
  page.copyButton.fire('click');
  await tick();
  assert.match(page.copied[0], /^\/\* button \*\/[^]*color: red;/);
  assert.strictEqual(await page.inspecting(), false);
  assert.strictEqual(page.box(), null, 'the box is gone');
  assert.strictEqual(page.document.getElementById('dsa-cp-toast').textContent, 'CSS copied!');
});

test('page: a copy that did not happen leaves the inspector on', async () => {
  for (const options of [{ signedIn: false }, { copyWorks: false }]) {
    const page = await inspect(options);
    page.copyButton.fire('click');
    await tick();
    assert.strictEqual(await page.inspecting(), true);
    assert.notStrictEqual(page.copyButton.textContent, 'Copied!');
  }
});

test('page: copying selected text with the keyboard turns the inspector off', async () => {
  const page = await inspect();
  page.document.fire('copy');
  await tick();
  assert.strictEqual(await page.inspecting(), true, 'nothing was selected, so nothing was copied');
  page.selection = 'color: red;';
  page.document.fire('copy');
  assert.ok(page.box(), 'the text is still there while the browser copies it');
  await tick();
  assert.strictEqual(await page.inspecting(), false);
});

test('page: Esc turns the inspector off', async () => {
  const page = await inspect();
  page.window.fire('keydown', { key: 'Escape', isTrusted: false });
  assert.strictEqual(await page.inspecting(), true, 'a page script cannot turn it off');
  page.window.fire('keydown', { key: 'Escape' });
  assert.strictEqual(await page.inspecting(), false);
  assert.strictEqual(page.box(), null);
  assert.deepStrictEqual(page.copied, []);
});

test('page: right-click turns the inspector off, and only then hides the browser menu', async () => {
  const page = await inspect();
  assert.strictEqual(page.window.fire('contextmenu', { isTrusted: false }).prevented, false);
  assert.strictEqual(await page.inspecting(), true, 'a page script cannot turn it off');
  assert.strictEqual(page.window.fire('contextmenu').prevented, true);
  assert.strictEqual(await page.inspecting(), false);
  assert.strictEqual(page.window.fire('contextmenu').prevented, false, 'the next right-click is normal');
});

test('page: a right-click whose menu event the page swallowed still turns the inspector off', async () => {
  const page = await inspect();
  page.window.fire('pointerup', { button: 0 });
  page.window.fire('pointerup', { button: 2, isTrusted: false });
  await new Promise((r) => setTimeout(r, 80));
  assert.strictEqual(await page.inspecting(), true, 'only a real right-click counts');
  page.window.fire('pointerup', { button: 2 });
  await new Promise((r) => setTimeout(r, 80));
  assert.strictEqual(await page.inspecting(), false);
});

test('page: embedded frames let the mouse through only while inspecting', async () => {
  const page = await inspect();
  const style = () => page.document.head.find((el) => el.id === 'dsa-inspector-frames');
  assert.match(style().textContent, /iframe,object,embed\{pointer-events:none!important\}/);
  page.window.fire('contextmenu');
  assert.strictEqual(style(), null);
});

test('page: an embedded frame can still be inspected', async () => {
  const page = await inspect();
  const holder = page.document.body.appendChild(page.element('div'));
  holder.appendChild(page.element('iframe')); // 10 x 10 px
  const shown = () => page.document.getElementById('dsa-inspector-content').textContent;
  page.document.fire('mousemove', { target: holder, clientX: 5, clientY: 5 });
  assert.match(shown(), /^\/\* iframe \*\//);
  page.document.fire('mousemove', { target: holder, clientX: 50, clientY: 50 });
  assert.match(shown(), /^\/\* div \*\//);
});

test('page: Esc works even if the keyboard was in an embedded frame', async () => {
  const page = loadPage();
  page.document.activeElement = page.element('iframe');
  await page.ask('enableInspector');
  assert.strictEqual(page.document.activeElement, page.document.body);
});

// ---- the popup (popup.js) ----

const CSS = 'button { color: red; }';

test('popup: reopened while the inspector is on, the button turns it off', async () => {
  const page = { active: false, inspecting: true, css: CSS };
  const popup = await openPopup(page, {});
  assert.strictEqual(popup.inspectorButton(), 'Disable Inspector');
  assert.match(popup.inspectorStatus(), / on$/);
  assert.strictEqual(popup.inspectorCode(), CSS);
  popup.clickInspector();
  assert.strictEqual(page.inspecting, false);
  assert.strictEqual(popup.inspectorButton(), 'Enable Inspector');
});

test('popup: the button is off when the inspector is off or the page has none', async () => {
  for (const active of [false, undefined]) {
    const popup = await openPopup({ active }, {});
    assert.strictEqual(popup.inspectorButton(), 'Enable Inspector');
    assert.match(popup.inspectorStatus(), / off$/);
  }
});

test('popup: while open, the button and the styles follow the page', async () => {
  const page = { active: false, inspecting: true };
  const popup = await openPopup(page, {});
  page.css = CSS;
  popup.poll();
  assert.strictEqual(popup.inspectorCode(), CSS);
  page.inspecting = false; // a copy, Esc or a right-click on the page
  popup.poll();
  assert.strictEqual(popup.inspectorButton(), 'Enable Inspector');
  assert.strictEqual(popup.inspectorCode(), CSS, 'the last styles stay');
  page.inspecting = true;
  popup.poll();
  assert.strictEqual(popup.inspectorButton(), 'Disable Inspector');
  page.active = undefined; // the page was reloaded
  popup.poll();
  assert.strictEqual(popup.inspectorButton(), 'Enable Inspector');
});

test('popup: turning the inspector on closes the popup, turning it off does not', async () => {
  const page = { active: false, inspecting: false };
  const popup = await openPopup(page, {});
  popup.clickInspector();
  assert.strictEqual(page.inspecting, true);
  assert.strictEqual(popup.closed(), true);

  const reopened = await openPopup(page, {});
  assert.strictEqual(reopened.inspectorButton(), 'Disable Inspector');
  reopened.clickInspector();
  assert.strictEqual(page.inspecting, false);
  assert.strictEqual(reopened.closed(), false);
});

test('popup: it stays open to show the error if the inspector could not start', async () => {
  const popup = await openPopup({ active: undefined }, {});
  popup.clickInspector();
  assert.strictEqual(popup.closed(), false);
});

test('popup: Copy turns the inspector off, unless the copy failed', async () => {
  const page = { active: false, inspecting: true, css: CSS };
  const popup = await openPopup(page, {});
  await popup.copyStyles();
  assert.deepStrictEqual(popup.copied, [CSS]);
  assert.strictEqual(page.inspecting, false);
  assert.strictEqual(popup.inspectorButton(), 'Enable Inspector');

  const blocked = { active: false, inspecting: true, css: CSS, copyFails: true };
  await (await openPopup(blocked, {})).copyStyles();
  assert.strictEqual(blocked.inspecting, true);
});

test('popup: Esc in the popup turns the inspector off', async () => {
  const page = { active: false, inspecting: true };
  const popup = await openPopup(page, {});
  popup.key('Escape');
  assert.strictEqual(page.inspecting, false);
});
