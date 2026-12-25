(function (GM) {
  'use strict';

  GM.views = GM.views || {};

  GM.views.promises = function viewPromises() {
    const state = GM.core.getState();
    const { page, card, row, tag, meter, button, empty } = GM.ui;
    const patience = GM.core.getUserTeam().ownerPatience;
    const tone = { Fulfilled: 'good', Broken: 'bad' };
    return page('Board & Locker Room Promises', 'What you owe the owner, the dressing room and the fans.', button('Add Promise', 'GM.actions.addPromise()', 'primary'), `
      <div class="split wide-left top">
        ${card('Promises', state.promises.map(pr => `
          <div class="promise">
            <div><b>${pr.title}</b>${tag(pr.status, tone[pr.status] || 'info')}</div>
            ${meter(pr.target ? (pr.current / pr.target) * 100 : 0)}
            <small>${pr.current} of ${pr.target}</small>
          </div>`).join('') || empty('You have not promised anyone anything.'))}
        ${card('Board Card & Job Security', `
          <div class="security"><b>${patience}%</b><span>Job security</span>${meter(patience)}</div>
          ${(state.board?.objectives || []).map(o => row(o.title, tag(`Target ${o.target}`))).join('') || empty('The board sets targets when your career starts.')}`)}
      </div>`);
  };
})(window.GM = window.GM || {});
