#!/usr/bin/env node
// Builds three packages:
//   dist/unpacked/  + dist/design-scanner-unpacked-<version>.zip
//       The website's Download (people load it with "Load unpacked"). Keeps the manifest key, so
//       the extension ID, and with it the Google sign-in redirect URL, is the same on every computer.
//   dist/chromium/  + dist/design-scanner-chromium-<version>.zip
//       Chrome Web Store (also used by Brave), Microsoft Edge Add-ons, Opera add-ons
//   dist/firefox/   + dist/design-scanner-firefox-<version>.zip
//       addons.mozilla.org (AMO) and the website's Firefox download. Never obfuscated: Mozilla
//       doesn't allow that for any add-on, wherever it is hosted.
// Usage: node scripts/build.js
'use strict';
var fs = require('fs');
var path = require('path');
var JSZip = require('../lib/jszip.min.js');
var harden = require('./obfuscate.js');

var ROOT = path.join(__dirname, '..');
var DIST = path.join(ROOT, 'dist');

// Everything the extension needs at runtime. The website (landing, privacy, terms), docs, tests,
// keys/ and editor settings are never packaged.
var FILES = [
  'manifest.json',
  'background.js',
  'config.js', 'auth.js', 'sign-in-gate.js', 'sign-in-dialog.js', 'copy-gate.js', 'host-access.js',
  'popup.html', 'popup.js', 'popup-auth.js', 'popup-cards.js', 'popup-prefs.js', 'popup-tour.js', 'popup-scan-loader.js', 'recorder-camera-worker.js', 'popup-devtools.js',
  'popup-insights.js', 'popup-tools.js', 'styles.css',
  'page-scan.js', 'design-tools.js', 'font-finder.js', 'page-tools.js', 'insights-core.js',
  'page-insights.js', 'content.js',
  'editor.html', 'editor.js', 'editor.css',
  'recorder.html', 'recorder.js', 'recorder-compose.js', 'recorder.css',
  'responsive.html', 'responsive.js',
  'icon16.png', 'icon48.png', 'icon128.png',
  'logo-algomigo.png',
  'tour-tokens.webp', 'tour-editor.webp', 'tour-recorder.webp', 'tour-responsive.webp',
  'lib/jszip.min.js', 'lib/FileSaver.min.js', 'lib/js-beautify.js', 'lib/js-beautify-worker.js'
];

// Firefox needs a fixed add-on ID. It can't be changed after the first AMO upload.
var GECKO_ID = 'design-scanner@mdrazunmia.github.io';

// SIGN_IN_REQUIRED in config.js, as the extension itself reads it (anything but false is on)
function signInRequired() {
  var config = require('vm').runInNewContext(fs.readFileSync(path.join(ROOT, 'config.js'), 'utf8') + '\nSITEDNA_CONFIG');
  return config.SIGN_IN_REQUIRED !== false;
}

// Stores reject permissions that nothing uses, and only Google sign-in uses "identity"
function applySignIn(m, signIn) {
  if (!signIn) m.permissions = m.permissions.filter(function (p) { return p !== 'identity'; });
  return m;
}

function chromiumManifest(m, signIn) {
  m = applySignIn(JSON.parse(JSON.stringify(m)), signIn);
  delete m.key; // the stores assign their own key; uploads containing "key" are rejected
  return m;
}

// Unpacked installs get a random ID unless the manifest has a key. Supabase only redirects Google
// sign-in back to an allowed extension URL, so a random ID sends users to the website instead.
function unpackedManifest(m, signIn) {
  m = applySignIn(JSON.parse(JSON.stringify(m)), signIn);
  if (!m.key) throw new Error('manifest.json needs its "key" for the unpacked download');
  return m;
}

function firefoxManifest(m, signIn) {
  m = chromiumManifest(m, signIn);
  delete m.minimum_chrome_version;
  // Firefox runs MV3 backgrounds as event pages, not service workers
  m.background = { scripts: ['config.js', 'auth.js', 'background.js'] };
  m.browser_specific_settings = {
    gecko: {
      id: GECKO_ID,
      strict_min_version: '140.0',
      data_collection_permissions: {
        // Account sign-in sends the user's email (and Google name/picture) to Supabase
        required: signIn ? ['authenticationInfo', 'personallyIdentifyingInfo'] : ['none'],
        // CodePen export sends an element's HTML/CSS to codepen.io, only when the user asks
        optional: ['websiteContent']
      }
    },
    // Data-consent support arrived in Firefox for Android 142
    gecko_android: { strict_min_version: '142.0' }
  };
  return m;
}

// Text files are packaged with LF line endings, as stored in git, even when the Windows working
// tree has CRLF. That keeps bundled libraries byte-identical to their releases for store review.
function readNormalized(f) {
  var buf = fs.readFileSync(path.join(ROOT, f));
  if (!/\.(js|html|css|json)$/.test(f)) return buf;
  return Buffer.from(buf.toString('utf8').replace(/\r\n/g, '\n'));
}

function rmrf(p) { fs.rmSync(p, { recursive: true, force: true }); }

