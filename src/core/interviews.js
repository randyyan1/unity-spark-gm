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
  const topicIds = () => Object.keys(GM.data.PRESS.TOPICS);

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
    return state.press;
  }

  function streak(results) {
    if (!results.length) return { won: null, n: 0 };
    const won = results[0].won;
    const end = results.findIndex(r => r.won !== won);
    return { won, n: end < 0 ? results.length : end };
  }

  function invite(state, type) {
    const press = ensurePress(state);
    if (press.pending) return;
    press.pending = { type, season: state.season, day: state.dayOfYear || 1 };
    GM.core.pushInbox({
      category: 'board',
      title: TYPE_LABELS[type],
      body: 'The media are waiting. Attend, send your head coach, or skip it from the press room on the Home screen.'
    });
  }

  // Runs after every game the person's team plays.
  function noteResult(state, result) {
    const press = ensurePress(state);
    press.results.unshift({ won: !!result.won, hScore: result.hScore, aScore: result.aScore });
    press.results.length = Math.min(press.results.length, RESULTS_MAX);
    const margin = Math.abs(result.hScore - result.aScore);
    const run = streak(press.results);
    if (!run.won && run.n >= 5 && run.n % 5 === 0) invite(state, 'crisis');
    else if (margin >= 18 || run.n === 4) invite(state, 'postmatch');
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
    if (games === 55) invite(state, 'deadline');
    else if (games === 75) invite(state, 'draft');
    else if (games > 0 && games % 9 === 0) invite(state, games % 18 === 0 ? 'general' : 'prematch');
  }

  function buildContext(state) {
    const { getUserTeam, getTeamPlayers, getTeamPayroll, computeTeamChemistry } = GM.core;
    const press = ensurePress(state);
    const team = getUserTeam();
    const roster = getTeamPlayers(team.id, 'NBA').slice().sort((a, b) => b.overall - a.overall);
    const promise = (state.promises || []).find(p => p.status === 'Active');
    const last = press.results[0];
    return {
      state,
      team,
      roster,
      chemistry: computeTeamChemistry(team, roster).chemistry,
      injuries: roster.filter(p => p.injury).length,
      promise: promise ? promise.title : null,
      overspend: Math.round(getTeamPayroll(team.id) - ((team.finances && team.finances.wageBudget) || 999)),
      preview: GM.newgen.classPreview(state),
      run: streak(press.results),
      last,
      score: last ? `${last.won ? 'A win' : 'A loss'}, ${Math.max(last.hScore, last.aScore)} to ${Math.min(last.hScore, last.aScore)},` : ''
    };
  }

  function candidateQuestions(ctx, type) {
    const list = [];
    const add = (topic, weight, vars = {}, playerId = null) => list.push({ topic, weight, vars, playerId });
    const star = ctx.roster[0];
    const top = ctx.roster.slice(0, 5);
    const slumping = top.find(p => (p.form || 74) < 66);
    const kid = ctx.roster.find(p => p.age <= 21);

    if (ctx.last && (type === 'postmatch' || type === 'crisis')) add(ctx.last.won ? 'result_win' : 'result_loss', 160, { score: ctx.score });
    if (ctx.run.n >= 3) add(ctx.run.won ? 'streak_win' : 'streak_loss', 90 + ctx.run.n * 4 + (type === 'crisis' ? 60 : 0), { streak: ctx.run.n });
    if (slumping) add('star_slump', 84, { player: slumping.name }, slumping.id);
    else if (star && (star.form || 74) > 82) add('star_form', 80, { player: star.name }, star.id);
    if (ctx.injuries) add('injury', 72 + ctx.injuries * 6, { injuries: ctx.injuries });
    if (ctx.chemistry < 70) add('chemistry_low', 88);
    if (ctx.promise) add('promise', 62, { promise: ctx.promise });
    if ((ctx.team.ownerPatience || 70) < 45) add('board', 86);
    if (ctx.overspend > 0) add('money', 70, { overspend: ctx.overspend });
    if (type === 'deadline') add('deadline', 170);
    if (ctx.preview) add('draft', type === 'draft' ? 170 : 40, { grade: ctx.preview.grade.toLowerCase(), prospect: ctx.preview.standout.name });
    if (kid) add('youth', 56, { player: kid.name, age: Math.floor(kid.age) }, kid.id);
    add('outlook', 50, { record: `${ctx.team.w}-${ctx.team.l}` });
    return list;
  }

  function fill(text, vars) {
    return text.replace(/\{(\w+)\}/g, (m, key) => (vars[key] == null ? m : String(vars[key])));
  }

  function toQuestion(spec, journalist, source, extra = {}) {
    const answers = GM.data.PRESS.ANSWERS.map(id => ({
      id,
      label: GM.data.PRESS.ANSWER_LABELS[id],
      text: id === 'evasive' ? GM.data.PRESS.NO_COMMENT : fill(source.a[id], spec.vars)
    }));
    return { topic: spec.topic, playerId: spec.playerId, vars: spec.vars, journalistId: journalist.id, text: fill(source.q, spec.vars), answers, ...extra };
  }

  function mood(state) {
    const run = streak(ensurePress(state).results);
    return run.n ? (run.won ? 1 : -1) * Math.min(1, run.n / 5) : 0;
  }

  function startConference(typeOverride) {
    const state = GM.core.getState();
    const press = ensurePress(state);
    const type = typeOverride || (press.pending && press.pending.type) || 'general';
    const recent = press.history.slice(0, 4).map(h => h.topic);
    const candidates = candidateQuestions(buildContext(state), type)
      .map(c => ({ ...c, weight: c.weight - (recent.includes(c.topic) && c.weight < 150 ? 30 : 0) }));
    const questions = GM.neural.rankQuestions(candidates).slice(0, type === 'crisis' ? 4 : 3)
      .map((spec, i) => toQuestion(spec, press.journalists[(i + (state.dayOfYear || 0)) % press.journalists.length], GM.data.PRESS.TOPICS[spec.topic]));
    return { type, label: TYPE_LABELS[type], questions, index: 0, log: [], totals: { fan: 0, media: 0, board: 0, squad: 0 }, done: false };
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

  function playerReaction(state, question, answer) {
    if (!question.playerId || answer === 'evasive') return null;
    const player = state.players.find(p => p.id === question.playerId);
    if (!player) return null;
    const traits = player.personality || {};
    const temper = Number.isFinite(traits.temperament) ? traits.temperament : 10;
    const pro = Number.isFinite(traits.professionalism) ? traits.professionalism : 10;
    const swing = { confident: 4, calm: 1, accountable: 3, demanding: pro >= 14 ? 2 : temper <= 7 ? -6 : -3 }[answer];
    player.morale = clamp((player.morale || 75) + swing, 1, 100);
    return { name: player.name, swing };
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
    const chosen = question && question.answers.find(a => a.id === answerId);
    if (!chosen || conf.done) return null;

    const journalist = press.journalists.find(j => j.id === question.journalistId);
    const style = GM.data.PRESS.JOURNALIST_STYLES[journalist.style];
    const ids = topicIds();
    const answers = GM.data.PRESS.ANSWERS;
    const moodNow = mood(state);
    const prediction = GM.neural.predictAnswer(answers, ids.indexOf(question.topic), ids.length, moodNow);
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
    const reaction = playerReaction(state, question, answerId);
    Object.keys(conf.totals).forEach(key => { conf.totals[key] += effect[key]; });

    press.history.unshift({ season: state.season, day: state.dayOfYear, topic: question.topic, answer: answerId, text: chosen.text, delegated });
    press.history.length = Math.min(press.history.length, HISTORY_MAX);
    const entry = { question: question.text, answer: chosen.text, reaction, effect, stale: stale > 0.2 };
    conf.log.push(entry);

    if (!delegated) {
      GM.neural.learnAnswer(answers, ids.indexOf(question.topic), ids.length, moodNow, answerId);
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
    const last = press.history[0];
    state.lastInterview = { tone: last.answer, day: state.dayOfYear, fanApproval: state.fanApproval, mediaRep: state.mediaRep };
    // The papers run a line they have not printed lately. With nothing new to quote there is no story.
    const printed = state.socials.filter(s => s.author === 'Press Pool').map(s => s.title);
    const quote = [last.text, ...conf.log.map(l => l.answer)].find(text => text !== GM.data.PRESS.NO_COMMENT && !printed.some(t => t.includes(text)));
    conf.headline = `${team.short} ${delegated ? 'coach' : 'GM'}: "${quote || last.text}"`;
    if (quote) GM.core.pushSocial({ type: 'mail', author: 'Press Pool', tag: 'QUOTED', title: conf.headline, body: total > 2 ? 'The coverage was warm.' : total < -2 ? 'The coverage was harsh.' : 'The coverage was even-handed.' });
    GM.core.saveState();
  }

  // The head coach answers instead. Better coaches pick better answers, and the effects are halved.
  function delegate() {
    const state = GM.core.getState();
    const conf = startConference();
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
    press.pending = null;
    state.mediaRep = clamp(state.mediaRep - 3, 1, 99);
    press.journalists.forEach(j => { j.relation = clamp(j.relation - 3, 0, 100); });
    GM.core.saveState();
    return true;
  }

  GM.interviews = {
    TYPE_LABELS,
    ensurePress,
    noteResult,
    maybeInvite,
    startConference,
    answerQuestion,
    delegate,
    skip
  };
})(window.GM = window.GM || {});
