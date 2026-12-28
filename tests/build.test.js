var test = require('node:test');
var assert = require('node:assert');
var build = require('../scripts/build.js');
var manifest = require('../manifest.json');

test('every file the manifest and pages refer to is packaged', function () {
  assert.doesNotThrow(function () { build.checkReferences(manifest); });
});

test('store packages never contain keys, the website, docs or tests', function () {
  build.FILES.forEach(function (f) {
    assert.doesNotMatch(f, /^(keys|docs|tests|dist|scripts)\/|\.pem$|^(landing|privacy|terms)\.html$|^README/);
  });
});

test('Chromium package drops the manifest key', function () {
  var m = build.chromiumManifest(manifest);
  assert.strictEqual(m.key, undefined);
  assert.strictEqual(m.background.service_worker, 'background.js');
});

test('Firefox package uses an event page and declares data collection', function () {
  var m = build.firefoxManifest(manifest);
  assert.strictEqual(m.key, undefined);
  assert.deepStrictEqual(m.background, { scripts: ['config.js', 'auth.js', 'background.js'] });
  var g = m.browser_specific_settings.gecko;
  assert.match(g.id, /@/);
  assert.ok(parseFloat(g.strict_min_version) >= 140);
  assert.deepStrictEqual(g.data_collection_permissions.optional, ['websiteContent']);
  assert.strictEqual(m.minimum_chrome_version, undefined);
});

test('unpacked download keeps the manifest key so the extension ID is stable', function () {
  var m = build.unpackedManifest(manifest);
  assert.strictEqual(m.key, manifest.key);
  assert.ok(m.key && m.key.length > 100);
});

test('sign-in switched off: packages ask for nothing they do not use', function () {
  ['chromiumManifest', 'unpackedManifest', 'firefoxManifest'].forEach(function (name) {
    var m = build[name](manifest, false);
    assert.strictEqual(m.permissions.indexOf('identity'), -1, name);
    assert.ok(m.permissions.indexOf('storage') !== -1, name);
  });
  var data = build.firefoxManifest(manifest, false).browser_specific_settings.gecko.data_collection_permissions;
  assert.deepStrictEqual(data.required, ['none']);
});

test('sign-in switched on: packages can sign in and declare the account data', function () {
  ['chromiumManifest', 'unpackedManifest', 'firefoxManifest'].forEach(function (name) {
    assert.ok(build[name](manifest, true).permissions.indexOf('identity') !== -1, name);
  });
  var data = build.firefoxManifest(manifest, true).browser_specific_settings.gecko.data_collection_permissions;
  assert.deepStrictEqual(data.required, ['authenticationInfo', 'personallyIdentifyingInfo']);
});

test('the switch is read from config.js', function () {
  var src = require('fs').readFileSync(require('path').join(__dirname, '..', 'config.js'), 'utf8');
  assert.strictEqual(build.signInRequired(), /SIGN_IN_REQUIRED: true/.test(src));
});
