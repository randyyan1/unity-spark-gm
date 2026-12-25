(function (GM) {
  'use strict';

  GM.sim = GM.sim || {};

  // Position in the list is the round number. Round 0 is the play-in, which a league without conferences skips.
  const ROUND_NAMES = ['Play-in', 'First round', 'Conference semifinals', 'Conference finals', 'NBA Finals'];
  const SMALL_LEAGUE = ['', 'Quarterfinals', 'Semifinals', 'NBA Finals'];
  // The better seed hosts games 1, 2, 5 and 7.
  const HOME_GAMES = [true, true, false, false, true, false, true];
  // 1 meets 8 and 4 meets 5 in the same half, so the top two can only meet at the end.
  const BRACKET = [[0, 7], [3, 4], [1, 6], [2, 5]];

  const newSeries = (a, b, extra = {}) => ({ a, b, aw: 0, bw: 0, winner: null, games: [], ...extra });

  /** Clubs from best to worst record, with points difference as the tie-break. */
  function seeding(state, conf) {
    return state.teams.filter(t => !conf || t.conf === conf).sort((a, b) => (b.w - a.w) || ((b.ptsFor - b.ptsAgainst) - (a.ptsFor - a.ptsAgainst)));
  }

  const roundNames = po => po.names || SMALL_LEAGUE;
  const lastRound = po => roundNames(po).length - 1;

  /** How many rounds a champion plays in this league, without the play-in. */
  function playoffRounds(state) {
    return (GM.core.hasConferences(state) ? ROUND_NAMES : SMALL_LEAGUE).length - 1;
  }

  /** The first round between eight seeds, given best first. */
  const firstRound = (ids, extra) => BRACKET.map(([hi, lo]) => newSeries(ids[hi], ids[lo], extra));

  /** Who would meet if the season ended today, and the play-in games before that. */
  function projectedBracket(state) {
    if (!GM.core.hasConferences(state)) return { names: SMALL_LEAGUE, first: firstRound(seeding(state).map(t => t.id)), playIn: [] };
    const table = conf => seeding(state, conf).map(t => t.id);
    return {
      names: ROUND_NAMES,
      first: GM.core.CONFERENCES.flatMap(conf => firstRound(table(conf), { conf })),
      playIn: GM.core.CONFERENCES.flatMap(conf => openPlayIn(table(conf), conf))
    };
  }

  /** 7 hosts 8 for the seventh seed, and 9 hosts 10 to stay alive. */
  function openPlayIn(ids, conf) {
    return [newSeries(ids[6], ids[7], { conf, playIn: 'seventh' }), newSeries(ids[8], ids[9], { conf, playIn: 'alive' })];
  }

  function setupPlayoffs() {
    const state = GM.core.getState();
    const seeds = seeding(state).map(t => t.id);
    state.ui.calendarPage = '';
    if (!GM.core.hasConferences(state)) {
      state.phaseIndex = 5;
      state.playoffs = {
        round: 1,
        names: SMALL_LEAGUE,
        name: SMALL_LEAGUE[1],
        champion: null,
        seeds,
        seedNo: Object.fromEntries(seeds.map((id, i) => [id, i + 1])),
        past: [],
        series: firstRound(seeds)
      };
      return;
    }
    const tables = Object.fromEntries(GM.core.CONFERENCES.map(conf => [conf, seeding(state, conf).map(t => t.id)]));
    state.phaseIndex = 4;
    state.playoffs = {
      round: 0,
      names: ROUND_NAMES,
      name: ROUND_NAMES[0],
      champion: null,
      seeds,
      // Where each club finished in its conference. The play-in settles seeds 7 and 8.
      seedNo: Object.fromEntries(Object.values(tables).flatMap(ids => ids.slice(0, 10).map((id, i) => [id, i + 1]))),
      playInLosers: [],
      past: [],
      series: GM.core.CONFERENCES.flatMap(conf => openPlayIn(tables[conf], conf))
    };
  }

  /** The better seed of two clubs, first. Across conferences the better record counts. */
  function bySeed(state, x, y) {
    const { seedNo, seeds } = state.playoffs;
    const conf = id => GM.core.getTeam(id).conf;
    const rank = seedNo && conf(x) === conf(y) ? id => seedNo[id] : id => seeds.indexOf(id);
    return rank(x) <= rank(y) ? [x, y] : [y, x];
  }

  /** Who hosts the next game of a series. */
  function seriesFixture(series) {
    const atHome = HOME_GAMES[series.aw + series.bw] !== false;
    return { homeId: atHome ? series.a : series.b, awayId: atHome ? series.b : series.a };
  }

  const nick = id => GM.core.nickname(GM.core.getTeam(id));

  /** "The Bucks lead the series 2-0", "The series is tied 1-1", "The Bucks won the series 4-2". */
  function seriesLine(series) {
    const { a, b, aw, bw, playIn } = series;
    if (playIn) {
      const prize = { seventh: 'The winner is the No. 7 seed. The loser gets one more chance', alive: 'The loser goes home', eighth: 'The winner is the No. 8 seed' }[playIn];
      return series.winner ? `The ${nick(series.winner)} won` : prize;
    }
    if (!aw && !bw) return 'The series starts now';
    if (aw === bw) return `The series is tied ${aw}-${bw}`;
    return `The ${nick(aw > bw ? a : b)} ${series.winner ? 'won' : 'lead'} the series ${Math.max(aw, bw)}-${Math.min(aw, bw)}`;
  }

  /** Every round played or under way, with its name. The two play-in days are one round. */
  function playoffRoundsSoFar(po) {
    return [...(po.past || []), { name: roundNames(po)[po.round], series: po.series }];
  }

  /** Every playoff game the user's club has played this season, oldest first. */
  function userPlayoffGames(state) {
    const po = state.playoffs;
    if (!po) return [];
    const mine = s => s.a === state.userTeamId || s.b === state.userTeamId;
    return playoffRoundsSoFar(po).flatMap(r => r.series.filter(mine).flatMap((s, k) => (s.games || []).map((g, i) => ({ ...g, played: true, round: r.name, no: s.playIn ? k + 1 : i + 1 }))));
  }

  /** News for a playoff day on which the user's club had no game. */
  function playoffNews(state) {
    const po = state.playoffs;
    const mine = s => s.a === state.userTeamId || s.b === state.userTeamId;
    if (!po.round) {
      const seed = po.seedNo[state.userTeamId];
      if (seed <= 6) return `You are the No. ${seed} seed and wait for the play-in to finish.`;
      return `Play-in: ${po.series.filter(s => s.winner).map(s => `${nick(s.winner)} beat ${nick(s.winner === s.a ? s.b : s.a)}`).join(', ')}.`;
    }
    const alive = po.series.some(s => (s.winner ? s.winner === state.userTeamId : mine(s)));
    const near = po.series.filter(s => s.conf === GM.core.getUserTeam().conf);
    const pool = near.length ? near : po.series;
    const open = pool.find(s => !s.winner) || po.series.find(s => !s.winner) || po.series[0];
    const waiting = alive && po.round < lastRound(po) ? 'You are through and waiting for an opponent. ' : '';
    return `${waiting}${roundNames(po)[po.round]}: ${nick(open.a)} ${open.aw}, ${nick(open.b)} ${open.bw}.`;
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
      const res = GM.sim.playGame(homeId, awayId, { liveMatch, isPlayoff: true, playIn: !!s.playIn });
      const homeWon = res.hScore > res.aScore;
      if (homeWon === (homeId === s.a)) s.aw += 1;
      else s.bw += 1;
      s.games = [...(s.games || []), { homeId, awayId, hScore: res.hScore, aScore: res.aScore }];
      const needed = s.playIn ? 1 : 4;
      if (s.aw === needed) s.winner = s.a;
      if (s.bw === needed) s.winner = s.b;
    });

    if (!po.series.every(s => s.winner)) return;
    if (!po.round) {
      closePlayInDay(state);
      return;
    }
    if (po.round === lastRound(po)) {
      po.champion = po.series[0].winner;
      runOffseasonTransition(po.champion);
      return;
    }
    const winners = po.series.map(s => s.winner);
    const { conf } = po.series[0];
    nextRound(po);
    po.series = [];
    for (let i = 0; i < winners.length; i += 2) {
      const [x, y] = bySeed(state, winners[i], winners[i + 1]);
      po.series.push(newSeries(x, y, conf && winners.length > 2 ? { conf: GM.core.getTeam(x).conf } : {}));
    }
  }

  function nextRound(po) {
    po.past = [...(po.past || []), { name: roundNames(po)[po.round], series: po.series }];
    po.round += 1;
    po.name = roundNames(po)[po.round];
  }

  /**
   * The first day settles seed 7 in each conference and sends one club home. On the second day the other two play for seed 8.
   * Then the first round is drawn.
   */
  function closePlayInDay(state) {
    const po = state.playoffs;
    const loser = s => (s.winner === s.a ? s.b : s.a);
    const game = (conf, kind) => po.series.find(s => s.conf === conf && s.playIn === kind);
    if (!po.series.some(s => s.playIn === 'eighth')) {
      GM.core.CONFERENCES.forEach(conf => {
        const seventh = game(conf, 'seventh');
        po.playInLosers.push(loser(seventh));
        po.series.push(newSeries(loser(seventh), game(conf, 'alive').winner, { conf, playIn: 'eighth' }));
      });
      return;
    }
    GM.core.CONFERENCES.forEach(conf => {
      const through = [game(conf, 'seventh').winner, game(conf, 'eighth').winner];
      const four = [game(conf, 'seventh'), game(conf, 'alive')].flatMap(s => [s.a, s.b]);
      four.forEach(id => { delete po.seedNo[id]; });
      through.forEach((id, i) => { po.seedNo[id] = 7 + i; });
    });
    nextRound(po);
    po.series = GM.core.CONFERENCES.flatMap(conf => {
      const seeds = Object.keys(po.seedNo).filter(id => GM.core.getTeam(id).conf === conf).sort((x, y) => po.seedNo[x] - po.seedNo[y]);
      return firstRound(seeds, { conf });
    });
    state.phaseIndex = 5;
    const ut = GM.core.getUserTeam();
    const mine = po.series.find(s => s.a === ut.id || s.b === ut.id);
    if (!mine) return;
    const rival = GM.core.getTeam(mine.a === ut.id ? mine.b : mine.a);
    GM.core.pushInbox({
      category: 'board',
      title: `First round: ${nick(mine.a)} against ${nick(mine.b)}`,
      body: `You are the No. ${po.seedNo[ut.id]} seed in the ${ut.conf} and open against the ${rival.name}, best of seven. The better seed hosts games 1, 2, 5 and 7.`,
      entityType: 'team',
      entityId: rival.id
    });
  }

  Object.assign(GM.sim, {
    playoffRounds,
    playoffRoundsSoFar,
    projectedBracket,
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
