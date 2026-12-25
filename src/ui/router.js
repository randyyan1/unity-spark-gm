(function (GM) {
  'use strict';

  GM.ui = GM.ui || {};

  function renderAll() {
    const state = GM.core.getState();
    if (!state.ui.look) {
      // Careers saved before the redesign all carry the old default font.
      state.ui.look = 1;
      state.ui.font = 'barlow';
    }
    document.body.dataset.font = state.ui.font;
    GM.ui.applyTheme();

    GM.ui.renderSidebar();
    GM.ui.renderTopHeader();

    const main = document.getElementById('main-content');
    if (!main) return;

    const viewFn = GM.views[state.ui.view] || GM.views.home;
    const moved = main.dataset.view !== state.ui.view;
    const top = main.scrollTop;
    main.dataset.view = state.ui.view;
    main.innerHTML = viewFn ? viewFn() : '';

    if (state.job?.status === 'fired') {
      const openings = state.teams.filter(t => t.id !== state.userTeamId).slice(0, 3);
      main.innerHTML = `
        <div class="p-6 rounded-2xl bg-obs-panel border border-rose-500/40 space-y-4">
          <h2 class="text-xl font-lexend font-bold text-white">The board dismissed you</h2>
          <p class="text-sm text-slate-300">Job security hit the floor. Take another opening or start a new career.</p>
          <div class="flex flex-wrap gap-2">
            ${openings.map(t => `<button onclick="GM.actions.takeNewJob('${t.id}')" class="px-3.5 py-2 rounded-xl bg-emerald-500 text-slate-950 text-xs font-bold">Join ${t.name}</button>`).join('')}
            <button onclick="GM.actions.resetCareerConfirm()" class="px-3.5 py-2 rounded-xl bg-obs-card border border-obs-border text-xs font-semibold text-slate-200">New Career</button>
          </div>
        </div>
      ` + main.innerHTML;
    }
    GM.ui.restoreSorts(main);
    main.scrollTop = moved ? 0 : top;
  }

  GM.ui.renderAll = renderAll;
})(window.GM = window.GM || {});
