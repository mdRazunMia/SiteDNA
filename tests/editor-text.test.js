'use strict';
var test = require('node:test');
var assert = require('node:assert');
var fs = require('fs');
var path = require('path');
var vm = require('vm');

var source = fs.readFileSync(path.join(__dirname, '..', 'editor.js'), 'utf8');
var ed = vm.createContext({ document: { addEventListener: function () {} } });
vm.runInContext(source, ed);

// 100 x 24 px at (50, 50)
function text(over) {
  return Object.assign({ id: 1, tool: 'text', x: 50, y: 50, size: 20, widthEm: 5, lines: [{ text: 'Hello', start: 0 }] }, over);
}
function near(actual, expected) { assert.ok(Math.abs(actual - expected) < 1e-6, actual + ' is not ' + expected); }

test('the editor never asks for text in a popup', function () {
  assert.ok(!/\bprompt\(/.test(source));
});

test('text looks the same size on screen at any zoom, and is never tiny', function () {
  assert.equal(ed.textSizeFor(10, 1), 30);
  assert.equal(ed.textSizeFor(10, 0.5), 60);
  assert.equal(ed.textSizeFor(2, 1), 14);
});

test('a click finds the topmost text and ignores other annotations', function () {
  var ops = [text(), text({ id: 2, x: 100 }), { id: 3, tool: 'rect' }];
  assert.equal(ed.textAt(ops, { x: 120, y: 60 }, 0).id, 2);
  assert.equal(ed.textAt(ops, { x: 60, y: 60 }, 0).id, 1);
  assert.equal(ed.textAt(ops, { x: 45, y: 60 }, 0), null);
  assert.equal(ed.textAt(ops, { x: 45, y: 60 }, 5).id, 1);
});

test('moving returns a new object and keeps part of the text on the image', function () {
  var op = text();
  var moved = ed.movedText(op, 10, -20, 800, 600, 24);
  assert.deepEqual([moved.x, moved.y, op.x, op.y], [60, 30, 50, 50]);
  near(ed.movedText(op, 5000, 5000, 800, 600, 24).x, 776);
  near(ed.movedText(op, -5000, 0, 800, 600, 24).x, -76);
});

test('dragging a corner scales the text and keeps the opposite corner in place', function () {
  var op = text();
  var se = ed.resizedText(op, 'se', 100, 24, 6, 500);
  near(se.size, 40);
  assert.deepEqual([se.x, se.y], [50, 50]);
  ['nw', 'ne', 'sw'].forEach(function (corner) {
    var dx = corner[1] === 'e' ? 100 : -100, dy = corner[0] === 's' ? 24 : -24;
    var r = ed.textBox(ed.resizedText(op, corner, dx, dy, 6, 500));
    near(r.w, 200);
    if (dx < 0) near(r.x + r.w, 150); else near(r.x, 50);
    if (dy < 0) near(r.y + r.h, 74); else near(r.y, 50);
  });
  near(ed.resizedText(op, 'se', -9999, -9999, 6, 500).size, 6);
});
