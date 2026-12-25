(function (GM) {
  'use strict';

  GM.neural = GM.neural || {};

  const IN_DIM = 16;
  const H1_DIM = 12;
  const H2_DIM = 8;
  const GM_DIM = 6;
  const OUT_DIM = 8;
  const L4_IN = GM_DIM + H2_DIM;
  const CHANNELS = ['creation', 'interview', 'social', 'scout', 'contract', 'board'];
  const SEED = 20261224;

  function seededRand(seed) {
    let a = seed >>> 0;
    return () => {
      a |= 0;
      a = (a + 0x6D2B79F5) | 0;
      let t = Math.imul(a ^ (a >>> 15), 1 | a);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }

  function makeMat(rows, cols, scale, rng) {
    return Array.from({ length: rows }, () => Array.from({ length: cols }, () => (rng() * 2 - 1) * scale));
  }

  function clamp(v, lo, hi) {
    return Math.max(lo, Math.min(hi, Number.isFinite(v) ? v : 0));
  }

  function sigmoid(x) {
    return 1 / (1 + Math.exp(-clamp(x, -20, 20)));
  }

  function leaky(x) {
    return x >= 0 ? x : 0.1 * x;
  }

  function createFreshNet(seed = SEED) {
    const rng = seededRand(seed);
    return {
      ver: 1,
      seed,
      enabled: true,
      steps: 0,
      W1: makeMat(H1_DIM, IN_DIM, Math.sqrt(2 / (IN_DIM + H1_DIM)), rng),
      b1: new Array(H1_DIM).fill(0),
      W2: makeMat(H2_DIM, H1_DIM, Math.sqrt(2 / (H1_DIM + H2_DIM)), rng),
      b2: new Array(H2_DIM).fill(0),
      W3: makeMat(GM_DIM, H2_DIM, Math.sqrt(2 / (H2_DIM + GM_DIM)), rng),
      b3: new Array(GM_DIM).fill(0.12),
      W4: makeMat(OUT_DIM, L4_IN, Math.sqrt(2 / (L4_IN + OUT_DIM)), rng),
      b4: new Array(OUT_DIM).fill(0),
      gates: CHANNELS.map(() => 1)
    };
  }

  let bootNet = null;

  function ensureNet(state) {
    const s = state || (GM.core && typeof GM.core.peekState === 'function' ? GM.core.peekState() : null);
    if (!s) {
      if (!bootNet) bootNet = createFreshNet();
      return bootNet;
    }
    if (!s.neuralNet || !Array.isArray(s.neuralNet.W1)) s.neuralNet = bootNet || createFreshNet();
    if (!Array.isArray(s.neuralNet.gates) || s.neuralNet.gates.length !== GM_DIM) {
      s.neuralNet.gates = CHANNELS.map(() => 1);
    }
    return s.neuralNet;
  }

  function encodeContext(ctx = {}) {
    const state = (GM.core && typeof GM.core.peekState === 'function' && GM.core.peekState()) || {};
    const ut = state.teams ? (state.teams.find(t => t.id === state.userTeamId) || state.teams[0]) : null;
    const wins = ut ? ut.w : 0;
    const losses = ut ? ut.l : 0;
    const games = Math.max(1, wins + losses);
    return [
      clamp((ctx.ovr || 75) / 99, 0, 1),
      clamp((ctx.age || 24) / 40, 0, 1),
      clamp((ctx.morale || 75) / 100, 0, 1),
      clamp((ctx.form || 74) / 100, 0, 1),
      clamp((ctx.fitness || 90) / 100, 0, 1),
      clamp(wins / games, 0, 1),
      clamp((ut?.ownerPatience || 70) / 100, 0, 1),
      clamp((state.fanApproval || 65) / 100, 0, 1),
      clamp((state.mediaRep || 65) / 100, 0, 1),
      clamp((ctx.prestige || ut?.prestige || 85) / 99, 0, 1),
      clamp((ctx.salary || 8) / 40, 0, 1),
      clamp((ctx.knowledge || 0) / 100, 0, 1),
      clamp((state.dayOfYear || 1) / 120, 0, 1),
      clamp((state.gamesPlayed || 0) / 82, 0, 1),
      ctx.home ? 1 : 0.35,
      ctx.channel === 'interview' ? 0.9 : ctx.channel === 'social' ? 0.7 : 0.45
    ];
  }

  function forward(xIn, net) {
    const x = xIn.map(v => clamp(v, 0, 1));
    const h1 = net.b1.map((b, j) => Math.tanh(b + net.W1[j].reduce((s, w, i) => s + w * x[i], 0)));
    const h2 = net.b2.map((b, j) => leaky(b + net.W2[j].reduce((s, w, i) => s + w * h1[i], 0)));
    const gmGated = net.b3.map((b, m) => {
      const raw = sigmoid(b + net.W3[m].reduce((s, w, j) => s + w * h2[j], 0));
      return Math.tanh(raw * (net.gates[m] || 1));
    });
    const l4 = gmGated.concat(h2);
    const logits = net.b4.map((b, k) => b + net.W4[k].reduce((s, w, i) => s + w * l4[i], 0));
    const maxL = Math.max(...logits);
    const exps = logits.map(v => Math.exp(clamp(v - maxL, -30, 30)));
    const sum = exps.reduce((a, b) => a + b, 0) || 1;
    const probs = exps.map(v => v / sum);
    return { x, h1, h2, gmGated, probs, pick: probs.indexOf(Math.max(...probs)) };
  }

  function runNet(ctx) {
    const net = ensureNet();
    if (!net || net.enabled === false) throw new Error('neural disabled');
    const fw = forward(encodeContext(ctx), net);
    net.steps = (net.steps || 0) + 1;
    return fw;
  }

  function fallbackPick(list, seedText) {
    if (!list.length) return null;
    let h = 0;
    String(seedText || '').split('').forEach(ch => { h = (h * 31 + ch.charCodeAt(0)) >>> 0; });
    return list[h % list.length];
  }

  function shapePlayer(player, opts = {}) {
    try {
      const fw = runNet({
        channel: 'creation',
        ovr: opts.baseOvr || player.overall,
        age: player.age,
        prestige: opts.prestige
      });
      const keys = ['shooting', 'technical', 'physical', 'iq'];
      keys.forEach((k, i) => {
        const bias = Math.round((fw.gmGated[i % GM_DIM] || 0) * 6);
        player.buckets[k] = clamp((player.buckets[k] || 70) + bias, 55, 98);
      });
      player.overall = GM.core.computeOverall(player.buckets, player.archetype);
      player.pa = clamp(Math.max(player.pa || player.overall, player.overall + Math.round((fw.probs[0] || 0.2) * 8)), player.overall, 99);
      player.morale = clamp(70 + Math.round((fw.probs[1] || 0.2) * 20), 55, 95);
      player.form = clamp(68 + Math.round((fw.probs[2] || 0.2) * 16), 55, 92);
      player.neuralTag = CHANNELS[fw.pick % CHANNELS.length];
      return player;
    } catch (err) {
      player.neuralTag = 'fallback';
      return player;
    }
  }

  function pickInterview(candidates) {
    try {
      const fw = runNet({ channel: 'interview' });
      const ranked = candidates
        .map((c, idx) => ({ c, score: (c.weight || 50) + (fw.probs[idx % OUT_DIM] || 0) * 40 + (fw.gmGated[1] || 0) * 8 }))
        .sort((a, b) => b.score - a.score);
      return ranked[0].c;
    } catch (err) {
      return [...candidates].sort((a, b) => (b.weight || 0) - (a.weight || 0))[0];
    }
  }

  function interviewChoices() {
    const fallback = [
      { id: 'passionate', label: '[Passionate]', text: 'We are building a powerhouse from top to bottom!' },
      { id: 'calm', label: '[Calm]', text: 'Steady development, strong coaching trust, and smart cap management.' }
    ];
    try {
      const fw = runNet({ channel: 'interview' });
      const extra = fw.gmGated[2] > 0
        ? { id: 'accountable', label: '[Accountable]', text: 'That result is on the staff and me. We will fix the rotation and the habits.' }
        : { id: 'future', label: '[Long View]', text: 'The standard is the same in October and April: develop people and protect the budget.' };
      return fw.pick % 2 === 0 ? [fallback[0], fallback[1], extra] : [fallback[1], extra, fallback[0]];
    } catch (err) {
      return fallback;
    }
  }

  function composeSocial(kind, ctx = {}) {
    const state = (GM.core.peekState && GM.core.peekState()) || { fanApproval: 65, dayOfYear: 1, userTeamId: null, teams: [] };
    const ut = (state.teams || []).find(t => t.id === state.userTeamId) || { short: 'BM', city: 'Home', w: 0, l: 0 };
    const star = ctx.star;
    const templates = kind === 'fan'
      ? [
          `${ut.short} fans want cleaner late-game offense after a ${ut.w}-${ut.l} start.`,
          `${star ? star.name : 'The core'} is the timeline topic tonight. Fitness and minutes are the argument.`,
          `Road chatter: can ${ut.city} keep the wage bill calm and still contend?`,
          `Supporters liked the last rotation tweak. They want the bench to keep crashing the glass.`,
          `A skeptical fan wants a clearer board update before the next homestand.`
        ]
      : [
          `Board desk: keep chemistry honest and the cash line above the floor.`,
          `Medical note copied to the GM inbox after the latest workload check.`,
          `Cap office reminder: extensions still have to fit the wage budget.`
        ];
    try {
      const fw = runNet({ channel: 'social', star, ovr: star?.overall, morale: star?.morale });
      const idx = Math.abs(fw.pick) % templates.length;
      const heat = fw.gmGated[2] > 0.15 ? ' The replies are loud.' : ' The room is measured.';
      return templates[idx] + heat;
    } catch (err) {
      return fallbackPick(templates, `${state.dayOfYear}-${kind}`) || templates[0];
    }
  }

  function scoutJudgment(player, scout) {
    try {
      const fw = runNet({ channel: 'scout', ovr: player.overall, age: player.age, knowledge: player.scoutKnowledge });
      const lean = fw.gmGated[3] > 0 ? 'upside lean' : 'role lean';
      const conf = Math.round(55 + (fw.probs[3] || 0.2) * 40);
      return `${scout.name} reads ${player.name} as a ${lean} (${conf}% confidence).`;
    } catch (err) {
      return `${scout.name} filed a standard look on ${player.name}.`;
    }
  }

  function contractLean(player, wage, market) {
    try {
      const fw = runNet({ channel: 'contract', ovr: player.overall, morale: player.morale, salary: wage });
      const mood = (player.morale || 75) / 100;
      return clamp(0.38 + (wage - market) * 0.07 + mood * 0.12 + (fw.probs[4] || 0.1) * 0.2, 0.1, 0.96);
    } catch (err) {
      return clamp(0.42 + (wage - market) * 0.08, 0.12, 0.95);
    }
  }

  Object.assign(GM.neural, {
    CHANNELS,
    createFreshNet,
    ensureNet,
    encodeContext,
    forward,
    runNet,
    shapePlayer,
    pickInterview,
    interviewChoices,
    composeSocial,
    scoutJudgment,
    contractLean
  });
})(window.GM = window.GM || {});
