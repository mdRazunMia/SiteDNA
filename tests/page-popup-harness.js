'use strict';
// Runs content.js (the page) and popup.js (the popup) in node:vm with a fake DOM, for the tests of
// the tools that are switched on in the popup and used on the page.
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

// options: capture false (no screenshot), signedIn false, copyWorks false
function loadPage(options) {
  const opts = Object.assign({ capture: true, signedIn: true, copyWorks: true }, options);
  const ctx2d = { drawImage() {}, clearRect() {}, getImageData: () => ({ data: [255, 0, 0, 255] }) };
  const element = (tag) => {
    const el = Object.assign(eventTarget(), {
      tagName: String(tag || 'div').toUpperCase(), id: '', className: '', textContent: '', value: '',
      style: {}, width: 0, height: 0, children: [], parent: null,
      appendChild(child) { child.parent = el; el.children.push(child); return child; },
      removeChild(child) { el.children = el.children.filter((c) => c !== child); child.parent = null; },
      remove() { if (el.parent) el.parent.removeChild(el); },
      find(fn) {
        for (const c of el.children) { const hit = fn(c) ? c : c.find(fn); if (hit) return hit; }
        return null;
      },
      querySelector: (sel) => el.find((c) => '#' + c.id === sel),
      closest(sel) { for (let n = el; n; n = n.parent) if ('#' + n.id === sel) return n; return null; },
      querySelectorAll(sel) {
        const tags = sel.toUpperCase().split(',');
        return el.children.flatMap((c) => (tags.includes(c.tagName) ? [c] : []).concat(c.querySelectorAll(sel)));
      },
      contains: () => false,
      focus() {}, blur() { document.activeElement = document.body; }, select() { selected = el.value; },
      getBoundingClientRect: () => ({ left: 0, top: 0, right: 10, bottom: 10, width: 10, height: 10 }),
      getContext: () => ctx2d
    });
    return el;
  };
  let selected = '';
  const copied = [];
  const sent = [];
  let onMessage;
  const document = Object.assign(eventTarget(), { 
    body: element('body'), documentElement: element('html'), head: element('head'), createElement: element,
    getElementById: (id) => (/^dsa-cp-(hex|rgb|mag)/.test(id) ? element() : document.body.querySelector('#' + id)),
    execCommand: () => { if (opts.copyWorks) copied.push(selected); return opts.copyWorks; }
  });
  const window = Object.assign(eventTarget(), { devicePixelRatio: 1, innerWidth: 100, innerHeight: 100, scrollX: 0, scrollY: 0,
    getComputedStyle: () => ({ getPropertyValue: (p) => (p === 'color' ? 'red' : '') }),
    getSelection: () => page.selection
  });
  const page = { document, window, copied, sent, element, selection: '' };
  vm.runInNewContext(read('content.js'), {
    document, window, console: { error() {}, log() {} }, navigator: {},
    setTimeout: (fn, ms) => { if (!ms) setImmediate(fn); else if (ms <= 50) setTimeout(fn, ms); return 0; },
    CopyGate: { check: (open, cb) => cb(opts.signedIn) },
    Image: class { constructor() { this.width = 100; this.height = 100; } set src(v) { setImmediate(() => this.onload()); } },
    chrome: { runtime: {
      onMessage: { addListener: (fn) => { onMessage = fn; } },
      sendMessage: (msg) => {
        sent.push(msg);
        return Promise.resolve(!opts.capture ? { success: false } : { success: true, dataUrl: 'data:,' });
      }
    } }
  });
  // Copies the answer out of the other realm so deepStrictEqual can compare it
  const ask = (action) => new Promise((resolve) => onMessage({ action }, {}, (r) => resolve(JSON.parse(JSON.stringify(r)))));
  page.ask = ask;
  page.active = async () => (await ask('getPickerState')).active;
  page.inspecting = async () => (await ask('getInspectorState')).active;
  return page;
}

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

// Opens the popup over a page whose picker state is page.active and whose inspector state is
// page.inspecting (page.active undefined: nothing answers there)
async function openPopup(page, stored) {
  const elements = {};
  const intervals = [];
  const storageListeners = [];
  const sent = [];
  const copied = [];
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
        if (msg.action === 'enableInspector') page.inspecting = true;
        if (msg.action === 'disableInspector') page.inspecting = false;
        if (msg.action === 'getInspectorState') cb({ success: true, active: !!page.inspecting, css: page.css || '' });
        else if (/Inspector/.test(msg.action)) cb({ success: true });
        else if (/Picker/.test(msg.action)) cb({ success: true, active: page.active });
        else if (msg.action === 'getPickedColor') cb({ success: true, color: page.color || null });
      }
    },
    storage: {
      local: { get: (d, cb) => setImmediate(() => cb(Object.assign({}, d, stored))), set() {}, remove() {} },
      onChanged: { addListener: (fn) => storageListeners.push(fn) }
    }
  };
  const sandbox = {
    document, window: windowStub, chrome, console, URL, navigator: { clipboard: { writeText: (text) => (page.copyFails ? Promise.reject(new Error('blocked')) : (copied.push(text), Promise.resolve())) } },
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
    copied,
    inspectorButton: () => elements.toggleInspector.textContent,
    inspectorStatus: () => elements.inspectorStatus.className,
    inspectorCode: () => elements.inspectorCode.textContent,
    clickInspector: () => elements.toggleInspector.fire('click'),
    copyStyles: () => { elements.copyInspectorStyles.fire('click'); return tick(); },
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

module.exports = { loadPage, openPopup, tick };
