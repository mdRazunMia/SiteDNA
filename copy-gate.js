// SiteDNA page tools: asks the background whether the person is signed in before copying. Page
// scripts can't read the session themselves (the extension's storage is hidden from them).
var CopyGate = (function () {
  'use strict';

  // cb(true) when signed in. Otherwise cb(false), and with openSignIn the popup opens on sign-in.
  function check(openSignIn, cb) {
    try {
      chrome.runtime.sendMessage({ action: 'auth:canCopy', openSignIn: !!openSignIn }, function (res) {
        void chrome.runtime.lastError;
        cb(!!(res && res.signedIn));
      });
    } catch (e) { cb(false); }
  }

  return { check: check };
})();
if (typeof module !== 'undefined' && module.exports) module.exports = CopyGate;
