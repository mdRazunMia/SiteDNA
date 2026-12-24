#!/usr/bin/env node
// Build-time hardening for the release packages.
//
// Two layers, both optional — if the dev dependencies aren't installed the build still runs and
// just copies the readable source (with a warning), so `node scripts/build.js` keeps working on a
// machine that never ran `npm install`.
//
//   1. minify  (terser)               — always, when available. Strips every comment and all
//                                        whitespace, mangles LOCAL identifiers, removes dead code,
//                                        emits no source map.
//   2. obfuscate (javascript-obfuscator) — only with `--obfuscate`. Adds string-array encoding
//                                        (API paths and UI text are no longer plain text) and
//                                        mangles local names further.
//
// IMPORTANT — what is deliberately NOT done, so the extension keeps working and passes store review:
//   * Global / top-level names are never renamed. The extension shares globals across separately
//     loaded files (SITEDNA_CONFIG, SiteAuth, HostAccess, PageScan, PopupTools, and the content
//     functions injected together such as extractDesignSystem / initApp). terser keeps top-level
//     names (mangle.toplevel = false) and the obfuscator keeps them (renameGlobals = false).
//   * Object property names are never renamed, so the public API surface (SiteAuth.signInWithGoogle,
//     message `action` fields, etc.) is intact.
//   * No eval / Function / self-defending code: the extension pages run under a strict CSP
//     (script-src 'self') that forbids eval, and the content world must stay predictable.
//
// Obfuscation raises the bar but CANNOT make a browser extension reverse-proof: every byte runs in
// the user's browser and can be unpacked, pretty-printed and traced. Treat it as friction, never as
// a secret store — never put a real secret in the client (the Supabase anon key is public by design).
'use strict';

var crypto = require('crypto');
var terser, obfuscator;
try { terser = require('terser'); } catch (e) { terser = null; }
try { obfuscator = require('javascript-obfuscator'); } catch (e) { obfuscator = null; }

function available() { return { terser: !!terser, obfuscator: !!obfuscator }; }

// Files that are already minified vendor bundles — leave byte-identical to their upstream release.
function isPreMinified(file) { return /\.min\.js$/.test(file); }

// Files with a function passed to chrome.scripting.executeScript({ func }). Chrome sends only that
// function's own source to the page, so it can't reach the string-array helpers the obfuscator adds
// at file level and would throw a ReferenceError there. These files are minified but not obfuscated.
var MINIFY_ONLY = ['page-scan.js'];

var TERSER_OPTS = {
  compress: { passes: 2 },        // toplevel defaults to false -> unused globals are kept
  mangle: { toplevel: false },    // never rename globals; only locals inside functions
  format: { comments: false },    // strip every comment
  sourceMap: false
};

var OBFUSCATOR_OPTS = {
  compact: true,
  renameGlobals: false,           // critical: cross-file globals must keep their names
  identifierNamesGenerator: 'mangled',
  stringArray: true,
  stringArrayEncoding: ['base64'],
  stringArrayThreshold: 0.75,
  splitStrings: false,
  // everything below is left OFF on purpose (CSP safety / performance / store review):
  controlFlowFlattening: false,
  deadCodeInjection: false,
  selfDefending: false,
  debugProtection: false,
  disableConsoleOutput: false,
  unicodeEscapeSequence: false,
  target: 'browser'
};

// Transforms one JavaScript file's source. Returns the (possibly unchanged) code.
// opts: { obfuscate: bool }. Never throws for a pre-minified file; on a real transform error it
// throws so the build fails loudly rather than shipping an untouched file by surprise.
function transformJs(code, file, opts) {
  opts = opts || {};
  if (isPreMinified(file)) return Promise.resolve(code);

  var step = terser
    ? terser.minify(code, TERSER_OPTS).then(function (out) {
        if (out.error) throw out.error;
        return out.code;
      })
    : Promise.resolve(code);

  return step.then(function (minified) {
    if (opts.obfuscate && obfuscator && MINIFY_ONLY.indexOf(file) === -1) {
      // Every file shares a global scope with its siblings (importScripts into the worker, the
      // popup's many <script> tags, the content scripts injected together). The obfuscator names
      // its string-array accessor and helpers the same way in each file, so without a unique prefix
      // per file they collide ("Identifier already declared") and the file fails to load. A short
      // hash of the file name namespaces every generated identifier.
      var prefix = '_0x' + crypto.createHash('sha1').update(file).digest('hex').slice(0, 6) + '_';
      var fileOpts = Object.assign({}, OBFUSCATOR_OPTS, { identifiersPrefix: prefix });
      return obfuscator.obfuscate(minified, fileOpts).getObfuscatedCode();
    }
    return minified;
  });
}

module.exports = {
  transformJs: transformJs,
  available: available,
  isPreMinified: isPreMinified,
  TERSER_OPTS: TERSER_OPTS,
  OBFUSCATOR_OPTS: OBFUSCATOR_OPTS
};
