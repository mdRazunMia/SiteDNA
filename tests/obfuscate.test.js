var test = require('node:test');
var assert = require('node:assert');
var harden = require('../scripts/obfuscate.js');

var avail = harden.available();
// terser / javascript-obfuscator are build-time devDependencies. Skip if a bare checkout hasn't
// run `npm install`; the build itself falls back to readable source in that case.
var SKIP = !avail.terser ? { skip: 'terser not installed (run npm install)' } : {};

// A sample that mirrors the extension's shape: a global shared across files, an IIFE with a public
// API, and a comment that must not survive.
var SAMPLE = [
  '// secret comment that must be stripped',
  'var SiteAuth = (function () {',
  '  function privateHelper(x) { return x + 1; }',
  '  return { signInWithGoogle: function () { return privateHelper(41); } };',
  '})();',
  'var SITEDNA_CONFIG = { SUPABASE_URL: "https://example.supabase.co" };'
].join('\n');

test('minify strips comments but keeps global and public property names', SKIP, async function () {
  var out = await harden.transformJs(SAMPLE, 'auth.js', { obfuscate: false });
  assert.doesNotMatch(out, /secret comment/, 'comment should be stripped');
  assert.match(out, /SiteAuth/, 'global SiteAuth must be preserved');
  assert.match(out, /SITEDNA_CONFIG/, 'global SITEDNA_CONFIG must be preserved');
  assert.match(out, /signInWithGoogle/, 'public API property must be preserved');
  assert.ok(out.length < SAMPLE.length, 'output should be smaller than source');
});

test('pre-minified vendor bundles are left untouched', SKIP, async function () {
  var vendor = '// keep me\nvar X=1;';
  var out = await harden.transformJs(vendor, 'lib/jszip.min.js', { obfuscate: true });
  assert.strictEqual(out, vendor);
});

var OBF = (!avail.terser || !avail.obfuscator) ? { skip: 'javascript-obfuscator not installed' } : {};

test('obfuscate keeps globals/public API and emits no eval or Function (CSP-safe)', OBF, async function () {
  var out = await harden.transformJs(SAMPLE, 'auth.js', { obfuscate: true });
  assert.match(out, /SiteAuth/, 'global SiteAuth must survive obfuscation (renameGlobals off)');
  assert.match(out, /SITEDNA_CONFIG/, 'global SITEDNA_CONFIG must survive obfuscation');
  assert.match(out, /signInWithGoogle/, 'public API property must survive obfuscation');
  assert.doesNotMatch(out, /\beval\s*\(/, 'no eval (extension pages forbid it under CSP)');
  assert.doesNotMatch(out, /new Function\s*\(|\bFunction\s*\(\s*['"`]/, 'no Function constructor');
});

test('obfuscated files get a per-file identifier prefix so siblings do not collide', OBF, async function () {
  var a = await harden.transformJs(SAMPLE, 'background.js', { obfuscate: true });
  var b = await harden.transformJs(SAMPLE, 'auth.js', { obfuscate: true });
  var prefixRe = /_0x[0-9a-f]{6}_/g;
  var pa = (a.match(prefixRe) || [])[0];
  var pb = (b.match(prefixRe) || [])[0];
  assert.ok(pa, 'background.js output should carry a namespaced prefix');
  assert.ok(pb, 'auth.js output should carry a namespaced prefix');
  assert.notStrictEqual(pa, pb, 'different files must use different prefixes');
});

// popup-devtools.js passes this function to executeScript({ func }), which sends only the function's
// own source to the page, so it must not depend on helpers elsewhere in the built file.
test('collectPageSignals stays self-contained in the obfuscated build', OBF, async function () {
  var vm = require('node:vm');
  var src = require('node:fs').readFileSync(require('node:path').join(__dirname, '..', 'page-scan.js'), 'utf8');
  var out = await harden.transformJs(src, 'page-scan.js', { obfuscate: true });
  var context = vm.createContext({ atob: atob });
  context.window = context;
  vm.runInContext(out, context);
  var fn = vm.runInContext('PageScan.collectPageSignals.toString()', context);
  assert.doesNotMatch(fn, /_0x[0-9a-f]{6}_/, 'injected function must not use string-array helpers');
});
