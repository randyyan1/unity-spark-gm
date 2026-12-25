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

  // Orders press questions: editorial weight first, nudged by the matrix so careers do not all sound alike.
  function rankQuestions(candidates) {
    let probs = [];
    try {
      probs = runNet({ channel: 'interview' }).probs;
    } catch (err) {
      /* editorial weight alone */
    }
    return candidates
      .map((c, idx) => ({ c, score: c.weight + (probs[idx % OUT_DIM] || 0) * 40 }))
      .sort((a, b) => b.score - a.score)
      .map(x => x.c);
  }

  // The answer head learns which kind of answer this person gives to which kind of question.
  // It is the only part of the net that trains, and it is used only once it beats a plain frequency count.
  const HEAD_LR = 0.12;
  const HEAD_L2 = 0.0005;
  const HEAD_MIN = 12;

  function ensureAnswerHead(net, answers, inputDim) {
    const h = net.answerHead;
    const valid = h && Array.isArray(h.W) && h.W.length === answers.length && h.W.every(r => Array.isArray(r) && r.length === inputDim && r.every(Number.isFinite));
    if (!valid) {
      net.answerHead = {
        W: answers.map(() => new Array(inputDim).fill(0)),
        b: answers.map(() => 0),
        counts: answers.map(() => 0),
        n: 0,
        hit: 0.25,
        baseHit: 0.25
      };
    }
    return net.answerHead;
  }

  function answerInput(topicIdx, topicCount, mood) {
    const fw = runNet({ channel: 'interview' });
    const topic = new Array(topicCount).fill(0);
    topic[topicIdx] = 1;
    return fw.gmGated.concat(fw.h2.map(v => clamp(v, -1, 1)), topic, [clamp(mood, -1, 1)]);
  }

  function headProbs(head, x) {
    const logits = head.W.map((row, k) => head.b[k] + row.reduce((s, w, i) => s + w * x[i], 0));
    const top = Math.max(...logits);
    const exps = logits.map(v => Math.exp(v - top));
    const sum = exps.reduce((a, b) => a + b, 0);
    return exps.map(v => v / sum);
  }

  const argmax = list => list.indexOf(Math.max(...list));

  function predictAnswer(answers, topicIdx, topicCount, mood) {
    const net = ensureNet();
    const x = answerInput(topicIdx, topicCount, mood);
    const head = ensureAnswerHead(net, answers, x.length);
    const trusted = head.n >= HEAD_MIN && head.hit > head.baseHit;
    const total = head.counts.reduce((a, b) => a + b, 0);
    const base = head.counts.map(c => (c + 1) / (total + answers.length));
    const probs = trusted ? headProbs(head, x) : base;
    const idx = argmax(probs);
    return { answer: answers[idx], confidence: total >= 4 ? probs[idx] : 0, trusted, samples: head.n };
  }

  function learnAnswer(answers, topicIdx, topicCount, mood, chosen) {
    const target = answers.indexOf(chosen);
    if (target < 0) return;
    const x = answerInput(topicIdx, topicCount, mood);
    const head = ensureAnswerHead(ensureNet(), answers, x.length);
    const probs = headProbs(head, x);
    head.hit = head.hit * 0.92 + (argmax(probs) === target ? 0.08 : 0);
    head.baseHit = head.baseHit * 0.92 + (argmax(head.counts) === target ? 0.08 : 0);
    head.W.forEach((row, k) => {
      const err = (k === target ? 1 : 0) - probs[k];
      for (let i = 0; i < row.length; i++) row[i] = clamp(row[i] + HEAD_LR * (err * x[i] - HEAD_L2 * row[i]), -4, 4);
      head.b[k] = clamp(head.b[k] + HEAD_LR * err, -4, 4);
    });
    head.counts[target] += 1;
    head.n += 1;
  }

  /** Words for the brackets in a fan post. Anything unknown stays out, so posts that need it are skipped. */
  function fanWords(state, team) {
    const roster = state.players.filter(p => p.teamId === team.id && p.league === 'NBA').sort((a, b) => b.overall - a.overall);
    const last = (GM.sim.userResults ? GM.sim.userResults(state) : []).slice(-1)[0];
    const run = Math.max(roster[0]?.hotStreak || 0, roster[0]?.coldStreak || 0);
    const games = team.w + team.l;
    const winPct = games ? team.w / games : 0.5;
    return {
      mood: winPct >= 0.62 ? 'flying' : winPct <= 0.4 ? 'falling' : 'steady',
      vars: {
        city: team.city,
        short: team.short,
        nick: team.name.split(' ').pop(),
        record: games ? `${team.w}-${team.l}` : null,
        streak: run >= 3 && (roster[0].hotStreak >= 3) === (winPct >= 0.5) ? run : null,
        star: roster[0]?.name,
        second: roster[1]?.name,
        kid: roster.find(p => p.age <= 22)?.name,
        opp: last ? GM.core.getTeam(last.oppId).name.split(' ').pop() : null
      }
    };
  }

  const fillBlanks = (text, vars) => text.replace(/\{(\w+)\}/g, (m, key) => (vars[key] == null ? m : String(vars[key])));

  /** One fan post: who wrote it and what they said. The network leans towards a post, and nothing repeats until ten others have run. */
  function composeSocial(state) {
    const team = state.teams.find(t => t.id === state.userTeamId) || state.teams[0];
    const { mood, vars } = fanWords(state, team);
    const recent = state.fanPostsUsed || [];
    const ready = GM.data.FAN_POSTS[mood].filter(text => !/\{/.test(fillBlanks(text, vars)));
    const fresh = ready.filter(text => !recent.includes(text));
    const pool = fresh.length ? fresh : ready;
    let lean = 0;
    try {
      lean = Math.abs(runNet({ channel: 'social', ovr: team.prestige, morale: state.fanApproval }).pick);
    } catch (err) {
      lean = 0;
    }
    const text = pool[(lean + (state.dayOfYear || 0)) % pool.length];
    state.fanPostsUsed = [text, ...recent].slice(0, 10);
    const account = GM.data.FAN_ACCOUNTS[(state.dayOfYear || 0) % GM.data.FAN_ACCOUNTS.length];
    return { author: fillBlanks(account.author, vars), handle: fillBlanks(account.handle, vars).toLowerCase(), body: fillBlanks(text, vars) };
  }

  function scoutJudgment(player, scout) {
    try {
      const fw = runNet({ channel: 'scout', ovr: player.overall, age: player.age, knowledge: player.scoutKnowledge });
      const lean = fw.gmGated[3] > 0 ? 'an upside pick' : 'a role player';
      const conf = Math.round(55 + (fw.probs[3] || 0.2) * 40);
      return `${scout.name} reads ${player.name} as ${lean} (${conf}% confidence).`;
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
    rankQuestions,
    predictAnswer,
    learnAnswer,
    composeSocial,
    scoutJudgment,
    contractLean
  });
})(window.GM = window.GM || {});
