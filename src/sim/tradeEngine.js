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

  function salarySum(ids) {
    const state = GM.core.getState();
    return ids.reduce((sum, id) => {
      const p = state.players.find(x => x.id === id);
      return sum + (p?.salary || 0);
    }, 0);
  }

  function assets(ids) {
    const state = GM.core.getState();
    const picks = ids.filter(id => GM.sim.findPick(state, id)).length;
    const players = ids.length - picks;
    return [players ? GM.core.plural(players, 'player') : '', picks ? GM.core.plural(picks, 'draft pick') : ''].filter(Boolean).join(' and ');
  }

  /** Names of players and picks in a deal, such as "No. 6 (2026)". */
  function assetNames(state, ids) {
    return ids.map(id => {
      const pick = GM.sim.findPick(state, id);
      return pick ? GM.sim.pickLabel(state, pick) : state.players.find(p => p.id === id)?.name;
    }).filter(Boolean);
  }

  function executeTrade({ agreed = false } = {}) {
    const { getState, getUserTeam, getTeam, getTeamPayroll, saveState, pushInbox } = GM.core;
    const state = getState();
    const ut = getUserTeam();
    const partner = getTeam(state.trade.partnerId);

    if (!partner || partner.id === ut.id) {
      return { ok: false, message: 'Cannot trade with your own team.' };
    }
    if (!state.trade.outIds.length || !state.trade.inIds.length) {
      return { ok: false, message: 'Select at least one player or pick on both sides.' };
    }

    const outSal = salarySum(state.trade.outIds);
    const inSal = salarySum(state.trade.inIds);
    const nextPayroll = getTeamPayroll(ut.id) - outSal + inSal;
    const budget = ut.finances?.wageBudget || 999;
    if (nextPayroll > budget + 0.05) {
      return { ok: false, message: `Trade would put payroll at $${nextPayroll.toFixed(1)}M, over the $${budget}M payroll cap.` };
    }

    const verdict = GM.sim.evaluateTrade(partner.id, state.trade.outIds, state.trade.inIds);
    if (verdict.problems.length) return { ok: false, message: verdict.problems[0] };
    if (!agreed && !verdict.ok) {
      GM.core.logDecision('trade', 'rejected', { interest: verdict.interest });
      return { ok: false, message: `${partner.short} turned it down: ${verdict.interest.toLowerCase()}.` };
    }
    const deal = GM.fans.weigh(state, partner, state.trade.outIds, state.trade.inIds);
    GM.core.logDecision('trade', 'completed', { out: state.trade.outIds.length, in: state.trade.inIds.length });
    ut.dynamics.cohesion = Math.max(5, ut.dynamics.cohesion - 3);
    // Sending a leader away costs you with the ones who stay.
    const leader = GM.sim.getHierarchy(ut.id).slice(0, 3).map(r => r.player).find(p => state.trade.outIds.includes(p.id) && !p.wantsOut);
    if (leader) GM.core.getTeamPlayers(ut.id, 'NBA').filter(p => !state.trade.outIds.includes(p.id)).forEach(p => GM.bonds.move('player', p, -4, `You traded ${leader.name}`));

    if ([...state.trade.outIds, ...state.trade.inIds].some(id => GM.sim.findPick(state, id))) {
      GM.sim.reportPickTrade(state, partner, assetNames(state, state.trade.outIds), assetNames(state, state.trade.inIds));
    }
    state.trade.outIds.forEach(id => GM.sim.movePick(state, id, partner.id));
    state.trade.inIds.forEach(id => GM.sim.movePick(state, id, ut.id));
    state.trade.outIds.forEach(id => {
      const p = state.players.find(x => x.id === id);
      if (p) {
        GM.sim.movePlayer(p, partner.id);
        p.morale = Math.max(50, (p.morale || 75) - 4);
      }
    });
    state.trade.inIds.forEach(id => {
      const p = state.players.find(x => x.id === id);
      if (p) {
        GM.sim.movePlayer(p, ut.id);
        p.arrived = { season: state.season, day: state.dayOfYear || 0, from: partner.id };
        p.scouted = true;
        p.scoutKnowledge = 100;
        p.morale = Math.min(99, (p.morale || 75) + 2);
      }
    });
    const gotPlayers = state.trade.inIds.filter(id => state.players.some(x => x.id === id && x.league === 'NBA'));
    if (GM.sim.adjustRotation) {
      GM.sim.adjustRotation(ut, { addedIds: gotPlayers });
      if (partner.tactics?.rotation?.length) GM.sim.adjustRotation(partner);
    }

    if (pushInbox) {
      const headliner = state.trade.inIds.map(id => state.players.find(x => x.id === id)).filter(Boolean).sort((a, b) => b.overall - a.overall)[0];
      pushInbox({
        category: 'offer',
        title: `Trade confirmed with ${partner.name}`,
        body: `${ut.name} sent ${assets(state.trade.outIds)} to ${partner.name} and received ${assets(state.trade.inIds)}. Payroll is now $${Math.round(nextPayroll)}M.`,
        entityType: headliner ? 'player' : 'team',
        entityId: headliner ? headliner.id : partner.id,
        attachment: {
          type: 'dealConfirm',
          kind: 'trade',
          playerId: headliner ? headliner.id : null,
          teamId: ut.id,
          partnerId: partner.id,
          terms: `Received: ${assets(state.trade.inIds)} · Sent: ${assets(state.trade.outIds)}`,
          boardReaction: nextPayroll <= budget ? 'Board approves the trade within the payroll cap.' : 'Board flags the payroll increase following this deal.',
          fanReaction: headliner && headliner.overall >= 82 ? `Supporters are energized by the arrival of ${headliner.name}.` : 'Supporters are debating how the new pieces fit the rotation.'
        }
      });
    }

    const sentIds = state.trade.outIds.slice();
    const gotIds = state.trade.inIds.slice();
    if (Array.isArray(state.tradeOffers)) {
      state.tradeOffers.forEach(o => {
        if (o.status === 'open' && o.partnerId === partner.id && sentIds.every(id => o.outIds.includes(id)) && gotIds.every(id => o.inIds.includes(id))) {
          o.status = 'completed';
          (state.inbox || []).forEach(item => { if (item.offerId === o.id) item.status = 'completed'; });
        }
      });
    }
    GM.fans.trade(state, deal);
    state.trade.outIds = [];
    state.trade.inIds = [];
    state.trade.lastCompletedAt = Date.now();
    saveState();

    return { ok: true, partner, message: `Trade completed with ${partner.name}!` };
  }

  Object.assign(GM.sim, {
    toggleTradePick,
    assetNames,
    executeTrade
  });
})(window.GM = window.GM || {});