// Every script, stylesheet and image an HTML page or the manifest refers to must be packaged.
function checkReferences(manifest) {
  var missing = [];
  var want = function (f, from) { if (FILES.indexOf(f) === -1) missing.push(f + ' (from ' + from + ')'); };
  if (manifest.background.service_worker) want(manifest.background.service_worker, 'manifest');
  want(manifest.action.default_popup, 'manifest');
  Object.keys(manifest.icons).forEach(function (k) { want(manifest.icons[k], 'manifest'); });
  FILES.filter(function (f) { return /\.html$/.test(f); }).forEach(function (html) {
    var src = fs.readFileSync(path.join(ROOT, html), 'utf8');
    var re = /(?:src|href)="([^"#:?]+\.(?:js|css|png|svg|webp))"/g, m;
    while ((m = re.exec(src))) want(m[1], html);
  });
  ['background.js', 'popup.js'].forEach(function (js) {
    var src = fs.readFileSync(path.join(ROOT, js), 'utf8');
    var re = /'([\w-]+\.js)'/g, m;
    while ((m = re.exec(src))) if (fs.existsSync(path.join(ROOT, m[1]))) want(m[1], js);
  });
  FILES.forEach(function (f) { if (!fs.existsSync(path.join(ROOT, f))) missing.push(f + ' (file not found)'); });
  if (missing.length) throw new Error('Packaging problem:\n  ' + missing.join('\n  '));
}

// Produces the bytes for one packaged file, applying JS hardening (minify, and obfuscate when asked).
function fileData(f, manifest, opts) {
  if (f === 'manifest.json') return Promise.resolve(Buffer.from(JSON.stringify(manifest, null, 2) + '\n'));
  var raw = readNormalized(f);
  if (!/\.js$/.test(f) || harden.isPreMinified(f)) return Promise.resolve(raw);
  return harden.transformJs(raw.toString('utf8'), f, opts).then(function (code) { return Buffer.from(code); });
}

function build(name, manifest, opts) {
  var dir = path.join(DIST, name);
  rmrf(dir);
  var zip = new JSZip();
  return FILES.reduce(function (chain, f) {
    return chain.then(function () {
      return fileData(f, manifest, opts).then(function (data) {
        fs.mkdirSync(path.dirname(path.join(dir, f)), { recursive: true });
        fs.writeFileSync(path.join(dir, f), data);
        // Fixed dates keep the ZIP identical between builds of the same source
        zip.file(f, data, { date: new Date('2026-01-01T00:00:00Z') });
      });
    });
  }, Promise.resolve()).then(function () {
    var zipPath = path.join(DIST, 'design-scanner-' + name + '-' + manifest.version + '.zip');
    return zip.generateAsync({ type: 'nodebuffer', compression: 'DEFLATE', compressionOptions: { level: 9 } })
      .then(function (buf) {
        fs.writeFileSync(zipPath, buf);
        console.log('Built ' + path.relative(ROOT, zipPath) + ' (' + Math.round(buf.length / 1024) + ' KB)');
      });
  });
}

module.exports = { FILES: FILES, signInRequired: signInRequired, unpackedManifest: unpackedManifest, chromiumManifest: chromiumManifest, firefoxManifest: firefoxManifest, checkReferences: checkReferences };

if (require.main === module) {
  var obfuscate = process.argv.indexOf('--obfuscate') !== -1;
  var opts = { obfuscate: obfuscate };
  var avail = harden.available();
  var source = JSON.parse(fs.readFileSync(path.join(ROOT, 'manifest.json'), 'utf8'));
  try { checkReferences(source); } catch (err) { console.error(err.message); process.exit(1); }

  // Say exactly how hardened these packages are, so nobody ships a readable build by mistake.
  if (!avail.terser) {
    console.warn('! terser is not installed (run `npm install`): JavaScript will NOT be minified — packages contain readable source.');
  } else if (obfuscate && !avail.obfuscator) {
    console.warn('! --obfuscate was requested but javascript-obfuscator is not installed: minifying only.');
    console.log('Hardening: minify (terser).');
  } else if (obfuscate) {
    console.log('Hardening: minify (terser) + obfuscate (javascript-obfuscator). Note: NO browser store accepts obfuscated code (Chrome, Edge and Firefox reject it; Opera needs the source) — use this only for the self-hosted website download, and build WITHOUT --obfuscate for every store.');
  } else {
    console.log('Hardening: minify (terser) - the correct build for every store. Use --obfuscate only for the self-hosted website download.');
  }

  var signIn = signInRequired();
  console.log('Google sign-in: ' + (signIn ? 'on' : 'off (packaged without the identity permission)') + '.');

  fs.mkdirSync(DIST, { recursive: true });
  build('unpacked', unpackedManifest(source, signIn), opts)
    .then(function () { return build('chromium', chromiumManifest(source, signIn), opts); })
    .then(function () { return build('firefox', firefoxManifest(source, signIn), { obfuscate: false }); })
    .catch(function (err) { console.error(err && err.message || err); process.exit(1); });
}
