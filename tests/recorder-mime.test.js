'use strict';
const test = require('node:test');
const assert = require('node:assert');
const { recorderMime } = require('../recorder-compose.js');

// Firefox never finishes a recording whose format names a sound codec when there is no sound
test('a recording without sound does not name a sound codec', () => {
  assert.strictEqual(recorderMime('video/webm;codecs=vp8,opus', false), 'video/webm;codecs=vp8');
  assert.strictEqual(recorderMime('video/webm;codecs=vp9,opus', false), 'video/webm;codecs=vp9');
  assert.strictEqual(recorderMime('video/mp4;codecs=avc1,mp4a.40.2', false), 'video/mp4;codecs=avc1');
  assert.strictEqual(recorderMime('video/webm', false), 'video/webm');
});

test('a recording with sound keeps its format', () => {
  assert.strictEqual(recorderMime('video/webm;codecs=vp8,opus', true), 'video/webm;codecs=vp8,opus');
});
