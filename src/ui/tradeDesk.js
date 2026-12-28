(function (GM) {
  'use strict';

  GM.ui = GM.ui || {};
  GM.actions = GM.actions || {};

  // The trade desk in a window of its own, and the message that a trade is done, wherever it was made.

  function draw() {
    const state = GM.core.getState();
    if (state.job?.status === 'fired') return '';
    return `
      ${GM.ui.windowHead('Trades', GM.tabs.tradeWindowNote(state), '', 'GM.actions.closeTradeDesk()')}
      ${GM.views.tradeDesk(state)}`;
  }

  const desk = GM.ui.fullWindow('trade-desk', 'Trades', draw);

  /** Runs a trade and says what came of it. `deal` is { partnerId, out, in }, read before anything moves. */
  function settleTrade(deal, run) {
    const { partnerId, out, in: got } = { ...deal, out: [...deal.out], in: [...deal.in] };
    const result = run();
    GM.ui.renderAll();
    if (result.ok) showDone(partnerId, out, got);
    else GM.ui.showToast(result.message);
    return result;
  }

  function showDone(partnerId, out, got) {
    const state = GM.core.getState();
    const cards = ids => ids.map(id => {
      const pick = GM.sim.findPick(state, id);
      const p = !pick && GM.core.findPlayerById(id);
      return pick ? GM.ui.pickCard(state, pick) : p ? GM.ui.playerCard(p, { rating: GM.ui.knownRating(p) }) : '';
    }).join('');
    GM.ui.showModal(`
      ${GM.ui.modalHead('Trade done', `With the ${GM.core.getTeam(partnerId).name}`)}
      <div class="swap even">
        <div><h4>Joining you</h4>${cards(got)}</div>
        <div><h4>Leaving</h4>${cards(out)}</div>
      </div>
      <p class="note">Payroll is now $${GM.core.getTeamPayroll(state.userTeamId)}M.</p>
      <div class="modal-foot">${GM.ui.button('Done', `GM.actions.closeModal(); GM.actions.closeTradeDesk(); GM.ui.dropFromTrail && GM.ui.dropFromTrail('trades'); ${state.ui.view === 'draft' ? '' : "GM.actions.navigate('home')"}`, 'go')}</div>
    `);
    document.querySelector('#generic-modal .btn-go')?.focus({ preventScroll: true });
  }

  Object.assign(GM.ui, { settleTrade });
  Object.assign(GM.actions, { openTradeDesk: desk.open, closeTradeDesk: desk.close });
})(window.GM = window.GM || {});
