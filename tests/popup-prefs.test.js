const test = require('node:test');
const assert = require('node:assert');
const PopupPrefs = require('../popup-prefs.js');

function memoryStorage() {
  const data = {};
  return { getItem: (k) => (k in data ? data[k] : null), setItem: (k, v) => { data[k] = String(v); } };
}

function useStorage(storage) {
  Object.defineProperty(globalThis, 'localStorage', { value: storage, configurable: true });
}

test('returns the fallback until a choice is saved, then the choice', () => {
  useStorage(memoryStorage());
  assert.strictEqual(PopupPrefs.get('auditView', ['seo', 'a11y'], 'seo'), 'seo');
  PopupPrefs.set('auditView', 'a11y');
  assert.strictEqual(PopupPrefs.get('auditView', ['seo', 'a11y'], 'seo'), 'a11y');
});

test('ignores a saved choice that no longer exists', () => {
  useStorage(memoryStorage());
  PopupPrefs.set('auditView', 'removed');
  assert.strictEqual(PopupPrefs.get('auditView', ['seo', 'a11y'], 'seo'), 'seo');
});

test('works when storage is blocked', () => {
  useStorage({ getItem() { throw new Error('blocked'); }, setItem() { throw new Error('blocked'); } });
  PopupPrefs.set('auditView', 'a11y');
  assert.strictEqual(PopupPrefs.get('auditView', ['seo', 'a11y'], 'seo'), 'seo');
});
