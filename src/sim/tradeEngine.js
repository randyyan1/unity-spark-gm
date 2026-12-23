(function (GM) {
  'use strict';

  GM.sim = GM.sim || {};

  function toggleTradePick(side, playerId) {
    const state = GM.core.getState();
    const arr = side === 'out' ? state.trade.outIds : state.trade.inIds;
    const idx = arr.indexOf(playerId);
    if (idx >= 0) arr.splice(idx, 1);
    else arr.push(playerId);
  }

  function executeTrade() {
    const { getState, getUserTeam, getTeam, saveState } = GM.core;
    const state = getState();
    const ut = getUserTeam();
    const partner = getTeam(state.trade.partnerId);

    if (!partner || partner.id === ut.id) {
      return { ok: false, message: 'Cannot trade with your own team.' };
    }
    if (!state.trade.outIds.length || !state.trade.inIds.length) {
      return { ok: false, message: 'Select at least one player on both sides.' };
    }

    state.trade.outIds.forEach(id => {
      const p = state.players.find(x => x.id === id);
      if (p) p.teamId = partner.id;
    });
    state.trade.inIds.forEach(id => {
      const p = state.players.find(x => x.id === id);
      if (p) p.teamId = ut.id;
    });

    state.trade.outIds = [];
    state.trade.inIds = [];
    saveState();

    return { ok: true, partner, message: `Trade completed with ${partner.name}!` };
  }

  Object.assign(GM.sim, {
    toggleTradePick,
    executeTrade
  });
})(window.GM = window.GM || {});
