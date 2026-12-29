(function (GM) {
  'use strict';

  GM.sim = GM.sim || {};

  const GAMES = 50;
  const AVERAGE_SCORE = 114;
  const SQUAD = 9;
  const MINUTES = [34, 33, 32, 30, 29, 24, 22, 20, 16];

  // Affiliates carry more players than the ones you control. These stand in for the rest and never appear on screen.
  const FILL_INS = ['PG', 'SG', 'SF', 'PF', 'C', 'PG', 'SF', 'PF', 'C'].map((pos, i) => ({
    id: `farmhand${i}`,
    pos,
    archetype: { PG: 'Floor General', SG: 'Shot Creator', SF: '3&D Wing', PF: 'Rim Runner', C: 'Two-Way Anchor' }[pos],
    overall: 68,
    badges: [],
    buckets: { shooting: 68, technical: 68, physical: 68, iq: 68 }
  }));

  function squadFor(state, teamId) {
    const own = state.players.filter(p => p.teamId === teamId && p.league === 'GLEAGUE' && !p.injury).sort((a, b) => b.overall - a.overall).slice(0, SQUAD);
    const players = [...own, ...FILL_INS].slice(0, SQUAD);
    const minutesById = {};
    players.forEach((p, i) => { minutesById[p.id] = MINUTES[i]; });
    const rating = players.reduce((sum, p, i) => sum + p.overall * MINUTES[i], 0) / 240;
    return { own, players, minutesById, rating };
  }

  function addLines(squad, score) {
    const lines = GM.sim.simBoxScore(squad, score);
    squad.own.forEach(p => {
      const line = lines[p.id];
      const s = p.farm || (p.farm = { gp: 0, min: 0, pts: 0, reb: 0, ast: 0 });
      s.gp += 1;
      ['min', 'pts', 'reb', 'ast'].forEach(key => { s[key] += line[key]; });
    });
  }

  /** Affiliates meet on the same nights as their parent clubs, over a shorter 50-game season. */
  function playGLeagueRound(state, roundNumber, fixtures) {
    if (GM.sim.playGlobalRound) GM.sim.playGlobalRound(state, roundNumber);
    const gamesBy = n => Math.ceil((n * GAMES) / GM.data.CBA.REG_GAMES);
    if (gamesBy(roundNumber) === gamesBy(roundNumber - 1)) return;
    fixtures.forEach(({ homeId, awayId }) => {
      const home = squadFor(state, homeId);
      const away = squadFor(state, awayId);
      const edge = (home.rating + 1.5 - away.rating) * 0.9;
      const hScore = Math.round(AVERAGE_SCORE + edge + GM.sim.gauss() * 10);
      let aScore = Math.round(AVERAGE_SCORE - edge + GM.sim.gauss() * 10);
      if (hScore === aScore) aScore += Math.random() < 0.5 ? 2 : -2;
      addLines(home, hScore);
      addLines(away, aScore);
      const [winner, loser] = hScore > aScore ? [homeId, awayId] : [awayId, homeId];
      GM.core.getTeam(winner).gw += 1;
      GM.core.getTeam(loser).gl += 1;
    });
  }

  Object.assign(GM.sim, { playGLeagueRound });
})(window.GM = window.GM || {});
