(function (GM) {
  'use strict';

  window.addEventListener('DOMContentLoaded', () => {
    GM.core.getState();
    GM.ui.renderAll();
    GM.githubLink.start();
  });
})(window.GM = window.GM || {});
