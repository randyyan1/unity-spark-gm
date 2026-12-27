(function (GM) {
  'use strict';

  GM.match = GM.match || {};

  /**
   * The two announcers who call the match. The booth decides what is worth saying: it is told what the picture has
   * reached and answers with calls, so it works the same for the Unity match and the built-in court. The voices play
   * those calls from data/voices/announcers.bin. Everything they say about a player or the score is read from the match.
   *
   * A call is { who, pieces, rank, until }. `rank` says who gives way to whom, `until` for how many seconds it is
   * still worth saying.
   */

  const RANK = { chat: 0, call: 1, big: 2, must: 3 };
  const LIVE = 2.5;

  // What the engines write about a shot, read back into the kind of call it deserves.
  const SHOTS = [
    [/dunks on /, 'poster'], [/throws it down|dunk/, 'dunk'], [/three/, 'three'], [/layup/, 'layup'], [/floater/, 'floater'],
    [/hook/, 'hook'], [/fadeaway/, 'fadeaway'], [/step-back/, 'stepBack']
  ];
  const shotOf = text => (SHOTS.find(([test]) => test.test(text)) || [0, 'jumper'])[1];

  // Results of a trip down the floor. Many at once means the coach skipped ahead, and nobody calls what was not shown.
  const RESULTS = ['score', 'miss', 'turnover'];
  const SKIPPED = 4;

  /** `has(who, words)` says whether the announcer has a recording of these words. */
  function createBooth({ match: m, night = {}, has = () => true, random = Math.random }) {
    const { COMMENTARY, commentary: { piecesOf, scoreWords, clubWords } } = GM.data;
    const clubs = m.sides.map(side => clubWords(GM.core.getTeam(side.id)));
    const used = new Map();
    const told = new Set();
    let turn = 0;
    let offense = -1;
    let closing = false;
    let spokeAt = -9;
    let lateAt = -99;
    const runs = [0, 0];

    const chance = p => random() < p;
    const once = key => !told.has(key) && !!told.add(key);
    const person = id => { const side = id && m.sideOf(id); return side ? side.players[id] : null; };
    const sideOf = id => m.sides.findIndex(side => side.players[id]);
    const byLast = (side, last) => Object.values(side.players).find(p => p.last === last || p.name === last);

    /** The surname as recorded: "De la Cruz" and "J. Gentry" are both found by what follows the first name. */
    function surname(who, p, mark) {
      const words = p.name.split(' ');
      for (let i = 1; i < words.length; i++) {
        const name = words.slice(i).join(' ') + mark;
        if (has(who, name)) return name;
      }
      return null;
    }

    function fill(who, piece, facts) {
      if (typeof piece === 'string') return has(who, piece) ? piece : null;
      const { slot, mark } = piece;
      const fact = facts[slot];
      let words;
      if (slot === 'city') words = clubs[0].city + mark;
      else if (fact == null) return null;
      else if (slot === 'p' || slot === 'q') return surname(who, fact, mark);
      else if (slot === 'n' || slot === 'k') words = scoreWords(fact) + mark;
      else words = (slot === 'the' || slot === 'o' ? 'the ' : '') + clubs[fact].nick + mark;
      return has(who, words) ? words : null;
    }

    /** One of the lines for this moment, the longest unused first, or null when none can be said. */
    function call(who, kind, facts = {}, rank = RANK.call, until = LIVE) {
      const lines = COMMENTARY[who][kind]
        .map(line => ({ line, pieces: piecesOf(line).map(piece => fill(who, piece, facts)) }))
        .filter(x => x.pieces.every(Boolean))
        .map(x => ({ ...x, age: turn - (used.get(x.line) ?? -99) + random() * 2 }))
        .sort((a, b) => b.age - a.age);
      if (!lines.length) return null;
      used.set(lines[0].line, ++turn);
      return { who, kind, pieces: lines[0].pieces, rank, until };
    }
    const gus = (...args) => call('gus', ...args);
    const nia = (...args) => call('nia', ...args);

    const scoreCall = (e, side) => gus('score', side === 0 ? { t: 0, n: e.hScore, o2: 1, k: e.aScore } : { t: 1, n: e.aScore, o2: 0, k: e.hScore }, RANK.call, 6);

    /** What the analyst adds after a basket, when there is something to add. */
    function after(e, p, side, kind, passer) {
      const b = m.box[p.id];
      const facts = { p, n: b.pts, the: side };
      const run = runs[side];
      if (run >= 8 && once(`run${side}:${e.q}`)) return [gus('run', { n: run, the: side }, RANK.big, 5), nia('runOn', {}, RANK.call, 7)];
      const mark = b.pts >= 40 ? 40 : b.pts >= 30 ? 30 : b.pts >= 20 ? 20 : 0;
      if (mark && once(`${p.id}:${mark}`)) return [nia('hot', facts, RANK.call, 6)];
      if (passer && chance(0.3)) return [nia('passed', {}, RANK.chat, 4)];
      if (kind === 'poster' || (kind === 'dunk' && chance(0.6))) return [nia('slam', {}, RANK.chat, 4)];
      if (!chance(0.22)) return chance(0.3) ? [scoreCall(e, side)] : [];
      return [nia(kind === 'dunk' ? 'slam' : ['layup', 'floater', 'hook'].includes(kind) ? 'attack' : 'feels', {}, RANK.chat, 4)];
    }

    function scored(e) {
      const p = person(e.playerId);
      if (!p) return [];
      const side = sideOf(p.id);
      runs[side] = m.sides[side].run;
      runs[1 - side] = 0;
      let kind = shotOf(e.text);
      const from = /, from ([^.]+(?:\. [^.]+)?)\. \S+ \d+-\d+/.exec(e.text);
      const passer = from && byLast(m.sides[side], from[1]);
      const under = /dunks on (.+?)(?:, from |\. \S+ \d+-\d+)/.exec(e.text);
      if (kind === 'three' && (runs[side] >= 6 || closing)) kind = 'bigThree';
      const out = [gus(kind, { p, q: under && byLast(m.sides[1 - side], under[1]) }, ['dunk', 'poster', 'bigThree'].includes(kind) || closing ? RANK.big : RANK.call)];
      const margin = e.hScore - e.aScore;
      const now = Math.sign(margin);
      const before = Math.sign(margin - (side === 0 ? e.pts : -e.pts));
      const late = e.q > 4 || (e.q === 4 && seconds(e.clock) < 300);
      if (now !== before && (late || (e.q > 1 && chance(0.4)))) out.push(now === 0 ? gus('ties', {}, RANK.big, 4) : gus('leads', { the: now > 0 ? 0 : 1 }, RANK.big, 4));
      else if (closing) out.push(scoreCall(e, side));
      else if (passer && chance(0.35)) out.push(gus('from', { q: passer }, RANK.call, 3));
      else out.push(...after(e, p, side, kind, passer));
      return out;
    }

    function missed(e) {
      const p = person(e.playerId);
      if (!p) return [];
      const stop = /^(.+) blocks /.exec(e.text);
      const blocker = stop && byLast(m.sides[1 - sideOf(p.id)], stop[1]);
      if (blocker) return [gus('block', { p, q: blocker }, RANK.big), chance(0.5) && nia('blocked', {}, RANK.chat, 4)];
      if (/fouls .+ on the shot/.test(e.text)) return [];
      const b = m.box[p.id];
      if (b.fga >= 8 && b.fgm / b.fga < 0.28 && once(`cold${p.id}`)) return [gus(shotOf(e.text) === 'three' ? 'miss3' : 'miss', { p }), nia('cold', { p }, RANK.chat, 5)];
      if (!closing && !chance(0.5)) return [];
      return [gus(shotOf(e.text) === 'three' ? 'miss3' : 'miss', { p })];
    }

    function lost(e) {
      const p = person(e.playerId);
      const thief = /^(.+?) (?:picks off|strips) /.exec(e.text);
      const by = thief && p && byLast(m.sides[1 - sideOf(p.id)], thief[1]);
      if (by && / strips /.test(e.text)) return [gus('strip', { p, q: by }, RANK.big)];
      if (by) return [gus('steal', { p, q: by }, RANK.big), chance(0.3) && nia('stolen', {}, RANK.chat, 4)];
      if (/Shot-clock/.test(e.text)) return [gus('clock24')];
      if (/on the charge/.test(e.text)) return []; // the foul before it has been called
      return [gus(/handle/.test(e.text) ? 'handle' : 'away', { p }), chance(0.25) && nia('sloppy', {}, RANK.chat, 4)];
    }

    function fouled(e) {
      const p = person(e.playerId);
      if (!p) return [];
      if (/^Charge/.test(e.text)) return [gus('charge', { p })];
      const n = m.box[p.id].pf;
      const deep = (n >= 4 && e.q <= 3) || n === 5;
      if (deep && once(`${p.id}foul${n}`)) return [gus('foulCount', { p, n }), nia('trouble', { p }, RANK.call, 6)];
      return chance(0.6) ? [gus('foul', { p })] : [];
    }

    function freeThrows(e) {
      const made = / makes (\d) of (\d) at the line/.exec(e.text);
      if (!made) return [];
      const [n, of] = [Number(made[1]), Number(made[2])];
      return [gus(n === 0 ? 'free0' : n === of ? 'freeAll' : 'freeSome', { p: person(e.playerId) })].filter(() => of > 1 && (closing || chance(0.5)));
    }

    const PLANS = [[/call off the press/, 'offPress'], [/press/i, 'press'], [/zone/i, 'zone'], [/switch/i, 'switching']];
    const CALLS = {
      score: scored,
      miss: missed,
      turnover: lost,
      foul: fouled,
      ft: freeThrows,
      oreb: e => [gus('oreb', { p: person(e.playerId) }), chance(0.2) && nia('boards', {}, RANK.chat, 4)],
      foulout: e => [gus('foulOut', { p: person(e.playerId) }, RANK.big, 5)],
      move: e => [gus('ankles', { p: person(e.playerId) }, RANK.big)],
      tactic: e => { const plan = PLANS.find(([test]) => test.test(e.text)); return plan ? [nia(plan[1], {}, RANK.call, 8)] : []; },
      final: e => ending(e)
    };

    const seconds = text => { const [min, sec] = String(text).split(':').map(Number); return min * 60 + sec; };

    /** News of the match, as the picture reaches it. */
    function hear(events) {
      if (events.filter(e => RESULTS.includes(e.type)).length >= SKIPPED) {
        return events.filter(e => e.type === 'final').flatMap(ending).filter(Boolean);
      }
      return events.flatMap(e => (CALLS[e.type] ? CALLS[e.type](e) : [])).filter(Boolean);
    }

    /** The picture between the news: who has the ball, and how the clocks stand. `idle` is how long nobody has spoken. */
    function watch({ q, clock, shotClock, mode, holder: id, score }, idle, now) {
      if (mode !== 'live') return [];
      const near = Math.abs(score[0] - score[1]) <= 8;
      const late = q >= 4 && near;
      if (late && clock <= 60 && clock > 50 && once(`minute${q}`)) { closing = true; return [gus('minute', {}, RANK.big, 6), nia('nerve', {}, RANK.call, 8)]; }
      if (q === 4 && near && clock <= 180 && clock > 150 && once('clutch')) return [gus('clutch', {}, RANK.call, 8)];
      closing = late && clock <= 60;
      const side = id ? sideOf(id) : offense;
      const fresh = side !== offense;
      offense = side;
      if (idle < 0.5) return [];
      if (shotClock <= 5 && shotClock > 3 && clock > 8 && now - lateAt > 12) {
        lateAt = now;
        return [gus('late', {}, RANK.chat, 1)].filter(Boolean);
      }
      if (!fresh || shotClock < 17 || now - spokeAt < 9) return [];
      spokeAt = now;
      return [gus('brings', { p: person(id) }, RANK.chat, 1)].filter(Boolean);
    }

    /** Something true about how the game has gone so far, for a stop in play. */
    function reading() {
      const margin = Math.abs(m.margin(0));
      const ahead = m.margin(0) >= 0 ? 0 : 1;
      const stats = [m.teamStats(0), m.teamStats(1)];
      const zones = [m.zoneTotals(0), m.zoneTotals(1)];
      const list = [];
      [0, 1].forEach(i => {
        const { three } = zones[i];
        if (three.fga >= 9 && three.pct >= 0.44) list.push(['threesHot', i]);
        if (three.fga >= 10 && three.pct <= 0.22) list.push(['threesCold', i]);
        if (stats[i].oreb + stats[i].dreb - stats[1 - i].oreb - stats[1 - i].dreb >= 7) list.push(['glass', i]);
        if (stats[i].to - stats[1 - i].to >= 5) list.push(['careless', i]);
      });
      if (margin >= 18) list.push(['blowout', ahead]);
      if (margin <= 5 && m.q >= 2) list.push(['close', ahead]);
      const [kind, the] = list.sort((a, b) => told.has(a.join()) - told.has(b.join()) || random() - 0.5)[0] || ['talk', 0];
      told.add([kind, the].join());
      return nia(kind, { the }, RANK.call, 8);
    }

    /** Before the tip, while they warm up. */
    function welcome() {
      const stars = m.sides.flatMap(side => side.lineup.map(id => side.players[id])).sort((a, b) => b.overall - a.overall);
      const kind = COMMENTARY.nia[night.kind] ? night.kind : 'regular';
      return [
        gus('welcome', {}, RANK.must, 30),
        gus('meet', { the: 0, o: 1 }, RANK.must, 30),
        nia(kind === 'regular' && night.rivalry ? 'rivalry' : kind, {}, RANK.must, 30),
        nia('star', { p: stars[0] }, RANK.must, 30)
      ].filter(Boolean);
    }

    /** `side` called it, or -1 when the rules did. */
    function stop(kind, side) {
      closing = false;
      if (kind === 'final') return []; // the last piece of news says how it ended
      if (kind === 'timeout') {
        const against = side >= 0 && runs[1 - side] >= 7;
        return [side >= 0 && gus('timeout', { t: side, the: side }, RANK.big, 5), against ? nia('afterRun', {}, RANK.call, 8) : reading()].filter(Boolean);
      }
      const level = m.q >= 4 && m.margin(0) === 0;
      const ahead = m.margin(0) >= 0 ? 0 : 1;
      const total = i => m.sides[i].score;
      return [
        gus(kind === 'half' ? 'half' : level ? 'overtime' : 'quarter', {}, RANK.must, 6),
        gus('score', { t: ahead, n: total(ahead), o2: 1 - ahead, k: total(1 - ahead) }, RANK.big, 9),
        reading()
      ].filter(Boolean);
    }

    function ending(e) {
      const side = e.hScore > e.aScore ? 0 : 1;
      const [win, lose] = side === 0 ? [e.hScore, e.aScore] : [e.aScore, e.hScore];
      return [
        gus('win', { the: side }, RANK.must, 9),
        gus('score', { t: side, n: win, o2: 1 - side, k: lose }, RANK.must, 12)
      ];
    }

    /** The last words, once the coach is back from the locker room. */
    function farewell() {
      const side = m.margin(0) > 0 ? 0 : 1;
      const margin = Math.abs(m.margin(0));
      const best = Object.values(m.sides[side].players).sort((a, b) => m.box[b.id].pts - m.box[a.id].pts)[0];
      return [
        margin <= 5 ? nia('thriller', {}, RANK.must, 16) : margin >= 20 ? nia('easy', {}, RANK.must, 16) : null,
        nia('best', { p: best, n: m.box[best.id].pts }, RANK.must, 20),
        gus('goodnight', {}, RANK.must, 26)
      ].filter(Boolean);
    }

    return {
      hear, watch, welcome, stop, farewell,
      tip: () => [gus('tip', {}, RANK.big, 4)].filter(Boolean),
      again: () => [gus('again', {}, RANK.call, 3)].filter(Boolean),
      replay: () => [nia('replay', {}, RANK.call, 3)].filter(Boolean)
    };
  }

  // ---- who speaks when --------------------------------------------------------

  /**
   * One voice at a time. `play(call, done)` starts a call and returns a function that stops it. A bigger moment cuts a
   * smaller one short, and what nobody got to in time is left out.
   */
  function createQueue(play, clock = () => performance.now() / 1000) {
    let now = null;
    let waiting = [];
    let freeAt = -99;

    function next() {
      const at = clock();
      waiting = waiting.filter(c => c.best >= at);
      if (now || !waiting.length) return;
      const c = waiting.shift();
      now = c;
      c.stop = play(c, () => {
        if (now !== c) return;
        now = null;
        freeAt = clock();
        next();
      });
    }

    return {
      /** Calls that belong together, in order. */
      say(calls) {
        if (!calls.length) return;
        const at = clock();
        const top = calls[0].rank;
        // News is newer than whatever still waits, unless that matters more.
        waiting = waiting.filter(c => c.rank > top || c.rank === RANK.must);
        waiting.push(...calls.map(c => ({ ...c, best: at + c.until })));
        if (now && now.rank < top) {
          const old = now;
          now = null;
          old.stop();
        }
        next();
      },
      idle: () => (now ? 0 : clock() - freeAt),
      busy: () => !!now,
      hush() {
        waiting = [];
        if (!now) return;
        const old = now;
        now = null;
        freeAt = clock();
        old.stop();
      }
    };
  }

  // ---- the voices ---------------------------------------------------------------

  const PACK = 'data/voices/announcers.bin';
  let pack = null;

  /** The recordings: { clips: { gus: { words: [at, length] }, nia }, bytes }, or null where they cannot be read. */
  function loadVoices() {
    pack = pack || fetch(PACK).then(r => r.arrayBuffer()).then(buffer => {
      const size = new DataView(buffer).getUint32(4, true);
      const clips = JSON.parse(new TextDecoder().decode(new Uint8Array(buffer, 8, size)));
      return { clips, buffer, start: 8 + size };
    }).catch(e => {
      console.warn('The announcers have no voices here.', e);
      return null;
    });
    return pack;
  }

  // A breath between two pieces of a sentence, and one between two sentences, in seconds.
  const [JOIN, BREATH] = [0.03, 0.16];
  const LOUDNESS = 0.9;

  function createVoices({ clips, buffer, start }) {
    const audio = new AudioContext();
    const out = audio.createGain();
    out.gain.value = LOUDNESS;
    out.connect(audio.destination);

    const decode = (who, words) => {
      const [at, length] = clips[who][words];
      return audio.decodeAudioData(buffer.slice(start + at, start + at + length));
    };

    return {
      has: (who, words) => !!(clips[who] && clips[who][words]),
      play(call, done) {
        const gain = audio.createGain();
        gain.connect(out);
        let over = false;
        const playing = [];
        const finish = () => { if (!over) { over = true; done(); } };
        audio.resume();
        Promise.all(call.pieces.map(words => decode(call.who, words))).then(sounds => {
          if (over) return;
          let at = audio.currentTime + 0.02;
          sounds.forEach((sound, i) => {
            const node = audio.createBufferSource();
            node.buffer = sound;
            node.connect(gain);
            node.start(at);
            playing.push(node);
            at += sound.duration + (/[.!?]$/.test(call.pieces[i]) ? BREATH : JOIN);
          });
          playing[playing.length - 1].onended = finish;
        }).catch(finish);
        return () => {
          over = true;
          gain.gain.setTargetAtTime(0, audio.currentTime, 0.04);
          playing.forEach(node => node.stop(audio.currentTime + 0.25));
        };
      },
      close: () => audio.close()
    };
  }

  // ---- the broadcast --------------------------------------------------------------

  // At four times the speed only the big plays fit in, and at eight nothing but the stops.
  const leastAt = speed => (speed >= 8 ? RANK.must : speed >= 4 ? RANK.big : RANK.chat);

  /**
   * The announcers of one match. Tell it what happens and it speaks. `on()` says whether they should be heard at all.
   */
  function createBroadcast(match, { night, on, speed }) {
    let booth = null;
    let queue = null;
    let voices = null;
    let closed = false;
    let opening = false;
    let tipped = false;
    let heard = [];
    let timer = 0;

    const say = (make, floor = RANK.chat) => {
      if (!booth || !on()) return;
      const calls = make(booth);
      // What follows a call that is left out goes with it.
      if (calls.length && calls[0].rank >= floor) queue.say(calls);
    };

    /** A skipped quarter arrives as many small pieces of news at once, so they are gathered for a moment. */
    const flush = () => {
      clearTimeout(timer);
      timer = 0;
      const events = heard;
      heard = [];
      if (events.length) say(b => b.hear(events), events.some(e => e.type === 'final') ? RANK.chat : leastAt(speed()));
    };

    const hush = () => {
      opening = false;
      heard = [];
      if (queue) queue.hush();
    };

    const ready = loadVoices().then(found => {
      if (!found || closed || typeof AudioContext === 'undefined') return;
      voices = createVoices(found);
      booth = createBooth({ match, night, has: voices.has });
      queue = createQueue(voices.play);
      if (opening) say(b => b.welcome());
    });

    return {
      ready,
      welcome() { opening = true; say(b => b.welcome()); },
      tip() {
        if (tipped) return;
        tipped = true;
        hush();
        say(b => b.tip());
      },
      again: () => say(b => b.again()),
      hear(events) {
        heard.push(...events);
        if (heard.length && !timer) timer = setTimeout(flush, 60);
      },
      watch: hud => queue && say(b => b.watch(hud, queue.idle(), performance.now() / 1000), leastAt(speed())),
      stop(kind, side) {
        flush();
        say(b => b.stop(kind, side));
      },
      farewell: () => say(b => b.farewell()),
      replay: () => say(b => b.replay()),
      speaking: () => !!queue && queue.busy(),
      hush,
      close() {
        closed = true;
        clearTimeout(timer);
        if (!queue) return;
        hush();
        voices.close();
      }
    };
  }

  Object.assign(GM.match, { createBooth, createQueue, createBroadcast });
})(window.GM = window.GM || {});
