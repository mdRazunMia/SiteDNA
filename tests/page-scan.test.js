var test = require('node:test');
var assert = require('node:assert');

var PageScan = require('../page-scan.js');

function find(list, name) {
  return list.filter(function (t) { return t.name === name; })[0];
}

// ---- detectTech ----

test('detectTech returns [] for missing signals', function () {
  assert.deepStrictEqual(PageScan.detectTech(undefined), []);
  assert.deepStrictEqual(PageScan.detectTech({}), []);
});

test('detectTech reads versions from page probes', function () {
  var list = PageScan.detectTech({ probes: { react: '18.2.0', jquery: '3.7.1' } });
  assert.deepStrictEqual(find(list, 'React'), { name: 'React', category: 'Frameworks', version: '18.2.0', confidence: 'confirmed' });
  assert.strictEqual(find(list, 'jQuery').version, '3.7.1');
});

test('detectTech treats a probe value of true as detected without a version', function () {
  var react = find(PageScan.detectTech({ probes: { react: true } }), 'React');
  assert.strictEqual(react.version, '');
  assert.strictEqual(react.confidence, 'confirmed');
});

test('detectTech reads a version from a script URL', function () {
  var list = PageScan.detectTech({ scripts: ['https://code.jquery.com/jquery-3.7.1.min.js'] });
  assert.strictEqual(find(list, 'jQuery').version, '3.7.1');
});

test('detectTech reads a version from an npm CDN URL', function () {
  var list = PageScan.detectTech({ scripts: ['https://cdn.jsdelivr.net/npm/gsap@3.12.5/dist/gsap.min.js'] });
  assert.strictEqual(find(list, 'GSAP').version, '3.12.5');
});

test('detectTech does not match loose substrings in script URLs', function () {
  var list = PageScan.detectTech({
    scripts: [
      'https://example.com/js/segment-tree.js',
      'https://example.com/js/three-columns.js',
      'https://example.com/js/chart-helpers-d3like.js',
      'https://example.com/ghost-button.js',
      'https://example.com/gtm-free/app.js'
    ]
  });
  assert.deepStrictEqual(list, []);
});

test('detectTech merges a probe and a URL match into one entry and keeps the version', function () {
  var list = PageScan.detectTech({
    probes: { react: '18.3.1' },
    scripts: ['https://unpkg.com/react@18/umd/react.production.min.js']
  });
  var reacts = list.filter(function (t) { return t.name === 'React'; });
  assert.strictEqual(reacts.length, 1);
  assert.strictEqual(reacts[0].version, '18.3.1');
});

test('detectTech finds WordPress from wp-content and its version from the generator', function () {
  var list = PageScan.detectTech({
    scripts: ['https://blog.example.com/wp-content/themes/x/app.js'],
    generator: 'WordPress 6.4.2'
  });
  var wp = find(list, 'WordPress');
  assert.strictEqual(wp.category, 'CMS');
  assert.strictEqual(wp.version, '6.4.2');
});

test('detectTech finds analytics from known hosts', function () {
  var list = PageScan.detectTech({
    scripts: ['https://www.googletagmanager.com/gtm.js?id=GTM-ABC', 'https://static.hotjar.com/c/hotjar-1.js?sv=6']
  });
  assert.strictEqual(find(list, 'Google Tag Manager').category, 'Analytics');
  assert.ok(find(list, 'Hotjar'));
});

test('detectTech finds fonts and embeds from stylesheets and iframes', function () {
  var list = PageScan.detectTech({
    styles: ['https://fonts.googleapis.com/css2?family=Inter'],
    iframes: ['https://www.youtube.com/embed/abc']
  });
  assert.strictEqual(find(list, 'Google Fonts').category, 'Fonts');
  assert.strictEqual(find(list, 'YouTube').category, 'Widgets');
});

test('detectTech marks class-based CSS framework guesses as likely', function () {
  var list = PageScan.detectTech({ tailwindScore: 40, bootstrapScore: 1 });
  assert.strictEqual(find(list, 'Tailwind CSS').confidence, 'likely');
  assert.strictEqual(find(list, 'Bootstrap'), undefined);
});

