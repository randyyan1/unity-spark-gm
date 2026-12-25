(function (GM) {
  'use strict';

  GM.sim = GM.sim || {};

  const OFFSEASON = 6;

  /** The next summer a tournament is played, counting this one. */
  function nextEdition(tr, summer) {
    const wait = (((tr.first - summer) % tr.every) + tr.every) % tr.every;
    return summer + wait;
  }

  function tournamentsFor(state) {
    return GM.data.FIBA_TOURNAMENTS.map(tr => {
      const year = nextEdition(tr, state.year);
      const done = !!state.tournamentAwards[`${state.season}:${tr.id}`];
      return { ...tr, title: `${tr.name} ${year}`, year, done, open: !done && year === state.year && state.phaseIndex === OFFSEASON };
    }).sort((a, b) => a.year - b.year);
  }

  /** The best players from a country who are old enough, or young enough for the U19s. */
  function squadOf(state, code, isU19) {
    return [...state.players, ...state.worldProPlayers, ...state.draftClass]
      .filter(p => p.nationality === code && !p.injury && (!isU19 || Math.floor(p.age) <= 19))
      .sort((a, b) => b.overall - a.overall)
      .slice(0, 12);
  }

  function simulateFIBATournament(tourneyId) {
    const { getState, getTeamPlayers, clamp, pushSocial, saveState } = GM.core;
    const state = getState();
    const tr = tournamentsFor(state).find(x => x.id === tourneyId);
    if (!tr || tr.done) return { status: 'already_completed', tournament: tr || GM.data.FIBA_TOURNAMENTS[0] };
    if (!tr.open) return { status: 'not_open', tournament: tr };

    const isU19 = !!tr.youth;
    const pool = state.fibaCountries
      .filter(c => tr.zone === 'All' || c.zone === tr.zone)
      .sort((a, b) => b.rating - a.rating)
      .slice(0, tr.size);
    const [gold, silver, bronze] = pool
      .map(c => ({ c, score: c.rating + (Math.random() - 0.5) * 14 }))
      .sort((a, b) => b.score - a.score)
      .map(x => x.c);

    gold.rating = clamp(gold.rating + 2, 30, 99);
    silver.rating = clamp(silver.rating + 1, 30, 99);
    state.fibaCountries.sort((a, b) => b.rating - a.rating).forEach((c, idx) => { c.rank = idx + 1; });

    const mvp = squadOf(state, gold.code, isU19)
      .map(p => ({ p, form: p.overall * 0.7 + p.pa * 0.3 + Math.random() * 12 }))
      .sort((a, b) => b.form - a.form)[0]?.p || null;

    state.tournamentAwards[`${state.season}:${tr.id}`] = {
      tournamentId: tr.id,
      bracket: isU19 ? 'U19' : 'SENIOR',
      goldCode: gold.code,
      mvpId: mvp ? mvp.id : null,
      mvpName: mvp ? mvp.name : ''
    };

    const squads = [gold, silver, bronze].flatMap(c => squadOf(state, c.code, isU19)).map(p => p.id);
    const medalists = getTeamPlayers(state.userTeamId).filter(p => squads.includes(p.id));
    if (medalists.length) {
      medalists.forEach(p => { p.morale = clamp(p.morale + 5, 1, 100); });
      pushSocial({
        type: 'mail',
        author: 'FIBA International Desk',
        tag: 'MEDALS',
        title: `${gold.name} win the ${tr.title}`,
        body: `${medalists.map(p => p.name).join(', ')} came home with a medal.${mvp ? ` ${mvp.name} was the tournament's best player.` : ''}`,
        entityType: 'player',
        entityId: medalists[0].id
      });
    }

    state.fibaHistory.unshift({
      name: tr.title,
      host: tr.host,
      gold: `${gold.flag} ${gold.name}`,
      silver: `${silver.flag} ${silver.name}`,
      bronze: `${bronze.flag} ${bronze.name}`,
      mvp: mvp ? `${mvp.name}, ${Math.floor(mvp.age)}` : ''
    });
    saveState();
    return { status: 'simulated', tournament: tr, isU19, gold, silver, bronze, mvp };
  }

  /** Tournaments you did not watch still take place before the next season. */
  function finishSummerTournaments(state) {
    tournamentsFor(state).filter(tr => tr.open).forEach(tr => simulateFIBATournament(tr.id));
  }

  Object.assign(GM.sim, { simulateFIBATournament, tournamentsFor, finishSummerTournaments });
})(window.GM = window.GM || {});
