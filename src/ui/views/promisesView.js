(function (GM) {
  'use strict';

  GM.views = GM.views || {};

  /** A board target with where it stands today. */
  function objectiveRow(objective) {
    const { text, met, ok } = GM.sim.objectiveProgress(objective);
    return GM.ui.row(objective.title, GM.ui.tag(text, met ? 'good' : ok ? 'info' : 'warn'));
  }

  function openPromisePicker() {
    const { modalHead, row, button, empty } = GM.ui;
    const open = GM.core.getState().phaseIndex <= 3 ? GM.sim.openTeamPromises(GM.core.getState()) : [];
    GM.ui.showModal(`
      ${modalHead('Promise the owner something', 'Keeping a promise makes your job safer. Breaking it costs a little more than you would have gained.')}
      <div>${open.map(d => row(`<b>${d.label}</b><div class="text-slate-300">Job security ${d.lift > 0 ? '+' : ''}${d.lift} if you keep it, -${d.lift + 1} if you don't</div>`, button('Promise this', `GM.actions.makeTeamPromise('${d.id}')`, 'primary'))).join('') || empty('There is nothing left to promise this season.')}</div>
    `);
  }

  Object.assign(GM.ui, { objectiveRow, openPromisePicker });

  GM.views.promises = function viewPromises() {
    const state = GM.core.getState();
    const { page, card, row, tag, meter, button, empty } = GM.ui;
    const patience = GM.core.getUserTeam().ownerPatience;
    const tone = { Fulfilled: 'good', Broken: 'bad' };
    return page('Board & Locker Room Promises', 'What you owe the owner, the dressing room and the fans.', button('Add Promise', 'GM.actions.addPromise()', 'primary'), `
      <div class="split wide-left top">
        ${card('Promises', [...state.promises].sort((a, b) => (b.status === 'Active') - (a.status === 'Active')).map(pr => `
          <div class="promise">
            <div><b>${pr.title}</b>${tag(pr.status, tone[pr.status] || 'info')}</div>
            ${meter(pr.target ? (pr.current / pr.target) * 100 : 0)}
            <small>${pr.status === 'Active' ? `${pr.current} now, ${pr.target} needed` : `Ended at ${pr.current}, ${pr.target} needed${pr.season ? ` (${GM.core.seasonName(pr.season)})` : ''}`}</small>
          </div>`).join('') || empty('You have not promised anyone anything.'))}
        ${card('Board Card & Job Security', `
          <div class="security"><b>${patience}%</b><span>Job security</span>${meter(patience)}</div>
          ${(state.board?.objectives || []).map(GM.ui.objectiveRow).join('') || empty('The board sets targets when your career starts.')}`)}
      </div>`);
  };
})(window.GM = window.GM || {});
