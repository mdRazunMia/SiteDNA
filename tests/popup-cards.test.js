var test = require('node:test');
var assert = require('node:assert');

var PopupCards = require('../popup-cards.js');

test('previewList caps the shown items and counts the rest', function () {
  assert.deepStrictEqual(PopupCards.previewList([1, 2, 3, 4, 5, 6, 7, 8], 6), { shown: [1, 2, 3, 4, 5, 6], more: 2 });
});

test('previewList returns all items when under the cap', function () {
  assert.deepStrictEqual(PopupCards.previewList([1, 2], 6), { shown: [1, 2], more: 0 });
});

test('previewList handles non-array input', function () {
  assert.deepStrictEqual(PopupCards.previewList(undefined, 4), { shown: [], more: 0 });
});

test('previewList does not mutate its input', function () {
  var input = [1, 2, 3];
  PopupCards.previewList(input, 2);
  assert.deepStrictEqual(input, [1, 2, 3]);
});

test('hostnameOf returns the hostname for https URLs', function () {
  assert.strictEqual(PopupCards.hostnameOf('https://www.example.com/a?b'), 'www.example.com');
});

test('hostnameOf returns the hostname for http URLs', function () {
  assert.strictEqual(PopupCards.hostnameOf('http://example.org/'), 'example.org');
});

test('hostnameOf returns "No page" for chrome URLs', function () {
  assert.strictEqual(PopupCards.hostnameOf('chrome://extensions'), 'No page');
});

test('hostnameOf returns "No page" for empty input', function () {
  assert.strictEqual(PopupCards.hostnameOf(''), 'No page');
});

test('hostnameOf returns "No page" for invalid URLs', function () {
  assert.strictEqual(PopupCards.hostnameOf('not a url'), 'No page');
});

test('hostnameOf returns "Local file" for file URLs', function () {
  assert.strictEqual(PopupCards.hostnameOf('file:///C:/Users/me/page.html'), 'Local file');
});

test('hostnameOf returns "No page" for javascript URLs', function () {
  assert.strictEqual(PopupCards.hostnameOf('javascript:alert(1)'), 'No page');
});
