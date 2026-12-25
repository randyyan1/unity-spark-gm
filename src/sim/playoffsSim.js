(function (GM) {
  'use strict';

  GM.sim = GM.sim || {};

  const ROUND_NAMES = ['Quarterfinals', 'Semifinals', 'NBA Finals'];
  // The better seed hosts games 1, 2, 5 and 7.
  const HOME_GAMES = [true, true, false, false, true, false, true];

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
    state.ui.calendarPage = '';
    state.playoffs = {
      round: 1,
      name: ROUND_NAMES[0],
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

  const nick = id => GM.core.getTeam(id).name.split(' ').pop();

  /** "The Bucks lead the series 2-0", "The series is tied 1-1", "The Bucks won the series 4-2". */
  function seriesLine(series) {
    const { a, b, aw, bw } = series;
    if (!aw && !bw) return 'The series starts now';
    if (aw === bw) return `The series is tied ${aw}-${bw}`;
    return `The ${nick(aw > bw ? a : b)} ${series.winner ? 'won' : 'lead'} the series ${Math.max(aw, bw)}-${Math.min(aw, bw)}`;
  }

  /** Every playoff game the user's club has played this season, oldest first. */
  function userPlayoffGames(state) {
    const po = state.playoffs;
    if (!po) return [];
    const mine = s => s.a === state.userTeamId || s.b === state.userTeamId;
    const rounds = [...(po.past || []), { name: ROUND_NAMES[po.round - 1], series: po.series }];
    return rounds.flatMap(r => r.series.filter(mine).flatMap(s => (s.games || []).map((g, i) => ({ ...g, played: true, round: r.name, no: i + 1 }))));
  }

  /** News for a playoff day on which the user's club had no game. */
  function playoffNews(state) {
    const po = state.playoffs;
    const alive = po.series.some(s => (s.winner || s.a) === state.userTeamId || (!s.winner && s.b === state.userTeamId));
    const open = po.series.find(s => !s.winner) || po.series[0];
    const waiting = alive && po.round < 3 ? 'You are through and waiting for an opponent. ' : '';
    return `${waiting}${ROUND_NAMES[po.round - 1]}: ${nick(open.a)} ${open.aw}, ${nick(open.b)} ${open.bw}.`;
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
    po.name = ROUND_NAMES[po.round - 1];
    po.series = [];
    for (let i = 0; i < winners.length; i += 2) {
      po.series.push(newSeries(...[winners[i], winners[i + 1]].sort((x, y) => seeds.indexOf(x) - seeds.indexOf(y))));
    }
  }

  Object.assign(GM.sim, {
    seeding,
    seriesFixture,
    seriesLine,
    userPlayoffGames,
    playoffNews,
    setupPlayoffs,
    runOffseasonTransition,
    advancePlayoffsDay
  });
})(window.GM = window.GM || {});
