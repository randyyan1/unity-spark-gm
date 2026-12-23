(function (GM) {
  'use strict';

  GM.sim = GM.sim || {};

  function simulateFIBATournament(tourneyId) {
    const { FIBA_TOURNAMENTS } = GM.data;
    const { getState, getTeamPlayers, clamp, pushSocial, saveState } = GM.core;
    const state = getState();

    const tr = FIBA_TOURNAMENTS.find(x => x.id === tourneyId) || FIBA_TOURNAMENTS[0];
    const awardKey = `${state.season}:${tr.id}`;
    if (state.tournamentAwards[awardKey]) {
      return { status: 'already_completed', tournament: tr };
    }

    const isU19 = tr.id.includes('u19');
    const pool = state.fibaCountries
      .filter(c => tr.zone === 'All' || c.zone === tr.zone)
      .sort((a, b) => b.rating - a.rating)
      .slice(0, tr.size);

    const scored = pool
      .map(c => ({ c, score: c.rating + (Math.random() - 0.5) * 14 }))
      .sort((a, b) => b.score - a.score);

    const gold = scored[0].c;
    const silver = scored[1]?.c || scored[0].c;
    const bronze = scored[2]?.c || scored[0].c;

    gold.rating = clamp(gold.rating + 2, 30, 99);
    silver.rating = clamp(silver.rating + 1, 30, 99);
    state.fibaCountries
      .sort((a, b) => b.rating - a.rating)
      .forEach((c, idx) => { c.rank = idx + 1; });

    // Strictly isolated eligibility guard: U19 MVP MUST be age <= 19
    const eligiblePool = [...state.players, ...state.worldProPlayers, ...state.draftClass].filter(p => {
      if (p.nationality !== gold.code) return false;
      if (isU19) return Math.floor(p.age) <= 19;
      return Math.floor(p.age) >= 18;
    });
    const medalPool = eligiblePool.length
      ? eligiblePool
      : [...state.players, ...state.worldProPlayers].filter(p => p.nationality === gold.code);

    const scoredPlayers = medalPool
      .map(p => ({ p, tourneyScore: p.overall * 0.7 + p.pa * 0.3 + Math.random() * 12 }))
      .sort((a, b) => b.tourneyScore - a.tourneyScore);
    const mvp = scoredPlayers[0]?.p || null;

    state.tournamentAwards[awardKey] = {
      tournamentId: tr.id,
      bracket: isU19 ? 'U19' : 'SENIOR',
      goldCode: gold.code,
      mvpId: mvp ? mvp.id : null,
      mvpName: mvp ? mvp.name : 'National Star'
    };

    const userMedalists = getTeamPlayers(state.userTeamId).filter(
      p => (!isU19 || Math.floor(p.age) <= 19) && [gold.code, silver.code, bronze.code].includes(p.nationality)
    );
    if (userMedalists.length) {
      userMedalists.forEach(p => { p.morale = clamp(p.morale + 5, 1, 100); });
      pushSocial({
        type: 'mail',
        author: 'FIBA International Desk',
        tag: 'MEDALIST',
        title: `${tr.name}: ${gold.flag} ${gold.name} Wins Gold!`,
        body: `${userMedalists.map(p => p.name).join(', ')} medaled in the ${isU19 ? 'U19' : 'Senior'} bracket. Isolated MVP: ${mvp ? mvp.name : 'N/A'}.`,
        entityType: 'player',
        entityId: userMedalists[0].id
      });
    }

    state.fibaHistory.unshift({
      name: tr.name,
      host: tr.host,
      gold: `${gold.flag} ${gold.name}`,
      silver: `${silver.flag} ${silver.name}`,
      bronze: `${bronze.flag} ${bronze.name}`,
      mvp: mvp ? `${mvp.name} (${Math.floor(mvp.age)}y)` : 'National Star'
    });

    saveState();

    return {
      status: 'simulated',
      tournament: tr,
      isU19,
      gold,
      silver,
      bronze,
      mvp
    };
  }

  GM.sim.simulateFIBATournament = simulateFIBATournament;
})(window.GM = window.GM || {});
