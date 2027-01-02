(function (GM) {
  'use strict';

  GM.core = GM.core || {};

  /**
   * Numbers the coach asks a player for: "27 points and 8 assists", or "no more than 12 points".
   * Kept in team.tactics.statTargets by player id: { want: { pts: { n, most } }, mood, reply, day, games, met, last }.
   * `most` means no more than n. It is how a coach takes shots away from someone.
   * A target moves a player towards the number. It never hands it to him: what he takes, somebody else gives up,
   * and asking a player for what he is not good at costs the team points.
   */

  const MOST_STATS = 3;
  const FREE_ASKS = 5; // More stretches than this in one squad and nobody knows whose night it is.
  const MOOD_EVERY = 4; // Days before asking again moves a player's morale.

  const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
  const mean = list => list.reduce((a, b) => a + b, 0) / list.length;

  // `spread` is how far a normal good night is from a normal night. `less` marks the stats a coach can ask for less of.
  const STATS = {
    pts: { label: 'Points', unit: 'points', step: 2, max: 44, less: true, spread: n => Math.max(4, n * 0.22), skill: a => mean([a.three, a.mid, a.close, a.layup, a.dunk].sort((x, y) => y - x).slice(0, 3)) },
    reb: { label: 'Rebounds', unit: 'rebounds', step: 1, max: 20, spread: n => Math.max(2, n * 0.25), skill: a => a.orb * 0.3 + a.drb * 0.7 },
    ast: { label: 'Assists', unit: 'assists', step: 1, max: 16, spread: n => Math.max(1.5, n * 0.28), skill: a => (a.pass + a.vision) / 2 },
    tpm: { label: 'Threes made', unit: 'threes', step: 1, max: 10, less: true, spread: n => Math.max(1, n * 0.35), skill: a => a.three },
    stl: { label: 'Steals', unit: 'steals', step: 1, max: 5, spread: () => 0.9, skill: a => a.steal },
    blk: { label: 'Blocks', unit: 'blocks', step: 1, max: 6, spread: () => 0.9, skill: a => a.block }
  };
  const KEYS = Object.keys(STATS);

  /** Every target in force, by player. Only your own club has any, and only players who are still there. */
  function targetsOf(team) {
    const all = team?.tactics?.statTargets;
    if (!all || team.id !== GM.core.getState().userTeamId) return {};
    return Object.fromEntries(Object.entries(all).filter(([id, rec]) => rec?.want && GM.core.findPlayerById(id)?.teamId === team.id));
  }

  /** What each player would give on a normal night under this plan, before any target. */
  function usualLines(team, rotation = GM.sim.selectRotation(team)) {
    return GM.sim.expectedLines(rotation, 112 * (team.tactics?.pace || 100) / 100);
  }

  /** How far a target is from a normal night, in good nights. Above 0 he has to do more, below it less. */
  const reachOf = (key, n, usual) => (n - usual) / STATS[key].spread(usual);

  /** One word for a target, for the screen. */
  function reachWord(key, n, usual) {
    const z = reachOf(key, n, usual);
    if (z > 1.2) return { label: 'Too much', tone: 'bad' };
    if (z > 0.35) return { label: 'A stretch', tone: 'warn' };
    if (z >= -0.35 || !STATS[key].less) return { label: 'In reach', tone: 'good' };
    return { label: 'Less than usual', tone: 'info' };
  }

  const MOOD_PULL = { fired: 0.12, accept: 0, doubt: -0.2, sour: -0.3 };

  /** How much of what was asked he really goes for, 0.3 to 1. */
  function buyIn(p, mood) {
    const q = GM.core.ensurePersonality(p);
    return clamp(0.72 + MOOD_PULL[mood] + ((p.trust ?? 60) - 60) * 0.004 + (GM.core.visionOf(p) - 60) * 0.003 + (q.professionalism - 10) * 0.01, 0.3, 1);
  }

  /** How much more or less of each stat every targeted player goes for: { playerId: { pts: 1.14 } }. */
  function targetLean(team, rotation) {
    const all = targetsOf(team);
    if (!Object.keys(all).length) return {};
    const usual = usualLines(team, rotation);
    const out = {};
    Object.entries(all).forEach(([id, rec]) => {
      if (!usual[id]) return;
      const buy = buyIn(GM.core.findPlayerById(id), rec.mood);
      out[id] = {};
      Object.entries(rec.want).forEach(([key, { n, most }]) => {
        const by = (n / Math.max(0.3, usual[id][key]) - 1) * 1.15 * buy;
        out[id][key] = 1 + (most ? clamp(by, -0.35, 0) : clamp(by, 0, 0.4));
      });
    });
    return out;
  }

  /** What the targets are worth to the team, in points a game. Right man, right number: a little. Wrong man: it costs. */
  function targetWorth(team, rotation = GM.sim.selectRotation(team)) {
    const lean = targetLean(team, rotation);
    if (!Object.keys(lean).length) return 0;
    const usual = usualLines(team, rotation);
    const all = targetsOf(team);
    let sum = 0;
    let asks = 0;
    Object.entries(lean).forEach(([id, stats]) => {
      const a = GM.core.attributesFor(GM.core.findPlayerById(id));
      const share = Math.min(1, (rotation.minutesById[id] || 0) / 34);
      Object.entries(stats).forEach(([key, m]) => {
        const z = reachOf(key, all[id].want[key].n, usual[id][key]);
        if (z > 0.35) asks += 1;
        sum += share * ((m - 1) * clamp(STATS[key].skill(a) - 79, -14, 14) * 0.1 - clamp((z - 1.2) * 0.25, 0, 0.6));
      });
    });
    return clamp(sum - Math.max(0, asks - FREE_ASKS) * 0.2, -1.8, 1.4);
  }

  // ---- telling him ----------------------------------------------------------

  const HOW = {
    pts: 'I\'ll hunt my shot.',
    reb: 'I\'ll hit the glass every trip.',
    ast: 'I\'ll look for the next man first.',
    tpm: 'I\'ll be ready on the catch.',
    stl: 'I\'ll get into the passing lanes.',
    blk: 'I\'ll stay close to the rim.'
  };
  const LESS = { pts: 'I\'ll move the ball.', tpm: 'I\'ll get closer to the rim.' };
  const LINES = {
    fired: ['{ask}? I was waiting for you to ask. {how}', '{ask}. Say no more. {how}', 'You want {ask}? You\'ll get it. {how}'],
    accept: ['{ask}. Got it, coach. {how}', '{ask}, that\'s my game. {how}', 'Clear. {how}'],
    doubt: ['{ask} is a lot. {how} Just not every night.', '{ask}? I\'ll try, coach. I can\'t promise it.'],
    sour: ['{ask}? I don\'t love it. Your call.', 'So I do less. Fine.'],
    less: ['{ask}. If it wins us games. {how}', 'Understood, {ask}. {how}']
  };

  const amount = (key, { n, most }) => n === 0 ? `no ${STATS[key].unit}` : `${most ? 'no more than ' : ''}${n} ${n === 1 ? STATS[key].unit.replace(/s$/, '') : STATS[key].unit}`;
  const askText = want => GM.core.listOf(KEYS.filter(k => want[k]).map(k => amount(k, want[k])));

  function moodOf(p, want, usual) {
    const q = GM.core.ensurePersonality(p);
    const reach = Object.entries(want).map(([key, w]) => reachOf(key, w.n, usual[key]));
    const top = Math.max(...reach);
    if (Object.values(want).some(w => w.most) && (q.ambition >= 13 || q.professionalism < 8)) return 'sour';
    if (top > 2) return 'doubt';
    if (top > 1.2) return q.determination + q.ambition >= 30 ? 'fired' : 'doubt';
    if (top > 0.35) return q.determination >= 9 ? 'fired' : 'doubt';
    return 'accept';
  }

  /** Keeps what makes sense of { pts: 27 }: known stats, three at most, whole numbers in range. */
  function tidy(numbers, usual) {
    const want = {};
    KEYS.forEach(key => {
      const n = Math.round(Number(numbers?.[key]));
      if (numbers?.[key] == null || !Number.isFinite(n) || Object.keys(want).length >= MOST_STATS) return;
      const most = Boolean(STATS[key].less) && reachOf(key, n, usual[key]) < -0.35;
      if (n < 1 && !most) return;
      want[key] = { n: clamp(n, 0, STATS[key].max), ...(most ? { most: true } : {}) };
    });
    return want;
  }

  /** Tells a player the numbers you want: { pts: 27, ast: 8 }. Nothing asked takes his targets away. Returns what he says. */
  function tellTargets(team, playerId, numbers) {
    const state = GM.core.getState();
    const p = GM.core.findPlayerById(playerId);
    if (!p || p.teamId !== team?.id || team.id !== state.userTeamId) return { ok: false, message: 'You can only set targets for your own players.' };
    const usual = usualLines(team)[playerId];
    team.tactics.statTargets = { ...targetsOf(team) };
    const old = team.tactics.statTargets[playerId];
    if (!usual) return { ok: false, message: `${p.name} is not in the rotation.` };
    const want = tidy(numbers, usual);
    if (!Object.keys(want).length) {
      delete team.tactics.statTargets[playerId];
      return { ok: true, cleared: true };
    }
    const mood = moodOf(p, want, usual);
    const day = state.season * 1000 + (state.dayOfYear || 0);
    const fresh = state.toldAt?.[playerId] == null || day - state.toldAt[playerId] >= MOOD_EVERY;
    if (fresh) {
      p.morale = clamp((p.morale || 76) + { fired: 2, accept: 0, doubt: -1, sour: -3 }[mood], 1, 100);
      if (mood === 'sour') GM.bonds.move('player', p, -2, 'You asked them to do less', { flat: true });
      state.toldAt = { ...state.toldAt, [playerId]: day };
    }
    const lead = KEYS.filter(k => want[k]).sort((a, b) => Math.abs(reachOf(b, want[b].n, usual[b])) - Math.abs(reachOf(a, want[a].n, usual[a])))[0];
    const ask = askText(want);
    const lines = LINES[mood === 'accept' && want[lead].most ? 'less' : mood];
    const line = lines[Math.floor(GM.core.hash01(`${playerId}:${ask}`) * lines.length)];
    const said = line.replace('{ask}', ask).replace('{how}', want[lead].most ? LESS[lead] : HOW[lead]);
    const reply = said[0].toUpperCase() + said.slice(1);
    const same = old && JSON.stringify(old.want) === JSON.stringify(want);
    team.tactics.statTargets[playerId] = { ...(same ? old : { games: 0, met: 0 }), want, mood, reply };
    GM.core.logDecision('targets', mood, { stats: Object.keys(want) });
    return { ok: true, mood, reply };
  }

  // ---- on the night ---------------------------------------------------------

  const reached = ({ n, most }, got) => (most ? got <= n : got >= n);

  /** After a game: who got there. Returns rows for the box score, [playerId, stat, target, most, what he had]. */
  function settleTargets(team, { players, minutesById }, lines) {
    const all = targetsOf(team);
    const rows = [];
    players.forEach(p => {
      const rec = all[p.id];
      const line = lines[p.id];
      // A few minutes at the end of a game say nothing.
      if (!rec || !line || (minutesById[p.id] || 0) < 10) return;
      const keys = Object.keys(rec.want);
      const hits = keys.filter(k => reached(rec.want[k], line[k] || 0)).length;
      rec.games = (rec.games || 0) + 1;
      if (hits === keys.length) rec.met = (rec.met || 0) + 1;
      // Doing what was asked feels good. Being asked for too much and failing does not.
      const feel = hits === keys.length ? 0.8 : hits === 0 && rec.mood === 'doubt' ? -0.8 : 0;
      p.morale = clamp((p.morale || 76) + feel, 1, 100);
      keys.forEach(k => rows.push([p.id, k, rec.want[k].n, rec.want[k].most ? 1 : 0, line[k] || 0]));
    });
    return rows;
  }

  const BRIEF = { pts: 'shoot', tpm: 'space', ast: 'feed', reb: 'crash', stl: 'clamp', blk: 'anchor' };

  /** The word each player takes onto the floor in a coached match, from the target that asks most of him: { id: { kind, fits } }. */
  function targetBriefs(team, rotation) {
    const all = targetsOf(team);
    if (!Object.keys(all).length) return {};
    const usual = usualLines(team, rotation);
    const out = {};
    Object.entries(all).forEach(([id, rec]) => {
      if (!usual[id]) return;
      const [far] = Object.entries(rec.want).map(([key, w]) => ({ key, w, z: reachOf(key, w.n, usual[id][key]) })).sort((a, b) => Math.abs(b.z) - Math.abs(a.z));
      if (Math.abs(far.z) <= 0.35 || (far.z < 0 && !far.w.most)) return;
      const good = STATS[far.key].skill(GM.core.attributesFor(GM.core.findPlayerById(id)));
      out[id] = far.w.most ? { kind: far.key === 'tpm' ? 'attack' : 'feed', fits: 0 } : { kind: BRIEF[far.key], fits: good >= 78 && far.z <= 1.2 ? 1 : 0 };
    });
    return out;
  }

  // What he leans on for the number, and what he lets go for it.
  const RATINGS = { ast: [['pass', 'vision'], 'mid'], reb: [['orb', 'drb'], 'speed'], stl: [['steal'], 'perimD'], blk: [['block'], 'perimD'] };

  /** Changes to a player's ratings in a coached match: { pass: 3, mid: -1 }. `lean` is his row of targetLean. */
  function targetNudges(lean = {}) {
    const out = {};
    Object.entries(RATINGS).forEach(([key, [up, down]]) => {
      const by = Math.round(((lean[key] || 1) - 1) * 10);
      if (!by) return;
      up.forEach(k => { out[k] = (out[k] || 0) + by; });
      out[down] = (out[down] || 0) - Math.ceil(by / 2);
    });
    return out;
  }

  Object.assign(GM.core, {
    TARGET_STATS: STATS, MOST_TARGETS: MOST_STATS, targetsOf, usualLines, reachWord, targetLean, targetWorth,
    tellTargets, settleTargets, targetReached: reached, targetText: askText, targetBriefs, targetNudges
  });
})(window.GM = window.GM || {});
