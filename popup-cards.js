// SiteDNA popup card helpers: small pure functions used by the Design overview cards.
var PopupCards = (function () {
  function previewList(items, max) {
    if (!Array.isArray(items)) return { shown: [], more: 0 };
    var shown = items.slice(0, max);
    return { shown: shown, more: Math.max(0, items.length - shown.length) };
  }

  function hostnameOf(url) {
    if (!url) return 'No page';
    try {
      var parsed = new URL(url);
      if (parsed.protocol === 'file:') return 'Local file';
      if (parsed.protocol === 'http:' || parsed.protocol === 'https:') return parsed.hostname;
      return 'No page';
    } catch (e) {
      return 'No page';
    }
  }

  return {
    previewList: previewList,
    hostnameOf: hostnameOf
  };
})();

if (typeof module !== 'undefined' && module.exports) module.exports = PopupCards;
