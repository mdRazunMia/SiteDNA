var test = require('node:test');
var assert = require('node:assert');
var manifest = require('../manifest.json');

test('manifest declares storage and identity permissions', function () {
  assert.ok(manifest.permissions.indexOf('storage') !== -1);
  assert.ok(manifest.permissions.indexOf('identity') !== -1);
});
