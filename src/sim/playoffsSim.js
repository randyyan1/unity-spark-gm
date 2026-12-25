(function (GM) {
  'use strict';

  GM.sim = GM.sim || {};

  const ROUND_NAMES = ['Quarterfinals', 'Semifinals', 'NBA Finals'];
  // The better seed hosts games 1, 2, 5 and 7.
  const HOME_GAMES = [true, true, false, false, true, false, true];

  const nameOf = round => `${ROUND_NAMES[round - 1]} (Best of 7)`;
  const newSeries = (a, b) => ({ a, b, aw: 0, bw: 0, winner: null, games: [] });

  /** Clubs from best to worst record, with points difference as the tie-break. */
  function seeding(state) {
    return [...state.teams].sort((a, b) => (b.w - a.w) || ((b.ptsFor - b.ptsAgainst) - (a.ptsFor - a.ptsAgainst)));
  }

  function setupPlayoffs() {
    const state = GM.core.getState();
    const seeds = seeding(state).map(t => t.id);
    // 1 meets 8 and 4 meets 5 in the same half, so the top two can only meet in the Finals.
    const pairs = [[0, 7], [3, 4], [1, 6], [2, 5]];
    state.playoffs = {
      round: 1,
      name: nameOf(1),
      champion: null,
      seeds,
      past: [],
      series: pairs.map(([hi, lo]) => newSeries(seeds[hi], seeds[lo]))
    };
  }

  /** Who hosts the next game of a series. */
  function seriesFixture(series) {
    const atHome = HOME_GAMES[series.aw + series.bw] !== false;
    return { homeId: atHome ? series.a : series.b, awayId: atHome ? series.b : series.a };
  }

  function runOffseasonTransition(champId) {
    const state = GM.core.getState();
    const { getTeam, getUserTeam, pushSocial } = GM.core;
    const champ = getTeam(champId);

    state.phaseIndex = 6;
    state.seasonLedger.unshift({
      season: state.season,
      year: state.year,
      champion: champ.name,
      userRecord: `${getUserTeam().w}-${getUserTeam().l}`
    });

    pushSocial({
      type: 'mail',
      author: 'Commissioner Office',
      tag: 'FINALS',
      title: `${champ.name} win the title`,
      body: `The offseason is open. The draft lottery is next, then draft night and undrafted signings.`,
      entityType: 'team',
      entityId: champ.id
    });
  }

  function advancePlayoffsDay(liveMatch = null) {
    const state = GM.core.getState();
    const po = state.playoffs;
    if (!po) return;

    po.series.forEach(s => {
      if (s.winner) return;
      const { homeId, awayId } = seriesFixture(s);
      const res = GM.sim.playGame(homeId, awayId, { liveMatch, isPlayoff: true });
      const homeWon = res.hScore > res.aScore;
      if (homeWon === (homeId === s.a)) s.aw += 1;
      else s.bw += 1;
      s.games = [...(s.games || []), { homeId, awayId, hScore: res.hScore, aScore: res.aScore }];
      if (s.aw === 4) s.winner = s.a;
      if (s.bw === 4) s.winner = s.b;
    });

    if (!po.series.every(s => s.winner)) return;
    if (po.round === 3) {
      po.champion = po.series[0].winner;
      runOffseasonTransition(po.champion);
      return;
    }
    const winners = po.series.map(s => s.winner);
    const seeds = po.seeds || seeding(state).map(t => t.id);
    po.past = [...(po.past || []), { name: ROUND_NAMES[po.round - 1], series: po.series }];
    po.round += 1;
    po.name = nameOf(po.round);
    po.series = [];
    for (let i = 0; i < winners.length; i += 2) {
      po.series.push(newSeries(...[winners[i], winners[i + 1]].sort((x, y) => seeds.indexOf(x) - seeds.indexOf(y))));
    }
  }

  Object.assign(GM.sim, {
    seeding,
    seriesFixture,
    setupPlayoffs,
    runOffseasonTransition,
    advancePlayoffsDay
  });
})(window.GM = window.GM || {});
