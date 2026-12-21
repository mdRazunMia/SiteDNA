var test = require('node:test');
var assert = require('node:assert');
var manifest = require('../manifest.json');

test('manifest declares storage and identity permissions', function () {
  assert.ok(manifest.permissions.indexOf('storage') !== -1);
  assert.ok(manifest.permissions.indexOf('identity') !== -1);
});

test('no content scripts on every site: scripts are injected on demand with activeTab', function () {
  assert.strictEqual(manifest.content_scripts, undefined);
  assert.ok(manifest.permissions.indexOf('activeTab') !== -1);
  assert.ok(manifest.permissions.indexOf('scripting') !== -1);
});

test('all-sites access is optional, never required', function () {
  assert.strictEqual(manifest.host_permissions, undefined);
  assert.deepStrictEqual(manifest.optional_host_permissions, ['<all_urls>']);
  assert.strictEqual(manifest.permissions.indexOf('tabs'), -1);
});

test('extension pages keep a strict CSP', function () {
  var csp = manifest.content_security_policy.extension_pages;
  assert.match(csp, /script-src 'self';/);
  assert.match(csp, /object-src 'none'/);
  assert.doesNotMatch(csp, /unsafe-eval|unsafe-inline|https?:/);
});

test('one product name everywhere in the manifest', function () {
  assert.strictEqual(manifest.name, 'Design Scanner');
  assert.match(manifest.commands._execute_action.description, /Design Scanner/);
  assert.ok(manifest.description.length <= 132);
});
