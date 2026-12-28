// SiteDNA: everything works without an account except taking results out of the extension.
// Copy and download buttons go through SignInGate, which runs them when the person is signed in
// and asks for Google sign-in when not. Used by the popup, the screenshot editor and the recorder.
var SignInGate = (function () {
  'use strict';
  var signed = null; // null until the saved session has been read
  var ready = null;
  var prompt = function () {};

  // options.prompt(action) asks for sign-in; action is what the person was trying to do.
  // Resolves with the saved session, or null.
  function init(options) {
    prompt = options.prompt;
    chrome.storage.onChanged.addListener(function (changes, area) {
      if (area !== 'local' || !changes.sitedna_session) return;
      var s = changes.sitedna_session.newValue;
      signed = !!(s && s.access_token);
    });
    ready = Promise.resolve().then(function () { return SiteAuth.getSession(); }).then(function (session) {
      signed = !!session;
      return session;
    }, function (err) {
      signed = false;
      throw err;
    });
    return ready;
  }

  function signedIn() { return signed === true; }

  // Runs without delay when signed in, so the browser still counts it as part of the click
  function run(action) {
    if (signed === true) { action(); return; }
    if (signed === false) { prompt(action); return; }
    var again = function () { run(action); };
    if (ready) ready.then(again, again);
  }

  // The same, for event listeners
  function guard(fn) {
    return function () {
      var self = this, args = arguments;
      run(function () { fn.apply(self, args); });
    };
  }

  return { init: init, signedIn: signedIn, run: run, guard: guard };
})();
if (typeof module !== 'undefined' && module.exports) module.exports = SignInGate;
