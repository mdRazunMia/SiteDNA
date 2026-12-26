// SiteDNA sign-in page: the pictures on the left. They change by themselves, and the arrows and
// dots change them by hand. A timer moves them, not a CSS animation, so they also change when the
// computer has animation effects turned off (styles.css then only fades them).
var PopupTour = (function () {
  'use strict';
  var INTERVAL = 4500;

  // The picture after moving by step, going around at both ends
  function wrap(index, step, count) { return (index + step + count) % count; }

  function init(root) {
    var slides = Array.prototype.slice.call(root.querySelectorAll('.tour-slide'));
    var dots = Array.prototype.slice.call(root.querySelectorAll('.tour-dot'));
    var current = 0;
    var timer = null;

    function show(index) {
      current = index;
      slides.forEach(function (s, i) {
        s.classList.toggle('active', i === index);
        s.setAttribute('aria-hidden', String(i !== index));
      });
      dots.forEach(function (d, i) {
        d.classList.toggle('active', i === index);
        if (i === index) d.setAttribute('aria-current', 'true');
        else d.removeAttribute('aria-current');
      });
    }

    // A picture chosen by hand stays for the full time
    function restart() {
      clearInterval(timer);
      timer = setInterval(function () { show(wrap(current, 1, slides.length)); }, INTERVAL);
    }
    function choose(index) { show(index); restart(); }

    root.querySelector('.tour-prev').addEventListener('click', function () { choose(wrap(current, -1, slides.length)); });
    root.querySelector('.tour-next').addEventListener('click', function () { choose(wrap(current, 1, slides.length)); });
    dots.forEach(function (d, i) { d.addEventListener('click', function () { choose(i); }); });
    choose(0);
  }

  if (typeof document !== 'undefined') {
    document.addEventListener('DOMContentLoaded', function () {
      var root = document.querySelector('.auth-tour');
      if (root) init(root);
    });
  }
  return { wrap: wrap, init: init };
})();
if (typeof module !== 'undefined' && module.exports) module.exports = PopupTour;
