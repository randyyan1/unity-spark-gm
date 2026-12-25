(function (GM) {
  'use strict';

  GM.sim = GM.sim || {};

  const ROUNDS = 82;
  const LONGEST_RUN = 5;

  function shuffled(list) {
    const out = list.slice();
    for (let i = out.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [out[i], out[j]] = [out[j], out[i]];
    }
    return out;
  }

  /** Every club meets every other once, in a random order. */
  function roundRobin(teamIds) {
    const [fixed, ...rest] = shuffled(teamIds);
    const n = teamIds.length;
    return shuffled(rest.map((_, turn) => {
      const order = [fixed, ...rest.map((__, i) => rest[(i + turn) % rest.length])];
      return Array.from({ length: n / 2 }, (__, i) => [order[i], order[n - 1 - i]]);
    }));
  }

  /** The longest spell a club has in a row at home or on the road. */
  function longestRun(rounds, id) {
    let best = 0;
    let run = 0;
    let last = null;
    rounds.forEach(r => {
      const home = r.games.some(g => g.homeId === id);
      run = home === last ? run + 1 : 1;
      last = home;
      best = Math.max(best, run);
    });
    return best;
  }

  /** Swaps the venue of a few games until every club hosts exactly half, picking the swaps that keep runs short. */
  function evenOut(rounds, ids) {
    const homes = Object.fromEntries(ids.map(id => [id, rounds.filter(r => r.games.some(g => g.homeId === id)).length]));
    const half = rounds.length / 2;
    const flip = g => { [g.homeId, g.awayId] = [g.awayId, g.homeId]; };
    for (let guard = 0; guard < 40; guard++) {
      const rich = ids.find(id => homes[id] > half);
      const poor = ids.find(id => homes[id] < half);
      if (!rich || !poor) return;
      const choices = rounds.flatMap(r => r.games).filter(g => g.homeId === rich && g.awayId === poor).map(game => {
        flip(game);
        const cost = Math.max(longestRun(rounds, rich), longestRun(rounds, poor));
        flip(game);
        return { game, cost };
      }).sort((a, b) => a.cost - b.cost);
      if (!choices.length) return;
      flip(choices[0].game);
      homes[rich] -= 1;
      homes[poor] += 1;
    }
  }

  function drawRounds(ids) {
    const hosted = {};
    const homeGames = {};
    const run = {};
    const pairs = [];
    while (pairs.length < ROUNDS) pairs.push(...roundRobin(ids));
    // The club that should host is the one behind on home games in this matchup, then overall, then the one on the road longest.
    const owed = (a, b) => ((hosted[`${b}:${a}`] || 0) - (hosted[`${a}:${b}`] || 0)) * 4
      + ((homeGames[b] || 0) - (homeGames[a] || 0)) * 1.5
      + (run[b] || 0) - (run[a] || 0)
      + Math.random() - 0.5;
    const rounds = pairs.slice(0, ROUNDS).map((games, i) => ({
      round: i + 1,
      games: games.map(([a, b]) => {
        const [homeId, awayId] = owed(a, b) >= 0 ? [a, b] : [b, a];
        hosted[`${homeId}:${awayId}`] = (hosted[`${homeId}:${awayId}`] || 0) + 1;
        homeGames[homeId] = (homeGames[homeId] || 0) + 1;
        run[homeId] = Math.max(0, run[homeId] || 0) + 1;
        run[awayId] = Math.min(0, run[awayId] || 0) - 1;
        return { homeId, awayId, played: false, hScore: null, aScore: null };
      })
    }));
    evenOut(rounds, ids);
    return rounds;
  }

  /** 82 rounds with the opponents mixed up, 41 home games each and never more than five in a row in one place. */
  function generateSchedule(teamIds) {
    const ids = teamIds || [];
    if (ids.length < 2 || ids.length % 2 !== 0) return [];
    let rounds = drawRounds(ids);
    for (let tries = 0; tries < 6 && ids.some(id => longestRun(rounds, id) > LONGEST_RUN); tries++) rounds = drawRounds(ids);
    return rounds;
  }

  function ensureSchedule(state) {
    if (!state) return [];
    if (!Array.isArray(state.schedule) || state.schedule.length !== ROUNDS) {
      state.schedule = generateSchedule((state.teams || []).map(t => t.id));
    }
    return state.schedule;
  }

  function getRound(state, roundNumber) {
    const schedule = ensureSchedule(state);
    return schedule.find(r => r.round === roundNumber) || null;
  }

  function nextUserFixture(state) {
    const schedule = ensureSchedule(state);
    const nextRound = Math.min(ROUNDS, (state.gamesPlayed || 0) + 1);
    const round = schedule.find(r => r.round === nextRound);
    if (!round) return null;
    const game = round.games.find(g => g.homeId === state.userTeamId || g.awayId === state.userTeamId);
    if (!game) return null;
    return { round: round.round, ...game };
  }

  /** The game the user can coach today, or null when there is none (offseason, eliminated, dismissed). */
  function nextUserMatch(state) {
    if (state.job?.status === 'fired') return null;
    if (state.phaseIndex === 5 && state.playoffs) {
      const series = state.playoffs.series.find(
        s => !s.winner && (s.a === state.userTeamId || s.b === state.userTeamId)
      );
      return series
        ? { ...GM.sim.seriesFixture(series), isPlayoff: true, series, label: `${state.playoffs.name}, game ${series.aw + series.bw + 1}` }
        : null;
    }
    if (state.phaseIndex > 3 || state.gamesPlayed >= ROUNDS) return null;
    const fixture = nextUserFixture(state);
    return fixture && !fixture.played
      ? { homeId: fixture.homeId, awayId: fixture.awayId, isPlayoff: false, label: `Game ${fixture.round} of ${ROUNDS}` }
      : null;
  }

  function markRoundPlayed(state, roundNumber, results) {
    const round = getRound(state, roundNumber);
    if (!round) return;
    round.games.forEach(g => {
      const hit = (results || []).find(r => r.homeId === g.homeId && r.awayId === g.awayId);
      if (!hit) return;
      g.played = true;
      g.hScore = hit.hScore;
      g.aScore = hit.aScore;
    });
  }

  Object.assign(GM.sim, {
    generateSchedule,
    ensureSchedule,
    getRound,
    nextUserFixture,
    nextUserMatch,
    markRoundPlayed
  });
})(window.GM = window.GM || {});
