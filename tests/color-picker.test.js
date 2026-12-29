'use strict';
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');
const vm = require('vm');

const read = (f) => fs.readFileSync(path.join(__dirname, '..', f), 'utf8');
const tick = () => new Promise((r) => setTimeout(r, 5));

// ---- the page (content.js) ----

function eventTarget() {
  const handlers = {};
  return {
    handlers,
    addEventListener(type, fn) { (handlers[type] = handlers[type] || []).push(fn); },
    removeEventListener(type, fn) { handlers[type] = (handlers[type] || []).filter((h) => h !== fn); },
    fire(type, props) {
      const e = Object.assign({ isTrusted: true, prevented: false, preventDefault() { e.prevented = true; }, stopPropagation() {} }, props);
      (handlers[type] || []).slice().forEach((fn) => fn(e));
      return e;
    }
  };
}

function loadPage(capture) {
  const ctx2d = { drawImage() {}, clearRect() {}, getImageData: () => ({ data: [255, 0, 0, 255] }) };
  const element = () => ({
    style: {}, width: 0, height: 0,
    appendChild() {}, removeChild() {}, remove() {}, focus() {}, select() {}, contains: () => false,
    getContext: () => ctx2d
  });
  const sent = [];
  let onMessage;
  const document = Object.assign(eventTarget(), { body: element(), documentElement: element(), head: element(), createElement: element, getElementById: (id) => (/^dsa-cp-(hex|rgb|mag)/.test(id) ? element() : null), execCommand() {} });
  const window = Object.assign(eventTarget(), { devicePixelRatio: 1, innerWidth: 100, innerHeight: 100 });
  vm.runInNewContext(read('content.js'), {
    document, window, console: { error() {}, log() {} }, setTimeout: () => 0, navigator: {},
    CopyGate: { check: (open, cb) => cb(true) },
    Image: class { constructor() { this.width = 100; this.height = 100; } set src(v) { setImmediate(() => this.onload()); } },
    chrome: { runtime: {
      onMessage: { addListener: (fn) => { onMessage = fn; } },
      sendMessage: (msg) => {
        sent.push(msg);
        return Promise.resolve(capture === false ? { success: false } : { success: true, dataUrl: 'data:,' });
      }
    } }
  });
  // Copies the answer out of the other realm so deepStrictEqual can compare it
  const ask = (action) => new Promise((resolve) => onMessage({ action }, {}, (r) => resolve(JSON.parse(JSON.stringify(r)))));
  const active = async () => (await ask('getPickerState')).active;
  return { document, ask, active, sent };
}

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
  const page = loadPage(false);
  assert.strictEqual((await page.ask('enableColorPicker')).active, false);
});

// ---- the popup (popup.js) ----

// Any element, with just enough behavior for initApp() to run
function fakeElement() {
  const listeners = {};
  const own = {
    style: {}, dataset: {}, textContent: '', className: '',
    classList: { add() {}, remove() {}, toggle() {}, contains: () => false },
    addEventListener(type, fn) { (listeners[type] = listeners[type] || []).push(fn); },
    fire(type, e) { (listeners[type] || []).forEach((fn) => fn(e || {})); },
    querySelectorAll: () => [], querySelector: () => fakeElement(), getAttribute: () => null,
    appendChild(child) { own.textContent += child.textContent; return child; }
  };
  return new Proxy(own, { get: (t, k) => (k in t ? t[k] : () => {}), set: (t, k, v) => { t[k] = v; return true; } });
}

// Opens the popup over a page whose picker state is page.active (undefined: nothing answers there)
async function openPopup(page, stored) {
  const elements = {};
  const intervals = [];
  const storageListeners = [];
  const sent = [];
  const runtime = {};
  const document = Object.assign(fakeElement(), {
    getElementById: (id) => (elements[id] = elements[id] || fakeElement()),
    createElement: fakeElement
  });
  const windowStub = fakeElement();
  let closed = false;
  windowStub.close = () => { closed = true; };
  const chrome = {
    runtime,
    action: { setBadgeText() {} },
    scripting: { executeScript() {} },
    tabs: {
      query: (q, cb) => cb([{ id: 1, url: 'https://example.com/', title: 'Example' }]),
      sendMessage: (id, msg, cb) => {
        sent.push(msg.action);
        if (page.active === undefined) {
          runtime.lastError = { message: 'no receiver' };
          cb();
          delete runtime.lastError;
          return;
        }
        if (msg.action === 'enableColorPicker') page.active = !page.captureFails;
        if (msg.action === 'disableColorPicker') page.active = false;
        if (/Picker/.test(msg.action)) cb({ success: true, active: page.active });
        else if (msg.action === 'getPickedColor') cb({ success: true, color: page.color || null });
      }
    },
    storage: {
      local: { get: (d, cb) => setImmediate(() => cb(Object.assign({}, d, stored))), set() {}, remove() {} },
      onChanged: { addListener: (fn) => storageListeners.push(fn) }
    }
  };
  const sandbox = {
    document, window: windowStub, chrome, console, URL, navigator: { clipboard: { writeText: () => Promise.resolve() } },
    localStorage: { getItem: () => null, setItem() {} },
    setInterval: (fn) => intervals.push(fn), clearInterval() {}, setTimeout: () => 0, clearTimeout() {},
    SignInGate: { guard: (fn) => fn, run: (fn) => fn(), signedIn: () => true },
    ScanLoader: { init() {}, start: () => () => {} },
    PopupPrefs: { get: (k, allowed, d) => d, set() {} },
    PopupTools: { init() {}, show() {}, applyAssetFilter() {}, setColor() {}, iconButton: fakeElement, exportFormat: () => 'md' },
    PopupCards: require('../popup-cards.js'),
    HostAccess: {}
  };
  vm.runInNewContext(read('popup.js') + '\ninitApp();', sandbox);
  await tick();
  return {
    sent,
    button: () => elements.togglePicker.textContent,
    status: () => elements.pickerStatus.className,
    hex: () => elements.pickedHex && elements.pickedHex.textContent,
    click: () => elements.togglePicker.fire('click'),
    key: (key) => document.fire('keydown', { key }),
    poll: () => intervals.forEach((fn) => fn()),
    storageChanged: (changes) => storageListeners.forEach((fn) => fn(changes, 'local')),
    closed: () => closed
  };
}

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
