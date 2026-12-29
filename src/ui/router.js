(function (GM) {
  'use strict';

  GM.ui = GM.ui || {};

  const SCROLL_SEL = '.page-body, .table-wrap, .mail-list, .letter, .tac-bench-list, .tac-mid, .tac-modal-body, .card-body, .dates, .picks, .order, .spotlight, .draft-board-list, .draft-desk-body, .draft-log-scroll';

  function captureScrolls(root) {
    const out = [];
    const nodes = root.querySelectorAll(SCROLL_SEL);
    for (let i = 0; i < nodes.length; i++) {
      const el = nodes[i];
      if (el.scrollTop || el.scrollLeft) {
        out.push({ i, cls: el.className, top: el.scrollTop, left: el.scrollLeft });
      }
    }
    return out;
  }

  function restoreScrolls(root, saved) {
    if (!saved || !saved.length) return;
    const nodes = root.querySelectorAll(SCROLL_SEL);
    for (let k = 0; k < saved.length; k++) {
      const s = saved[k];
      let el = nodes[s.i];
      if (!el || el.className !== s.cls) {
        el = null;
        for (let j = 0; j < nodes.length; j++) {
          if (nodes[j].className === s.cls) { el = nodes[j]; break; }
        }
      }
      if (el) {
        el.scrollTop = s.top;
        el.scrollLeft = s.left;
      }
    }
  }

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
    const tabSig = Object.keys(state.ui || {})
      .filter(k => k.endsWith('Tab'))
      .sort()
      .map(k => `${k}=${state.ui[k]}`)
      .join('&');
    const viewKey = `${state.ui.view}|${tabSig}`;
    const moved = main.dataset.viewKey !== viewKey;
    const top = main.scrollTop;
    const savedScrolls = moved ? null : captureScrolls(main);
    const navEl = document.getElementById('nav-container');
    const navTop = navEl ? navEl.scrollTop : 0;

    main.dataset.view = state.ui.view;
    main.dataset.viewKey = viewKey;
    main.innerHTML = viewFn ? viewFn() : '';
    // After the page, because opening the inbox or the feed changes the unread counts.
    GM.ui.renderSidebar();
    if (navEl) navEl.scrollTop = navTop;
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
    if (moved) {
      main.scrollTop = 0;
      const body = main.querySelector('.page-body');
      if (body) body.scrollTop = 0;
    } else {
      main.scrollTop = top;
      restoreScrolls(main, savedScrolls);
    }
  }

  GM.ui.renderAll = renderAll;
})(window.GM = window.GM || {});
