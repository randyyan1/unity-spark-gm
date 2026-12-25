(function (GM) {
  'use strict';

  const HISTORY_MAX = 60;
  const RESULTS_MAX = 10;
  const TYPE_LABELS = {
    postmatch: 'Post-match press conference',
    prematch: 'Pre-match press conference',
    deadline: 'Trade deadline press conference',
    crisis: 'Emergency press conference',
    draft: 'Draft press conference',
    general: 'Weekly press conference'
  };

  const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
  // The learning network files every question under one of the original topics, so new questions
  // do not reset what it has learned about how this person answers.
  const topicIds = () => Object.keys(GM.data.PRESS.TOPICS);
  const agenda = () => GM.data.PRESS_AGENDA;
  const sourceOf = topic => GM.data.PRESS.TOPICS[topic] || agenda().TOPICS[topic];
  const familyOf = topic => (GM.data.PRESS.TOPICS[topic] ? topic : (agenda().TOPICS[topic] || {}).family || 'outlook');
  const PHRASINGS_KEPT = 24;

  function ensurePress(state) {
    if (!state.press || !Array.isArray(state.press.journalists)) {
      const team = state.teams.find(t => t.id === state.userTeamId) || state.teams[0];
      state.press = {
        journalists: GM.data.PRESS.OUTLETS.map((o, i) => ({
          id: `j${i + 1}`,
          name: GM.core.randName(),
          outlet: o.outlet.replace('{city}', team.city),
          style: o.style,
          relation: 50
        })),
        history: [],
        results: [],
        pending: null,
        lastDay: 0
      };
    }
    const press = state.press;
    if (!Array.isArray(press.phrasings)) press.phrasings = [];
    if (press.lastGame === undefined) press.lastGame = null;
    if (press.sideline === undefined) press.sideline = null;
    return press;
  }

  function streak(results) {
    if (!results.length) return { won: null, n: 0 };
    const won = results[0].won;
    const end = results.findIndex(r => r.won !== won);
    return { won, n: end < 0 ? results.length : end };
  }

  function invite(state, type, extra = {}) {
    const press = ensurePress(state);
    if (press.pending) {
      // A game has been played since the media asked, so the head coach already handled the old one.
      if (['postmatch', 'crisis'].includes(type) && press.pending.type === 'prematch') delegate();
      else return;
    }
    press.pending = { type, season: state.season, day: state.dayOfYear || 1, ...extra };
    // After every game, like Football Manager. The routine ones do not fill the inbox.
    if (type === 'postmatch' && !extra.big) return;
    GM.core.pushInbox({
      category: 'board',
      title: TYPE_LABELS[type],
      body: 'The media are waiting. Attend, send your head coach, or skip it from the press room on the Home screen.'
    });
  }

  /** The facts of one game, kept so the press can ask about what actually happened. */
  function gameFacts(state, result) {
    const us = result.userHome ? result.hScore : result.aScore;
    const them = result.userHome ? result.aScore : result.hScore;
    const lines = Object.entries(result.lines || {}).map(([id, line]) => ({ id, ...line }));
    const oppLines = Object.entries(result.oppLines || {}).map(([id, line]) => ({ id, ...line }));
    const score = l => l.pts + (l.reb || 0) * 0.8 + (l.ast || 0) * 1.1;
    const best = lines.slice().sort((a, b) => score(b) - score(a))[0] || null;
    const cold = lines.filter(l => (l.min || 0) >= 22 && l.expected && l.pts <= l.expected * 0.55 && l.expected >= 10)
      .sort((a, b) => (a.pts - a.expected) - (b.pts - b.expected))[0] || null;
    const oppBest = oppLines.slice().sort((a, b) => b.pts - a.pts)[0] || null;
    return {
      season: state.season,
      day: state.dayOfYear || 0,
      oppId: result.oppId || null,
      home: !!result.userHome,
      us,
      them,
      won: !!result.won,
      margin: Math.abs(us - them),
      isPlayoff: !!result.isPlayoff,
      coached: !!result.coached,
      best: best && { id: best.id, pts: best.pts, reb: best.reb || 0, ast: best.ast || 0, fgm: best.fgm, fga: best.fga, expected: best.expected || 0 },
      cold: cold && { id: cold.id, pts: cold.pts, fgm: cold.fgm, fga: cold.fga, expected: cold.expected },
      oppBest: oppBest && { id: oppBest.id, pts: oppBest.pts }
    };
  }

  // Runs after every game the person's team plays. Every game gets a post-match press conference.
  function noteResult(state, result) {
    const press = ensurePress(state);
    press.results.unshift({ won: !!result.won, hScore: result.hScore, aScore: result.aScore, oppId: result.oppId || null, day: state.dayOfYear || 0 });
    press.results.length = Math.min(press.results.length, RESULTS_MAX);
    press.lastGame = gameFacts(state, result);
    const margin = Math.abs(result.hScore - result.aScore);
    const run = streak(press.results);
    const big = margin >= 18 || run.n >= 4 || !!result.isPlayoff;
    if (!run.won && run.n >= 5 && run.n % 5 === 0) invite(state, 'crisis');
    else invite(state, 'postmatch', { big, coached: !!result.coached });
  }

  /** The next game and why it matters, for the pre-match press conference. */
  function nextGameFacts(state) {
    const next = GM.sim.nextUserMatch ? GM.sim.nextUserMatch(state) : null;
    if (!next) return null;
    const oppId = next.homeId === state.userTeamId ? next.awayId : next.homeId;
    const opp = GM.core.getTeam(oppId);
    const me = GM.core.getUserTeam();
    const past = GM.sim.userResults ? GM.sim.userResults(state).filter(r => r.oppId === oppId) : [];
    const last = past[past.length - 1] || null;
    const oppStar = GM.core.getTeamPlayers(oppId, 'NBA').slice().sort((a, b) => b.overall - a.overall)[0] || null;
    return {
      oppId,
      opp,
      home: next.homeId === state.userTeamId,
      isPlayoff: !!next.isPlayoff,
      series: next.series || null,
      label: next.label,
      rival: !!(opp && me && opp.div && opp.div === me.div),
      last,
      oppStar
    };
  }

  function maybeInvite(state) {
    const press = ensurePress(state);
    const day = state.dayOfYear || 1;
    if (press.pending) {
      const stale = press.pending.season !== state.season || day - press.pending.day > 3;
      // Nobody answered in time, so the head coach goes. Only turning the media away costs you.
      if (stale) delegate();
      return;
    }
    const games = state.gamesPlayed || 0;
    if (games === 55) return invite(state, 'deadline');
    if (games === 75) return invite(state, 'draft');
    const next = nextGameFacts(state);
    const run = streak(press.results);
    // Before the games people care about, and before every few others.
    const big = next && (next.isPlayoff || next.rival || (next.last && !next.last.won && next.last.margin <= -12) || run.n >= 3);
    if (next && (big || games % 3 === 0)) invite(state, 'prematch', { big: !!big });
    else if (games > 0 && games % 18 === 0) invite(state, 'general');
  }

  const nameOf = id => (GM.core.findPlayerById(id) || {}).name;
  const nick = id => GM.core.nickname(GM.core.getTeam(id));
  const ordinal = n => `${n}${n % 100 >= 11 && n % 100 <= 13 ? 'th' : ['th', 'st', 'nd', 'rd'][n % 10] || 'th'}`;
  const lineWords = l => (GM.sim.lineText ? GM.sim.lineText(l) : `${l.pts} points`);
  const fgWords = l => (Number.isFinite(l.fga) && l.fga ? `${l.fgm} of ${l.fga} from the field` : `just ${l.pts} points`);

  function buildContext(state, type) {
    const { getUserTeam, getTeamPlayers, getTeamPayroll, computeTeamChemistry } = GM.core;
    const press = ensurePress(state);
    const team = getUserTeam();
    const roster = getTeamPlayers(team.id, 'NBA').slice().sort((a, b) => b.overall - a.overall);
    const promise = (state.promises || []).find(p => p.status === 'Active');
    const last = press.results[0];
    const game = press.lastGame && press.lastGame.season === state.season ? press.lastGame : null;
    const conf = GM.core.hasConferences && GM.core.hasConferences(state) ? team.conf : '';
    const seeds = GM.sim.seeding ? GM.sim.seeding(state, conf) : [];
    return {
      state,
      type,
      team,
      roster,
      chemistry: computeTeamChemistry(team, roster).chemistry,
      injured: roster.filter(p => p.injury),
      injuries: roster.filter(p => p.injury).length,
      promise: promise ? promise.title : null,
      overspend: Math.round(getTeamPayroll(team.id) - ((team.finances && team.finances.wageBudget) || 999)),
      preview: GM.newgen.classPreview(state),
      run: streak(press.results),
      last,
      game,
      next: type === 'prematch' || type === 'general' ? nextGameFacts(state) : null,
      seed: Math.max(1, seeds.findIndex(t => t.id === team.id) + 1),
      seedCount: seeds.length,
      gamesLeft: Math.max(0, (GM.data.CBA ? GM.data.CBA.REG_GAMES : 82) - (state.gamesPlayed || 0)),
      expiring: roster.slice(0, 7).find(p => p.contractYears === 1 && p.overall >= 72) || null,
      score: last ? `${last.won ? 'A win' : 'A loss'}, ${Math.max(last.hScore, last.aScore)} to ${Math.min(last.hScore, last.aScore)},` : ''
    };
  }

  /** Something the person said earlier that the results since have tested. */
  function wordsToRevisit(ctx) {
    const press = ensurePress(ctx.state);
    const day = ctx.state.dayOfYear || 0;
    const said = press.history.find(h => !h.delegated && !h.player && h.season === ctx.state.season && day - (h.day || 0) >= 4 && ['confident', 'demanding'].includes(h.answer) && h.text.length < 110);
    if (!said) return null;
    const since = press.results.filter(r => (r.day || 0) > (said.day || 0));
    if (since.length < 2) return null;
    const w = since.filter(r => r.won).length;
    const l = since.length - w;
    return { said: said.text, days: day - (said.day || 0), since: `${w}-${l}`, tested: said.answer === 'confident' ? l > w : w >= l };
  }

  function candidateQuestions(ctx, type) {
    const list = [];
    const add = (topic, weight, vars = {}, playerId = null) => list.push({ topic, weight, vars, playerId });
    const star = ctx.roster[0];
    const top = ctx.roster.slice(0, 5);
    const slumping = top.find(p => (p.form || 74) < 66);
    const kid = ctx.roster.find(p => p.age <= 21);
    const post = type === 'postmatch' || type === 'crisis';
    const g = ctx.game;

    // After the game: the game itself first, in its own facts.
    if (post && g && g.oppId) {
      const vars = { opp: nick(g.oppId), score: `${g.us}-${g.them}`, margin: g.margin, oppPts: g.them, oppRecord: `${GM.core.getTeam(g.oppId).w}-${GM.core.getTeam(g.oppId).l}` };
      if (g.best) Object.assign(vars, { player: nameOf(g.best.id), line: lineWords(g.best) });
      if (!g.won) add(g.margin <= 4 ? 'close_loss' : 'loss_detail', 175, vars);
      else add(g.margin >= 18 ? 'blowout_win' : 'win_detail', 165, vars, g.best ? g.best.id : null);
      if (g.best && g.best.pts >= 28) add('star_line', 120 + g.best.pts, { player: nameOf(g.best.id), line: lineWords(g.best) }, g.best.id);
      if (g.cold) add('cold_player', 110, { player: nameOf(g.cold.id), fg: fgWords(g.cold) }, g.cold.id);
      if (!g.won && g.oppBest && g.oppBest.pts >= 30) add('opp_star', 115 + g.oppBest.pts - 30, { oppPlayer: nameOf(g.oppBest.id), oppPts: g.oppBest.pts });
      const side = ensurePress(ctx.state).sideline;
      if (side && side.kind && side.kind.startsWith('half') && side.season === g.season && side.day === g.day) add('sideline_callback', 140, { said: side.said });
    } else if (ctx.last && post) {
      add(ctx.last.won ? 'result_win' : 'result_loss', 160, { score: ctx.score });
    }

    // Before the game: who is next and why it matters.
    const n = ctx.next;
    if (n && n.opp) {
      const vars = { opp: GM.core.nickname(n.opp), oppRecord: `${n.opp.w}-${n.opp.l}` };
      if (n.isPlayoff && n.series) {
        const mine = n.series.a === ctx.team.id ? n.series.aw : n.series.bw;
        const theirs = n.series.a === ctx.team.id ? n.series.bw : n.series.aw;
        const note = mine === theirs ? `The series is tied ${mine}-${theirs}` : mine > theirs ? `You lead the series ${mine}-${theirs}` : `You trail the series ${theirs}-${mine}`;
        add('playoff_game', 190, { seriesNote: note });
      }
      if (n.last && !n.last.won && n.last.margin <= -10) add('rematch', 150, { ...vars, lastMargin: -n.last.margin });
      if (n.rival) add('rival_game', 125, vars);
      add('next_opp', type === 'prematch' ? 130 : 45, vars);
    }

    // The season around it.
    if (ctx.run.n >= 3) add(ctx.run.won ? 'streak_win' : 'streak_loss', 90 + ctx.run.n * 4 + (type === 'crisis' ? 60 : 0), { streak: ctx.run.n });
    if (slumping && !(g && g.cold && g.cold.id === slumping.id)) add('star_slump', 84, { player: slumping.name }, slumping.id);
    else if (star && (star.form || 74) > 82 && !(g && g.best && g.best.id === star.id)) add('star_form', 80, { player: star.name }, star.id);
    const missing = ctx.injured.slice().sort((a, b) => b.overall - a.overall)[0];
    if (missing && missing.overall >= 74) add('missing_player', 92, { player: missing.name }, missing.id);
    else if (ctx.injuries) add('injury', 72 + ctx.injuries * 6, { injuries: ctx.injuries });
    if (ctx.chemistry < 70) add('chemistry_low', 88);
    if (ctx.promise) add('promise', 62, { promise: ctx.promise });
    if ((ctx.team.ownerPatience || 70) < 45) add('board', 86);
    if (ctx.overspend > 0) add('money', 70, { overspend: ctx.overspend });
    if (type === 'deadline') add('deadline', 170);
    if (ctx.expiring && (type === 'deadline' || (ctx.state.gamesPlayed || 0) >= 40)) add('expiring', 78, { player: ctx.expiring.name }, ctx.expiring.id);
    if (ctx.preview) add('draft', type === 'draft' ? 170 : 40, { grade: ctx.preview.grade.toLowerCase(), prospect: ctx.preview.standout.name });
    if (kid) add('youth', 56, { player: kid.name, age: Math.floor(kid.age) }, kid.id);
    if ((ctx.state.gamesPlayed || 0) >= 55 && ctx.gamesLeft > 0 && ctx.seedCount >= 10 && ctx.seed >= 4 && ctx.seed <= 12) add('playoff_race', 118, { seed: ordinal(ctx.seed), left: ctx.gamesLeft });
    const words = wordsToRevisit(ctx);
    if (words) add('your_words', words.tested ? 145 : 70, words);
    add('outlook', 50, { record: `${ctx.team.w}-${ctx.team.l}` });
    return list;
  }

  function fill(text, vars) {
    return text.replace(/\{(\w+)\}/g, (m, key) => (vars[key] == null ? m : String(vars[key])));
  }

  /** One way of asking, picked by the reporter's style and not used lately. */
  function phrase(source, spec, journalist, press) {
    if (typeof source.q === 'string') return fill(source.q, spec.vars);
    const style = GM.data.PRESS.JOURNALIST_STYLES[journalist.style] || { bite: 1 };
    const pool = (style.bite >= 1 ? source.q.sharp : source.q.soft) || source.q.soft || source.q.sharp;
    const ready = pool.map((q, i) => ({ id: `${spec.topic}:${style.bite >= 1 ? 's' : 'f'}${i}`, text: fill(q, spec.vars) })).filter(x => !/\{/.test(x.text));
    const fresh = ready.filter(x => !press.phrasings.includes(x.id));
    const pick = (fresh.length ? fresh : ready)[0] || { id: spec.topic, text: fill(pool[0], spec.vars) };
    press.phrasings.unshift(pick.id);
    press.phrasings.length = Math.min(press.phrasings.length, PHRASINGS_KEPT);
    return pick.text;
  }

  function toQuestion(spec, journalist, source, extra = {}, press = null) {
    const answers = GM.data.PRESS.ANSWERS.map(id => ({
      id,
      label: GM.data.PRESS.ANSWER_LABELS[id],
      text: id === 'evasive' ? GM.data.PRESS.NO_COMMENT : fill(source.a[id], spec.vars)
    }));
    const text = press ? phrase(source, spec, journalist, press) : fill(typeof source.q === 'string' ? source.q : source.q.soft[0], spec.vars);
    return { topic: spec.topic, playerId: spec.playerId, vars: spec.vars, journalistId: journalist.id, text, answers, ...extra };
  }

  function mood(state) {
    const run = streak(ensurePress(state).results);
    return run.n ? (run.won ? 1 : -1) * Math.min(1, run.n / 5) : 0;
  }

  // ---- the player beside you ---------------------------------------------------------------

  /** Who could sit with you, and why. The first one is who the media would like to hear from. */
  function seatOptions(state, type) {
    const press = ensurePress(state);
    const team = GM.core.getUserTeam();
    const roster = GM.core.getTeamPlayers(team.id, 'NBA').filter(p => !p.injury).sort((a, b) => b.overall - a.overall);
    const out = [];
    const add = (p, why, story) => { if (p && !out.some(o => o.id === p.id)) out.push({ id: p.id, name: p.name, why, story }); };
    const g = press.lastGame && press.lastGame.season === state.season ? press.lastGame : null;
    if ((type === 'postmatch' || type === 'crisis') && g) {
      if (g.best) add(GM.core.findPlayerById(g.best.id), `Had ${lineWords(g.best)}`, g.best.pts >= 24 ? 'p_big_night' : g.won ? 'p_big_night' : 'p_after_loss');
      if (g.cold) add(GM.core.findPlayerById(g.cold.id), `Finished with ${fgWords(g.cold)}`, 'p_bad_night');
    }
    if (type === 'prematch') {
      const next = nextGameFacts(state);
      if (next && next.oppStar) add(roster.find(p => p.pos === next.oppStar.pos) || roster[0], `Likely to guard ${next.oppStar.name}`, 'p_matchup');
    }
    const quoted = press.history.find(h => !h.player && h.playerId && h.season === state.season && h.answer === 'demanding');
    if (quoted) add(GM.core.findPlayerById(quoted.playerId), 'You called them out in public', 'p_coach_said');
    const expiring = roster.slice(0, 7).find(p => p.contractYears === 1 && p.overall >= 72);
    if (expiring) add(expiring, 'In the last year of the deal', 'p_contract');
    add(roster[0], 'Your best player', type === 'prematch' ? 'p_matchup' : g && !g.won ? 'p_after_loss' : 'p_big_night');
    return out.filter(o => o.id).slice(0, 4);
  }

  /** Whether the media ask for a player this time. They do not always. */
  function mediaWantsPlayer(state, type) {
    const press = ensurePress(state);
    if (!['postmatch', 'prematch', 'crisis'].includes(type)) return false;
    const g = press.lastGame;
    const story = (g && g.best && g.best.pts >= 30) || (g && g.margin >= 18) || (press.pending && press.pending.big);
    const key = `${state.season}:${state.dayOfYear || 0}:${type}`;
    let h = 0;
    for (let i = 0; i < key.length; i++) h = (h * 31 + key.charCodeAt(i)) >>> 0;
    return (h % 100) / 100 < (story ? 0.7 : 0.35);
  }

  function playerQuestion(state, seat, journalist, ctx) {
    const p = GM.core.findPlayerById(seat.id);
    const topics = agenda().PLAYER_TOPICS;
    const g = ctx.game;
    const press = ensurePress(state);
    const quoted = press.history.find(h => !h.player && h.playerId === seat.id && h.season === state.season && h.answer !== 'evasive');
    const order = [seat.story];
    if (quoted && seat.story !== 'p_coach_said') order.push('p_coach_said');
    if (g && !g.won && seat.story !== 'p_after_loss') order.push('p_after_loss');
    const used = new Set((ctx.usedPlayerTopics || []));
    const topic = order.find(t => topics[t] && !used.has(t)) || (g && g.won === false ? 'p_after_loss' : null);
    if (!topic) return null;
    used.add(topic);
    ctx.usedPlayerTopics = [...used];
    const line = g && g.best && g.best.id === seat.id ? g.best : g && g.cold && g.cold.id === seat.id ? g.cold : null;
    const next = ctx.next;
    const vars = {
      player: p.name.split(' ').slice(-1)[0],
      line: line ? lineWords(line) : '',
      fg: line ? fgWords(line) : '',
      said: quoted ? quoted.text : '',
      opp: next && next.opp ? GM.core.nickname(next.opp) : '',
      oppPlayer: next && next.oppStar ? next.oppStar.name : ''
    };
    const qs = topics[topic].q.map(q => fill(q, vars)).filter(q => !/\{/.test(q) && !/ ,|  /.test(q));
    const idx = (state.dayOfYear || 0) % Math.max(1, qs.length);
    return { topic, player: true, playerId: seat.id, vars, journalistId: journalist.id, text: qs[idx] || fill(topics[topic].q[0], vars), answers: [] };
  }

  function startConference(typeOverride, { seatId = null } = {}) {
    const state = GM.core.getState();
    const press = ensurePress(state);
    const type = typeOverride || (press.pending && press.pending.type) || 'general';
    const ctx = buildContext(state, type);
    const recent = press.history.slice(0, 4).map(h => h.topic);
    const candidates = candidateQuestions(ctx, type)
      .map(c => ({ ...c, weight: c.weight - (recent.includes(c.topic) && c.weight < 150 ? 30 : 0) }));
    const pickJ = i => press.journalists[(i + (state.dayOfYear || 0)) % press.journalists.length];
    const questions = GM.neural.rankQuestions(candidates).slice(0, type === 'crisis' ? 4 : 3)
      .map((spec, i) => toQuestion(spec, pickJ(i), sourceOf(spec.topic), {}, press));
    const seat = seatId ? seatOptions(state, type).find(o => o.id === seatId) || { id: seatId, story: 'p_after_loss' } : null;
    if (seat && GM.core.findPlayerById(seat.id)) {
      // The player takes the second question, and one more near the end.
      const first = playerQuestion(state, seat, pickJ(1), ctx);
      if (first) questions.splice(1, 0, first);
      const second = questions.length >= 4 ? playerQuestion(state, seat, pickJ(3), ctx) : null;
      if (second) questions.splice(questions.length - 1, 0, second);
    }
    return { type, label: TYPE_LABELS[type], questions, index: 0, log: [], totals: { fan: 0, media: 0, board: 0, squad: 0 }, done: false, seatId: seat ? seat.id : null, ctx: { won: ctx.game ? ctx.game.won : null, pregame: type === 'prematch' } };
  }

  // What an answer does before the reporter, the player and repetition change it.
  function baseEffect(answer, topic, moodNow) {
    const bad = moodNow < 0 || ['result_loss', 'streak_loss', 'star_slump', 'chemistry_low', 'board', 'money'].includes(topic);
    switch (answer) {
      case 'confident': return bad ? { fan: 1, media: -1, board: -1, squad: 2 } : { fan: 3, media: 1, board: 1, squad: 2 };
      case 'calm': return { fan: 0, media: 2, board: 2, squad: 1 };
      case 'accountable': return bad ? { fan: 2, media: 3, board: 1, squad: 2 } : { fan: 1, media: 1, board: 0, squad: 1 };
      case 'demanding': return bad ? { fan: 2, media: 1, board: 1, squad: -2 } : { fan: 0, media: 1, board: 1, squad: 0 };
      default: return { fan: -1, media: -3, board: 0, squad: 0 };
    }
  }

  function playerReaction(state, question, answer, seatId) {
    if (!question.playerId || answer === 'evasive') return null;
    const player = state.players.find(p => p.id === question.playerId);
    if (!player) return null;
    const traits = player.personality || {};
    const temper = Number.isFinite(traits.temperament) ? traits.temperament : 10;
    const pro = Number.isFinite(traits.professionalism) ? traits.professionalism : 10;
    const seated = seatId === player.id;
    const swing = { confident: 4, calm: 1, accountable: 3, demanding: pro >= 14 ? 2 : temper <= 7 ? -6 : -3 }[answer] * (seated ? 1.5 : 1);
    player.morale = clamp((player.morale || 75) + Math.round(swing), 1, 100);
    // What you say about a player in public changes how much they trust you, and so how they talk.
    const trust = GM.playerVoice ? GM.playerVoice.treatment(state, player, answer, { seated }) : 0;
    return { name: player.name, swing: Math.round(swing), trust, seated };
  }

  /** The seated player answers in their own voice. Nobody picks it for them. */
  function answerPlayer(conf, rand = Math.random) {
    const state = GM.core.getState();
    const press = ensurePress(state);
    const question = conf.questions[conf.index];
    const p = GM.core.findPlayerById(question.playerId);
    const g = press.lastGame;
    const line = g && g.best && g.best.id === p.id ? g.best : g && g.cold && g.cold.id === p.id ? g.cold : null;
    const night = line && line.expected ? clamp((line.pts - line.expected) / Math.max(6, line.expected), -1, 1) : 0;
    // The GM's answer just before, if it was on the same player or the same game.
    const prev = conf.log.length ? conf.log[conf.log.length - 1] : null;
    const ctx = { won: conf.ctx.won, pregame: conf.ctx.pregame, night, topic: question.topic, gmTone: prev && !prev.player ? prev.tone : null };
    const pick = GM.playerVoice.chooseTone(state, p, ctx, rand);
    const lines = GM.data.PRESS_AGENDA.PLAYER_TOPICS[question.topic].a[pick.tone];
    const text = lines[(p.voice.n + (state.dayOfYear || 0)) % lines.length];
    const { effect, clash } = GM.playerVoice.answerEffect(state, p, pick.tone, ctx);
    state.fanApproval = clamp(state.fanApproval + effect.fan, 1, 99);
    state.mediaRep = clamp(state.mediaRep + effect.media, 1, 99);
    const team = GM.core.getUserTeam();
    team.ownerPatience = clamp((team.ownerPatience || 70) + effect.board, 1, 99);
    if (effect.squad) GM.core.getTeamPlayers(team.id, 'NBA').forEach(x => { if (x.id !== p.id) x.morale = clamp((x.morale || 75) + effect.squad, 1, 100); });
    GM.playerVoice.learnFromAnswer(state, p, pick.tone, ctx, effect);
    Object.keys(conf.totals).forEach(key => { conf.totals[key] += effect[key]; });
    press.history.unshift({ season: state.season, day: state.dayOfYear, topic: question.topic, answer: pick.tone, text, player: p.id, delegated: false });
    press.history.length = Math.min(press.history.length, HISTORY_MAX);
    const entry = {
      question: question.text,
      answer: text,
      player: { id: p.id, name: p.name, tone: pick.tone, label: GM.data.PRESS_AGENDA.PLAYER_TONE_LABELS[pick.tone], learned: pick.learned, priorTone: pick.priorTone, headUsed: pick.headUsed, trust: p.voice.trust },
      clash,
      effect,
      tone: pick.tone
    };
    conf.log.push(entry);
    conf.index += 1;
    if (conf.index >= conf.questions.length) finish(state, conf, false);
    return entry;
  }

  function followUpFor(state, question, answer, prediction) {
    if (question.followUp) return null;
    const press = ensurePress(state);
    const journalist = press.journalists.find(j => j.id === question.journalistId);
    const style = GM.data.PRESS.JOURNALIST_STYLES[journalist.style];
    const past = press.history.find(h => h.season === state.season && h.topic === question.topic && h.answer !== answer && h.answer !== 'evasive');
    const spec = { topic: question.topic, playerId: null };
    if (past && Math.random() < style.followUp + 0.2) {
      return toQuestion({ ...spec, vars: { past: past.text } }, journalist, GM.data.PRESS.FOLLOW_UPS.contradiction, { followUp: 'contradiction' });
    }
    if (prediction.answer === answer && prediction.confidence >= 0.5 && Math.random() < style.followUp) {
      return toQuestion({ ...spec, vars: {} }, journalist, GM.data.PRESS.FOLLOW_UPS.habit, { followUp: 'habit' });
    }
    return null;
  }

  function answerQuestion(conf, answerId, { delegated = false } = {}) {
    const state = GM.core.getState();
    const press = ensurePress(state);
    const question = conf.questions[conf.index];
    if (question && question.player && !conf.done) {
      // A delegated conference has no player beside the coach, so this only happens live.
      return answerPlayer(conf);
    }
    const chosen = question && question.answers.find(a => a.id === answerId);
    if (!chosen || conf.done) return null;

    const journalist = press.journalists.find(j => j.id === question.journalistId);
    const style = GM.data.PRESS.JOURNALIST_STYLES[journalist.style];
    const ids = topicIds();
    const answers = GM.data.PRESS.ANSWERS;
    const moodNow = mood(state);
    const topicIdx = ids.indexOf(familyOf(question.topic));
    const prediction = GM.neural.predictAnswer(answers, topicIdx, ids.length, moodNow);
    const effect = baseEffect(answerId, question.topic, moodNow);

    // Reporters who see an answer coming give it less space. Hostile ones make bad answers worse.
    const stale = prediction.answer === answerId ? clamp((prediction.confidence - 0.4) * 1.4, 0, 0.7) : 0;
    const warmth = (journalist.relation - 50) / 100;
    const scale = delegated ? 0.5 : 1;
    Object.keys(effect).forEach(key => {
      const v = effect[key];
      effect[key] = Math.round((v > 0 ? v * (1 - stale) * (1 + warmth) : v * style.bite * (1 - warmth)) * scale);
    });

    state.fanApproval = clamp(state.fanApproval + effect.fan, 1, 99);
    state.mediaRep = clamp(state.mediaRep + effect.media, 1, 99);
    const team = GM.core.getUserTeam();
    team.ownerPatience = clamp((team.ownerPatience || 70) + effect.board, 1, 99);
    GM.core.getTeamPlayers(team.id, 'NBA').forEach(p => { p.morale = clamp((p.morale || 75) + effect.squad, 1, 100); });
    journalist.relation = clamp(journalist.relation + (answerId === 'evasive' ? -5 : effect.media > 0 ? 2 : -1), 0, 100);
    const reaction = playerReaction(state, question, answerId, conf.seatId);
    Object.keys(conf.totals).forEach(key => { conf.totals[key] += effect[key]; });

    press.history.unshift({ season: state.season, day: state.dayOfYear, topic: question.topic, answer: answerId, text: chosen.text, delegated, playerId: question.playerId || null });
    press.history.length = Math.min(press.history.length, HISTORY_MAX);
    const entry = { question: question.text, answer: chosen.text, reaction, effect, stale: stale > 0.2, tone: answerId };
    conf.log.push(entry);

    if (!delegated) {
      GM.neural.learnAnswer(answers, topicIdx, ids.length, moodNow, answerId);
      const net = effect.fan + effect.media + effect.board + effect.squad;
      GM.playLog.record({ kind: 'press', choice: answerId, ok: net === 0 ? null : net > 0 });
      const next = followUpFor(state, question, answerId, prediction);
      if (next) conf.questions.splice(conf.index + 1, 0, next);
    }
    conf.index += 1;
    if (conf.index >= conf.questions.length) finish(state, conf, delegated);
    return entry;
  }

  function finish(state, conf, delegated) {
    const press = ensurePress(state);
    conf.done = true;
    press.pending = null;
    const total = Object.values(conf.totals).reduce((a, b) => a + b, 0);
    const team = GM.core.getUserTeam();
    const last = press.history.find(h => !h.player) || press.history[0];
    state.lastInterview = { tone: last.answer, day: state.dayOfYear, fanApproval: state.fanApproval, mediaRep: state.mediaRep };
    // The papers run a line they have not printed lately. With nothing new to quote there is no story.
    const printed = state.socials.filter(s => s.author === 'Press Pool').map(s => s.title);
    const clash = conf.log.find(l => l.clash);
    const quote = [last.text, ...conf.log.filter(l => !l.player).map(l => l.answer)].find(text => text !== GM.data.PRESS.NO_COMMENT && !printed.some(t => t.includes(text)));
    conf.headline = clash ? `${team.short} mixed messages: ${clash.player.name} says "${clash.answer}"` : `${team.short} ${delegated ? 'coach' : 'GM'}: "${quote || last.text}"`;
    if (quote) GM.core.pushSocial({ type: 'mail', author: 'Press Pool', tag: 'QUOTED', title: conf.headline, body: total > 2 ? 'The coverage was warm.' : total < -2 ? 'The coverage was harsh.' : 'The coverage was even-handed.' });
    GM.core.saveState();
  }

  // The head coach answers instead. Better coaches pick better answers, and the effects are halved.
  function delegate() {
    const state = GM.core.getState();
    const conf = startConference();
    conf.questions = conf.questions.filter(q => !q.player);
    const rating = (GM.core.getUserTeam().staff.headCoach || {}).rating || 78;
    while (!conf.done) {
      const good = Math.random() < clamp((rating - 60) / 35, 0.2, 0.95);
      answerQuestion(conf, good ? (mood(state) < 0 ? 'accountable' : 'calm') : (Math.random() < 0.5 ? 'demanding' : 'evasive'), { delegated: true });
    }
    return conf;
  }

  function skip(state = GM.core.getState()) {
    const press = ensurePress(state);
    if (!press.pending) return false;
    const routine = press.pending.type === 'postmatch' && !press.pending.big;
    const spoke = press.sideline && press.sideline.kind && press.sideline.kind.startsWith('final') && press.sideline.day === (state.dayOfYear || 0);
    // Skipping a routine post-match after talking at the buzzer is normal. Skipping the big ones is noticed.
    const cost = routine ? (spoke ? 0 : 1) : 3;
    press.pending = null;
    state.mediaRep = clamp(state.mediaRep - cost, 1, 99);
    press.journalists.forEach(j => { j.relation = clamp(j.relation - cost, 0, 100); });
    GM.core.saveState();
    return true;
  }

  // ---- in-game interviews: courtside at halftime and at the final buzzer ---------------------

  /**
   * One courtside question from what is happening in this game. facts: { phase: 'half'|'final',
   * margin (from your side), opp, score, hot: { name, pts }, fouls: { name, n } }.
   */
  function sidelineQuestion(facts) {
    const S = GM.data.PRESS_AGENDA.SIDELINE;
    let kind;
    if (facts.phase === 'final') kind = facts.margin > 0 ? 'final_win' : 'final_loss';
    else if (facts.fouls && facts.fouls.n >= 3) kind = 'half_fouls';
    else if (facts.hot && facts.hot.pts >= 16) kind = 'half_hot';
    else if (Math.abs(facts.margin) <= 4) kind = 'half_close';
    else kind = facts.margin > 0 ? 'half_up' : 'half_down';
    const vars = { margin: Math.abs(facts.margin), opp: facts.opp, score: facts.score, player: facts.hot ? facts.hot.name : facts.fouls ? facts.fouls.name : '', pts: facts.hot ? facts.hot.pts : '', fouls: facts.fouls ? facts.fouls.n : '' };
    if (kind === 'half_fouls') vars.player = facts.fouls.name;
    const qs = S[kind].q.map(q => fill(q, vars)).filter(q => !/\{/.test(q));
    const state = GM.core.getState();
    const press = ensurePress(state);
    const fresh = qs.filter((q, i) => !press.phrasings.includes(`side:${kind}:${i}`));
    const text = (fresh.length ? fresh : qs)[0];
    press.phrasings.unshift(`side:${kind}:${qs.indexOf(text)}`);
    press.phrasings.length = Math.min(press.phrasings.length, PHRASINGS_KEPT);
    return {
      kind,
      text,
      answers: Object.entries(S[kind].a).map(([id, a]) => ({ id, label: GM.data.PRESS_AGENDA.SIDELINE_LABELS[id], text: fill(a, vars) })),
      vars
    };
  }

  /** The answer goes out live. The post-match press can ask about a halftime answer. */
  function answerSideline(q, answerId, facts) {
    const state = GM.core.getState();
    const press = ensurePress(state);
    const a = q.answers.find(x => x.id === answerId);
    if (!a) return null;
    const down = facts.margin < 0;
    const effect = { fan: 0, media: 0, board: 0, squad: 0 };
    if (answerId === 'calm') effect.media = 1;
    if (answerId === 'confident') Object.assign(effect, down ? { fan: 1, media: -1 } : { fan: 2 });
    if (answerId === 'demanding') Object.assign(effect, down ? { fan: 2, media: 1, squad: -1 } : { media: 1, squad: -1 });
    state.fanApproval = clamp(state.fanApproval + effect.fan, 1, 99);
    state.mediaRep = clamp(state.mediaRep + effect.media, 1, 99);
    if (effect.squad) GM.core.getTeamPlayers(state.userTeamId, 'NBA').forEach(p => { p.morale = clamp((p.morale || 75) + effect.squad, 1, 100); });
    // Praise or blame for a named player reaches them.
    const named = facts.hot && (q.kind === 'half_hot') ? facts.hot : facts.fouls && q.kind === 'half_fouls' ? facts.fouls : null;
    let trust = 0;
    const player = named && named.id ? GM.core.findPlayerById(named.id) : null;
    if (player && GM.playerVoice) trust = GM.playerVoice.treatment(state, player, answerId);
    press.sideline = { kind: q.kind, said: a.text, answer: answerId, season: state.season, day: state.dayOfYear || 0 };
    press.history.unshift({ season: state.season, day: state.dayOfYear, topic: `sideline_${q.kind}`, answer: answerId, text: a.text, delegated: false, playerId: player ? player.id : null });
    press.history.length = Math.min(press.history.length, HISTORY_MAX);
    GM.playLog.record({ kind: 'press', choice: answerId, ok: effect.fan + effect.media === 0 ? null : effect.fan + effect.media > 0 });
    return { effect, trust, said: a.text, player: player ? player.name : null };
  }

  GM.interviews = {
    TYPE_LABELS,
    ensurePress,
    noteResult,
    maybeInvite,
    nextGameFacts,
    seatOptions,
    mediaWantsPlayer,
    startConference,
    answerQuestion,
    answerPlayer,
    delegate,
    skip,
    sidelineQuestion,
    answerSideline
  };
})(window.GM = window.GM || {});
