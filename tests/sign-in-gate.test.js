'use strict';
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');

const GATE = path.join(__dirname, '..', 'sign-in-gate.js');
const COPY = path.join(__dirname, '..', 'copy-gate.js');
const tick = () => new Promise((r) => setImmediate(r));

// A fresh gate whose saved session is the given one (or an error)
function load(session) {
  let onChanged;
  globalThis.SiteAuth = {
    getSession: () => (session instanceof Error ? Promise.reject(session) : Promise.resolve(session))
  };
  globalThis.chrome = { storage: { onChanged: { addListener: (fn) => { onChanged = fn; } } } };
  delete require.cache[GATE];
  const gate = require(GATE);
  return { gate, change: (value, area) => onChanged({ sitedna_session: { newValue: value } }, area || 'local') };
}

test('signed in: a copy or download runs at once, inside the click', async () => {
  const { gate } = load({ access_token: 'a' });
  const calls = [];
  await gate.init({ prompt: () => calls.push('prompt') });
  gate.run(() => calls.push('action'));
  assert.deepStrictEqual(calls, ['action']);
});

test('signed out: asks for sign-in instead, and hands over the action', async () => {
  const { gate } = load(null);
  const calls = [];
  let kept;
  await gate.init({ prompt: (action) => { calls.push('prompt'); kept = action; } });
  gate.run(() => calls.push('action'));
  assert.deepStrictEqual(calls, ['prompt']);
  kept();
  assert.deepStrictEqual(calls, ['prompt', 'action']);
});

test('a session that cannot be read counts as signed out', async () => {
  const { gate } = load(new Error('not configured'));
  const calls = [];
  await assert.rejects(gate.init({ prompt: () => calls.push('prompt') }));
  gate.run(() => calls.push('action'));
  assert.deepStrictEqual(calls, ['prompt']);
});

test('a click before the session is known waits for it', async () => {
  const { gate } = load({ access_token: 'a' });
  const calls = [];
  gate.init({ prompt: () => calls.push('prompt') });
  gate.run(() => calls.push('action'));
  assert.deepStrictEqual(calls, []);
  await tick();
  assert.deepStrictEqual(calls, ['action']);
});

test('follows sign-in and sign-out while the page is open', async () => {
  const { gate, change } = load(null);
  await gate.init({ prompt: () => {} });
  change({ access_token: 'a' });
  assert.strictEqual(gate.signedIn(), true);
  change(undefined, 'sync');
  assert.strictEqual(gate.signedIn(), true);
  change(undefined);
  assert.strictEqual(gate.signedIn(), false);
});

test('guard keeps the clicked button and the event', async () => {
  const { gate } = load({ access_token: 'a' });
  await gate.init({ prompt: () => {} });
  let got;
  const button = { onclick: gate.guard(function (e) { got = [this, e]; }) };
  button.onclick('event');
  assert.deepStrictEqual(got, [button, 'event']);
});

function loadCopyGate(sendMessage) {
  globalThis.chrome = { runtime: { sendMessage } };
  delete require.cache[COPY];
  return require(COPY);
}

test('page tools: only a clear yes from the extension allows a copy', () => {
  const answer = (reply) => {
    let result;
    loadCopyGate((msg, cb) => cb(reply)).check(true, (ok) => { result = ok; });
    return result;
  };
  assert.strictEqual(answer({ signedIn: true }), true);
  assert.strictEqual(answer({ signedIn: false }), false);
  assert.strictEqual(answer(undefined), false);
});

test('page tools: an extension that was reloaded does not allow a copy', () => {
  let result;
  loadCopyGate(() => { throw new Error('Extension context invalidated.'); }).check(true, (ok) => { result = ok; });
  assert.strictEqual(result, false);
});

test('the page scripts load the copy gate everywhere they are injected', () => {
  ['background.js', 'popup.js'].forEach((f) => {
    const src = fs.readFileSync(path.join(__dirname, '..', f), 'utf8');
    const lists = src.match(/\[[^\]]*'content\.js'\]/g);
    assert.ok(lists.length);
    lists.forEach((l) => assert.match(l, /'copy-gate\.js'/));
  });
});

test('switched off: copies run at once, even before init, and no session is read', async () => {
  const { gate } = load(new Error('must not be read'));
  globalThis.SITEDNA_CONFIG = { SIGN_IN_REQUIRED: false };
  try {
    const calls = [];
    gate.run(() => calls.push('early'));
    assert.strictEqual(await gate.init({ prompt: () => calls.push('prompt') }), null);
    gate.run(() => calls.push('action'));
    assert.deepStrictEqual(calls, ['early', 'action']);
    assert.strictEqual(gate.signedIn(), true);
    assert.strictEqual(gate.required(), false);
  } finally { delete globalThis.SITEDNA_CONFIG; }
});

test('switched on: sign-in is required', () => {
  const { gate } = load(null);
  globalThis.SITEDNA_CONFIG = { SIGN_IN_REQUIRED: true };
  try { assert.strictEqual(gate.required(), true); } finally { delete globalThis.SITEDNA_CONFIG; }
});
