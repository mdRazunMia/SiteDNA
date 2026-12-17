// Formats (un-minifies) JavaScript off the main thread for the JS Inspector.
// js-beautify (MIT, https://github.com/beautifier/js-beautify) exposes itself on `window`,
// which a worker doesn't have, so alias it to the worker's global scope first.
self.window = self;
importScripts('js-beautify.js');

self.onmessage = function (e) {
  var msg = e.data || {};
  try {
    var text = self.js_beautify(msg.text || '', {
      indent_size: 2,
      max_preserve_newlines: 2,
      preserve_newlines: true,
      space_in_empty_paren: false,
      end_with_newline: true,
      wrap_line_length: 0
    });
    self.postMessage({ id: msg.id, text: text });
  } catch (err) {
    self.postMessage({ id: msg.id, error: (err && err.message) || String(err) });
  }
};
