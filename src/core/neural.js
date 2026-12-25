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
  const FORM_REST = 74;
  const SHAPE_GAIN = 1200; // turns the small differences between profiles into about ±2 rating points

  // Outlook head: win probability for a fixture, learned from every league game played.
  const OUTLOOK_IN = 6;
  const OUTLOOK_HIDDEN = 6;
  const OUTLOOK_LR = 0.05;
  const OUTLOOK_MIN_GAMES = 60;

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

  function createOutlook(seed = SEED + 1) {
    const rng = seededRand(seed);
    return {
      W1: makeMat(OUTLOOK_HIDDEN, OUTLOOK_IN, 0.5, rng),
      b1: new Array(OUTLOOK_HIDDEN).fill(0),
      W2: makeMat(1, OUTLOOK_HIDDEN, 0.3, rng)[0],
      b2: 0,
      games: 0,
      homeWins: 0,
      netLoss: Math.LN2,
      baseLoss: Math.LN2
    };
  }

  let bootNet = null;

  function ensureNet(state) {
    const s = state || (GM.core && typeof GM.core.peekState === 'function' ? GM.core.peekState() : null);
    if (!s) {
      if (!bootNet) bootNet = createFreshNet();
      return bootNet;
    }
    if (!s.neuralNet || !Array.isArray(s.neuralNet.W1)) {
      s.neuralNet = bootNet || createFreshNet();
      bootNet = null; // one career owns it, so a new career starts untrained
    }
    if (!Array.isArray(s.neuralNet.gates) || s.neuralNet.gates.length !== GM_DIM) {
      s.neuralNet.gates = CHANNELS.map(() => 1);
    }
    const o = s.neuralNet.outlook;
    if (!o || !Array.isArray(o.W1) || o.W1.length !== OUTLOOK_HIDDEN || o.W1[0].length !== OUTLOOK_IN) {
      s.neuralNet.outlook = createOutlook();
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
    // How far each channel sits above or below its resting value, scaled by its Study Forge gate.
    const lean = net.b3.map((b, m) => {
      const raw = sigmoid(b + net.W3[m].reduce((s, w, j) => s + w * h2[j], 0));
      return (raw - sigmoid(b)) * (net.gates[m] || 1);
    });
    return { x, h1, h2, gmGated, lean, probs, pick: probs.indexOf(Math.max(...probs)) };
  }

  function runNet(ctx) {
    const net = ensureNet();
    if (!net || net.enabled === false) throw new Error('neural disabled');
    const fw = forward(encodeContext(ctx), net);
    net.steps = (net.steps || 0) + 1;
    return fw;
  }

  // Rotation averages, chemistry and record: what a GM can see before tip-off.
  function matchFeatures(home, away, homeRotation, awayRotation) {
    const side = (team, rotation) => {
      const players = rotation.players;
      const mean = (key, rest) => players.length
        ? players.reduce((sum, p) => sum + (p[key] == null ? rest : p[key]), 0) / players.length
        : rest;
      return {
        overall: mean('overall', 70),
        form: mean('form', FORM_REST),
        fitness: mean('fitness', 90),
        chemistry: GM.core.computeTeamChemistry(team).chemistry,
        winRate: (team.w + 1) / (team.w + team.l + 2)
      };
    };
    const h = side(home, homeRotation);
    const a = side(away, awayRotation);
    return [
      clamp((h.overall - a.overall) / 8, -2, 2),
      clamp((h.form - a.form) / 15, -2, 2),
      clamp((h.fitness - a.fitness) / 20, -2, 2),
      clamp((h.chemistry - a.chemistry) / 20, -2, 2),
      clamp((h.winRate - a.winRate) * 2, -2, 2),
      1
    ];
  }

  function outlookForward(o, x) {
    const h = o.W1.map((row, j) => Math.tanh(o.b1[j] + row.reduce((s, w, i) => s + w * x[i], 0)));
    return { h, p: sigmoid(o.b2 + o.W2.reduce((s, w, j) => s + w * h[j], 0)) };
  }

  function homeWinRate(o) {
    return (o.homeWins + 5) / (o.games + 10);
  }

  // Study Forge's policy: the network is used only while it beats the simple baseline.
  function outlookTrusted(o) {
    return o.games >= OUTLOOK_MIN_GAMES && o.netLoss < o.baseLoss;
  }

  // Each game is scored before it is learned from, so the losses compared are out of sample.
  function learnMatch(x, homeWon) {
    const net = ensureNet();
    if (!net || net.enabled === false) return;
    const o = net.outlook;
    const y = homeWon ? 1 : 0;
    const { h, p } = outlookForward(o, x);
    const logLoss = q => -Math.log(clamp(y ? q : 1 - q, 1e-6, 1));
    const keep = Math.min(0.99, o.games / (o.games + 1));
    o.netLoss = o.netLoss * keep + logLoss(p) * (1 - keep);
    o.baseLoss = o.baseLoss * keep + logLoss(homeWinRate(o)) * (1 - keep);

    const lr = OUTLOOK_LR / Math.sqrt(1 + o.games / 600);
    const err = p - y;
    for (let j = 0; j < OUTLOOK_HIDDEN; j++) {
      const back = err * o.W2[j] * (1 - h[j] * h[j]);
      o.W2[j] = clamp(o.W2[j] - lr * err * h[j], -4, 4);
      for (let i = 0; i < OUTLOOK_IN; i++) o.W1[j][i] = clamp(o.W1[j][i] - lr * back * x[i], -4, 4);
      o.b1[j] = clamp(o.b1[j] - lr * back, -4, 4);
    }
    o.b2 = clamp(o.b2 - lr * err, -4, 4);
    o.games += 1;
    o.homeWins += y;
  }

  function winOutlook(homeId, awayId) {
    const o = ensureNet().outlook;
    const home = GM.core.getTeam(homeId);
    const away = GM.core.getTeam(awayId);
    if (!home || !away) return null;
    const trusted = outlookTrusted(o);
    const homeWin = trusted
      ? outlookForward(o, matchFeatures(home, away, GM.sim.selectRotation(home), GM.sim.selectRotation(away))).p
      : homeWinRate(o);
    return { homeWin, source: trusted ? 'neural' : 'baseline', games: o.games };
  }

  function userOutlook() {
    const state = GM.core.peekState && GM.core.peekState();
    const next = state && GM.sim && GM.sim.nextUserFixture ? GM.sim.nextUserFixture(state) : null;
    const outlook = next ? winOutlook(next.homeId, next.awayId) : null;
    if (!outlook) return null;
    return Object.assign(outlook, {
      win: next.homeId === state.userTeamId ? outlook.homeWin : 1 - outlook.homeWin
    });
  }

  function outlookStatus(state) {
    const o = ensureNet(state).outlook;
    return { games: o.games, trusted: outlookTrusted(o), netLoss: o.netLoss, baseLoss: o.baseLoss };
  }

  function fallbackPick(list, seedText) {
    if (!list.length) return null;
    let h = 0;
    String(seedText || '').split('').forEach(ch => { h = (h * 31 + ch.charCodeAt(0)) >>> 0; });
    return list[h % list.length];
  }

  function shapePlayer(player, opts = {}) {
    try {
      const profile = buckets => runNet({
        channel: 'creation',
        ovr: opts.baseOvr || player.overall,
        age: player.age,
        prestige: opts.prestige,
        // No match history yet: the player's own profile is what sets one apart from another.
        form: buckets.shooting,
        fitness: buckets.physical,
        morale: buckets.iq,
        knowledge: buckets.technical
      });
      const base = opts.baseOvr || player.overall;
      const fw = profile(player.buckets);
      // Compare with a flat player of the same level, so talent is reshaped and not inflated.
      const flat = profile({ shooting: base, physical: base, iq: base, technical: base });
      const lean = fw.lean.map((v, i) => v - flat.lean[i]);
      const keys = ['shooting', 'technical', 'physical', 'iq'];
      keys.forEach((k, i) => {
        const bias = clamp(Math.round(lean[i] * SHAPE_GAIN), -4, 4);
        player.buckets[k] = clamp((player.buckets[k] || 70) + bias, 55, 98);
      });
      player.overall = GM.core.computeOverall(player.buckets, player.archetype);
      player.pa = clamp(Math.max(player.pa || player.overall, player.overall + Math.round((fw.probs[0] || 0.2) * 8)), player.overall, 99);
      player.morale = clamp(70 + Math.round((fw.probs[1] || 0.2) * 20), 55, 95);
      player.form = clamp(68 + Math.round((fw.probs[2] || 0.2) * 16), 55, 92);
      player.neuralTag = CHANNELS[lean.indexOf(Math.max(...lean))];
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
  // It is used only once it beats a plain frequency count.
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

  function composeSocial(kind, ctx = {}) {
    const state = (GM.core.peekState && GM.core.peekState()) || { fanApproval: 65, dayOfYear: 1, userTeamId: null, teams: [] };
    const ut = (state.teams || []).find(t => t.id === state.userTeamId) || { short: 'BM', city: 'Home', w: 0, l: 0 };
    const star = ctx.star;
    if (kind !== 'fan') {
      return fallbackPick([
        `Board desk: keep chemistry honest and the cash line above the floor.`,
        `Medical note copied to the GM inbox after the latest workload check.`,
        `Cap office reminder: extensions still have to fit the wage budget.`
      ], `${state.dayOfYear}-${kind}`);
    }
    const outlook = userOutlook();
    const win = outlook ? outlook.win : 0.5;
    let templates;
    if (win >= 0.6) {
      templates = [
        `${ut.short} fans are calling the next one a win already. ${ut.w}-${ut.l} has them loud.`,
        `Supporters expect a comfortable night next time out and want the bench to get minutes.`,
        `${star ? star.name : 'The core'} is the timeline topic. Fans want a statement game next.`
      ];
    } else if (win <= 0.4) {
      templates = [
        `${ut.short} fans are bracing for the next one. ${ut.w}-${ut.l} and the matchup looks rough.`,
        `A skeptical fan wants to see a different rotation before the next tip-off.`,
        `Can ${star ? star.name : 'the core'} carry ${ut.city} through the next one? The replies are split.`
      ];
    } else {
      templates = [
        `${ut.short} fans want cleaner late-game offense at ${ut.w}-${ut.l}. The next one is a coin flip.`,
        `${star ? star.name : 'The core'} is the timeline topic tonight. Fitness and minutes are the argument.`,
        `Road chatter: can ${ut.city} keep the wage bill calm and still contend?`
      ];
    }
    return fallbackPick(templates, `${state.season}-${state.dayOfYear}-${kind}`);
  }

  // The scout's read of the player's room to grow. A less accurate scout misses by more.
  function scoutJudgment(player, scout) {
    const accuracy = scout.accuracy || 80;
    const roll = seededRand(Array.from(`${player.id}-${scout.id || scout.name}`)
      .reduce((h, ch) => (h * 31 + ch.charCodeAt(0)) >>> 0, 7))();
    const read = (player.pa - player.overall) + (roll * 2 - 1) * (100 - accuracy) / 4;
    const lean = read >= 6 ? 'upside lean' : 'role lean';
    const knowledge = clamp((player.scoutKnowledge || 0) / 100, 0, 1);
    return `${scout.name} reads ${player.name} as ${read >= 6 ? 'an' : 'a'} ${lean} (${Math.round(accuracy * (0.7 + 0.3 * knowledge))}% confidence).`;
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
    contractLean,
    matchFeatures,
    learnMatch,
    winOutlook,
    userOutlook,
    outlookStatus
  });
})(window.GM = window.GM || {});
