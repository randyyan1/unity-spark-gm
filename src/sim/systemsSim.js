(function (GM) {
  'use strict';

  GM.sim = GM.sim || {};

  // One place that ties the off-court systems to the season clock.

  /** Fills in anything missing. Safe to call on a brand-new state, an old save, or mid-season. */
  function ensureSystems(state) {
    GM.sim.ensureCareer(state);
    GM.sim.ensureStaff(state);
    GM.sim.ensureSquadFields(state);
    GM.sim.ensureTraining(state);
    GM.sim.ensureClub(state);
    GM.sim.ensureDraft(state);
    [...state.players, ...(state.worldProPlayers || []), ...(state.draftClass || [])].forEach(GM.core.ensureBadges);
    state.players.forEach(p => { if (p.startOverall == null) p.startOverall = p.overall; });
    return state;
  }

  function runDailySystems(state) {
    ensureSystems(state);
    GM.sim.runDynamicsDay(state);
    GM.sim.runBadgeDay(state);
    GM.sim.runStaffDay(state);
    GM.sim.runClubDay(state);
    GM.sim.runCareerDay(state);
    GM.sim.runAiTrades(state);
    GM.sim.runMarketDay(state);
    GM.sim.runGrowthDay(state);
    GM.sim.runDraftDay(state);
    if (state.dayOfYear % 7 === 0) GM.sim.refreshRequirements(state);
  }

  /** Before the summer rollover wipes records and stats. */
  function runSeasonEnd(state) {
    ensureSystems(state);
    GM.sim.closeClubYear(state);
    GM.sim.closeDraftYear(state);
    GM.sim.closeCareerYear(state);
    GM.sim.settleOptions(state);
    state.promises.filter(pr => !pr.playerId && pr.status === 'Active').forEach(pr => {
      const team = GM.core.getUserTeam();
      if (pr.title.startsWith('Win ')) pr.current = team.w;
      pr.status = pr.current >= pr.target ? 'Fulfilled' : 'Broken';
      team.ownerPatience = GM.core.clamp(team.ownerPatience + (pr.status === 'Fulfilled' ? 3 : -4), 2, 99);
    });
  }

  function runSeasonStart(state) {
    const known = new Set(state.players.filter(p => p.squadRole || p.clubId).map(p => p.id));
    state.players.forEach(p => {
      if (!known.has(p.id) && p.age <= 22) p.rookieSeason = state.season;
      p.avgMin = null;
    });
    // AI clubs reset the pecking order each summer. The user's promises to players carry over.
    state.players.filter(p => p.teamId !== state.userTeamId).forEach(p => { p.squadRole = null; });
    ensureSystems(state);
    GM.sim.giveSeasonTokens(state);
    GM.sim.rollStaffContracts(state);
    GM.sim.openClubYear(state);
    GM.sim.openCareerYear(state);
  }

  const STOPS = {
    week: { label: 'One week', done: (s, start) => s.dayOfYear - start.day >= 7 },
    month: { label: 'One month', done: (s, start) => s.dayOfYear - start.day >= 28 },
    deadline: { label: 'Trade deadline', done: s => s.gamesPlayed >= GM.sim.DEADLINE_GAME - 1 },
    playoffs: { label: 'Playoffs', done: s => s.phaseIndex >= 5 },
    offseason: { label: 'Offseason', done: s => s.phaseIndex === 6 }
  };

  /**
   * Advances until the target. "Continue" stops when something needs you; a holiday hands every duty to staff.
   */
  function advanceUntil(target, holiday) {
    const state = GM.core.getState();
    const stop = STOPS[target];
    if (!stop) return { message: 'Unknown date.' };
    const start = { day: state.dayOfYear, season: state.season };
    const seen = new Set([...state.concerns.map(c => c.id), ...(state.tradeOffers || []).map(o => o.id)]);
    let days = 0;
    let reason = '';
    state.onHoliday = !!holiday;
    try {
      while (days < 130 && !stop.done(state, start) && state.phaseIndex !== 6) {
        GM.sim.advanceDay();
        days += 1;
        if (state.job?.status === 'fired') {
          reason = 'The board dismissed you.';
          break;
        }
        if (holiday) continue;
        const concern = state.concerns.find(c => c.status === 'open' && !seen.has(c.id));
        const offer = (state.tradeOffers || []).find(o => o.status === 'open' && !seen.has(o.id));
        if (concern) reason = 'A player wants to talk.';
        else if (offer) reason = 'A trade offer arrived.';
        if (reason) break;
      }
    } finally {
      state.onHoliday = false;
      GM.core.saveState();
    }
    if (!days) return { message: 'Already there.' };
    return { message: `${days} day(s) played. ${reason || `Reached: ${stop.label.toLowerCase()}.`}` };
  }

  Object.assign(GM.sim, { ensureSystems, runDailySystems, runSeasonEnd, runSeasonStart, STOPS, advanceUntil });
})(window.GM = window.GM || {});
