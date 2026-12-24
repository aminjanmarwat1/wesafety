/* Header dropdowns (Training mega menu, Work with TST): only one open at a time, and they close on
   an outside click, on Escape, when focus leaves them, or after a link inside them is chosen.
   Opening and closing stay native <details>/<summary> behaviour (click, Enter, Space). */
(function () {
  'use strict';
  var SELECTOR = '.site-header .nav-dropdown';
  function each(fn) { Array.prototype.forEach.call(document.querySelectorAll(SELECTOR), fn); }

  // "toggle" does not bubble, so listen in the capture phase.
  document.addEventListener('toggle', function (e) {
    var d = e.target;
    if (!d || !d.matches || !d.matches(SELECTOR) || !d.open) return;
    each(function (other) { if (other !== d) other.open = false; });
  }, true);

  document.addEventListener('click', function (e) {
    var t = e.target;
    each(function (d) { if (d.open && !d.contains(t)) d.open = false; });
    var link = t && t.closest ? t.closest('.nav-dropdown-panel a') : null;
    var owner = link ? link.closest('.nav-dropdown') : null;
    if (owner) owner.open = false;
  });

  document.addEventListener('keydown', function (e) {
    if (e.key !== 'Escape') return;
    each(function (d) {
      if (!d.open) return;
      var hadFocus = d.contains(document.activeElement);
      d.open = false;
      if (hadFocus) { var s = d.querySelector('summary'); if (s) s.focus(); }
    });
  });

  document.addEventListener('focusin', function (e) {
    each(function (d) { if (d.open && !d.contains(e.target)) d.open = false; });
  });
})();
