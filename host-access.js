// Optional access to all sites. The extension works on the current tab with activeTab only;
// broader host access is asked for at the moment a feature needs it (downloading images,
// fonts or scripts served from other domains, and Responsive Preview).
// request() must be called straight from a click handler, before any other async work,
// because browsers only show the permission prompt during a user gesture.
var HostAccess = (function () {
  var ALL_SITES = { origins: ['<all_urls>'] };
  var granted = null;

  function has() {
    try {
      return chrome.permissions.contains(ALL_SITES).then(function (r) { granted = !!r; return granted; }, function () { return false; });
    } catch (e) {
      return Promise.resolve(false);
    }
  }

  function request() {
    if (granted) return Promise.resolve(true);
    try {
      return chrome.permissions.request(ALL_SITES).then(function (r) { granted = !!r; return granted; }, function () { return false; });
    } catch (e) {
      return Promise.resolve(false);
    }
  }

  // Asks for access if needed, then runs fn(granted). fn runs either way, so features still work
  // for files on the page's own site when access is declined.
  function withAccess(fn) {
    return request().then(fn);
  }

  if (typeof chrome !== 'undefined' && chrome.permissions && chrome.permissions.onRemoved) {
    chrome.permissions.onRemoved.addListener(function () { granted = null; });
  }
  has();

  return { has: has, request: request, withAccess: withAccess };
})();

if (typeof module !== 'undefined' && module.exports) module.exports = HostAccess;