test('detectTech prefers confirmed over likely for the same technology', function () {
  var list = PageScan.detectTech({ tailwindScore: 40, styles: ['https://cdn.jsdelivr.net/npm/tailwindcss@2.2.19/dist/tailwind.min.css'] });
  var tw = find(list, 'Tailwind CSS');
  assert.strictEqual(tw.confidence, 'confirmed');
  assert.strictEqual(tw.version, '2.2.19');
});

test('detectTech uses DOM markers', function () {
  var list = PageScan.detectTech({ markers: { nextjs: true, angular: '17.0.2' } });
  assert.ok(find(list, 'Next.js'));
  assert.strictEqual(find(list, 'Angular').version, '17.0.2');
});

test('detectTech sorts by category order, then name', function () {
  var list = PageScan.detectTech({ probes: { jquery: true, react: true, hotjar: true, vue: true } });
  assert.deepStrictEqual(list.map(function (t) { return t.name; }), ['React', 'Vue.js', 'jQuery', 'Hotjar']);
});

test('groupTech groups by category in display order', function () {
  var groups = PageScan.groupTech(PageScan.detectTech({ probes: { hotjar: true, react: true, vue: true } }));
  assert.deepStrictEqual(groups.map(function (g) { return g.category; }), ['Frameworks', 'Analytics']);
  assert.strictEqual(groups[0].items.length, 2);
});

test('techAsText lists technologies by category', function () {
  var text = PageScan.techAsText(PageScan.detectTech({ probes: { react: '18.2.0', hotjar: true } }), 'example.com');
  assert.strictEqual(text, 'Tech stack for example.com\n\nFrameworks\n- React 18.2.0\n\nAnalytics\n- Hotjar\n');
});

// ---- hosting and plain pages ----

test('detectTech recognizes hosting from the page address', function () {
  var hostOf = function (host) { return PageScan.detectTech({ host: host }).map(function (t) { return t.name; }); };
  assert.deepStrictEqual(hostOf('someone.github.io'), ['GitHub Pages']);
  assert.deepStrictEqual(hostOf('my-app.vercel.app'), ['Vercel']);
  assert.deepStrictEqual(hostOf('my-app.netlify.app'), ['Netlify']);
  assert.deepStrictEqual(hostOf('github.io.example.com'), []);
  assert.deepStrictEqual(hostOf('notgithub.io'), []);
});

var PLAIN = {
  host: 'someone.github.io', html: true, styleCount: 1,
  scriptList: [{ kind: 'external', src: 'https://someone.github.io/app.js' }, { kind: 'external', src: 'https://someone.github.io/theme.js' }]
};

test('detectTech lists HTML, CSS and JavaScript for a page with no framework or library', function () {
  var list = PageScan.detectTech(PLAIN);
  assert.deepStrictEqual(list.map(function (t) { return t.name; }), ['HTML', 'CSS', 'Plain JavaScript', 'GitHub Pages']);
  assert.strictEqual(find(list, 'CSS').detail, '1 stylesheet');
  assert.strictEqual(find(list, 'Plain JavaScript').detail, '2 scripts');
  assert.strictEqual(find(list, 'Plain JavaScript').confidence, 'likely');
  assert.strictEqual(find(list, 'GitHub Pages').detail, 'Hosting');
  assert.strictEqual(PageScan.isPlain(list), true);
});

test('detectTech leaves the plain languages out when a framework or library is found', function () {
  var list = PageScan.detectTech(Object.assign({ probes: { react: '18.2.0' } }, PLAIN));
  assert.deepStrictEqual(list.map(function (t) { return t.name; }), ['React', 'GitHub Pages']);
  assert.strictEqual(PageScan.isPlain(list), false);
});

test('detectTech does not report JavaScript for a page without scripts', function () {
  var list = PageScan.detectTech({ html: true, styleCount: 0, scriptList: [] });
  assert.deepStrictEqual(list.map(function (t) { return t.name; }), ['HTML']);
});

