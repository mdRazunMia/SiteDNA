// SiteDNA popup: remembers the choice made in each inner tab, so the popup reopens as it was left.
// localStorage is synchronous, so a saved choice shows at once, without a flash of the default.
var PopupPrefs = (function () {
  'use strict';
  var PREFIX = 'sitedna.inner.';

  // The saved choice, or the fallback when nothing is saved or the choice no longer exists
  function get(name, allowed, fallback) {
    var value = null;
    try { value = localStorage.getItem(PREFIX + name); } catch (e) {}
    return allowed.indexOf(value) !== -1 ? value : fallback;
  }

  function set(name, value) {
    try { localStorage.setItem(PREFIX + name, value); } catch (e) {}
  }

  return { get: get, set: set };
})();
if (typeof module !== 'undefined' && module.exports) module.exports = PopupPrefs;
