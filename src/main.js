(function (GM) {
  'use strict';

  window.addEventListener('DOMContentLoaded', () => {
    GM.core.getState();
    GM.figure.watchStages();
    GM.ui.renderAll();
  });
})(window.GM = window.GM || {});