// ---- script helpers ----

test('siteOf keeps the registrable part of a hostname', function () {
  assert.strictEqual(PageScan.siteOf('www.example.com'), 'example.com');
  assert.strictEqual(PageScan.siteOf('a.b.example.co.uk'), 'example.co.uk');
  assert.strictEqual(PageScan.siteOf('localhost'), 'localhost');
  assert.strictEqual(PageScan.siteOf('127.0.0.1'), '127.0.0.1');
});

test('isThirdParty compares sites, not exact hosts', function () {
  assert.strictEqual(PageScan.isThirdParty('https://cdn.example.com/a.js', 'https://www.example.com/'), false);
  assert.strictEqual(PageScan.isThirdParty('https://www.google-analytics.com/a.js', 'https://www.example.com/'), true);
  assert.strictEqual(PageScan.isThirdParty('', 'https://www.example.com/'), false);
  assert.strictEqual(PageScan.isThirdParty('not a url', 'https://www.example.com/'), false);
});

test('scriptName returns the file name, or the host when there is none', function () {
  assert.strictEqual(PageScan.scriptName('https://x.com/static/app.min.js?v=2'), 'app.min.js');
  assert.strictEqual(PageScan.scriptName('https://x.com/'), 'x.com');
  assert.strictEqual(PageScan.scriptName('garbage'), 'garbage');
});

test('formatBytes renders human sizes', function () {
  assert.strictEqual(PageScan.formatBytes(0), '0 B');
  assert.strictEqual(PageScan.formatBytes(900), '900 B');
  assert.strictEqual(PageScan.formatBytes(1536), '1.5 KB');
  assert.strictEqual(PageScan.formatBytes(1048576), '1.0 MB');
  assert.strictEqual(PageScan.formatBytes(null), '—');
});

test('firstLine returns the first non-empty line, capped', function () {
  assert.strictEqual(PageScan.firstLine('\n\n   var a = 1;\nvar b;'), 'var a = 1;');
  assert.strictEqual(PageScan.firstLine(''), '');
  assert.strictEqual(PageScan.firstLine(new Array(200).join('x')).length, 80);
});

var PAGE = 'https://www.example.com/page';
var SCRIPTS = [
  { kind: 'external', src: 'https://www.example.com/app.js', size: 1000 },
  { kind: 'external', src: 'https://static.example.com/vendor.js', size: null },
  { kind: 'external', src: 'https://www.googletagmanager.com/gtm.js', size: 500 },
  { kind: 'inline', text: 'console.log(1)', size: 14 }
];

test('summarizeScripts counts scripts and bytes', function () {
  assert.deepStrictEqual(PageScan.summarizeScripts(SCRIPTS, PAGE), {
    total: 4, external: 3, inline: 1, thirdParty: 1, totalBytes: 1514, unknownSizes: 1
  });
});

test('filterScripts filters by party and kind', function () {
  assert.strictEqual(PageScan.filterScripts(SCRIPTS, 'all', PAGE).length, 4);
  assert.strictEqual(PageScan.filterScripts(SCRIPTS, 'first', PAGE).length, 2);
  assert.strictEqual(PageScan.filterScripts(SCRIPTS, 'third', PAGE).length, 1);
  assert.strictEqual(PageScan.filterScripts(SCRIPTS, 'inline', PAGE).length, 1);
});

test('zipName gives unique, safe file names', function () {
  assert.strictEqual(PageScan.zipName(SCRIPTS[0], 0), '01-app.js');
  assert.strictEqual(PageScan.zipName(SCRIPTS[3], 3), '04-inline.js');
  assert.strictEqual(PageScan.zipName({ kind: 'external', src: 'https://x.com/a b.mjs?x=1' }, 11), '12-a_b.mjs');
  assert.strictEqual(PageScan.zipName({ kind: 'external', src: 'https://x.com/loader' }, 0), '01-loader.js');
});
