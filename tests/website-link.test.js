'use strict';
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');

const html = fs.readFileSync(path.join(__dirname, '..', 'popup.html'), 'utf8');
const URL = 'https://mdrazunmia.github.io/SiteDNA/landing.html';
const [signIn, app] = html.split('id="appView"');

for (const [name, part] of [['sign-in page', signIn], ['app', app]]) {
  test('the ' + name + ' links its logo and footer to the website in a new tab', () => {
    const links = (part.match(/<a [^>]*>/g) || []).filter((a) => a.includes('href="' + URL + '"'));
    assert.strictEqual(links.length, 2);
    links.forEach((a) => assert.match(a, /target="_blank" rel="noopener"/));
  });
}
