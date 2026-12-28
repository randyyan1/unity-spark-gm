(function (GM) {
  'use strict';

  // How a player talks to the media, and how that changes over a career.
  //
  // Four things decide the tone of an answer:
  //   1. Personality (temperament, professionalism, leadership, ambition, loyalty) and the player's past (GM.story).
  //   2. The moment: the result, their own night, morale, and how much they trust you.
  //   3. What they have learned: each player keeps their own record of which tones went well
  //      for them, and players who trust you start to sound like you.
  //   4. The shared voice head in the learning network: it learns which tone the press rewards in
  //      which situation, from every player's answers. It works on the same Study Forge-gated
  //      features as the rest of the network, and it is only listened to once it beats a plain
  //      "most answers go down fine" baseline, the policy Study Forge uses for its own network.
  // How fast players learn is set by the real person's learning profile from Study Forge and play.

  const TONES = ['confident', 'calm', 'accountable', 'demanding', 'evasive'];
  const MEMORY_MAX = 6;
  const HEAD_LR = 0.1;
  const HEAD_MIN = 10;

  const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, Number.isFinite(v) ? v : 0));
  const trait = (q, key) => (Number.isFinite(q[key]) ? q[key] : 10) / 20;

  function personality(p) {
    return GM.core.ensurePersonality ? GM.core.ensurePersonality(p) : (p.personality || {});
  }

  function ensureVoice(p) {
    if (!p.voice || !Array.isArray(p.voice.bias) || p.voice.bias.length !== TONES.length) {
      p.voice = { bias: TONES.map(() => 0), trust: 55, n: 0, memory: [], last: null };
    }
    return p.voice;
  }

  /** The tone a personality leans to before anything has been learned. */
  function prior(p) {
    const q = personality(p);
    const temper = trait(q, 'temperament');
    const pro = trait(q, 'professionalism');
    const lead = trait(q, 'leadership');
    const amb = trait(q, 'ambition');
    const det = trait(q, 'determination');
    const past = GM.story.voiceLean(p, TONES);
    return [
      amb * 1.6 + (1 - temper) * 0.3 - 0.4,
      temper * 1.3 + pro * 0.7 - 0.6,
      pro * 1.1 + lead * 0.9 - 0.7,
      (1 - temper) * 1.5 + det * 0.6 + amb * 0.3 - 0.9,
      (1 - lead) * 0.9 + (1 - pro) * 0.7 - 0.8
    ].map((lean, k) => lean + past[k]);
  }

  // ---- the shared voice head -----------------------------------------------------------------

  function netFeatures() {
    try {
      const fw = GM.neural.runNet({ channel: 'interview' });
      return fw.gmGated.concat(fw.h2.map(v => clamp(v, -1, 1)));
    } catch (err) {
      return new Array(14).fill(0);
    }
  }

  function headInput(p, ctx) {
    const q = personality(p);
    const v = ensureVoice(p);
    const own = ['temperament', 'professionalism', 'leadership', 'ambition', 'loyalty'].map(k => trait(q, k));
    return netFeatures().concat(own, [
      v.trust / 100,
      clamp((p.morale || 75) / 100, 0, 1),
      ctx.won == null ? 0.5 : ctx.won ? 1 : 0,
      clamp(ctx.night || 0, -1, 1),
      ctx.pregame ? 1 : 0
    ], GM.story.features(p));
  }

  function ensureHead(dim) {
    const net = GM.neural.ensureNet();
    const h = net.voiceHead;
    // Older saves trained the head before it knew the players' pasts. It keeps what it learned.
    const past = GM.story.NEEDS.length;
    if (h && Array.isArray(h.W)) h.W.forEach(r => { if (r.length === dim - past) r.push(...new Array(past).fill(0)); });
    const ok = h && Array.isArray(h.W) && h.W.length === TONES.length && h.W.every(r => r.length === dim);
    if (!ok) net.voiceHead = { W: TONES.map(() => new Array(dim).fill(0)), b: TONES.map(() => 0), n: 0, hit: 0.5, baseHit: 0.5, good: 1, seen: 2 };
    return net.voiceHead;
  }

  const sigmoid = x => 1 / (1 + Math.exp(-clamp(x, -20, 20)));
  const goodChance = (head, x, k) => sigmoid(head.b[k] + head.W[k].reduce((s, w, i) => s + w * x[i], 0));

  /** True once the head predicts how an answer lands better than "most answers go down fine". */
  function headTrusted(head) {
    return head.n >= HEAD_MIN && head.hit > head.baseHit;
  }

  function learnHead(x, k, landedWell) {
    const head = ensureHead(x.length);
    const p = goodChance(head, x, k);
    const baseGuess = head.good / head.seen >= 0.5;
    head.hit = head.hit * 0.9 + ((p >= 0.5) === landedWell ? 0.1 : 0);
    head.baseHit = head.baseHit * 0.9 + (baseGuess === landedWell ? 0.1 : 0);
    const err = (landedWell ? 1 : 0) - p;
    head.W[k] = head.W[k].map((w, i) => clamp(w + HEAD_LR * err * x[i], -4, 4));
    head.b[k] = clamp(head.b[k] + HEAD_LR * err, -4, 4);
    head.n += 1;
    head.seen += 1;
    if (landedWell) head.good += 1;
  }

  // ---- choosing a tone -----------------------------------------------------------------------

  /** How the person running the club answers lately, so players who trust them can pick it up. */
  function gmHabit(state) {
    const recent = ((state.press && state.press.history) || []).filter(h => !h.delegated).slice(0, 12);
    if (!recent.length) return TONES.map(() => 0);
    return TONES.map(t => recent.filter(h => h.answer === t).length / recent.length);
  }

  function learningRate() {
    const human = GM.bridge && GM.bridge.humanModel ? GM.bridge.humanModel() : { weight: 0, learning: 0.5 };
    // With no evidence about the person this is 1. A quick learner in Study Forge makes the squad adapt faster.
    return 1 + ((human.learning || 0.5) - 0.5) * 0.8 * (human.weight || 0);
  }

  /**
   * The tone this player answers in. ctx: { won, night (-1..1, their own game), pregame, topic }.
   * Returns { tone, reasons } where reasons says what moved it, for the screen.
   */
  function chooseTone(state, p, ctx = {}, rand = Math.random) {
    const v = ensureVoice(p);
    const q = personality(p);
    const base = prior(p);
    const pro = trait(q, 'professionalism');
    const trust = v.trust / 100;
    const habit = gmHabit(state);
    const x = headInput(p, ctx);
    const head = ensureHead(x.length);
    const useHead = headTrusted(head);

    const logits = TONES.map((t, k) => {
      let s = base[k] + v.bias[k];
      // The moment.
      if (ctx.won === true && k === 0) s += 0.4;
      if (ctx.won === false && k === 2) s += 0.3 * (0.5 + pro);
      if ((ctx.night || 0) < -0.3 && k === 3) s += 0.35 * (1 - trait(q, 'temperament'));
      if ((ctx.night || 0) > 0.3 && k === 0) s += 0.3;
      if (trust < 0.4 && (k === 3 || k === 4)) s += (0.4 - trust) * 2.2;
      if ((p.morale || 75) < 55 && k === 3) s += 0.3;
      // Players who trust you echo how you talk.
      s += habit[k] * trust * 0.9;
      // Professionals lean towards what the press has been rewarding, once the head has earned it.
      if (useHead) s += (goodChance(head, x, k) - 0.5) * 2.4 * pro;
      return s;
    });
    const top = Math.max(...logits);
    const exps = logits.map(l => Math.exp((l - top) * 2.2));
    const sum = exps.reduce((a, b) => a + b, 0);
    let roll = rand() * sum;
    let pick = 0;
    for (let k = 0; k < exps.length; k++) {
      roll -= exps[k];
      if (roll <= 0) { pick = k; break; }
    }
    const fromPrior = base.indexOf(Math.max(...base));
    return {
      tone: TONES[pick],
      priorTone: TONES[fromPrior],
      learned: pick !== fromPrior && v.n >= 2,
      headUsed: useHead
    };
  }

  // ---- what an answer does -------------------------------------------------------------------

  /**
   * The effect of a player's answer on fans, media, board and the squad, and whether it clashed
   * with what the GM just said on the same subject.
   */
  function answerEffect(state, p, tone, ctx = {}) {
    const lost = ctx.won === false;
    const e = { fan: 0, media: 0, board: 0, squad: 0 };
    if (tone === 'confident') Object.assign(e, lost ? { fan: 1, media: -1 } : { fan: 2, media: 1 });
    if (tone === 'calm') Object.assign(e, { media: 1 });
    if (tone === 'accountable') Object.assign(e, { fan: lost ? 2 : 1, squad: 1, media: 1 });
    if (tone === 'demanding') {
      Object.assign(e, lost ? { fan: 1, media: 2, squad: -2 } : { media: 1, squad: -1 });
      if (ensureVoice(p).trust < 40) e.board -= 1;
    }
    if (tone === 'evasive') Object.assign(e, { media: -2 });
    if (ctx.topic === 'p_contract') {
      const loyal = tone === 'accountable';
      e.fan += loyal ? 3 : tone === 'confident' || tone === 'demanding' ? -2 : 0;
    }
    let clash = false;
    if (ctx.gmTone && ((ctx.gmTone === 'accountable' && tone === 'demanding') || (ctx.gmTone === 'demanding' && tone === 'confident'))) {
      clash = true;
      e.media -= 2;
      e.board -= 1;
    }
    return { effect: e, clash };
  }

  /** After the answer: the player remembers how it went, and the shared head learns from it. */
  function learnFromAnswer(state, p, tone, ctx, effect) {
    const v = ensureVoice(p);
    const k = TONES.indexOf(tone);
    if (k < 0) return;
    const landed = effect.media + effect.fan + effect.squad * 0.5;
    const q = personality(p);
    const lr = 0.18 * (0.5 + trait(q, 'professionalism')) * learningRate();
    v.bias[k] = clamp(v.bias[k] + lr * clamp(landed / 3, -1, 1), -2, 2);
    // Old lessons fade a little, so a player can change back.
    v.bias = v.bias.map(b => b * 0.97);
    v.memory.unshift({ season: state.season, day: state.dayOfYear || 0, topic: ctx.topic, tone, landed: Math.round(landed) });
    v.memory.length = Math.min(v.memory.length, MEMORY_MAX);
    v.last = tone;
    v.n += 1;
    learnHead(headInput(p, ctx), k, landed > 0);
  }

  /** How what the GM says about a player in public changes that player's trust. */
  function treatment(state, p, gmTone, { seated = false } = {}) {
    const v = ensureVoice(p);
    const q = personality(p);
    const thick = trait(q, 'professionalism') >= 0.7;
    const swing = { confident: 4, calm: 1, accountable: 3, demanding: thick ? -2 : -6, evasive: -1 }[gmTone] || 0;
    const scaled = seated ? swing * 1.5 : swing;
    v.trust = clamp(v.trust + scaled, 0, 100);
    return Math.round(scaled);
  }

  /** Counts only, for the Study Forge link: how often players' answers moved away from their personality. */
  function exportSummary(state) {
    const voices = (state.players || []).map(p => p.voice).filter(v => v && v.n);
    const head = state.neuralNet && state.neuralNet.voiceHead;
    return {
      players: voices.length,
      answers: voices.reduce((s, v) => s + v.n, 0),
      tones: TONES.reduce((o, t) => { o[t] = voices.filter(v => v.last === t).length; return o; }, {}),
      headSamples: head ? head.n : 0,
      headTrusted: !!(head && headTrusted(head))
    };
  }

  GM.playerVoice = { TONES, learningRate, ensureVoice, prior, chooseTone, answerEffect, learnFromAnswer, treatment, headTrusted, exportSummary };
})(window.GM = window.GM || {});
