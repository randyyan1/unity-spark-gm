(function (GM) {
  'use strict';

  GM.interviews = GM.interviews || {};

  /**
   * Reads the save, and the game being played, for everything a reporter could ask about. Each row of the interview
   * matrix (src/data/interviewMatrix.js) has one reader here. A reader answers with null when its row is not true right
   * now, or with { strength: 0 to 1, vars, playerId }: how big the story is, and the facts that go into the question.
   */

  const clamp = (v, lo = 0, hi = 1) => Math.max(lo, Math.min(hi, v));
  const team = id => GM.core.getTeam(id);
  const player = id => GM.core.findPlayerById(id);
  const nameOf = id => (player(id) || {}).name;
  const theClub = t => `the ${GM.core.nickname(t)}`;
  const record = t => `${t.w}-${t.l}`;

  // ---- facts about one game ---------------------------------------------------------------------

  const lineWords = l => GM.sim.lineText(l);
  const shotWords = l => (l.fga ? `${l.fgm} of ${l.fga} from the field` : `just ${l.pts} points`);
  const worth = l => l.pts + (l.reb || 0) * 0.8 + (l.ast || 0) * 1.1;
  const top = (lines, value) => lines.slice().sort((a, b) => value(b) - value(a))[0] || null;

  /** The scores after one, two and three quarters, from your side. */
  function marginsByQuarter(ours, theirs) {
    let sum = 0;
    return [0, 1, 2].map(i => (sum += (ours[i] || 0) - (theirs[i] || 0)));
  }

  const WHEN = ['the first quarter', 'the first half', 'three quarters'];

  /** The deepest hole you climbed out of, or the biggest lead that went, at a quarter break. */
  function swing(quarters, mine, won) {
    if (!quarters) return null;
    const margins = marginsByQuarter(quarters[mine], quarters[1 - mine]);
    const worst = won ? Math.min(...margins) : Math.max(...margins);
    return Math.abs(worst) >= 9 && (won ? worst < 0 : worst > 0) ? { size: Math.abs(worst), when: WHEN[margins.indexOf(worst)] } : null;
  }

  /** The quarter you lost by the most, if you lost one. */
  function sag(quarters, mine) {
    if (!quarters) return null;
    const margins = [0, 1, 2, 3].map(i => (quarters[mine][i] || 0) - (quarters[1 - mine][i] || 0));
    const worst = Math.min(...margins);
    return worst < 0 ? ['first', 'second', 'third', 'fourth'][margins.indexOf(worst)] : null;
  }

  function shooting(lines) {
    const sum = key => lines.reduce((s, l) => s + (l[key] || 0), 0);
    return lines.some(l => l.tpa != null) ? { made: sum('tpm'), tries: sum('tpa') } : null;
  }

  /** Someone who came to you in a timeout, and what it was about. */
  function huddleMoment(taught) {
    const words = GM.data.INTERVIEWS.HUDDLE_TOPICS;
    const asked = Object.entries(taught || {}).flatMap(([id, t]) => (t.topics || []).filter(x => words[x.topic]).map(x => ({ id, about: words[x.topic] })));
    return asked.sort((a, b) => (player(b.id)?.overall || 0) - (player(a.id)?.overall || 0))[0] || null;
  }

  /** Where a series stands once tonight is counted. The playoff table is only updated after the press has been told. */
  function seriesAfter(state, oppId, won) {
    const po = state.playoffs;
    const s = po && [4, 5].includes(state.phaseIndex) && po.series.find(x => !x.winner && [x.a, x.b].includes(state.userTeamId) && [x.a, x.b].includes(oppId));
    if (!s) return null;
    const amA = s.a === state.userTeamId;
    const mine = (amA ? s.aw : s.bw) + (won ? 1 : 0);
    const theirs = (amA ? s.bw : s.aw) + (won ? 0 : 1);
    if (s.playIn) return { playIn: s.playIn, over: won ? s.playIn !== 'alive' : s.playIn !== 'seventh', won, note: won ? 'You win tonight and play again for the No. 8 seed' : 'You get one more chance at the playoffs' };
    const need = 4;
    return {
      over: mine === need || theirs === need,
      won: mine === need,
      title: mine === need && po.round === (po.names || []).length - 1,
      score: `${mine}-${theirs}`,
      note: standing(mine, theirs)
    };
  }

  const standing = (mine, theirs) => (mine === theirs ? `The series is tied ${mine}-${theirs}` : mine > theirs ? `You lead the series ${mine}-${theirs}` : `You trail the series ${theirs}-${mine}`);

  /** Turns one side's box score, from either engine, into the facts the press works with. */
  function gameFrom({ state, us, them, home, oppId, lines, oppLines, quarters, taught, ours, theirs, coached, isPlayoff }) {
    const mineIdx = home ? 0 : 1;
    const best = top(lines, worth);
    const cold = lines.filter(l => (l.min || 0) >= 22 && (l.fga == null ? l.expected >= 10 && l.pts <= l.expected * 0.55 : l.fga >= 8 && l.fgm / l.fga <= 0.3))
      .sort((a, b) => a.pts - (a.expected || 14) - (b.pts - (b.expected || 14)))[0] || null;
    const won = us > them;
    const small = l => l && { id: l.id, pts: l.pts, reb: l.reb || 0, ast: l.ast || 0, fgm: l.fgm, fga: l.fga, expected: l.expected || 0 };
    const boards = rows => rows.reduce((s, l) => s + (l.reb || 0), 0);
    return {
      key: gameKey(state),
      season: state.season,
      day: state.dayOfYear || 0,
      oppId,
      home,
      us,
      them,
      won,
      margin: Math.abs(us - them),
      isPlayoff: !!isPlayoff,
      coached: !!coached,
      best: small(best),
      cold: small(cold),
      oppBest: small(top(oppLines, l => l.pts)),
      swing: swing(quarters, mineIdx, won),
      sag: sag(quarters, mineIdx),
      threes: shooting(lines),
      boards: [boards(lines), boards(oppLines)],
      huddle: huddleMoment(taught),
      ours,
      theirs,
      series: seriesAfter(state, oppId, won)
    };
  }

  /** The facts of a finished game, from what the season engine writes down. */
  function gameFacts(state, r) {
    const rows = lines => Object.entries(lines || {}).map(([id, line]) => ({ id, ...line, ...(r.box && r.box[id] ? { fgm: r.box[id].fgm, fga: r.box[id].fga, tpm: r.box[id].tpm, tpa: r.box[id].tpa } : {}) }));
    const opp = r.oppId && team(r.oppId);
    return gameFrom({
      state,
      us: r.userHome ? r.hScore : r.aScore,
      them: r.userHome ? r.aScore : r.hScore,
      home: !!r.userHome,
      oppId: r.oppId || null,
      lines: rows(r.lines),
      oppLines: rows(r.oppLines),
      quarters: r.quarters,
      taught: r.taught,
      ours: r.plan ? r.plan[0] : GM.core.getUserTeam().tactics.offense,
      theirs: r.plan ? r.plan[1] : opp && opp.tactics.defense,
      coached: r.coached,
      isPlayoff: r.isPlayoff
    });
  }

  /** The same facts straight from the bench, while the match object is still alive. */
  function matchFacts(state, m) {
    const mine = m.sides[m.userSide];
    const opp = m.sides[1 - m.userSide];
    const rows = side => Object.keys(side.players).filter(id => m.box[id] && m.box[id].min > 0).map(id => {
      const b = m.box[id];
      return { id, min: b.min, pts: b.pts, reb: b.oreb + b.dreb, ast: b.ast, fgm: b.fgm, fga: b.fga, tpm: b.tpm, tpa: b.tpa, pf: b.pf };
    });
    const lines = rows(mine);
    const oppLines = rows(opp);
    const facts = gameFrom({
      state,
      us: mine.score,
      them: opp.score,
      home: m.userSide === 0,
      oppId: opp.id,
      lines,
      oppLines,
      quarters: m.over ? m.sides.map(s => s.byQuarter) : null,
      taught: m.taught,
      ours: mine.tactics.offense,
      theirs: opp.tactics.defense,
      coached: true,
      isPlayoff: !!nextGame(state)?.isPlayoff
    });
    const fouls = top(lines, l => l.pf || 0);
    return { ...facts, over: m.over, fouls: fouls && fouls.pf >= 3 ? { id: fouls.id, n: fouls.pf } : null, star: m.over ? m.playerOfTheGame() : null };
  }

  /** One name for one game, the same before it, during it and after it. */
  function gameKey(state) {
    const n = GM.sim.nextUserMatch(state);
    return n ? `${state.season}:${n.label}:${n.homeId}-${n.awayId}` : null;
  }

  /** The next game and why it matters. */
  function nextGame(state) {
    const next = GM.sim.nextUserMatch(state);
    if (!next) return null;
    const home = next.homeId === state.userTeamId;
    const oppId = home ? next.awayId : next.homeId;
    const opp = team(oppId);
    const me = GM.core.getUserTeam();
    const past = GM.sim.userResults(state).filter(r => r.oppId === oppId);
    const squad = GM.core.getTeamPlayers(oppId, 'NBA').slice().sort((a, b) => b.overall - a.overall);
    return {
      ...next,
      key: gameKey(state),
      oppId,
      opp,
      home,
      rival: !!((opp.div && opp.div === me.div) || (GM.match && GM.match.isRival && GM.match.isRival(oppId, me.id))),
      last: past[past.length - 1] || null,
      oppStar: squad.find(p => !p.injury) || null,
      oppOut: squad.slice(0, 3).find(p => p.injury && p.overall >= 80) || null
    };
  }

  function seriesBefore(state, next) {
    const s = next.series;
    if (s.playIn) return { seventh: 'Win tonight and you are the No. 7 seed', alive: 'Lose tonight and the season is over', eighth: 'Win tonight or go home' }[s.playIn];
    const amA = s.a === state.userTeamId;
    const mine = amA ? s.aw : s.bw;
    const theirs = amA ? s.bw : s.aw;
    if (!mine && !theirs) return `Game one against ${theClub(next.opp)} tonight`;
    if (mine === 3 && theirs === 3) return 'It is a game seven';
    if (theirs === 3) return `One more loss and ${theClub(next.opp)} send you home`;
    if (mine === 3) return `One win from knocking out ${theClub(next.opp)}`;
    return standing(mine, theirs);
  }

  // ---- the club -----------------------------------------------------------------------------------

  /** Everything the readers below look at, gathered once per interview. */
  function gather(state, slot, { match = null, type = '', blank = false } = {}) {
    const { getUserTeam, getTeamPlayers, getTeamPayroll, computeTeamChemistry, hasConferences } = GM.core;
    const press = GM.interviews.ensurePress(state);
    const me = getUserTeam();
    const roster = getTeamPlayers(me.id, 'NBA').slice().sort((a, b) => b.overall - a.overall);
    const after = slot === 'tvPost' || slot === 'pressPost';
    const game = match ? matchFacts(state, match) : after && !blank && press.lastGame && press.lastGame.season === state.season ? press.lastGame : null;
    const results = press.results.filter(r => r.season === state.season);
    // At the buzzer tonight is not in the books yet, so it is added here.
    const run = streak(slot === 'tvPost' && game ? [{ won: game.won }, ...results] : results);
    const table = GM.sim.seeding(state, hasConferences(state) ? me.conf : '');
    const played = state.gamesPlayed || 0;
    return {
      state,
      slot,
      type,
      press,
      me,
      roster,
      game,
      run,
      played,
      after,
      half: slot === 'tvHalf',
      next: after || slot === 'tvHalf' ? null : nextGame(state),
      left: Math.max(0, GM.data.CBA.REG_GAMES - played),
      seed: table.findIndex(t => t.id === me.id) + 1,
      clubs: table.length,
      chemistry: computeTeamChemistry(me, roster).chemistry,
      overspend: Math.round(getTeamPayroll(me.id) - (me.finances?.wageBudget || 999)),
      preview: GM.newgen.classPreview(state)
    };
  }

  function streak(results) {
    if (!results.length) return { won: null, n: 0 };
    const won = results[0].won;
    const end = results.findIndex(r => r.won !== won);
    return { won, n: end < 0 ? results.length : end };
  }

  const score = g => `${Math.max(g.us, g.them)}-${Math.min(g.us, g.them)}`;
  const outcome = g => `${g.won ? 'won' : 'lost'} by ${g.margin}`;
  const signal = (strength, vars = {}, playerId = null) => ({ strength: clamp(strength), vars, playerId });
  const about = (p, strength, vars = {}) => signal(strength, { player: p.name, ...vars }, p.id);

  /** Rows about the final score. They share their facts. */
  const result = (won, test, strength) => c => {
    const g = c.game;
    if (!c.after || !g || g.won !== won || !test(g.margin)) return null;
    const opp = team(g.oppId);
    const weak = opp.w + opp.l >= 8 && opp.w / (opp.w + opp.l) < 0.42;
    return signal(strength, { opp: theClub(opp), score: score(g), margin: g.margin, oppPts: g.them, player: g.best && nameOf(g.best.id), weakRecord: weak ? record(opp) : null, wish: g.sag ? `a better ${g.sag} quarter` : 'this effort every night' });
  };

  const half = test => c => (c.half && c.game && test(c.game.us - c.game.them) ? signal(clamp(0.6 + Math.abs(c.game.us - c.game.them) / 40), {
    opp: theClub(team(c.game.oppId)),
    margin: c.game.margin,
    gap: c.game.margin ? `a ${c.game.margin}-point game` : 'level'
  }) : null);

  const spoken = (c, slots) => {
    const key = c.game ? c.game.key : c.next && c.next.key;
    const today = c.press.said.filter(s => s.key === key && slots.includes(s.slot));
    return today.find(s => ['confident', 'demanding'].includes(s.tone)) || today[0] || null;
  };
  const bold = s => (['confident', 'demanding'].includes(s.tone) ? 1 : 0.5);

  const READERS = {
    close_win: result(true, m => m <= 4, 1),
    win: result(true, m => m > 4 && m < 18, 0.8),
    big_win: result(true, m => m >= 18, 1),
    close_loss: result(false, m => m <= 4, 1),
    loss: result(false, m => m > 4 && m < 18, 0.85),
    big_loss: result(false, m => m >= 18, 1),
    comeback: c => (c.after && c.game && c.game.won && c.game.swing ? signal(0.4 + c.game.swing.size / 30, { hole: c.game.swing.size, when: c.game.swing.when }) : null),
    collapse: c => (c.after && c.game && !c.game.won && c.game.swing ? signal(0.4 + c.game.swing.size / 30, { lead: c.game.swing.size, when: c.game.swing.when }) : null),
    star_night: c => {
      const b = c.after && c.game && c.game.best;
      if (!b) return null;
      const big = [b.pts, b.reb, b.ast].filter(v => v >= 10).length;
      if (b.pts < 25 && big < 3 && b.reb < 16 && b.ast < 13) return null;
      return signal(0.45 + Math.max(b.pts - 25, big >= 3 ? 8 : 0) / 25, { player: nameOf(b.id), line: lineWords(b) }, b.id);
    },
    cold_night: c => (c.after && c.game && c.game.cold ? signal(c.game.won ? 0.5 : 0.85, { player: nameOf(c.game.cold.id), fg: shotWords(c.game.cold) }, c.game.cold.id) : null),
    opp_star_night: c => {
      const b = c.after && c.game && c.game.oppBest;
      return b && b.pts >= 28 ? signal((c.game.won ? 0.3 : 0.6) + (b.pts - 28) / 25, { oppPlayer: nameOf(b.id), oppPts: b.pts }) : null;
    },
    threes: c => {
      const t = c.game && c.game.threes;
      if (!t || t.tries < (c.half ? 10 : 22)) return null;
      const rate = t.made / t.tries;
      if (rate > 0.27 && rate < 0.44) return null;
      return signal(0.5 + Math.abs(rate - 0.355) * 2.5, { made: t.made, tries: t.tries, mood: rate < 0.3 ? 'Do you keep shooting them?' : 'Can that last?' });
    },
    glass: c => {
      const b = c.game && c.game.boards;
      if (!b || !(b[0] + b[1])) return null;
      const gap = Math.abs(b[0] - b[1]);
      return gap >= (c.half ? 6 : 11) ? signal(0.4 + gap / 35, { ourReb: b[0], theirReb: b[1] }) : null;
    },
    plan_result: c => {
      const g = c.after && c.game;
      if (!g || !g.ours || !g.theirs) return null;
      const v = GM.core.counterOf(g.ours, g.theirs);
      return Math.abs(v) >= 0.3 ? signal(0.35 + Math.abs(v) * 0.7, { ours: g.ours, theirs: g.theirs, trouble: v < 0 ? 'trouble' : null }) : null;
    },
    huddle: c => (c.after && c.game && c.game.huddle ? signal(0.75, { player: nameOf(c.game.huddle.id), about: c.game.huddle.about }, c.game.huddle.id) : null),

    half_down: half(d => d <= -5),
    half_up: half(d => d >= 5),
    half_close: half(d => Math.abs(d) < 5),
    half_hot: c => (c.half && c.game && c.game.best && c.game.best.pts >= 14 ? signal(0.4 + (c.game.best.pts - 14) / 14, { player: nameOf(c.game.best.id), pts: c.game.best.pts }, c.game.best.id) : null),
    half_fouls: c => (c.half && c.game && c.game.fouls ? signal(0.6 + (c.game.fouls.n - 3) * 0.3, { player: nameOf(c.game.fouls.id), fouls: c.game.fouls.n }, c.game.fouls.id) : null),
    half_opp_hot: c => (c.half && c.game && c.game.oppBest && c.game.oppBest.pts >= 15 ? signal(0.4 + (c.game.oppBest.pts - 15) / 14, { oppPlayer: nameOf(c.game.oppBest.id), oppPts: c.game.oppBest.pts }) : null),

    next_game: c => {
      if (!c.next) return null;
      const played = c.next.opp.w + c.next.opp.l;
      return signal(0.5, { opp: theClub(c.next.opp), oppRecord: played ? record(c.next.opp) : null });
    },
    opp_star: c => {
      const p = c.next && c.next.oppStar;
      return p && p.overall >= 83 ? signal((p.overall - 78) / 14, { oppPlayer: p.name, opp: theClub(c.next.opp) }) : null;
    },
    plan: c => {
      if (!c.next) return null;
      const ours = c.me.tactics.offense;
      const theirs = c.next.opp.tactics.defense;
      const v = GM.core.counterOf(ours, theirs);
      return signal(0.4 + Math.abs(v) * 0.7, { ours, theirs, opp: theClub(c.next.opp), edge: v >= 0.3 ? 'That usually suits you.' : v <= -0.3 ? 'That usually gives you trouble.' : null });
    },
    rival: c => (c.next && c.next.rival && !c.next.isPlayoff ? signal(0.7, { opp: theClub(c.next.opp) }) : null),
    rematch: c => {
      const l = c.next && !c.next.isPlayoff && c.next.last;
      return l && !l.won && l.margin <= -10 ? signal(0.4 - l.margin / 40, { opp: theClub(c.next.opp), lastMargin: -l.margin }) : null;
    },
    missing_them: c => (c.next && c.next.oppOut ? signal(0.3 + (c.next.oppOut.overall - 80) / 16, { opp: theClub(c.next.opp), oppPlayer: c.next.oppOut.name }) : null),
    opener: c => (c.next && !c.played && !c.next.isPlayoff ? signal(1, { opp: theClub(c.next.opp) }) : null),
    building: c => (c.next ? { ...signal(c.next.home ? 0.3 + c.state.fanApproval / 200 : 0.45), away: !c.next.home } : null),
    stakes: c => {
      if (c.next && c.next.isPlayoff && c.next.series) return signal(1, { seriesNote: seriesBefore(c.state, c.next) });
      const s = c.after && c.game && c.game.series;
      return s && !s.over ? signal(0.9, { seriesNote: s.note }) : null;
    },
    eliminated: c => (c.after && c.game && c.game.series && c.game.series.over && !c.game.series.won ? signal(1) : null),
    champions: c => (c.after && c.game && c.game.series && c.game.series.title ? signal(1) : null),
    advanced: c => {
      const s = c.after && c.game && c.game.series;
      return s && s.over && s.won && !s.title ? signal(1, { opp: theClub(team(c.game.oppId)), series: s.score }) : null;
    },

    homecoming: c => {
      const p = c.next && !c.next.home && c.roster.slice(0, 10).find(x => !x.injury && GM.story.homeClub(x) === c.next.oppId);
      return p ? about(p, 0.5 + (p.overall - 74) / 25, { town: GM.story.of(p).town.split(',')[0] }) : null;
    },
    old_club: c => {
      const p = c.next && c.roster.slice(0, 10).find(x => !x.injury && GM.story.formerClubs(x).includes(c.next.oppId));
      return p ? about(p, 0.45 + (p.overall - 74) / 25, { opp: theClub(c.next.opp) }) : null;
    },
    past: c => {
      // A different player each time it comes round.
      const p = c.next && c.roster[Math.floor(c.played / 7) % Math.min(9, c.roster.length)];
      return p && !p.injury ? about(p, 0.5, { story: GM.story.line(p) }) : null;
    },

    said_today: c => {
      const s = spoken(c, c.slot === 'tvPre' ? ['pressPre'] : ['pressPre', 'tvPre']);
      if (!s) return null;
      if (!c.after) return signal(s.tone === 'confident' ? 0.6 : bold(s) * 0.4, { said: s.text });
      // A promise that came back to bite is the story. One that was kept is only worth a mention.
      const wrong = s.tone === 'confident' && !c.game.won;
      return bold(s) === 1 ? signal(wrong ? 1 : 0.35, { said: s.text, outcome: outcome(c.game), regret: c.game.won ? null : outcome(c.game) }) : null;
    },
    said_half: c => {
      const s = c.after && spoken(c, ['tvHalf']);
      return s ? signal(0.9 * bold(s), { said: s.text }) : null;
    },
    said_before: c => {
      const day = c.state.dayOfYear || 0;
      const old = c.press.said.find(s => s.season === c.state.season && bold(s) === 1 && day - s.day >= 5 && !s.asked);
      if (!old) return null;
      const since = c.press.results.filter(r => r.season === c.state.season && r.day > old.day);
      if (since.length < 3) return null;
      const w = since.filter(r => r.won).length;
      const l = since.length - w;
      // Worth bringing up when the results since argue with it.
      return { ...signal((old.tone === 'confident' ? l > w : w >= l) ? 0.9 : 0.35, { said: old.text, days: day - old.day, since: `${w}-${l}` }), words: old };
    },

    winning_run: c => (c.run.won && c.run.n >= 3 ? signal(0.3 + c.run.n / 12, { streak: c.run.n }) : null),
    losing_run: c => (c.run.won === false && c.run.n >= 3 ? signal((c.type === 'crisis' ? 0.7 : 0.3) + c.run.n / 12, { streak: c.run.n }) : null),
    race: c => (c.played >= 55 && c.left > 0 && c.clubs >= 10 && c.seed >= 4 && c.seed <= 12 ? signal(0.4 + (c.played - 55) / 40, { seed: GM.core.ordinal(c.seed), left: c.left }) : null),
    missing_us: c => {
      const p = c.roster.find(x => x.injury);
      return p && p.overall >= 75 ? about(p, 0.3 + (p.overall - 75) / 18) : null;
    },
    injuries: c => {
      const n = c.roster.filter(p => p.injury).length;
      return n >= 3 ? signal(0.3 + n / 8, { injuries: n }) : null;
    },
    tired: c => {
      const legs = GM.core.avg(c.roster.filter(p => !p.injury).slice(0, 8).map(p => p.fitness || 90));
      return c.played && legs < 76 ? signal(0.3 + (76 - legs) / 20) : null;
    },
    in_form: c => {
      const p = c.roster.slice(0, 5).filter(x => !x.injury && (x.form || 74) > 82).sort((a, b) => b.form - a.form)[0];
      return p && c.played ? about(p, 0.35 + (p.form - 82) / 25) : null;
    },
    slump: c => {
      const p = c.roster.slice(0, 7).filter(x => !x.injury && (x.form || 74) < 66).sort((a, b) => a.form - b.form)[0];
      return p && c.played ? about(p, 0.35 + (66 - p.form) / 25) : null;
    },
    kid: c => {
      const p = c.roster.slice(0, 9).find(x => x.age <= 21 && !x.injury);
      return p ? about(p, 0.4, { age: Math.floor(p.age) }) : null;
    },
    new_face: c => {
      const p = c.roster.find(x => x.arrived && x.arrived.season === c.state.season && (c.state.dayOfYear || 0) - x.arrived.day <= 14);
      return p ? about(p, 0.4 + (p.overall - 74) / 25) : null;
    },
    wants_out: c => {
      const p = c.roster.find(x => x.wantsOut);
      return p ? about(p, 0.4 + (p.overall - 72) / 25) : null;
    },
    target: c => {
      const hit = GM.targets.inTheNews(c.state);
      return hit ? about(hit.p, hit.fresh ? 0.95 : 0.5, { club: hit.p.teamId ? theClub(team(hit.p.teamId)) : null }) : null;
    },
    expiring: c => {
      const p = c.roster.slice(0, 7).find(x => x.contractYears === 1 && x.overall >= 74);
      return p && c.played >= 35 ? about(p, 0.3 + (p.overall - 74) / 25) : null;
    },
    deadline: c => {
      const left = GM.sim.DEADLINE_GAME - c.played;
      return left >= 0 && left <= 4 && !c.next?.isPlayoff ? signal(1 - left / 8) : null;
    },
    draft: c => (c.preview && (c.type === 'draft' || c.played >= 60) ? signal(c.type === 'draft' ? 1 : 0.4, { grade: c.preview.grade.toLowerCase(), prospect: c.preview.standout.name }) : null),
    locker_room: c => (c.chemistry < 70 ? signal(0.35 + (70 - c.chemistry) / 40) : null),
    board: c => ((c.me.ownerPatience ?? 70) < 45 ? signal(0.35 + (45 - c.me.ownerPatience) / 60) : null),
    promise: c => {
      const p = (c.state.promises || []).find(x => x.status === 'Active' && !x.playerId);
      return p ? signal(0.5, { promise: p.title }) : null;
    },
    money: c => (c.overspend > 0 ? signal(0.3 + c.overspend / 80, { overspend: c.overspend }) : null),
    record: c => signal(0.35, { record: record(c.me) })
  };

  /** Every row of the matrix that is true right now, with its facts, in the order of the matrix. */
  function readRows(ctx) {
    return GM.data.INTERVIEWS.ROWS.map(row => ({ row, hit: READERS[row.id] ? READERS[row.id](ctx) : null })).filter(r => r.hit);
  }

  Object.assign(GM.interviews, { READERS, readRows, gather, gameFacts, matchFacts, gameKey, nextGame, seriesBefore, lineWords, shotWords, streak });
})(window.GM = window.GM || {});
