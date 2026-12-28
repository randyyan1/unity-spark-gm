(function (GM) {
  'use strict';

  // Players find their own style. They start from GM.moveStart and lean towards the moves that work for them.
  // "Works" means better than the league does with the same move, so a hard move is not dropped just for being hard.
  // The network learns which moves suit which kind of player, which guides anyone with little experience of their own.

  const KINDS = ['dribble', 'shot', 'finish', 'pass'];
  const LOOKS = ['handle', 'form'];
  const TRAITS = ['handle', 'mid', 'three', 'dunk', 'strength', 'pass', 'agility'];
  const TRUST = 25; // tries it takes before a player's own results count as much as the network's guess
  const MEMORY = 120; // older tries fade once there are this many
  const PULL = 7;
  const NET_RATE = 0.004;
  const PRACTICE_CHANCE = 0.2; // a simulated game teaches one player in five, a coached game teaches everyone
  const LOG_SIZE = 6;
  const LEAST_TRIES = 9;
  const MOST_ROWS = 4;

  // How often a move of each kind comes off in a simulated game, as log odds.
  const SIM_BASE = { dribble: -0.4, shot: -0.2, finish: 0.4, pass: 2.2 };

  // What a player does most shows in how the player looks doing it.
  const LOOK_FROM = {
    handle: { from: 'dribble', shifty: ['cross', 'inout'], strong: ['spin'], smooth: ['hesi', 'behind'], rhythm: ['legs', 'stepback'], tall: [] },
    form: { from: 'shot', classic: [], high: ['fade'], compact: ['catch'], push: ['hook'], drift: ['pullup', 'stepback'] }
  };

  const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
  const chanceOf = logOdds => 1 / (1 + Math.exp(-logOdds));
  const top = shares => Object.entries(shares).reduce((best, x) => (x[1] > best[1] ? x : best))[0];
  const moveOf = (kind, id) => GM.data.MOVES[kind].find(m => m.id === id);
  const can = (p, move) => {
    const rated = GM.core.attributesFor(p);
    return Object.entries(move.needs).every(([key, least]) => rated[key] >= least);
  };

  // ---- the shared part, kept with the career's network ------------------------

  function shared() {
    const net = GM.neural.ensureNet();
    if (!net.moves) net.moves = { league: {}, fit: {} };
    return net.moves;
  }

  const traitsOf = p => {
    const rated = GM.core.attributesFor(p);
    // Ratings first, then the player's past, so the network can find out which moves suit which kind of story.
    return [...TRAITS.map(key => clamp((rated[key] - 70) / 20, -2, 2)), ...GM.story.features(p)];
  };

  /** How often the whole league gets a move right. Coached and simulated games count results differently, so each has its own. */
  function leagueRate(source, kind, id) {
    const rows = shared().league[source]?.[kind] || {};
    const [made, tried] = Object.values(rows).reduce((sum, r) => [sum[0] + r[0], sum[1] + r[1]], [0, 0]);
    const usual = tried ? made / tried : 0.5;
    const [ok, n] = rows[id] || [0, 0];
    return (ok + usual * 10) / (n + 10);
  }

  function countForLeague(source, kind, id, made, tried) {
    const { league } = shared();
    const rows = ((league[source] = league[source] || {})[kind] = league[source][kind] || {});
    const row = rows[id] || [0, 0];
    const keep = row[1] > 3000 ? 0.5 : 1;
    rows[id] = [Math.round(row[0] * keep) + made, Math.round(row[1] * keep) + tried];
  }

  const guess = (traits, kind, id) => {
    const w = shared().fit[`${kind}.${id}`];
    return w ? clamp(traits.reduce((sum, x, i) => sum + x * (w[i] || 0), 0), -0.3, 0.3) : 0;
  };

  // ---- one player -------------------------------------------------------------

  function credit(p, kind, id, made, tried, source) {
    const gain = made - tried * leagueRate(source, kind, id);
    const traits = traitsOf(p);
    const miss = gain / tried - guess(traits, kind, id);
    const key = `${kind}.${id}`;
    const { fit } = shared();
    fit[key] = traits.map((x, i) => Number(clamp((fit[key]?.[i] || 0) + NET_RATE * Math.min(tried, 10) * miss * x, -0.3, 0.3).toFixed(4)));

    const moves = GM.records.openMoves(p) || { was: Object.fromEntries(KINDS.map(k => [k, favourite(p, k)])), log: [] };
    const mine = (moves[kind] = moves[kind] || {});
    const [had, n] = mine[id] || [0, 0];
    const keep = n > MEMORY ? 0.6 : 1;
    mine[id] = [Number((had * keep + gain).toFixed(1)), Math.round(n * keep) + tried];
    GM.records.keepMoves(p, moves);
  }

  /** Adds results to a player. `made` of `tried` came off. */
  function learn(p, kind, id, made, tried, source = 'match') {
    if (!p || !KINDS.includes(kind) || !moveOf(kind, id) || !(tried > 0) || !(made >= 0)) return;
    const n = Math.round(Math.min(tried, 200));
    const ok = Math.min(n, Math.round(made));
    countForLeague(source, kind, id, ok, n);
    credit(p, kind, id, ok, n, source);
  }

  /** How often a player goes to each move of a kind, as shares that add up to 1. */
  function odds(p, kind) {
    const start = GM.moveStart.odds(p, kind);
    const mine = GM.records.openMoves(p)?.[kind];
    if (!mine) return start;
    const traits = traitsOf(p);
    // Whether it is a dunk is settled before the kind of finish, so dunks are only weighed against dunks.
    const groups = [GM.data.MOVES[kind].filter(m => !m.dunk), GM.data.MOVES[kind].filter(m => m.dunk)];
    const out = {};
    groups.forEach(group => {
      const share = group.reduce((sum, m) => sum + start[m.id], 0);
      const edge = m => {
        const [gain, n] = mine[m.id] || [0, 0];
        return (gain + guess(traits, kind, m.id) * TRUST) / (n + TRUST);
      };
      const usual = share ? group.reduce((sum, m) => sum + start[m.id] * edge(m), 0) / share : 0;
      const weights = group.map(m => start[m.id] * Math.exp(clamp((edge(m) - usual) * PULL, -1.6, 1.6)));
      const all = weights.reduce((a, b) => a + b, 0);
      group.forEach((m, i) => { out[m.id] = all ? (weights[i] / all) * share : 0; });
    });
    return Object.fromEntries(GM.data.MOVES[kind].map(m => [m.id, out[m.id]]));
  }

  /** The move a player goes to first, or how the player looks: dribble style and jump shot, which change at most once a season. */
  function favourite(p, kind) {
    if (!LOOKS.includes(kind)) return top(odds(p, kind));
    return GM.records.openMoves(p)?.look?.[kind] || GM.moveStart.favourite(p, kind);
  }

  // ---- games ------------------------------------------------------------------

  /** A coached game: { playerId: { dribble: { cross: [worked, tried] }, ... } }. */
  function learnGame(results) {
    Object.entries(results || {}).forEach(([id, kinds]) => {
      const p = GM.core.findPlayerById(id);
      Object.entries(kinds || {}).forEach(([kind, moves]) => {
        Object.entries(moves || {}).forEach(([move, [made, tried]]) => learn(p, kind, move, made, tried));
      });
    });
  }

  /** Every player has a feel for some moves that the ratings do not show. Only using them brings it out. */
  function simChance(p, kind, move) {
    const rated = GM.core.attributesFor(p);
    const needs = Object.entries(move.needs);
    const spare = needs.length ? Math.min(...needs.map(([key, least]) => rated[key] - least)) - 8 : 0;
    return chanceOf(SIM_BASE[kind] + clamp(spare, -10, 20) * 0.03 + (GM.core.hash01(`${p.id}:${kind}:${move.id}:feel`) - 0.5) * 1.8);
  }

  function draw(shares) {
    let roll = Math.random();
    const list = Object.entries(shares);
    return (list.find(([, share]) => (roll -= share) < 0) || list[0])[0];
  }

  /** A simulated game has no plays to look back on, so now and then a player gets a few tries at the moves the player favours. */
  function practise(players) {
    players.forEach(p => {
      if (Math.random() >= PRACTICE_CHANCE) return;
      KINDS.forEach(kind => {
        const shares = odds(p, kind);
        for (let i = 0; i < 3; i++) {
          const id = draw(shares);
          const chance = simChance(p, kind, moveOf(kind, id));
          let made = 0;
          for (let t = 0; t < 4; t++) made += Math.random() < chance ? 1 : 0;
          learn(p, kind, id, made, 4, 'sim');
        }
      });
    });
  }

  // ---- the end of a season ----------------------------------------------------

  /** At most one of the two looks changes in a summer, and only when another fits clearly better by now. */
  function settleLook(p, moves) {
    const look = (moves.look = moves.look || Object.fromEntries(LOOKS.map(k => [k, GM.moveStart.favourite(p, k)])));
    for (const kind of LOOKS) {
      const { from } = LOOK_FROM[kind];
      const now = odds(p, from);
      const before = GM.moveStart.odds(p, from);
      const start = GM.moveStart.odds(p, kind);
      const pull = id => start[id] * clamp(1 + LOOK_FROM[kind][id].reduce((sum, m) => sum + now[m] - before[m], 0) * 4, 0.4, 3);
      const next = top(Object.fromEntries(Object.keys(start).map(id => [id, pull(id)])));
      if (next === look[kind]) continue;
      if (can(p, moveOf(kind, look[kind])) && (pull(next) < pull(look[kind]) * 1.25 || Math.random() > 0.35)) continue;
      look[kind] = next;
      return [kind, next];
    }
    return null;
  }

  const SAID = {
    dribble: label => `now goes to the ${label} first off the dribble`,
    shot: label => `now looks for the ${label} first`,
    finish: label => `now finishes with the ${label} most`,
    pass: label => `now passes with the ${label} most`,
    handle: label => `has a new dribble style: ${label}`,
    form: label => `has a new jump shot: ${label}`
  };
  const say = (kind, id) => SAID[kind](moveOf(kind, id).label.toLowerCase());

  /** Notes who changed their game this season and tells you about your own players. */
  function endSeason(state) {
    const news = [];
    state.players.forEach(p => {
      const moves = GM.records.openMoves(p);
      if (!moves) return;
      const changed = KINDS.map(kind => [kind, favourite(p, kind)]).filter(([kind, id]) => moves.was[kind] !== id);
      changed.forEach(([kind, id]) => { moves.was[kind] = id; });
      const look = settleLook(p, moves);
      if (look) changed.push(look);
      // A handful of tries says next to nothing, and hundreds of players each carrying a dozen of those swell the save, so only the moves used most stay.
      KINDS.forEach(kind => {
        const kept = Object.entries(moves[kind] || {}).filter(([, [, n]]) => n >= LEAST_TRIES).sort((a, b) => b[1][1] - a[1][1]).slice(0, MOST_ROWS);
        if (kept.length) moves[kind] = Object.fromEntries(kept);
        else delete moves[kind];
      });
      moves.log = [...changed.map(([kind, id]) => [state.season, kind, id]), ...moves.log].slice(0, LOG_SIZE);
      GM.records.keepMoves(p, moves);
      if (changed.length && p.teamId === state.userTeamId && p.league === 'NBA') news.push([p, changed[0]]);
    });
    if (!news.length) return;
    GM.core.pushInbox({
      category: 'training',
      title: `${GM.core.plural(news.length, 'player')} changed ${news.length === 1 ? 'a habit' : 'their game'} this season`,
      body: news.slice(0, 5).map(([p, [kind, id]]) => `${p.name} ${say(kind, id)}.`).join(' ')
    });
  }

  GM.moves = { KINDS, odds, favourite, learn, learnGame, practise, endSeason, say };
})(window.GM = window.GM || {});
