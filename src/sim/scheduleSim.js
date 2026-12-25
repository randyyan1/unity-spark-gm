(function (GM) {
  'use strict';

  GM.sim = GM.sim || {};

  function generateSchedule(teamIds) {
    const ids = (teamIds || []).slice();
    const n = ids.length;
    if (n < 2 || n % 2 !== 0) return [];
    const rounds = [];
    for (let r = 0; r < 82; r++) {
      const rot = r % (n - 1);
      const order = [ids[0]];
      for (let i = 1; i < n; i++) {
        order.push(ids[1 + ((i - 1 + rot) % (n - 1))]);
      }
      const flip = Math.floor(r / (n - 1)) % 2 === 1;
      const games = [];
      for (let i = 0; i < n / 2; i++) {
        const a = order[i];
        const b = order[n - 1 - i];
        games.push({
          homeId: flip ? b : a,
          awayId: flip ? a : b,
          played: false,
          hScore: null,
          aScore: null
        });
      }
      rounds.push({ round: r + 1, games });
    }
    return rounds;
  }

  function ensureSchedule(state) {
    if (!state) return [];
    if (!Array.isArray(state.schedule) || state.schedule.length !== 82) {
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
    const nextRound = Math.min(82, (state.gamesPlayed || 0) + 1);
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
        ? { homeId: series.a, awayId: series.b, isPlayoff: true, label: `${state.playoffs.name}, game ${series.aw + series.bw + 1}` }
        : null;
    }
    if (state.phaseIndex > 3 || state.gamesPlayed >= 82) return null;
    const fixture = nextUserFixture(state);
    return fixture && !fixture.played
      ? { homeId: fixture.homeId, awayId: fixture.awayId, isPlayoff: false, label: `Game ${fixture.round} of 82` }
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
