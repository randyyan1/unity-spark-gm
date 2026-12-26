(function (GM) {
  'use strict';

  window.addEventListener('DOMContentLoaded', () => {
    GM.figure.watchStages();
    GM.ui.applyFont(GM.ui.fontNow());
    GM.githubLink.start();
    // index.html#play goes straight into the career. The automatic checks use it.
    if (location.hash === '#play') GM.front.leave();
    else GM.front.start();
  });
})(window.GM = window.GM || {});
