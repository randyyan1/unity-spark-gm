(function (GM) {
  'use strict';

  GM.core = GM.core || {};

  // The fans' group chat. Something happens at your club, and the people in FAN_CAST text each other about it.
  // Only who said which line is saved, with the names the lines need, so a chat costs about 250 characters.

  const STANCES = { u: 'up', m: 'mid', d: 'down' };
  const REPLIES = { b: 'back', s: 'same', r: 'retort' };
  // Chats kept per group. Games and quotes come every day, so they make way sooner than trades do.
  const GROUPS = { win: 'game', loss: 'game', talk: 'talk', buzz: 'buzz', eve: 'eve' };
  const KEEP = { game: 14, talk: 6, buzz: 3, eve: 2, topic: 6, news: 32 };
  // The order of a day in the list: what matters most is on top.
  const ORDER = ['news', 'game', 'talk', 'buzz', 'eve', 'topic'];
  const STAR = 86;

  const groupOf = kind => GROUPS[kind] || (kind.startsWith('t_') ? 'topic' : 'news');
  const { clamp } = GM.core;
  const chance = p => Math.random() < p;

  function squad(state) {
    return state.players.filter(p => p.teamId === state.userTeamId && p.league === 'NBA').sort((a, b) => b.overall - a.overall);
  }

  /** Makes the chat of a new career, of an older save, or of a club you just moved to. */
  function ensure(state) {
    if (state.fanTalk && state.fanTalk.team === state.userTeamId) return state.fanTalk;
    const team = GM.core.clubOf(state);
    const moved = !!state.fanTalk;
    state.fanTalk = { team: team.id, chats: [], at: {}, run: [state.season, 0], price: team.ticketPrice || null, seen: '' };
    // Fan posts lived among the mail before they had a chat of their own.
    state.socials = (state.socials || []).filter(s => s.type !== 'fan');
    if (moved || !state.gamesPlayed) react(state, 'start', { title: `You take over the ${GM.core.nickname(team)}`, tone: 0, size: 9 });
    else buzz(state);
    // So the place is alive on the first day.
    topic(state);
    topic(state);
    return state.fanTalk;
  }

  // ---- picking lines ----------------------------------------------------------------------------

  const split = line => {
    const cut = line.indexOf('|');
    return cut < 0 ? [[], line] : [line.slice(0, cut).split(','), line.slice(cut + 1)];
  };
  const wordsIn = text => [...text.matchAll(/\{(\w+)\}/g)].map(m => m[1]);

  /** True when everything a line says is known and everything it takes for granted is so. */
  function fits(line, vars, on) {
    const [needs, text] = split(line);
    return needs.every(n => (n[0] === '!' ? !(on[n.slice(1)] || vars[n.slice(1)]) : on[n] || vars[n])) && wordsIn(text).every(w => vars[w] != null);
  }

  /** The next line that fits. The place in each list is remembered, so a line returns only once the others have had their turn. */
  function nextLine(talk, bank, stance, vars, on, used, pointed) {
    const lines = GM.data.FAN_LINES[bank][STANCES[stance]];
    const key = bank + stance;
    const from = talk.at[key] ?? Math.floor(Math.random() * lines.length);
    for (let i = 0; i < lines.length; i++) {
      const at = (from + i) % lines.length;
      if (used.has(key + at) || (pointed && !lines[at].includes('|')) || !fits(lines[at], vars, on)) continue;
      used.add(key + at);
      talk.at[key] = (at + 1) % lines.length;
      return at;
    }
    return -1;
  }

  /** Someone who has not spoken yet, more often one who tends to see things this way. */
  function speaker(stance, spoken) {
    const lean = { u: 1, m: 0, d: -1 }[stance];
    const free = GM.data.FAN_CAST.map((f, i) => ({ i, w: f.lean === lean ? 5 : f.lean === -lean && lean ? 0.4 : 1.5 })).filter(x => !spoken.has(x.i));
    let roll = Math.random() * free.reduce((s, x) => s + x.w, 0);
    return (free.find(x => (roll -= x.w) < 0) || free[0]).i;
  }

  /** `tone` from -2 to 2 is how most people take it. Fans who like the way you run the club go easier on you. */
  function stanceFor(state, tone) {
    if (chance([0.1, 0.2, 0.34, 0.2, 0.1][tone + 2])) return 'm';
    return chance(clamp(0.5 + tone * 0.21 + (state.fanApproval - 60) / 320, 0.05, 0.95)) ? 'u' : 'd';
  }

  /** A saved message, "3bu5": the fan, whether it answers the one before, how they see it, and the line. */
  const read = code => {
    const [, who, bank, stance, at] = code.match(/^(\d+)([bsr]?)([umd])(\d+)$/) || [];
    return { who: Number(who), bank, stance, at: Number(at) };
  };

  /**
   * Who says what. A message can go against the one before ("b") or agree with it ("s"),
   * and whoever was contradicted sometimes comes back for more ("r").
   */
  function write(state, talk, kind, { tone, vars, on, size, host }) {
    const said = [];
    const used = new Set();
    // Whoever started the chat has had their say.
    const spoken = new Set([host]);
    let last = null;
    for (let tries = 0; said.length < size && tries < size * 4; tries++) {
      const opening = !said.length;
      const hurtPride = last && last.answer === 'b' && last.target && chance(0.45) ? last.target : null;
      const stance = hurtPride ? hurtPride.stance : opening && tone ? (tone > 0 ? 'u' : 'd') : stanceFor(state, tone);
      const answers = last && !last.answer && said.length > 1 && (last.stance !== 'm' || stance === 'm') && chance(0.4);
      const bank = hurtPride ? 'r' : answers ? (last.stance === stance ? 's' : 'b') : '';
      const who = hurtPride ? hurtPride.who : speaker(stance, spoken);
      const words = bank ? { to: GM.data.FAN_CAST[last.who].name } : vars;
      let line = opening && chance(0.6) ? nextLine(talk, kind, stance, words, on, used, true) : -1;
      if (line < 0) line = nextLine(talk, bank ? REPLIES[bank] : kind, stance, words, on, used);
      if (line < 0) continue;
      said.push(`${who}${bank}${stance}${line}`);
      spoken.add(who);
      last = { who, stance, answer: bank, target: bank === 'b' ? last : null };
    }
    return said;
  }

  /** The messages of a chat, ready to show: { name, text }. */
  function messages(chat) {
    const { FAN_CAST, FAN_LINES } = GM.data;
    const list = chat.first ? [{ name: chat.first[0], text: chat.first[1] }] : [];
    chat.say.forEach(code => {
      const { who, bank, stance, at } = read(code);
      const line = FAN_CAST[who] && FAN_LINES[REPLIES[bank] || chat.k]?.[STANCES[stance]][at];
      if (!line) return;
      const words = bank ? { to: list[list.length - 1]?.name } : chat.v;
      list.push({ name: FAN_CAST[who].name, text: split(line)[1].replace(/\{(\w+)\}/g, (m, w) => words[w] ?? '') });
    });
    return list;
  }

  // ---- chats ------------------------------------------------------------------------------------

  /**
   * Something happened and the fans talk about it.
   * `vars` are the words for the lines, `host` the fan who started it, `on` what is true about it, `lift` what it does to fan approval.
   */
  function react(state, kind, { title, note = '', tone = 0, vars = {}, on = {}, size = 9, lift = 0, first = null, host = -1 }) {
    if (state.job?.status === 'fired') return null;
    const talk = ensure(state);
    const team = GM.core.clubOf(state);
    const known = { city: team.city, nick: GM.core.nickname(team), star: squad(state)[0]?.name, record: team.w + team.l ? `${team.w}-${team.l}` : null, ...vars };
    const t = clamp(Math.round(tone), -2, 2);
    const say = write(state, talk, kind, { tone: t, vars: known, on, size, host: first ? GM.data.FAN_CAST.findIndex(f => f.name === first[0]) : host });
    // Only the words that were used are kept.
    const used = new Set(say.flatMap(code => {
      const { bank, stance, at } = read(code);
      return bank ? [] : wordsIn(GM.data.FAN_LINES[kind][STANCES[stance]][at]);
    }));
    const chat = { id: GM.core.nextId(), k: kind, day: state.dayOfYear || 1, season: state.season, tone: t, title, say, v: Object.fromEntries([...used].map(w => [w, known[w]])), unread: true };
    if (note) chat.note = note;
    if (first) chat.first = first;
    if (lift) {
      const before = state.fanApproval;
      state.fanApproval = clamp(Math.round(before + lift), 1, 99);
      if (state.fanApproval !== before) chat.lift = state.fanApproval - before;
    }
    const group = groupOf(kind);
    // Yesterday's game is old news, so it stops counting as unread.
    if (group !== 'news') talk.chats.forEach(c => { if (groupOf(c.k) === group) c.unread = false; });
    // Small talk is there to read, not to be cleared.
    if (['eve', 'topic'].includes(group)) chat.unread = false;
    const rank = c => ORDER.indexOf(groupOf(c.k));
    const later = talk.chats.findIndex(c => c.day !== chat.day || c.season !== chat.season || rank(c) >= rank(chat));
    talk.chats.splice(later < 0 ? talk.chats.length : later, 0, chat);
    let left = KEEP[group];
    talk.chats = talk.chats.filter(c => groupOf(c.k) !== group || left-- > 0);
    return chat;
  }

  const unread = state => (state.fanTalk?.chats || []).filter(c => c.unread).length;

  /** What today was about for the fans: big news first, then the game, then the rest. */
  function today(state) {
    const [top] = state.fanTalk?.chats || [];
    return top && top.day === state.dayOfYear && top.season === state.season ? top : null;
  }

  // ---- what they talk about ---------------------------------------------------------------------

  /** Every few games someone sums up the season. The network picks that post, and the others join in. */
  function buzz(state) {
    const post = GM.neural.composeSocial(state);
    const team = GM.core.clubOf(state);
    const games = team.w + team.l;
    const pct = games ? team.w / games : 0.5;
    const kid = squad(state).find(p => p.age <= 22);
    return react(state, 'buzz', {
      title: games ? `The season at ${team.w}-${team.l}` : 'The season ahead',
      tone: pct >= 0.62 ? 1 : pct <= 0.4 ? -1 : 0,
      vars: { kid: kid && kid.name },
      first: [post.author, post.body],
      size: 7
    });
  }

  /** `lines` and `oppLines` are the box scores by player. */
  function game(state, { won, us, them, home, opp, isPlayoff, lines, oppLines }) {
    const talk = ensure(state);
    if (talk.run[0] !== state.season) talk.run = [state.season, 0];
    const before = talk.run[1];
    const run = won ? Math.max(0, before) + 1 : Math.min(0, before) - 1;
    talk.run[1] = run;

    const { findPlayerById, nickname, clubOf } = GM.core;
    const team = clubOf(state);
    const margin = Math.abs(us - them);
    const [bestId, best] = GM.sim.topLine(lines) || [];
    const [rivalId, rival] = GM.sim.topLine(oppLines) || [];
    const played = Object.keys(lines).filter(id => id !== bestId).map(id => ({ p: findPlayerById(id), pts: lines[id].pts })).filter(x => x.p);
    const kid = played.filter(x => x.p.age <= 22 && x.pts >= 14).sort((a, b) => b.pts - a.pts)[0];
    const fresh = played.filter(x => x.p.arrived && x.p.arrived.season === state.season && x.pts >= 14)[0];
    const leader = squad(state)[0];
    const usual = leader ? GM.sim.perGame(leader).pts : 0;
    const quiet = leader && lines[leader.id] && leader.gp >= 5 && lines[leader.id].pts <= usual - 9;
    const pct = t => (t.w + t.l >= 10 ? t.w / (t.w + t.l) : 0.5);
    const gap = pct(opp) - pct(team);

    const on = {
      home, away: !home, playoff: isPlayoff, close: margin <= 5, blowout: margin >= 18, streaky: Math.abs(run) >= 3,
      upset: won && gap >= 0.2, favored: !won && gap <= -0.2, skid: before <= -3, big: best?.pts >= 34, mvp: best?.pts >= 40, star: best?.pts >= 24
    };
    const strong = on.blowout || on.upset || on.favored || isPlayoff || Math.abs(run) >= 5;
    react(state, won ? 'win' : 'loss', {
      title: `${won ? 'Beat' : 'Lost to'} the ${nickname(opp)} ${us}-${them}`,
      tone: won ? (strong ? 2 : 1) : strong ? -2 : on.close && gap > 0 ? 0 : -1,
      on,
      vars: {
        us, them, margin, opp: nickname(opp), streak: Math.abs(run),
        star: bestId && findPlayerById(bestId).name, pts: best && best.pts,
        ...(rival && rival.pts >= 26 ? { rival: findPlayerById(rivalId).name, rivalPts: rival.pts } : {}),
        ...(kid ? { kid: kid.p.name, kidPts: kid.pts } : {}),
        ...(fresh ? { fresh: fresh.p.name, freshPts: fresh.pts } : {}),
        ...(quiet ? { cold: leader.name, coldPts: lines[leader.id].pts } : {})
      },
      size: strong ? 14 : 10
    });
    if (best) bigNight(state, findPlayerById(bestId), best, opp, won);
    if (kid && kid.pts >= 25) bigNight(state, kid.p, lines[kid.p.id], opp, won);
    if ([5, 8, 11, 15].includes(Math.abs(run))) {
      react(state, 'streak', { title: `${Math.abs(run)} ${run > 0 ? 'wins' : 'losses'} in a row`, tone: run > 0 ? 2 : -2, on: { hot: run > 0, cold: run < 0 }, vars: { streak: Math.abs(run) }, size: 10 });
    }
  }

  /** One player's night, when it was the kind people talk about the next day. */
  function bigNight(state, p, line, opp, won) {
    const triple = line.pts >= 10 && line.reb >= 10 && line.ast >= 10;
    const young = p.age <= 22 && line.pts >= 25;
    if (!p || !(triple || young || line.pts >= 38)) return;
    // A star does this most weeks, so it takes something bigger to start the same chat again soon.
    const lately = state.fanTalk.chats.some(c => c.k === 'show' && c.season === state.season && state.dayOfYear - c.day < 10 && c.title.startsWith(p.name));
    if (lately && line.pts < 45) return;
    react(state, 'show', {
      title: `${p.name}: ${triple ? 'triple-double' : `${line.pts} points`}`,
      tone: 2,
      on: { triple, young, huge: line.pts >= 38, lostIt: !won },
      vars: { who: p.name, pts: line.pts, age: Math.floor(p.age), opp: GM.core.nickname(opp), line: GM.sim.lineText(line) },
      size: 10
    });
  }

  /** What a player is worth to a fan: how good he is now, more if he is young, less if he is old. Nobody here reads scouting reports. */
  const fame = p => Math.pow(Math.max(1, p.overall - 70), 1.7) * (p.age <= 23 ? 1.3 : p.age >= 33 ? 0.65 : 1);

  /** Weighs a trade before anyone moves. Hand the result to `trade` once it is done. */
  function weigh(state, partner, outIds, inIds) {
    const side = ids => {
      const players = ids.map(id => state.players.find(p => p.id === id)).filter(Boolean).sort((a, b) => fame(b) - fame(a));
      const picks = ids.map(id => GM.sim.findPick(state, id)).filter(Boolean);
      return { best: players[0], picks: picks.length, value: players.reduce((s, p) => s + fame(p), 0) + picks.reduce((s, k) => s + (k.round === 1 ? 22 : 5), 0), names: GM.sim.assetNames(state, [...players, ...picks].map(x => x.id)) };
    };
    const [out, got] = [side(outIds), side(inIds)];
    const fav = !!out.best && squad(state).slice(0, 2).includes(out.best);
    return { partner, out, got, fav };
  }

  function trade(state, { partner, out, got, fav }) {
    const { listOf, nickname } = GM.core;
    const edge = (got.value - out.value) / Math.max(20, got.value + out.value);
    // Losing a face of the club stings, whoever comes back.
    const tone = clamp((edge > 0.3 ? 2 : edge > 0.08 ? 1 : edge > -0.08 ? 0 : edge > -0.3 ? -1 : -2) - (fav && edge < 0.3 ? 1 : 0), -2, 2);
    return react(state, 'trade', {
      title: `${listOf(out.names)} for ${listOf(got.names)}`,
      note: `With the ${nickname(partner)}`,
      tone,
      on: {
        fav, steal: tone === 2, robbed: tone === -2, pickIn: got.picks > 0, pickOut: out.picks > 0,
        young: got.best?.age <= 23, old: got.best?.age >= 33, dump: tone > 0 && out.best && !fav && out.best.overall < 80
      },
      vars: { opp: nickname(partner), in: got.best?.name, inAge: got.best && Math.floor(got.best.age), out: out.best?.name },
      size: fav || got.best?.overall >= STAR ? 18 : 13,
      lift: tone * 1.5
    });
  }

  const needs = (state, p) => squad(state).filter(x => x !== p && x.pos === p.pos).length < 3;

  function drafted(state, p, no) {
    const { rank } = p.draft;
    const gap = no - rank;
    react(state, 'drafted', {
      title: `${p.name} at No. ${no}`,
      tone: gap >= 8 ? 2 : gap >= 0 ? 1 : gap >= -6 ? 0 : -1,
      on: { steal: gap >= 8, reach: gap <= -7, top: no <= 10, late: no > 30, need: needs(state, p) },
      vars: { kid: p.name, no, rank, pos: p.pos },
      size: no <= 14 ? 12 : 9
    });
  }

  /** Someone puts pen to paper: a new face, or one of your own who stays. Fans do not notice the end of the bench. */
  function signed(state, p, own) {
    const place = squad(state).indexOf(p);
    if (place < 0 || place > 8) return;
    const market = GM.sim.marketSalary(p);
    const pricey = p.salary > market * 1.12;
    const age = Math.floor(p.age);
    react(state, own ? 'stays' : 'signed', {
      title: own ? `${p.name} stays` : `${p.name} signs`,
      note: `${GM.core.plural(p.contractYears, 'year')}, $${p.salary}M a season`,
      tone: (place < 3 ? 2 : 1) - (pricey ? 1 : 0) - (age >= 34 ? 1 : 0),
      on: { big: p.overall >= STAR, fav: own && place < 2, pricey, cheap: p.salary < market * 0.9, old: age >= 33, need: needs(state, p) },
      vars: { in: p.name, inAge: age, wage: p.salary, years: GM.core.plural(p.contractYears, 'year'), pos: p.pos },
      size: place < 3 ? 11 : 8
    });
  }

  /** A deal ran out and he is gone. Call it before he leaves the squad. */
  function left(state, p) {
    const place = squad(state).indexOf(p);
    if (place < 0 || place > 7) return;
    react(state, 'left', { title: `${p.name} leaves`, tone: place < 3 ? -2 : -1, on: { fav: place < 2 }, vars: { out: p.name, pos: p.pos }, size: place < 3 ? 11 : 8 });
  }

  /** You were interviewed. One chat a day is enough, however many microphones there were. */
  function talked(state, { quote, answer, liked, after }) {
    const same = ensure(state).chats.some(c => c.k === 'talk' && c.day === state.dayOfYear && c.season === state.season);
    if (!quote || same) return;
    const last = state.lastMatch;
    const lost = !!after && !!last && (last.homeId === state.userTeamId) !== (last.hScore > last.aScore);
    react(state, 'talk', {
      title: `“${quote}”`,
      note: after ? 'You, after the game' : 'You, before the game',
      tone: clamp(Math.sign(liked), -1, 1),
      on: { [`said_${answer}`]: true, lost },
      size: 8
    });
  }

  /** Call it before the injury lowers his rating. */
  function hurt(state, p, days) {
    const place = squad(state).indexOf(p);
    if (place < 0 || place > 4 || days < 4) return;
    const out = GM.core.plural(days, 'day');
    react(state, 'hurt', { title: `${p.name} is out for ${out}`, tone: days >= 20 || place < 2 ? -2 : -1, on: { long: days >= 20 }, vars: { who: p.name, days: out }, size: 8 });
  }

  function promise(state, title, kept) {
    react(state, kept ? 'kept' : 'broke', { title: `${kept ? 'Promise kept' : 'Promise broken'}: ${title}`, tone: kept ? 1 : -2, vars: { promise: title }, size: 6, lift: kept ? 2 : -3 });
  }

  function ticketNews(state, talk) {
    const price = GM.core.clubOf(state).ticketPrice;
    const change = price - (talk.price || price);
    talk.price = price;
    if (!change) return;
    react(state, change > 0 ? 'dearer' : 'cheaper', { title: `Tickets now $${price}`, tone: change > 0 ? (change >= 20 ? -2 : -1) : 1, vars: { price }, size: 7 });
  }

  /** The end of a series, of the season, or the title. Each is told once. */
  function playoffNews(state, talk) {
    const po = state.playoffs;
    if (!po || state.phaseIndex < 4) return;
    const me = state.userTeamId;
    const done = GM.sim.playoffRoundsSoFar(po).flatMap(r => r.series).filter(s => s.winner && (s.a === me || s.b === me));
    const mark = `${state.season}:${done.length}`;
    if (talk.seen === mark) return;
    talk.seen = mark;
    const s = done[done.length - 1];
    const missed = (title, tone) => react(state, 'out', { title, tone, on: { missed: true } });
    if (!s) {
      // The top six of a conference sit out the play-in days, so they are in without a series yet.
      const waits = GM.core.hasConferences(state) && po.seedNo?.[me];
      if (!waits && !po.series.some(x => x.a === me || x.b === me)) missed('No playoffs this year', -1);
      return;
    }
    const won = s.winner === me;
    const opp = GM.core.nickname(GM.core.getTeam(s.a === me ? s.b : s.a));
    const score = `${Math.max(s.aw, s.bw)}-${Math.min(s.aw, s.bw)}`;
    if (s.playIn) {
      if (!won && s.playIn !== 'seventh') missed('Out in the play-in', -1);
    } else if (po.champion === me) react(state, 'title', { title: 'Champions', note: `Beat the ${opp} ${score}`, tone: 2, size: 20, lift: 6 });
    else if (won) react(state, 'through', { title: `Through, ${score} against the ${opp}`, tone: 2, on: { final: done.filter(x => !x.playIn).length === GM.sim.playoffRounds(state) - 1 }, vars: { opp }, size: 12 });
    else react(state, 'out', { title: `Out to the ${opp}, ${score}`, tone: 0, on: { gone: true }, vars: { opp }, size: 13 });
  }

  /** Word of an offer gets out. */
  function rumor(state, partner, mine, theirs) {
    const fav = squad(state).slice(0, 2).includes(mine);
    const edge = (fame(theirs) - fame(mine)) / (fame(theirs) + fame(mine));
    react(state, 'rumor', {
      title: `The ${GM.core.nickname(partner)} want ${mine.name}`,
      note: `Said to offer ${theirs.name}`,
      tone: clamp((edge > 0.2 ? 1 : edge < -0.1 ? -1 : 0) - (fav ? 1 : 0), -2, 2),
      on: { fav },
      vars: { out: mine.name, in: theirs.name, opp: GM.core.nickname(partner) },
      size: 9
    });
  }

  function wantsOut(state, p) {
    const place = squad(state).indexOf(p);
    if (place < 0 || place > 8) return;
    react(state, 'wants', { title: `${p.name} asks for a trade`, tone: place < 4 ? -2 : -1, on: { fav: place < 2 }, vars: { who: p.name }, size: 10 });
  }

  /** All-Star day can honour several of yours at once, and the first of them starts the chat. */
  function award(state, p, label) {
    if (ensure(state).chats.some(c => c.k === 'award' && c.day === state.dayOfYear && c.season === state.season && c.note === label)) return;
    react(state, 'award', { title: `${p.name} honored`, note: label, tone: 2, vars: { who: p.name, award: label.replace(/ \(.*/, '') }, size: 9 });
  }

  /** A good player changes clubs elsewhere. One such chat a day is plenty. */
  function leagueMove(state, p, club) {
    if (p.overall < STAR || club.id === state.userTeamId) return;
    if (ensure(state).chats.some(c => c.k === 'league' && c.season === state.season && state.dayOfYear - c.day < 3)) return;
    const name = GM.core.nickname(club);
    react(state, 'league', { title: `${p.name} joins the ${name}`, on: { near: club.conf === GM.core.clubOf(state).conf }, vars: { who: p.name, club: name }, size: 8 });
  }

  const PLACES = [[1, 'first'], [6, 'top'], [10, 'edge'], [99, 'below']];

  /** First place, the safe six and the play-in line are the places in the standings that people watch. */
  function standingsNews(state, talk) {
    if (state.phaseIndex > 3 || state.gamesPlayed < 12) return;
    const team = GM.core.clubOf(state);
    const at = GM.sim.seeding(state, GM.core.hasConferences(state) ? team.conf : undefined).indexOf(team) + 1;
    const band = PLACES.findIndex(([last]) => at <= last);
    const was = talk.band;
    // Clubs swap places every night in a tight race, so it is news once in a while.
    if (was != null && (was === band || state.gamesPlayed - (talk.bandAt || 0) < 9)) return;
    Object.assign(talk, { band, bandAt: state.gamesPlayed });
    if (was == null) return;
    const up = band < was;
    const place = GM.core.hasConferences(state) ? `${GM.core.ordinal(at)} in the ${team.conf}` : GM.core.ordinal(at);
    react(state, 'race', { title: `Now ${place}`, tone: band === 0 ? 2 : up ? 1 : -1, on: { first: band === 0, climb: up && band > 0, slip: !up }, vars: { place }, size: 8 });
  }

  /** The night before: always for a rival and in the playoffs, now and then for the rest. */
  function eve(state, talk) {
    const next = GM.sim.nextUserMatch(state);
    if (!next) return;
    const team = GM.core.clubOf(state);
    const home = next.homeId === team.id;
    const opp = GM.core.getTeam(home ? next.awayId : next.homeId);
    const rivalry = !!GM.match?.isRival?.(team.id, opp.id);
    if (!rivalry && !next.series && !chance(0.4)) return;
    const met = GM.sim.userResults(state).filter(r => r.oppId === opp.id).pop();
    const pct = t => (t.w + t.l >= 10 ? t.w / (t.w + t.l) : 0.5);
    const star = state.players.filter(p => p.teamId === opp.id && p.league === 'NBA' && !p.injury).sort((a, b) => b.overall - a.overall)[0];
    const run = talk.run[0] === state.season ? talk.run[1] : 0;
    react(state, 'eve', {
      title: `${home ? 'The' : 'At the'} ${GM.core.nickname(opp)} next`,
      tone: Math.sign(Math.round((pct(team) - pct(opp)) * 3)),
      on: { rivalry, revenge: !!met && !met.won, homeNext: home, awayNext: !home, weak: pct(opp) <= 0.38, strong: pct(opp) >= 0.62, streaky: run >= 3, skidding: run <= -3 },
      vars: {
        opp: GM.core.nickname(opp), oppRecord: `${opp.w}-${opp.l}`,
        ...(star && star.overall >= STAR ? { theirStar: star.name } : {}),
        ...(run >= 3 ? { streak: run, plus: run + 1 } : {})
      },
      size: rivalry || next.series ? 11 : 8
    });
  }

  /** Someone throws a question into the group. They take turns, and only what fits the season comes up. */
  function topic(state) {
    const talk = state.fanTalk;
    const { FAN_TOPICS, FAN_CAST } = GM.data;
    const team = GM.core.clubOf(state);
    const roster = squad(state);
    const pct = team.w + team.l >= 15 ? team.w / (team.w + team.l) : null;
    const left = state.phaseIndex <= 3 ? GM.sim.DEADLINE_GAME - (state.gamesPlayed || 0) : -1;
    const star = roster[0];
    const kid = roster.slice(5, 11).find(p => p.age <= 22);
    const vet = roster.slice(0, 12).filter(p => p.age >= 33).sort((a, b) => b.age - a.age)[0];
    const others = state.teams.filter(t => t !== team);
    const enemy = others.find(t => GM.match?.isRival?.(team.id, t.id)) || others.find(t => t.div && t.div === team.div);
    const count = pos => roster.filter(p => p.pos === pos).length;
    const on = {
      good: pct >= 0.6, poor: pct != null && pct <= 0.4 && state.phaseIndex <= 3, deadline: left > 0 && left <= 6, settled: pct != null,
      elite: !!star && state.players.filter(p => p.league === 'NBA' && p.overall > star.overall).length < 8
    };
    const vars = {
      star: star?.name, second: roster[1]?.name, bench: roster[5]?.name, kid: kid?.name,
      thin: ['PG', 'SG', 'SF', 'PF', 'C'].sort((a, b) => count(a) - count(b))[0],
      vet: vet?.name, vetAge: vet && Math.floor(vet.age), rivalClub: enemy && GM.core.nickname(enemy),
      prospect: state.draftClass?.[0]?.name, left: GM.core.plural(left, 'game')
    };
    const ready = t => (!t.when || on[t.when]) && wordsIn(t.ask).every(w => vars[w] != null) && !talk.chats.some(c => c.k === t.k);
    const from = talk.at.topic ?? Math.floor(Math.random() * FAN_TOPICS.length);
    const at = FAN_TOPICS.map((t, i) => (from + i) % FAN_TOPICS.length).find(i => ready(FAN_TOPICS[i]));
    if (at == null) return;
    talk.at.topic = (at + 1) % FAN_TOPICS.length;
    const { k, ask } = FAN_TOPICS[at];
    const title = ask.replace(/\{(\w+)\}/g, (m, w) => vars[w]);
    const asker = Math.floor(Math.random() * FAN_CAST.length);
    react(state, k, { title, note: `${FAN_CAST[asker].name} asks`, tone: 0, on, vars, size: 9, host: asker });
  }

  /** Once a day, for what has no moment of its own. */
  function runFanDay(state) {
    const talk = ensure(state);
    ticketNews(state, talk);
    playoffNews(state, talk);
    standingsNews(state, talk);
    if (state.phaseIndex < 6) eve(state, talk);
    if (chance(0.4)) topic(state);
  }

  GM.fans = { ensure, messages, unread, today, buzz, game, weigh, trade, drafted, signed, left, talked, hurt, promise, rumor, wantsOut, award, leagueMove, runFanDay };
})(window.GM = window.GM || {});
