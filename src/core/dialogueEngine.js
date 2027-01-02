(function (GM) {
  'use strict';

  GM.dialogueEngine = GM.dialogueEngine || {};

  // Anti-repetition ring buffer keyed by channel so users never see repeats back-to-back.
  const seen = new Map();
  const MAX_SEEN = 80;
  let seq = 0;

  const bank = () => GM.data.DIALOGUE_BANK || {};

  function hash(str) {
    let h = 2166136261;
    const s = String(str || '');
    for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619) >>> 0;
    return h;
  }

  /** Replaces {token} placeholders safely with zero leftover braces. */
  function fill(text, vars = {}) {
    return String(text || '').replace(/\{(\w)(\w*)\}/g, (_, first, rest) => {
      const k = first.toLowerCase() + rest;
      const val = vars[k] != null ? String(vars[k])
        : k === 'team' ? 'our club'
          : k === 'opp' || k === 'them' ? 'the opponent'
            : k === 'player' || k === 'first' ? 'our guy'
              : k === 'stat' ? 'the numbers'
                : k === 'margin' ? 'the margin'
                  : k === 'cares' ? 'the role'
                    : k === 'role' ? 'starter'
                      : k === 'money' ? 'market value'
                        : k === 'years' ? '3 years'
                          : k === 'tie' ? 'fits the locker room'
                            : '';
      if (!val) return '';
      return first === first.toUpperCase() ? val[0].toUpperCase() + val.slice(1) : val;
    });
  }

  function remember(channel, line) {
    let list = seen.get(channel);
    if (!list) { list = []; seen.set(channel, list); }
    list.push(line);
    if (list.length > MAX_SEEN) list.shift();
  }

  function wasSeen(channel, line) {
    const list = seen.get(channel);
    return !!(list && list.includes(line));
  }

  function pickOne(channel, list, seed) {
    if (!list || !list.length) return '';
    const start = seed != null ? hash(seed) % list.length : (seq++ + Math.floor(Math.random() * list.length)) % list.length;
    for (let i = 0; i < list.length; i++) {
      const item = list[(start + i) % list.length];
      if (!wasSeen(channel, item)) {
        remember(channel, item);
        return item;
      }
    }
    const fallback = list[start];
    remember(channel, fallback);
    return fallback;
  }

  /** Builds a unique composed line from opener + core + closer pools. */
  function compose(tone, vars = {}, opts = {}) {
    const clauses = bank().PRESS_CLAUSES || {};
    const slot = clauses[tone] || clauses.calm;
    if (!slot) return '';
    const ch = `${opts.channel || 'press'}:${tone}`;
    const baseSeed = opts.seed != null ? String(opts.seed) : `${Date.now()}:${seq++}:${Math.random()}`;
    const o = pickOne(`${ch}:o`, slot.open, `${baseSeed}:o`);
    const c = pickOne(`${ch}:c`, slot.core, `${baseSeed}:c`);
    const e = opts.short ? '' : pickOne(`${ch}:e`, slot.close, `${baseSeed}:e`);
    return fill([o, c, e].filter(Boolean).join(' '), vars);
  }

  /** Returns `count` press/TV answers combining canonical tones + rotating sub-stances. */
  function pressOptions(existingAnswers, vars = {}, opts = {}) {
    const subDefs = bank().SUB_TONES || {};
    const subKeys = Object.keys(subDefs);
    const rot = (opts.page || 0) % Math.max(1, subKeys.length);
    const wantTotal = opts.count || 5;
    const sub = id => ({
      id,
      baseTone: subDefs[id].base,
      label: subDefs[id].label,
      sub: true,
      text: compose(id, vars, { seed: `${opts.seed || ''}:${opts.page || 0}:${id}`, channel: 'press', short: opts.short })
    });
    // A full list of plain answers leaves no room for the sharper ones, so every other "More options" is theirs.
    if ((opts.page || 0) % 2 === 1 && (existingAnswers || []).length >= wantTotal && subKeys.length) {
      const turn = subKeys.map((_, i) => subKeys[(Math.floor(opts.page / 2) * wantTotal + i) % subKeys.length]);
      return turn.slice(0, wantTotal).map(sub);
    }
    const out = [];
    (existingAnswers || []).forEach(a => {
      out.push({
        ...a,
        text: opts.page ? compose(a.id, vars, { seed: `${opts.seed || ''}:${opts.page}:${a.id}`, channel: 'press' }) : (a.text || compose(a.id, vars, { channel: 'press' }))
      });
    });
    const extraCount = Math.max(0, wantTotal - out.length);
    for (let i = 0; i < extraCount && i < subKeys.length; i++) {
      out.push(sub(subKeys[(rot + i) % subKeys.length]));
    }
    return out.slice(0, wantTotal);
  }

  /** TV options: 3 canonical + 1 contextual sub-stance (4 total) with punchy broadcast length. */
  function tvOptions(existingAnswers, vars = {}, opts = {}) {
    return pressOptions(existingAnswers, vars, { ...opts, count: opts.count || 4, short: true });
  }

  /** Expands locker-room opening options up to 7–8 varied options per step. */
  function expandSpeechOpen(moment, baseOptions, facts, page = 0) {
    const extras = (bank().SPEECH_OPEN_EXTRA || {})[moment] || [];
    const teamName = (facts && facts.them && facts.them.short) || 'them';
    const mapped = baseOptions.map(o => {
      if (!page) return o;
      const tone = { fire: 'fiery', demand: 'demanding', calm: 'calm', praise: 'confident' }[o.tone] || 'calm';
      const alt = compose(tone, { opp: teamName, team: facts?.name || 'us' }, { seed: `sp:${moment}:${o.id}:${page}`, channel: `speech:${moment}`, short: true });
      return { ...o, label: alt };
    });
    // Only so many fit, so each round of "More options" starts with others.
    const fit = Math.max(1, 5 - baseOptions.length);
    extras.map((_, i) => extras[(page * fit + i) % extras.length]).forEach(ex => {
      const line = fill(pickOne(`sp:${moment}:${ex.id}`, ex.lines, `sp:${moment}:${ex.id}:${page}`), { them: teamName, team: facts?.name || 'us' });
      mapped.push({
        id: ex.id,
        label: line,
        hint: ex.hint,
        tone: ex.tone,
        right: ex.right,
        effect: ex.effect
      });
    });
    return mapped.slice(0, 5);
  }

  /** Returns sideline shout yell + outcome reaction toast. */
  function shoutLine(type, good, teamName = 'our club') {
    const data = (bank().SHOUTS || {})[type] || (bank().SHOUTS || {}).encourage;
    if (!data) return { call: 'Let\'s go!', reaction: 'They hear you from the sideline.' };
    return {
      label: data.label,
      hint: data.hint,
      call: fill(pickOne(`sh:${type}:call`, data.calls), { team: teamName }),
      reaction: fill(pickOne(`sh:${type}:${good ? 'g' : 'b'}`, good ? data.good : data.bad), { team: teamName })
    };
  }

  /** Player 1-on-1 talk line with personality-aware flavor. */
  function talkOutcome(playerName, harsh, good, seed) {
    const pools = bank().TALK_RESPONSES || {};
    const bucket = pools[good ? (harsh ? 'goodHarsh' : 'goodSoft') : (harsh ? 'badHarsh' : 'badSoft')];
    if (!bucket) return `${playerName} nods and heads back to the court.`;
    const ch = `talk:${good}:${harsh}`;
    const s = seed || `${playerName}:${seq++}`;
    return fill([
      pickOne(`${ch}:o`, bucket.open, `${s}:o`),
      pickOne(`${ch}:m`, bucket.mid, `${s}:m`),
      pickOne(`${ch}:t`, bucket.tail, `${s}:t`)
    ].join(' '), { player: playerName });
  }

  /** Concern answer dialogue. */
  function concernLine(choice, playerName, good = true) {
    const bucket = (bank().CONCERN_LINES || {})[choice];
    if (!bucket) return `${playerName} leaves the meeting.`;
    const list = Array.isArray(bucket) ? bucket : (good ? bucket.good : bucket.bad);
    return fill(pickOne(`concern:${choice}:${good}`, list), { player: playerName });
  }

  /** Team meeting outcome dialogue. */
  function meetingLine(theme, good) {
    const bucket = (bank().MEETING_THEMES || {})[theme] || (bank().MEETING_THEMES || {}).focus;
    if (!bucket) return good ? 'The room responded well.' : 'The meeting fell flat.';
    return pickOne(`meet:${theme}:${good}`, good ? bucket.good : bucket.bad);
  }

  /** Contract pitch dialogue line. */
  function contractPitch(pitchId, vars = {}) {
    const p = (bank().CONTRACT_PITCHES || {})[pitchId];
    if (!p) return null;
    return {
      id: pitchId,
      label: p.label,
      gm: fill(pickOne(`cp:${pitchId}:gm`, p.gm), vars),
      agent: fill(pickOne(`cp:${pitchId}:ag`, p.agent), vars),
      shift: p.shift || 0,
      patience: p.patience || 0
    };
  }

  /** Returns pool size estimate for tests / diagnostics. */
  function poolCount() {
    const b = bank();
    const pc = Object.values(b.PRESS_CLAUSES || {}).reduce((s, c) => s + c.open.length * c.core.length * c.close.length, 0);
    const sp = Object.values(b.SPEECH_OPEN_EXTRA || {}).reduce((s, arr) => s + arr.reduce((a, x) => a + x.lines.length, 0), 0);
    const sh = Object.values(b.SHOUTS || {}).reduce((s, x) => s + x.calls.length * (x.good.length + x.bad.length), 0);
    const tk = Object.values(b.TALK_RESPONSES || {}).reduce((s, x) => s + x.open.length * x.mid.length * x.tail.length, 0);
    const ct = Object.values(b.CONTRACT_LINES_EXTRA || {}).reduce((s, arr) => s + arr.length, 0);
    const cp = Object.values(b.CONTRACT_PITCHES || {}).reduce((s, x) => s + x.gm.length + x.agent.length, 0);
    const mt = Object.values(b.MEETING_THEMES || {}).reduce((s, x) => s + x.good.length + x.bad.length, 0);
    const cm = Object.values(b.COMMENTARY_EXTRA || {}).reduce((s, arr) => s + arr.length, 0);
    return pc + sp + sh + tk + ct + cp + mt + cm + (b.FILM_LINES || []).length + (b.PRACTICE_NOTES || []).length;
  }

  function resetMemory() { seen.clear(); seq = 0; }

  GM.dialogueEngine = {
    fill,
    pickOne,
    compose,
    pressOptions,
    tvOptions,
    expandSpeechOpen,
    shoutLine,
    talkOutcome,
    concernLine,
    meetingLine,
    contractPitch,
    poolCount,
    resetMemory
  };
})(window.GM = window.GM || {});
