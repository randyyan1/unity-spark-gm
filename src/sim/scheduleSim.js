(function (GM) {
  'use strict';

  GM.sim = GM.sim || {};

  const ROUNDS = 82;
  // The longest spell a club should have in a row at home or on the road.
  const LONGEST_RUN = 4;
  // Clubs do not meet again within this many games.
  const REST_BETWEEN = 4;

  const random = n => Math.floor(Math.random() * n);

  function shuffled(list) {
    const out = list.slice();
    for (let i = out.length - 1; i > 0; i--) {
      const j = random(i + 1);
      [out[i], out[j]] = [out[j], out[i]];
    }
    return out;
  }

  const grid = n => Array.from({ length: n }, () => new Array(n).fill(0));

  /**
   * Who gets the extra meetings inside a conference: `degree` opponents each, division rivals first.
   * The others are drawn at random every year, so the same club is not always the one you meet a fourth time.
   */
  function drawExtras(members, clubs, degree) {
    const rivals = (a, b) => clubs[a].div && clubs[a].div === clubs[b].div;
    for (let tries = 0; tries < 300; tries++) {
      const pairs = [];
      const left = {};
      members.forEach(a => { left[a] = degree; });
      const join = (a, b) => {
        pairs.push([a, b]);
        left[a] -= 1;
        left[b] -= 1;
      };
      members.forEach((a, i) => members.slice(i + 1).forEach(b => { if (rivals(a, b)) join(a, b); }));
      if (members.some(m => left[m] < 0)) return [];
      let open = shuffled(members);
      while (open.some(m => left[m] > 0)) {
        open = open.filter(m => left[m] > 0).sort((a, b) => left[b] - left[a]);
        const [a, ...rest] = open;
        const free = shuffled(rest).filter(b => !rivals(a, b)).sort((x, y) => left[y] - left[x]);
        if (free.length < left[a]) break;
        free.slice(0, left[a]).forEach(b => join(a, b));
        open = rest;
      }
      if (members.every(m => left[m] === 0)) return pairs;
    }
    return [];
  }

  /**
   * How often every two clubs meet. With 30 clubs this is the NBA's own formula: four games against division rivals,
   * three or four against the rest of the conference and two against the other conference.
   */
  function meetings(clubs) {
    const n = clubs.length;
    const want = grid(n);
    const all = clubs.map((_, i) => i);
    const split = [...new Set(clubs.map(c => c.conf))].map(conf => all.filter(i => clubs[i].conf === conf));
    const groups = split.length === 2 && split[0].length === split[1].length && n >= 20 ? split : [all];
    all.forEach(i => all.forEach(j => { if (i !== j) want[i][j] = 2; }));
    groups.forEach(members => {
      const games = ROUNDS - 2 * (n - members.length);
      const base = Math.floor(games / (members.length - 1));
      members.forEach(i => members.forEach(j => { if (i !== j) want[i][j] = base; }));
      drawExtras(members, clubs, games - base * (members.length - 1)).forEach(([i, j]) => {
        want[i][j] += 1;
        want[j][i] += 1;
      });
    });
    return want;
  }

  /** Every club meets every other once. */
  function roundRobin(n) {
    const [fixed, ...rest] = shuffled(Array.from({ length: n }, (_, i) => i));
    return rest.map((_, turn) => {
      const order = [fixed, ...rest.map((__, i) => rest[(i + turn) % rest.length])];
      return Array.from({ length: n / 2 }, (__, i) => [order[i], order[n - 1 - i]]);
    });
  }

  /** Full nights on which everybody plays, changed two games at a time until every pair meets as often as it should. */
  function drawPairings(want) {
    const n = want.length;
    const nights = [];
    while (nights.length < ROUNDS) nights.push(...roundRobin(n));
    nights.length = ROUNDS;
    const have = grid(n);
    const count = (a, b, by) => {
      have[a][b] += by;
      have[b][a] += by;
    };
    nights.flat().forEach(([a, b]) => count(a, b, 1));
    const change = (a, b, by) => {
      const gap = have[a][b] - want[a][b];
      return (gap + by) * (gap + by) - gap * gap;
    };
    let off = 0;
    for (let a = 0; a < n; a++) for (let b = a + 1; b < n; b++) off += (have[a][b] - want[a][b]) ** 2;
    for (let i = 0; i < 1500000 && off > 0; i++) {
      const night = nights[random(ROUNDS)];
      const x = random(night.length);
      const y = random(night.length);
      if (x === y) continue;
      const [a, b] = night[x];
      const turn = random(2);
      const c = night[y][turn];
      const d = night[y][1 - turn];
      const worse = change(a, b, -1) + change(c, d, -1) + change(a, c, 1) + change(b, d, 1);
      // A few steps the wrong way keep it from getting stuck.
      if (worse > 0 && Math.random() > Math.exp(-worse * 4)) continue;
      count(a, b, -1);
      count(c, d, -1);
      count(a, c, 1);
      count(b, d, 1);
      night[x] = [a, c];
      night[y] = [b, d];
      off += worse;
    }
    return nights;
  }

  /** Puts the nights in an order that keeps meetings of the same two clubs apart. */
  function spreadOut(nights) {
    const key = ([a, b]) => (a < b ? a * 100 + b : b * 100 + a);
    const left = shuffled(nights).map(games => ({ games, keys: games.map(key) }));
    const out = [];
    const last = {};
    while (left.length) {
      let best = 0;
      let bestCost = Infinity;
      left.forEach((night, i) => {
        const cost = night.keys.reduce((s, k) => s + (last[k] == null ? 0 : Math.max(0, REST_BETWEEN - (out.length - last[k])) ** 2), 0);
        if (cost < bestCost) [best, bestCost] = [i, cost];
      });
      const [night] = left.splice(best, 1);
      night.keys.forEach(k => { last[k] = out.length; });
      out.push(night.games);
    }
    return out;
  }

  /** Two clubs that meet an odd number of times cannot share the venues. This hands the extra home games out evenly. */
  function extraHosts(oddPairs, n) {
    const links = Array.from({ length: n }, () => []);
    oddPairs.forEach(pair => pair.forEach(c => links[c].push(pair)));
    const host = new Map();
    // Walking in circles leaves every club as often as it arrives.
    for (let start = 0; start < n; start++) {
      let at = start;
      for (;;) {
        const pair = links[at].find(p => !host.has(p));
        if (!pair) break;
        host.set(pair, at);
        at = pair[0] === at ? pair[1] : pair[0];
      }
    }
    return host;
  }

  /** What long spells in one place cost one club. */
  function runCost(home) {
    let cost = 0;
    let run = 1;
    for (let i = 1; i <= home.length; i++) {
      if (i < home.length && home[i] === home[i - 1]) run += 1;
      else {
        if (run > LONGEST_RUN) cost += (run - LONGEST_RUN) ** 2;
        run = 1;
      }
    }
    return cost;
  }

  /** Decides who hosts. Every club gets 41 home games and splits each opponent's visits as evenly as the count allows. */
  function pickVenues(nights, n) {
    const home = Array.from({ length: n }, () => new Array(ROUNDS).fill(false));
    const byPair = {};
    nights.forEach((games, r) => games.forEach(([a, b]) => {
      const [x, y] = a < b ? [a, b] : [b, a];
      (byPair[`${x}:${y}`] ??= { pair: [x, y], rounds: [] }).rounds.push(r);
    }));
    const list = Object.values(byPair);
    const extra = extraHosts(list.filter(m => m.rounds.length % 2).map(m => m.pair), n);
    list.forEach(({ pair, rounds }) => {
      const [x, y] = pair;
      const first = extra.has(pair) ? extra.get(pair) : pair[random(2)];
      rounds.forEach((r, i) => { home[i % 2 ? (first === x ? y : x) : first][r] = true; });
    });
    const mine = home.map((_, club) => list.filter(m => m.pair.includes(club)));
    const cost = home.map(runCost);
    for (let i = 0; i < 60000; i++) {
      const long = cost.flatMap((c, club) => (c ? [club] : []));
      if (!long.length) break;
      const club = long[random(long.length)];
      const { pair: [x, y], rounds } = mine[club][random(mine[club].length)];
      const at = shuffled(rounds.filter(r => home[x][r]));
      const away = shuffled(rounds.filter(r => home[y][r]));
      if (!at.length || !away.length) continue;
      const flip = () => [at[0], away[0]].forEach(r => {
        home[x][r] = !home[x][r];
        home[y][r] = !home[y][r];
      });
      flip();
      const next = [runCost(home[x]), runCost(home[y])];
      if (next[0] + next[1] <= cost[x] + cost[y] || Math.random() < 0.02) [cost[x], cost[y]] = next;
      else flip();
    }
    return home;
  }

  /** 82 nights on which every club plays: 41 home games each, and no long spells in one building. */
  function generateSchedule(clubs) {
    if (!clubs || clubs.length < 4 || clubs.length % 2) return [];
    const nights = spreadOut(drawPairings(meetings(clubs)));
    const home = pickVenues(nights, clubs.length);
    return nights.map((games, r) => ({
      round: r + 1,
      games: shuffled(games).map(([a, b]) => {
        const [h, v] = home[a][r] ? [a, b] : [b, a];
        return { homeId: clubs[h].id, awayId: clubs[v].id, played: false, hScore: null, aScore: null };
      })
    }));
  }

  function ensureSchedule(state) {
    if (!state) return [];
    if (!Array.isArray(state.schedule) || state.schedule.length !== ROUNDS) {
      state.schedule = generateSchedule(state.teams);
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
    if ([4, 5].includes(state.phaseIndex) && state.playoffs) {
      const series = state.playoffs.series.find(
        s => !s.winner && (s.a === state.userTeamId || s.b === state.userTeamId)
      );
      return series
        ? { ...GM.sim.seriesFixture(series), isPlayoff: true, series, label: series.playIn ? 'Play-in game' : `${state.playoffs.name}, game ${series.aw + series.bw + 1}` }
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
      Object.assign(g, GM.sim.keepBook(hit));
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
