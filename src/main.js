(function (GM) {
  'use strict';

  window.addEventListener('DOMContentLoaded', () => {
    GM.core.getState();
    GM.ui.renderAll();
  });
})(window.GM = window.GM || {});
