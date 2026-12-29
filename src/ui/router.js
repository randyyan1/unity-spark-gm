(function (GM) {
  'use strict';

  GM.ui = GM.ui || {};

  function renderAll() {
    const state = GM.core.getState();
    if (state.ui.look !== 4) {
      // Move saves to the FM-inspired Barlow UI once while keeping explicit Inter/Lexend choices.
      if (!['inter', 'lexend'].includes(state.ui.font)) state.ui.font = 'barlow';
      state.ui.look = 4;
    }
    GM.ui.applyFont(state.ui.font);

    GM.ui.closeContextMenu?.();
    const main = document.getElementById('main-content');
    if (!main) return;
    GM.ui.applyTheme();

    const viewFn = GM.views[state.ui.view] || GM.views.home;
    const moved = main.dataset.view !== state.ui.view;
    const top = main.scrollTop;
    main.dataset.view = state.ui.view;
    main.innerHTML = viewFn ? viewFn() : '';
    // After the page, because opening the inbox or the feed changes the unread counts.
    GM.ui.renderSidebar();
    GM.ui.renderTopHeader();

    if (state.job?.status === 'fired') {
      const openings = state.teams.filter(t => t.id !== state.userTeamId).slice(0, 3);
      main.innerHTML = `
        <section class="fired">
          <h2>The board dismissed you</h2>
          <p>Job security hit the floor. Take another opening or start a new career.</p>
          <div class="tools">
            ${openings.map(t => GM.ui.button(`Join ${t.name}`, `GM.actions.takeNewJob('${t.id}')`, 'primary')).join('')}
            ${GM.ui.button('New Career', 'GM.actions.resetCareerConfirm()')}
          </div>
        </section>
      ` + main.innerHTML;
    }
    GM.ui.restoreSorts(main);
    GM.ui.linkPlayers(main);
    main.scrollTop = moved ? 0 : top;
  }

  GM.ui.renderAll = renderAll;
})(window.GM = window.GM || {});
