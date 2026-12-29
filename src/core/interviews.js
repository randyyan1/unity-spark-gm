(function (GM) {
  'use strict';

  GM.interviews = GM.interviews || {};

  /**
   * Interviews. There are two kinds, before a game and after it:
   *   - the sit-down: about four hours before the tip, and in the press room after the game (startConference),
   *   - on air: a short television interview on the floor just before the tip, at the half and at the buzzer (startTv).
   * Both get their questions from the interview matrix: GM.interviews.readRows says what is true about the club, and the
   * cell for that moment says how much this interview cares (src/data/interviewMatrix.js).
   */

  const HISTORY_MAX = 60;
  const RESULTS_MAX = 12;
  const SAID_MAX = 14;
  const PHRASINGS_KEPT = 48;
  const TYPE_LABELS = {
    postmatch: 'Postgame press conference',
    prematch: 'Pregame interview',
    deadline: 'Trade deadline interview',
    crisis: 'Emergency press conference',
    draft: 'Draft interview',
    general: 'Interview'
  };

  const { clamp } = GM.core;
  const matrix = () => GM.data.INTERVIEWS;
  const agenda = () => GM.data.PRESS_AGENDA;
  // The learning network files every question under one of the original topics, so new questions
  // do not reset what it has learned about how this person answers.
  const topicIds = () => Object.keys(GM.data.PRESS.TOPICS);
  const sourceOf = topic => matrix().TV[topic] || GM.data.PRESS.TOPICS[topic] || agenda().TOPICS[topic];
  const familyOf = topic => (GM.data.PRESS.TOPICS[topic] ? topic : (agenda().TOPICS[topic] || {}).family || 'outlook');
  const slotOf = type => (type === 'postmatch' || type === 'crisis' ? 'pressPost' : 'pressPre');

  /** The same number for the same words, so a redraw never changes anything. */
  const hash = text => [...String(text)].reduce((h, c) => Math.imul(h ^ c.charCodeAt(0), 16777619) >>> 0, 2166136261);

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
    // phrasings: ways of asking used lately. said: your own words, for reporters to bring back. asked: matrix rows used
    // for this game. turn and lastTurn: how many interviews ago each row came up. heat: rows you would not talk about.
    // aired: which television interviews tonight's game has had.
    ['phrasings', 'said', 'asked'].forEach(key => { if (!Array.isArray(press[key])) press[key] = []; });
    ['heat', 'turn', 'lastTurn'].forEach(key => { if (!press[key]) press[key] = {}; });
    if (!press.aired) press.aired = { key: null };
    ['lastGame', 'pre'].forEach(key => { if (press[key] === undefined) press[key] = null; });
    delete press.sideline;
    return press;
  }

  /** A look for somebody who works on camera. The zipped sweater lets the throat through its collar when a head turns. */
  function pressLook(look, age) {
    const mine = look || GM.core.randomLook(age);
    if (mine.clothes && mine.clothes.type === 'zip') Object.assign(mine.clothes, { type: 'suit', trousers: mine.clothes.main });
    return mine;
  }

  /** The person with the microphone at every game of this career. */
  function tvReporter(state) {
    const press = ensurePress(state);
    if (!press.tv) press.tv = { name: GM.core.randName(), age: 34 + Math.floor(Math.random() * 20) };
    press.tv.look = pressLook(press.tv.look, press.tv.age);
    return press.tv;
  }

  /** The journalists as people you can see. They keep their faces for the whole career. */
  function frontRow(state) {
    return ensurePress(state).journalists.map(j => {
      if (!j.age) j.age = 29 + Math.floor(Math.random() * 30);
      j.look = pressLook(j.look, j.age);
      return j;
    });
  }

  // ---- when you are asked -----------------------------------------------------------------------

  const special = state => {
    const played = state.gamesPlayed || 0;
    return played === GM.sim.DEADLINE_GAME - 1 ? 'deadline' : played === 75 ? 'draft' : null;
  };

  /** The sit-down before the next game. It is open until that game is played. */
  function pregame(state) {
    const next = GM.interviews.nextGame(state);
    if (!next) return null;
    const press = ensurePress(state);
    if (!press.pre || press.pre.key !== next.key) {
      const run = GM.interviews.streak(press.results.filter(r => r.season === state.season));
      const type = next.isPlayoff ? 'prematch' : special(state) || 'prematch';
      const big = type !== 'prematch' || next.isPlayoff || next.rival || !(state.gamesPlayed || 0) || run.n >= 4 || !!(next.last && next.last.margin <= -12);
      press.pre = { key: next.key, type, big: !!big, status: 'open' };
    }
    return press.pre;
  }

  /**
   * Called on the way into a match. A night that was started and given up begins again from the top: the reporters are
   * back in the press room, and the camera is at the court. Returns the sit-down before the game, like pregame().
   */
  function beginNight(state) {
    settle(state);
    const press = ensurePress(state);
    const key = GM.interviews.gameKey(state);
    const pre = pregame(state);
    if (key && (press.aired.key === key || (pre && pre.started))) {
      press.aired = { key: null };
      press.asked = press.asked.filter(a => a.key !== key);
      if (pre) Object.assign(pre, { status: 'open', started: false });
    }
    return pre;
  }

  /** You are in the arena. Coming here a second time for the same game means the night starts over. */
  function enterArena(state) {
    const pre = pregame(state);
    if (pre) pre.started = true;
    GM.core.saveState();
  }

  /** What the press room is waiting for: last night's conference first, then pregame (no idle-day general room). */
  function invitation(state) {
    const press = ensurePress(state);
    if (press.pending) return { ...press.pending, slot: 'pressPost', label: TYPE_LABELS[press.pending.type] };
    const pre = pregame(state);
    if (pre && pre.status === 'open') return { ...pre, slot: 'pressPre', label: TYPE_LABELS[pre.type] };
    return null;
  }

  const clock = min => `${((Math.floor(min / 60) + 11) % 12) + 1}:${String(min % 60).padStart(2, '0')} ${min % 1440 >= 720 ? 'PM' : 'AM'}`;
  const TIPS = [19 * 60, 19 * 60, 19 * 60 + 30, 19 * 60 + 30, 19 * 60 + 30, 20 * 60, 20 * 60, 15 * 60 + 30];

  /** The day of the next game by the clock. The sit-down is four hours before the tip, and an early game moves the morning up. */
  function gameDay(state) {
    const next = GM.interviews.nextGame(state);
    if (!next) return null;
    const tip = next.isPlayoff ? 20 * 60 + 30 * (hash(next.key) % 2) : TIPS[hash(next.key) % TIPS.length];
    const press = tip - 240;
    return { key: next.key, practice: clock(Math.min(10 * 60 + 30, press - 120)), film: clock(Math.min(12 * 60 + 30, press - 60)), press: clock(press), air: clock(tip - 15), tip: clock(tip), after: clock(tip + 170) };
  }

  function letter(title, body) {
    GM.core.pushInbox({ category: 'board', title, body });
  }

  /** Separate locker-room/courtside player interview delivered to the inbox with a playable highlight clip. */
  function standalonePlayerInterview(state, facts) {
    if (!facts || !facts.best) return;
    const p = GM.core.findPlayerById(facts.best.id);
    if (!p || p.teamId !== state.userTeamId) return;
    // Generate after big nights, tight games, or roughly every 2-3 games.
    const notable = (facts.best.pts || 0) >= 26 || Math.abs(facts.margin || 0) <= 5 || (state.gamesPlayed || 0) % 2 === 0;
    if (!notable) return;
    const press = ensurePress(state);
    const j = press.journalists[(state.dayOfYear || 0) % press.journalists.length] || { name: 'Beat Reporter', outlet: 'BM Sports' };
    const opp = GM.core.getTeam(facts.oppId);
    const oppName = opp ? GM.core.nickname(opp) : 'them';
    const lastName = p.name.split(' ').slice(1).join(' ') || p.name;
    const won = !!facts.won;
    const question = won
      ? `You put up ${facts.best.pts} points in the win over the ${oppName}. What clicked for you tonight?`
      : `Tough night against the ${oppName} despite your ${facts.best.pts} points. How does the locker room respond?`;
    const answer = won
      ? `My teammates kept finding me in my spots. We stayed locked in on the game plan and trusted the pass.`
      : `We have to watch the film and own the mistakes. I believe in this group — we will be ready for the next one.`;
    const effect = won ? { fan: 2, media: 1, squad: 1 } : { fan: 1, media: 1 };
    if (effect.fan) state.fanApproval = clamp((state.fanApproval || 60) + effect.fan, 1, 99);
    if (effect.media) state.mediaRep = clamp((state.mediaRep || 60) + effect.media, 1, 99);
    GM.core.pushInbox({
      category: 'media',
      title: `Highlight: ${lastName} speaks after ${won ? 'win' : 'loss'} vs ${oppName}`,
      body: `${j.name} (${j.outlet}) caught up with ${p.name} in the locker room after tonight's game.`,
      entityType: 'player',
      entityId: p.id,
      highlight: {
        playerId: p.id,
        teamId: state.userTeamId,
        reporterName: j.name,
        outlet: j.outlet,
        question,
        answer,
        toneLabel: won ? 'Postgame Win' : 'Postgame Reaction',
        effect
      }
    });
  }

  // Runs while a game is being written down, before the league table moves on.
  function noteResult(state, result) {
    const press = ensurePress(state);
    settle(state);
    const facts = GM.interviews.gameFacts(state, result);
    press.results.unshift({ won: facts.won, hScore: result.hScore, aScore: result.aScore, oppId: facts.oppId, day: facts.day, season: state.season });
    press.results.length = Math.min(press.results.length, RESULTS_MAX);
    press.lastGame = facts;
    const run = GM.interviews.streak(press.results.filter(r => r.season === state.season));
    const crisis = !run.won && run.n >= 5 && run.n % 5 === 0;
    const big = crisis || facts.margin >= 20 || (run.n >= 5 && run.n % 3 === 0) || facts.isPlayoff;
    press.pending = { type: crisis ? 'crisis' : 'postmatch', big, coached: facts.coached, key: facts.key, season: state.season, day: facts.day };
    standalonePlayerInterview(state, facts);
    if (big) letter(TYPE_LABELS[press.pending.type], 'The media are waiting in your tasks list. Attend or send an assistant.');
  }

  /** Closes a postgame conference nobody went to, at the latest when the next game day's interview or match opens. An assistant takes the ones that matter, the rest are forgotten. */
  function settle(state) {
    const { pending } = ensurePress(state);
    if (!pending) return;
    if (pending.big && pending.season === state.season) delegate({ save: false });
    state.press.pending = null;
  }

  /** At the end of a day in the season. */
  function maybeInvite(state) {
    const press = ensurePress(state);
    if (press.pending && (press.pending.season !== state.season || (state.dayOfYear || 1) - press.pending.day > 3)) settle(state);
    const pre = pregame(state);
    if (pre && pre.type !== 'prematch') letter(TYPE_LABELS[pre.type], pre.type === 'deadline' ? 'The trade deadline is a game away, and the reporters want to know your plans. The interview is before the next game.' : 'The reporters want to talk about the draft class before the next game.');
  }

  // ---- the matrix --------------------------------------------------------------------------------

  const TIRED = 80;

  /** How much an interview cares about each thing that is true right now, highest first. */
  function heat(ctx) {
    const { press, slot } = ctx;
    const tv = matrix().SLOTS[slot].tv;
    const key = ctx.game ? ctx.game.key : ctx.next && ctx.next.key;
    const kind = tv ? 'tv' : 'press';
    const today = press.asked.filter(a => a.key === key && a.slot !== slot);
    return GM.interviews.readRows(ctx)
      .filter(({ row }) => row.cells[slot])
      .map(({ row, hit }) => {
        const [weight, topic] = row.cells[slot];
        let score = weight * 20 * (0.45 + 0.55 * hit.strength) + (press.heat[row.id] || 0);
        // Reporters leave a subject alone for `rest` interviews, and do not repeat each other on one day.
        const rest = row.rest ?? 3;
        const since = (press.turn[kind] || 0) - (press.lastTurn[`${kind}:${row.id}`] ?? -99);
        if (since < rest) score -= TIRED * (1 - since / rest);
        if (today.some(a => a.theme === row.theme)) score -= row.theme === 'result' ? 10 : 45;
        if (today.some(a => a.row === row.id)) score *= 0.3;
        return { row: row.id, theme: row.theme, label: row.label, topic, weight: Math.max(1, score), vars: hit.vars, playerId: hit.playerId, away: hit.away, words: hit.words };
      });
  }

  /** Picks the questions: the biggest stories, each theme and each player once. */
  function choose(ctx, count) {
    const ranked = GM.neural.rankQuestions(heat(ctx));
    const picked = [];
    ranked.forEach(c => {
      if (picked.length < count && !picked.some(p => p.theme === c.theme || (c.playerId && p.playerId === c.playerId))) picked.push(c);
    });
    ranked.forEach(c => { if (picked.length < Math.min(count, 2) && !picked.includes(c)) picked.push(c); });
    const { press } = ctx;
    const key = ctx.game ? ctx.game.key : ctx.next && ctx.next.key;
    const kind = matrix().SLOTS[ctx.slot].tv ? 'tv' : 'press';
    picked.forEach(c => {
      press.lastTurn[`${kind}:${c.row}`] = press.turn[kind] || 0;
      if (c.words) c.words.asked = true;
    });
    press.turn[kind] = (press.turn[kind] || 0) + 1;
    press.asked = [...picked.map(c => ({ row: c.row, theme: c.theme, slot: ctx.slot, key })), ...press.asked.filter(a => a.key === key)];
    Object.keys(press.heat).forEach(id => {
      press.heat[id] = Math.round(press.heat[id] * 0.7);
      if (!press.heat[id]) delete press.heat[id];
    });
    return picked;
  }

  /** The whole matrix for the screen: rows that are true now, and how hot each is in each of the five moments, 0 to 1. */
  function board(state) {
    const inv = invitation(state);
    const post = inv && inv.slot === 'pressPost';
    const press = ensurePress(state);
    const key = post ? press.pending.key : (GM.interviews.nextGame(state) || {}).key;
    const rows = {};
    Object.keys(matrix().SLOTS).forEach(slot => {
      const before = slot === 'pressPre' || slot === 'tvPre';
      if (slot === 'tvHalf' || (post && before)) return;
      heat(GM.interviews.gather(state, slot, { type: inv ? inv.type : 'prematch', blank: !post })).forEach(c => {
        const r = rows[c.row] = rows[c.row] || { id: c.row, label: c.label, about: c.playerId ? c.vars.player : c.vars.oppPlayer || '', cells: {} };
        r.cells[slot] = clamp(c.weight / 200, 0.05, 1);
      });
    });
    press.asked.filter(a => key && a.key === key && rows[a.row]).forEach(a => { rows[a.row].asked = true; });
    const main = post ? 'pressPost' : 'pressPre';
    return Object.values(rows).sort((a, b) => (b.cells[main] || 0) - (a.cells[main] || 0) || (b.cells.tvPre || 0) - (a.cells.tvPre || 0));
  }

  // ---- words -------------------------------------------------------------------------------------

  /** Puts the facts into a line: "the Celtics" gets its capital at the start of a sentence, and "a 8" becomes "an 8". */
  function fill(text, vars) {
    return text
      .replace(/\{(\w+)\}/g, (m, key) => (vars[key] == null || vars[key] === '' ? m : String(vars[key])))
      .replace(/\b([Aa]) (?=(?:8|11|18|8\d)\b)/g, '$1n ')
      .replace(/(^|[.!?] )([a-z])/g, (m, gap, letter) => gap + letter.toUpperCase());
  }

  const whole = text => !/\{\w+\}/.test(text);

  /** One way of asking that fits the facts and has not been used lately. `pools` go from best to worst. */
  function phrase(topic, pools, vars, press) {
    const ready = pools.flatMap(([id, list]) => (list || []).map((q, i) => ({ id: `${topic}:${id}${i}`, text: fill(q, vars), pool: id }))).filter(x => whole(x.text));
    // Once all of them have been heard, the one used longest ago comes round again.
    const age = x => { const i = press.phrasings.indexOf(x.id); return i < 0 ? 999 : i; };
    const pick = ready.slice().sort((a, b) => age(b) - age(a))[0];
    press.phrasings = [pick.id, ...press.phrasings.filter(id => id !== pick.id)].slice(0, PHRASINGS_KEPT);
    return pick.text;
  }

  /** What you said, short enough to be quoted back. */
  function quotable(text) {
    const parts = text.match(/[^.!?]+[.!?]+/g) || [text];
    let out = parts[0].trim();
    if (parts[1] && out.length + parts[1].length <= 72) out += parts[1];
    return out.replace(/[.]$/, '').trim();
  }

  function toQuestion(spec, journalist, source, press, extra = {}) {
    let answers = GM.data.PRESS.ANSWERS.map(id => ({
      id,
      label: GM.data.PRESS.ANSWER_LABELS[id],
      text: id === 'evasive' ? GM.data.PRESS.NO_COMMENT : fill(source.a[id], spec.vars)
    }));
    if (GM.dialogueEngine && GM.dialogueEngine.pressOptions) {
      const count = extra.followUp ? 4 : 5;
      answers = GM.dialogueEngine.pressOptions(answers, spec.vars, { count, seed: `${spec.topic}:${journalist.id}:${press.history.length}` });
    }
    // Somebody who likes you asks nicely, and somebody who does not never does.
    const sharp = journalist.relation < 40 || (journalist.relation < 62 && (GM.data.PRESS.JOURNALIST_STYLES[journalist.style] || { bite: 1 }).bite >= 1);
    const pools = typeof source.q === 'string' ? [['', [source.q, ...(source.also || [])]]] : sharp ? [['s', source.q.sharp], ['f', source.q.soft]] : [['f', source.q.soft], ['s', source.q.sharp]];
    return { topic: spec.topic, row: spec.row || null, playerId: spec.playerId || null, vars: spec.vars, journalistId: journalist.id, text: phrase(spec.topic, pools, spec.vars, press), answers, page: 0, ...extra };
  }

  function mood(state) {
    const run = GM.interviews.streak(ensurePress(state).results.filter(r => r.season === state.season));
    return run.n ? (run.won ? 1 : -1) * Math.min(1, run.n / 5) : 0;
  }

  /** Keeps your words, so a reporter can bring them back tonight or in three weeks. */
  function remember(state, conf, question, tone, text) {
    if (tone === 'evasive' || question.followUp) return;
    const press = ensurePress(state);
    press.said.unshift({ slot: conf.slot, key: conf.key, season: state.season, day: state.dayOfYear || 0, tone, text: quotable(text) });
    press.said.length = Math.min(press.said.length, SAID_MAX);
  }

  function note(state, entry) {
    const press = ensurePress(state);
    press.history.unshift({ season: state.season, day: state.dayOfYear, delegated: false, ...entry });
    press.history.length = Math.min(press.history.length, HISTORY_MAX);
  }

  // ---- what an answer does -----------------------------------------------------------------------

  // Opinions are harder to move the further they already are from the middle, so a good talker still has to win games.
  const room = (value, delta) => clamp((delta > 0 ? 99 - value : value) / 60, 0, 1);
  const chanceRound = x => Math.trunc(x) + (Math.random() < Math.abs(x % 1) ? Math.sign(x) : 0);

  /** Applies an answer to fans, media, owner and squad, and returns what really changed. */
  function apply(state, effect, scale = 1, { except = null } = {}) {
    const team = GM.core.getUserTeam();
    const move = (host, key, delta, base) => {
      const now = host[key] == null ? base : host[key];
      const next = clamp(now + chanceRound(delta * scale * room(now, delta)), 1, 99);
      host[key] = next;
      return next - now;
    };
    const done = {
      fan: move(state, 'fanApproval', effect.fan, 60),
      media: move(state, 'mediaRep', effect.media, 60),
      board: move(team, 'ownerPatience', effect.board, 70),
      squad: chanceRound(effect.squad * scale)
    };
    if (done.squad) {
      GM.core.getTeamPlayers(team.id, 'NBA').forEach(p => {
        if (p.id !== except) p.morale = clamp((p.morale || 75) + chanceRound(done.squad * room(p.morale || 75, done.squad) * (done.squad < 0 ? 0.6 : 1)), 1, 100);
      });
    }
    return done;
  }

  // What an answer does before the reporter, the player and repetition change it.
  function baseEffect(answer, topic, moodNow) {
    const bad = moodNow < 0 || ['result_loss', 'streak_loss', 'star_slump', 'chemistry_low', 'board', 'money'].includes(familyOf(topic));
    switch (answer) {
      case 'confident': return bad ? { fan: 1, media: -1, board: -1, squad: 2 } : { fan: 3, media: 1, board: 1, squad: 2 };
      case 'calm': return { fan: 0, media: 2, board: 2, squad: 1 };
      case 'accountable': return bad ? { fan: 2, media: 3, board: 1, squad: 2 } : { fan: 1, media: 1, board: 0, squad: 1 };
      case 'demanding': return bad ? { fan: 2, media: 1, board: 1, squad: -1 } : { fan: 0, media: 1, board: 1, squad: 0 };
      default: return { fan: -1, media: -3, board: 0, squad: 0 };
    }
  }

  /** What the reporter who asked makes of you after this answer. Each kind likes to hear something else. */
  function impress(state, journalist, question, answer, moodNow, stale) {
    const { TASTE } = GM.data.PRESS;
    let by = TASTE[journalist.style][answer];
    // Big words while you are losing please nobody but the tabloids.
    if (answer === 'confident' && moodNow < 0 && journalist.style !== 'tabloid') by -= 2;
    if (stale > 0.2 && by > 0) by -= 1;
    const whys = answer === 'evasive' ? 'You dodged their question' : by > 0 ? { confident: 'You gave them a headline', calm: 'You gave them a straight answer', accountable: 'You took responsibility', demanding: 'You spoke your mind' }[answer]
      : { confident: 'You talked big', calm: 'You gave them nothing to print', accountable: 'You gave them nothing to print', demanding: 'You blamed your players' }[answer];
    GM.bonds.move('reporter', journalist, by * 1.4, by ? whys : '');
    // The others in the room hear a dodge too.
    if (answer === 'evasive') ensurePress(state).journalists.filter(j => j !== journalist).forEach(j => GM.bonds.move('reporter', j, -1));
    return { id: journalist.id, name: journalist.name, by };
  }

  /** Your own people hear what you say as well: the squad, the staff and the owner. */
  function ripple(state, question, answer, effect) {
    if (effect.squad) GM.core.getTeamPlayers(state.userTeamId, 'NBA').filter(p => p.id !== question.playerId).forEach(p => GM.bonds.move('player', p, Math.sign(effect.squad) * 0.35));
    const family = familyOf(question.topic);
    if (answer === 'accountable' && ['result_loss', 'streak_loss'].includes(family)) GM.bonds.allStaff(1.5, 'You took the blame for a defeat');
    const upstairs = { money: { demanding: -1, accountable: 3, calm: 2 }, board: { calm: 4, accountable: 3, demanding: -6 } }[family];
    if (upstairs && upstairs[answer]) GM.bonds.boss(upstairs[answer], upstairs[answer] > 0 ? 'You spoke well of the club' : 'You complained about the club in public');
    else if (effect.board) GM.bonds.boss(Math.sign(effect.board), '');
  }

  // Dodging a question makes the next reporter keener on it. A calm answer closes the subject.
  function warm(press, row, answer) {
    if (!row) return;
    press.heat[row] = clamp((press.heat[row] || 0) + ({ evasive: 55, calm: -25, accountable: -15 }[answer] || 0), -40, 90);
  }

  // ---- the player beside you ---------------------------------------------------------------------

  const { lineWords, shotWords } = GM.interviews;

  /** Who could sit with you, and why. The first one is who the media would like to hear from. */
  function seatOptions(state, type) {
    const press = ensurePress(state);
    const roster = GM.core.getTeamPlayers(state.userTeamId, 'NBA').filter(p => !p.injury).sort((a, b) => b.overall - a.overall);
    const out = [];
    const add = (p, why, story) => { if (p && p.teamId === state.userTeamId && !out.some(o => o.id === p.id)) out.push({ id: p.id, name: p.name, why, story }); };
    const post = slotOf(type) === 'pressPost';
    const g = post && press.lastGame && press.lastGame.season === state.season ? press.lastGame : null;
    if (g) {
      if (g.best) add(GM.core.findPlayerById(g.best.id), `Had ${lineWords(g.best)}`, g.won || g.best.pts >= 24 ? 'p_big_night' : 'p_after_loss');
      if (g.cold) add(GM.core.findPlayerById(g.cold.id), `Finished with ${shotWords(g.cold)}`, 'p_bad_night');
    }
    const next = post ? null : GM.interviews.nextGame(state);
    if (next) {
      const mine = roster.slice(0, 10);
      const home = !next.home && mine.find(p => GM.story.homeClub(p) === next.oppId);
      const back = mine.find(p => GM.story.formerClubs(p).includes(next.oppId));
      if (home) add(home, `Grew up in ${GM.story.of(home).town.split(',')[0]}`, 'p_home');
      if (back) add(back, `Used to play for the ${GM.core.nickname(next.opp)}`, 'p_old_club');
    }
    if (next && next.oppStar) add(roster.find(p => p.pos === next.oppStar.pos) || roster[0], `Likely to guard ${next.oppStar.name}`, 'p_matchup');
    const quoted = press.history.find(h => !h.player && h.playerId && h.season === state.season && h.answer === 'demanding');
    if (quoted) add(GM.core.findPlayerById(quoted.playerId), 'You called them out in public', 'p_coach_said');
    const expiring = roster.slice(0, 7).find(p => p.contractYears === 1 && p.overall >= 72);
    if (expiring) add(expiring, 'In the last year of the deal', 'p_contract');
    if (g || next) add(roster[0], 'Your best player', !g ? 'p_matchup' : g.won ? 'p_big_night' : 'p_after_loss');
    return out.slice(0, 4);
  }

  /** Whether the media ask for a player this time. They do not always. */
  function mediaWantsPlayer(state, type) {
    if (type === 'general' || !seatOptions(state, type).length) return false;
    const press = ensurePress(state);
    const post = slotOf(type) === 'pressPost';
    const g = press.lastGame;
    const story = post ? press.pending && press.pending.big || (g && g.best && g.best.pts >= 30) : press.pre && press.pre.big;
    const key = post ? press.pending && press.pending.key : press.pre && press.pre.key;
    return (hash(`${key}:${type}`) % 100) / 100 < (story ? 0.7 : 0.35);
  }

  function playerQuestion(state, seat, journalist, ctx, used) {
    const p = GM.core.findPlayerById(seat.id);
    const topics = agenda().PLAYER_TOPICS;
    const g = ctx.game;
    const quoted = ctx.press.history.find(h => !h.player && h.playerId === seat.id && h.season === state.season && h.answer !== 'evasive');
    const line = g && g.best && g.best.id === seat.id ? g.best : g && g.cold && g.cold.id === seat.id ? g.cold : null;
    const vars = {
      player: p.name.split(' ').slice(1).join(' ') || p.name,
      line: line ? lineWords(line) : null,
      fg: line ? shotWords(line) : null,
      said: quoted ? quotable(quoted.text) : null,
      opp: ctx.next ? `the ${GM.core.nickname(ctx.next.opp)}` : null,
      oppPlayer: ctx.next && ctx.next.oppStar ? ctx.next.oppStar.name : null,
      town: GM.story.of(p).town.split(',')[0]
    };
    // Each player gets to tell their own story once a season.
    const untold = ctx.next && p.story.told !== state.season;
    const order = [seat.story, quoted && 'p_coach_said', g && !g.won && 'p_after_loss', untold && 'p_story'].filter(t => t && topics[t] && !used.includes(t) && topics[t].q.some(q => whole(fill(q, vars))));
    if (!order.length) return null;
    used.push(order[0]);
    if (order[0] === 'p_story') p.story.told = state.season;
    return { topic: order[0], row: null, player: true, playerId: seat.id, vars, journalistId: journalist.id, text: phrase(order[0], [['p', topics[order[0]].q]], vars, ctx.press), answers: [] };
  }

  function playerReaction(state, question, answer, seatId) {
    if (!question.playerId || answer === 'evasive') return null;
    const player = state.players.find(p => p.id === question.playerId);
    if (!player || player.teamId !== state.userTeamId) return null;
    const traits = player.personality || {};
    const temper = Number.isFinite(traits.temperament) ? traits.temperament : 10;
    const pro = Number.isFinite(traits.professionalism) ? traits.professionalism : 10;
    const seated = seatId === player.id;
    const swing = { confident: 4, calm: 1, accountable: 3, demanding: pro >= 14 ? 2 : temper <= 7 ? -6 : -3 }[answer] * (seated ? 1.5 : 1);
    player.morale = clamp((player.morale || 75) + Math.round(swing), 1, 100);
    // What you say about a player in public changes how much they trust you, and so how they talk.
    GM.bonds.move('player', player, swing * 0.8, swing > 0 ? 'You backed them in public' : 'You called them out in public');
    const trust = GM.playerVoice.treatment(state, player, answer, { seated });
    return { id: player.id, name: player.name, swing: Math.round(swing), trust, seated };
  }

  // ---- the sit-down ------------------------------------------------------------------------------

  function startConference(typeOverride, { seatId = null } = {}) {
    const state = GM.core.getState();
    const press = ensurePress(state);
    const type = typeOverride || (invitation(state) || {}).type || 'general';
    const slot = slotOf(type);
    const ctx = GM.interviews.gather(state, slot, { type });
    const pickJ = i => press.journalists[(i + (state.dayOfYear || 0)) % press.journalists.length];
    const questions = choose(ctx, type === 'crisis' ? 4 : matrix().SLOTS[slot].questions)
      .map((spec, i) => toQuestion(spec, pickJ(i), sourceOf(spec.topic), press));
    const seat = seatId ? seatOptions(state, type).find(o => o.id === seatId) || null : null;
    if (seat) {
      // The player takes the second question, and one more near the end.
      const used = [];
      const first = playerQuestion(state, seat, pickJ(1), ctx, used);
      if (first) questions.splice(1, 0, first);
      const second = questions.length >= 4 ? playerQuestion(state, seat, pickJ(3), ctx, used) : null;
      if (second) questions.splice(questions.length - 1, 0, second);
    }
    const offer = invitation(state);
    return {
      type,
      slot,
      key: ctx.game ? ctx.game.key : ctx.next ? ctx.next.key : null,
      label: TYPE_LABELS[type],
      big: !!(offer && offer.slot === slot && offer.big),
      questions,
      index: 0,
      log: [],
      totals: { fan: 0, media: 0, board: 0, squad: 0 },
      done: false,
      seatId: seat ? seat.id : null,
      ctx: { won: ctx.game ? ctx.game.won : null, pregame: slot === 'pressPre' }
    };
  }

  // A routine interview on game 37 does not move opinions like one in the playoffs.
  const weightOf = conf => (conf.big ? 1 : 0.45);

  /** A player answers in their own voice. Nobody picks it for them. */
  function speak(state, conf, question, bank, rand) {
    const press = ensurePress(state);
    const p = GM.core.findPlayerById(question.playerId);
    const g = conf.facts || press.lastGame;
    const line = conf.ctx.pregame || !g ? null : g.best && g.best.id === p.id ? g.best : g.cold && g.cold.id === p.id ? g.cold : null;
    const night = line && line.expected ? clamp((line.pts - line.expected) / Math.max(6, line.expected), -1, 1) : line && line === g.best ? 0.6 : 0;
    // Your answer just before, if it was on the same player or the same game.
    const prev = conf.log[conf.log.length - 1];
    const ctx = { won: conf.ctx.won, pregame: conf.ctx.pregame, night, topic: question.topic, gmTone: prev && !prev.player ? prev.tone : null };
    const pick = GM.playerVoice.chooseTone(state, p, ctx, rand);
    const lines = bank[pick.tone];
    const text = question.topic === 'p_story' ? GM.story.quote(p) : lines[(p.voice.n + (state.dayOfYear || 0)) % lines.length];
    const { effect: raw, clash: against } = GM.playerVoice.answerEffect(state, p, pick.tone, ctx);
    // Somebody telling their own life story does not contradict anybody.
    const clash = against && question.topic !== 'p_story';
    GM.playerVoice.learnFromAnswer(state, p, pick.tone, ctx, raw);
    const effect = apply(state, raw, weightOf(conf), { except: p.id });
    Object.keys(conf.totals).forEach(key => { conf.totals[key] += effect[key]; });
    note(state, { topic: question.topic, answer: pick.tone, text, player: p.id });
    const entry = {
      question: question.text,
      answer: text,
      player: { id: p.id, name: p.name, tone: pick.tone, label: agenda().PLAYER_TONE_LABELS[pick.tone], learned: pick.learned, priorTone: pick.priorTone, headUsed: pick.headUsed, trust: p.voice.trust },
      clash,
      effect,
      tone: pick.tone
    };
    conf.log.push(entry);
    conf.index += 1;
    return entry;
  }

  /** The seated player takes the question on screen. */
  function answerPlayer(conf, rand = Math.random) {
    const state = GM.core.getState();
    const question = conf.questions[conf.index];
    const entry = speak(state, conf, question, agenda().PLAYER_TOPICS[question.topic].a, rand);
    if (conf.index >= conf.questions.length) finish(state, conf, false);
    return entry;
  }

  // Subjects you hold a view on. Changing your mind about one of these is news; two takes on two different games are not.
  const STANCES = ['deadline', 'youth', 'star_form', 'star_slump', 'board', 'outlook', 'expiring', 'playoff_race', 'money', 'promise', 'draft', 'chemistry_low', 'streak_win', 'streak_loss', 'new_face', 'wants_out'];
  const pushes = tone => tone === 'confident' || tone === 'demanding';

  /** One follow-up at most in an interview: on a change of mind, or on an answer they have heard too often. */
  function followUpFor(state, conf, question, answer, prediction) {
    if (answer === 'evasive' || conf.questions.some(q => q.followUp)) return null;
    const press = ensurePress(state);
    const journalist = press.journalists.find(j => j.id === question.journalistId);
    const style = GM.data.PRESS.JOURNALIST_STYLES[journalist.style];
    const past = STANCES.includes(question.topic) && press.history.slice(conf.log.length).find(h => h.season === state.season && !h.followUp && !h.delegated && h.topic === question.topic && (h.playerId || null) === question.playerId && h.answer !== 'evasive' && pushes(h.answer) !== pushes(answer) && (state.dayOfYear || 0) - (h.day || 0) >= 3);
    const spec = { topic: question.topic, playerId: null };
    if (past && Math.random() < style.followUp + 0.2) {
      return toQuestion({ ...spec, vars: { past: past.text } }, journalist, GM.data.PRESS.FOLLOW_UPS.contradiction, press, { followUp: 'contradiction' });
    }
    if (prediction.answer === answer && prediction.confidence >= 0.5 && Math.random() < style.followUp) {
      return toQuestion({ ...spec, vars: {} }, journalist, GM.data.PRESS.FOLLOW_UPS.habit, press, { followUp: 'habit' });
    }
    return null;
  }

  function answerQuestion(conf, answerId, { delegated = false, save = true } = {}) {
    const state = GM.core.getState();
    const press = ensurePress(state);
    const question = conf.questions[conf.index];
    if (question && question.player && !conf.done) return answerPlayer(conf);
    const chosen = question && question.answers.find(a => a.id === answerId);
    if (!chosen || conf.done) return null;

    const subDef = GM.data.DIALOGUE_BANK?.SUB_TONES?.[answerId];
    const baseTone = subDef ? subDef.base : answerId;
    const journalist = press.journalists.find(j => j.id === question.journalistId);
    const style = GM.data.PRESS.JOURNALIST_STYLES[journalist.style];
    const ids = topicIds();
    const answers = GM.data.PRESS.ANSWERS;
    const moodNow = mood(state);
    const topicIdx = ids.indexOf(familyOf(question.topic));
    const prediction = GM.neural.predictAnswer(answers, topicIdx, ids.length, moodNow);
    const raw = subDef ? { ...subDef.effect } : baseEffect(baseTone, question.topic, moodNow);

    // Reporters who see an answer coming give it less space. Hostile ones make bad answers worse.
    const stale = prediction.answer === baseTone ? clamp((prediction.confidence - 0.4) * 1.4, 0, 0.7) : 0;
    const warmth = (journalist.relation - 50) / 100;
    Object.keys(raw).forEach(key => {
      const v = raw[key];
      raw[key] = v > 0 ? v * (1 - stale) * (1 + warmth) : v * style.bite * (1 - warmth);
    });
    const effect = apply(state, raw, weightOf(conf) * (delegated ? 0.5 : 1));
    const reporter = delegated ? null : impress(state, journalist, question, baseTone, moodNow, stale);
    const reaction = question.row === 'target' && !delegated ? GM.targets.heard(state, question.playerId, baseTone) : playerReaction(state, question, baseTone, conf.seatId);
    Object.keys(conf.totals).forEach(key => { conf.totals[key] += effect[key]; });

    note(state, { topic: question.topic, answer: baseTone, text: chosen.text, delegated, playerId: question.playerId || null, ...(question.followUp ? { followUp: true } : {}) });
    warm(press, question.row, baseTone);
    const entry = { question: question.text, answer: chosen.text, reaction, effect, stale: stale > 0.2, tone: answerId, reporter };
    conf.log.push(entry);
    if (!delegated) ripple(state, question, baseTone, effect);

    if (!delegated) {
      remember(state, conf, question, baseTone, chosen.text);
      GM.neural.learnAnswer(answers, topicIdx, ids.length, moodNow, baseTone);
      const net = raw.fan + raw.media + raw.board + raw.squad;
      GM.playLog.record({ kind: 'press', choice: baseTone, ok: net === 0 ? null : net > 0 });
      const next = followUpFor(state, conf, question, baseTone, prediction);
      if (next) conf.questions.splice(conf.index + 1, 0, next);
    }
    conf.index += 1;
    if (conf.index >= conf.questions.length) finish(state, conf, delegated, save);
    return entry;
  }

  /** Marks a sit-down as dealt with, whoever dealt with it. */
  function closeSlot(state, slot, key) {
    const press = ensurePress(state);
    if (slot === 'pressPost') press.pending = null;
    else if (press.pre && press.pre.key === key) press.pre.status = 'done';
    else if (!key) press.quiet = quietKey(state);
  }

  function finish(state, conf, delegated, save = true) {
    const press = ensurePress(state);
    conf.done = true;
    closeSlot(state, conf.slot, conf.key);
    const total = Object.values(conf.totals).reduce((a, b) => a + b, 0);
    const team = GM.core.getUserTeam();
    const last = press.history.find(h => !h.player) || press.history[0];
    state.lastInterview = { tone: last.answer, day: state.dayOfYear, fanApproval: state.fanApproval, mediaRep: state.mediaRep };
    // The papers run a line they have not printed lately. With nothing new to quote there is no story.
    const printed = state.socials.filter(s => s.author === 'Press Pool').map(s => s.title);
    const clash = conf.log.find(l => l.clash);
    const quote = [last.text, ...conf.log.filter(l => !l.player).map(l => l.answer)].find(text => text !== GM.data.PRESS.NO_COMMENT && !printed.some(t => t.includes(text)));
    conf.headline = clash ? `${GM.core.nickname(team)} mixed messages: ${clash.player.name} says "${clash.answer}"` : `${GM.core.nickname(team)} ${delegated ? 'assistant' : 'coach'}: "${quote || last.text}"`;
    conf.coverage = total > 2 ? 'The coverage was warm.' : total < -2 ? 'The coverage was harsh.' : 'The coverage was even-handed.';
    if (quote) GM.core.pushSocial({ type: 'mail', author: 'Press Pool', tag: 'QUOTED', title: conf.headline, body: conf.coverage });
    if (!delegated) GM.fans.talked(state, { quote, answer: conf.log.find(l => l.answer === quote)?.tone || last.answer, liked: conf.totals.fan, after: conf.slot === 'pressPost' });
    if (save) GM.core.saveState();
  }

  // An assistant answers instead. Better ones pick better answers, and the effects are halved.
  function delegate({ save = true } = {}) {
    const state = GM.core.getState();
    const conf = startConference();
    const rating = GM.staff.voice(GM.core.getUserTeam(), 'assistantOffense').rating;
    while (!conf.done) {
      const good = Math.random() < clamp((rating - 60) / 35, 0.2, 0.95);
      answerQuestion(conf, good ? (mood(state) < 0 ? 'accountable' : 'calm') : (Math.random() < 0.5 ? 'demanding' : 'evasive'), { delegated: true, save });
    }
    const speaker = GM.staff.voice(GM.core.getUserTeam(), 'assistantOffense');
    if (speaker.id) GM.bonds.move('staff', speaker, 2, 'You let them speak for the club');
    GM.interviews.ensurePress(state).journalists.forEach(j => GM.bonds.move('reporter', j, -1, 'You sent an assistant'));
    return conf;
  }

  /** What turning the reporters away costs. Nobody minds on an ordinary night when you have already talked on the floor. */
  function skipCost(state) {
    const inv = invitation(state);
    if (!inv) return 0;
    if (inv.big) return 3;
    const press = ensurePress(state);
    return inv.slot === 'pressPre' || (press.aired.key === inv.key && press.aired.tvPost) ? 0 : 1;
  }

  function skip(state = GM.core.getState()) {
    const inv = invitation(state);
    if (!inv) return false;
    const cost = skipCost(state);
    const press = ensurePress(state);
    closeSlot(state, inv.slot, inv.key || null);
    if (cost) {
      state.mediaRep = clamp(state.mediaRep - cost, 1, 99);
      press.journalists.forEach(j => GM.bonds.move('reporter', j, -cost * 1.5, 'You turned them away'));
    }
    GM.core.saveState();
    return true;
  }

  // ---- on air ------------------------------------------------------------------------------------

  /** Whether the television crew still wants you for this moment of this game. */
  function onAirDue(state, slot) {
    const { aired } = ensurePress(state);
    const key = GM.interviews.gameKey(state);
    return !!key && (aired.key !== key || !aired[slot]);
  }

  /** The crew has had its moment, whether you talked or walked past. */
  function markAired(state, slot, talked) {
    const press = ensurePress(state);
    const key = GM.interviews.gameKey(state);
    if (press.aired.key !== key) press.aired = { key };
    press.aired[slot] = talked ? 1 : -1;
  }

  /** The question for a player before the tip, or null on a night they leave the players alone. */
  function pregameGuest(state, ctx) {
    if ((hash(`${ctx.next && ctx.next.key}:guest`) % 100) >= 50) return null;
    // Whoever sat beside you this afternoon has already talked.
    const talked = ctx.press.history.filter(h => h.player && h.season === state.season && h.day === state.dayOfYear).map(h => h.player);
    const seat = seatOptions(state, 'prematch').find(o => !talked.includes(o.id));
    return seat ? playerQuestion(state, seat, { id: null }, ctx, []) : null;
  }

  /** A television interview from the game being played. `match` is the match object. */
  function startTv(slot, match) {
    const state = GM.core.getState();
    const press = ensurePress(state);
    const { SLOTS, TV, TV_STAR, TV_LABELS, TV_LINES } = matrix();
    const pre = slot === 'tvPre';
    const ctx = GM.interviews.gather(state, slot, { match: pre ? null : match });
    const facts = pre ? null : GM.interviews.matchFacts(state, match);
    // On some nights one of your players comes over before the tip, and you get one question less.
    const guest = pre ? pregameGuest(state, ctx) : null;
    const questions = choose(ctx, SLOTS[slot].questions - (guest ? 1 : 0)).map(spec => ({
      topic: spec.topic,
      row: spec.row,
      playerId: spec.playerId || null,
      vars: spec.vars,
      text: phrase(spec.topic, [spec.away && TV[spec.topic].away ? ['a', TV[spec.topic].away] : ['q', TV[spec.topic].q]], spec.vars, press),
      answers: GM.dialogueEngine && GM.dialogueEngine.tvOptions
        ? GM.dialogueEngine.tvOptions(Object.entries(TV[spec.topic].a).map(([id, a]) => ({ id, label: TV_LABELS[id], text: fill(a, spec.vars) })), spec.vars, { count: pre ? 4 : 5, seed: `${slot}:${spec.topic}:${press.history.length}` })
        : Object.entries(TV[spec.topic].a).map(([id, a]) => ({ id, label: TV_LABELS[id], text: fill(a, spec.vars) })),
      page: 0
    }));
    // After a win the player of the game goes first, if it is one of yours.
    const star = slot === 'tvPost' && facts.won && facts.star && GM.core.findPlayerById(facts.star);
    const own = star && star.teamId === state.userTeamId ? star : guest && GM.core.findPlayerById(guest.playerId);
    if (guest) questions.unshift(guest);
    else if (own) {
      const b = match.box[own.id];
      const vars = { player: own.name.split(' ')[0], line: lineWords({ pts: b.pts, reb: b.oreb + b.dreb, ast: b.ast }) };
      questions.unshift({ topic: 'p_big_night', row: null, player: true, playerId: own.id, vars, text: phrase('tv_star', [['q', TV_STAR.q]], vars, press), answers: [] });
      // The coach is not asked about the same player straight after.
      const again = questions.findIndex((q, i) => i > 0 && q.row === 'star_night' && q.playerId === own.id);
      if (again > 0) questions.splice(again, 1);
    }
    const team = GM.core.getUserTeam();
    const venue = facts || GM.interviews.nextGame(state);
    const { name } = GM.core.coachPerson(state);
    const say = { coach: name && name !== 'You' ? name : `the ${GM.core.nickname(team)} coach`, star: own && own.name, city: venue.home ? team.city : GM.core.getTeam(venue.oppId).city };
    const lines = TV_LINES[slot];
    const pick = list => fill(list[hash(`${GM.interviews.gameKey(state)}${slot}`) % list.length], say);
    return {
      slot,
      tv: true,
      key: GM.interviews.gameKey(state),
      label: SLOTS[slot].label,
      facts,
      star: own ? own.id : null,
      reporter: tvReporter(state),
      open: pick(own ? lines.openStar : lines.open),
      close: pick(lines.close),
      big: !!(venue && venue.isPlayoff),
      questions,
      index: 0,
      log: [],
      totals: { fan: 0, media: 0, board: 0, squad: 0 },
      done: false,
      ctx: { won: facts && facts.over ? facts.won : null, pregame: pre }
    };
  }

  /** Your answer goes out live. For the player's question there is nothing to choose. */
  function answerTv(conf, answerId, rand = Math.random) {
    const state = GM.core.getState();
    const press = ensurePress(state);
    const question = conf.questions[conf.index];
    if (conf.done || !question) return null;
    let entry;
    if (question.player) entry = speak(state, conf, question, conf.slot === 'tvPre' ? agenda().PLAYER_TOPICS[question.topic].a : matrix().TV_STAR.a, rand);
    else {
      const chosen = question.answers.find(a => a.id === answerId);
      if (!chosen) return null;
      const subDef = GM.data.DIALOGUE_BANK?.SUB_TONES?.[answerId];
      const baseTone = subDef ? subDef.base : answerId;
      const behind = conf.facts ? conf.facts.us < conf.facts.them : mood(state) < 0;
      const raw = subDef ? { ...subDef.effect } : ({
        calm: { fan: 0, media: 1, board: 0, squad: 0 },
        confident: behind ? { fan: 1, media: -1, board: 0, squad: 1 } : { fan: 2, media: 0, board: 0, squad: 1 },
        demanding: behind ? { fan: 2, media: 1, board: 0, squad: -0.5 } : { fan: 0, media: 1, board: 0, squad: -0.5 }
      }[baseTone] || { fan: 0, media: 1, board: 0, squad: 0 });
      const effect = apply(state, raw, weightOf(conf) * 0.8);
      Object.keys(conf.totals).forEach(key => { conf.totals[key] += effect[key]; });
      const p = question.playerId && GM.core.findPlayerById(question.playerId);
      const trust = p && p.teamId === state.userTeamId ? GM.playerVoice.treatment(state, p, baseTone) : 0;
      if (trust) GM.bonds.move('player', p, trust * 0.8, trust > 0 ? 'You backed them on television' : 'You called them out on television');
      note(state, { topic: question.topic, answer: baseTone, text: chosen.text, playerId: question.playerId });
      remember(state, conf, question, baseTone, chosen.text);
      warm(press, question.row, baseTone);
      const net = raw.fan + raw.media + raw.squad;
      GM.playLog.record({ kind: 'press', choice: baseTone, ok: net === 0 ? null : net > 0 });
      entry = { question: question.text, answer: chosen.text, effect, tone: answerId, trust, about: p ? p.name : null };
      conf.log.push(entry);
      conf.index += 1;
    }
    if (conf.index >= conf.questions.length) {
      conf.done = true;
      const mine = conf.log.filter(l => !l.player);
      const said = mine[mine.length - 1];
      // At halftime everyone is watching the game.
      if (said && conf.slot !== 'tvHalf') GM.fans.talked(state, { quote: said.answer, answer: said.tone, liked: conf.totals.fan, after: conf.slot === 'tvPost' });
      GM.core.saveState();
    }
    return entry;
  }

  /** Refreshes the selectable answer phrasings and rotates in fresh sub-stances. */
  function cycleAnswers(question, page = 1, isTv = false) {
    if (!question || !GM.dialogueEngine) return question;
    question.page = page;
    const baseIds = isTv ? ['calm', 'confident', 'demanding'] : GM.data.PRESS.ANSWERS;
    const labels = isTv ? matrix().TV_LABELS : GM.data.PRESS.ANSWER_LABELS;
    const base = baseIds.map(id => {
      const old = (question.answers || []).find(a => a.id === id);
      return { id, label: (old && old.label) || labels[id] || id, text: (old && old.text) || '' };
    });
    question.answers = isTv
      ? GM.dialogueEngine.tvOptions(base, question.vars, { count: 4, page, seed: `${question.topic}:${question.journalistId || 'tv'}` })
      : GM.dialogueEngine.pressOptions(base, question.vars, { count: question.followUp ? 4 : 5, page, seed: `${question.topic}:${question.journalistId || 'pr'}` });
    return question;
  }

  Object.assign(GM.interviews, {
    TYPE_LABELS,
    ensurePress,
    frontRow,
    tvReporter,
    pregame,
    beginNight,
    enterArena,
    settle,
    invitation,
    gameDay,
    noteResult,
    maybeInvite,
    heat,
    board,
    seatOptions,
    mediaWantsPlayer,
    startConference,
    answerQuestion,
    answerPlayer,
    delegate,
    skip,
    skipCost,
    onAirDue,
    markAired,
    startTv,
    answerTv,
    cycleAnswers
  });
})(window.GM = window.GM || {});
