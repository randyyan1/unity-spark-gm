(function (GM) {
  'use strict';

  GM.ui = GM.ui || {};

  function renderAll() {
    const state = GM.core.getState();
    document.body.classList.toggle('font-lexend', state.ui.font === 'lexend');

    GM.ui.renderSidebar();
    GM.ui.renderTopHeader();

    const main = document.getElementById('main-content');
    if (!main) return;

    const viewFn = GM.views[state.ui.view] || GM.views.home;
    main.innerHTML = viewFn ? viewFn() : '';
  }

  GM.ui.renderAll = renderAll;
})(window.GM = window.GM || {});
