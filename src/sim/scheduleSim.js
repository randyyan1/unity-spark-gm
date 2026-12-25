(function (GM) {
  'use strict';

  GM.sim = GM.sim || {};

  const ROUNDS = 82;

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

  /** 82 rounds with the opponents mixed up, home games shared out evenly and no long runs at home or away. */
  function generateSchedule(teamIds) {
    const ids = teamIds || [];
    if (ids.length < 2 || ids.length % 2 !== 0) return [];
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
    return pairs.slice(0, ROUNDS).map((games, i) => ({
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
