'use strict';
const test = require('node:test');
const assert = require('node:assert');
const { wrap } = require('../popup-tour.js');

test('the sign-in pictures go around at both ends', () => {
  assert.strictEqual(wrap(0, 1, 4), 1);
  assert.strictEqual(wrap(3, 1, 4), 0);
  assert.strictEqual(wrap(0, -1, 4), 3);
});
