'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const vm = require('vm');
const { readSignalFile, writeSignalFile, MAX_BYTES } = require('../electron/signalFiles');

const root = path.join(__dirname, '..');

function seeded(seed) {
  let a = seed;
  return () => {
    a = (a + 0x6D2B79F5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// Loads the real page scripts in page order, with a stub DOM.
function boot({ seed = 7, storage = {}, live = null } = {}) {
  const store = { ...storage };
  const written = [];
  const math = Object.defineProperties({}, Object.getOwnPropertyDescriptors(Math));
  math.random = seeded(seed);
  const ctx = {
    console, Date, JSON, Math: math,
    setTimeout: () => 1, clearTimeout: () => {},
    localStorage: { getItem: k => (k in store ? store[k] : null), setItem: (k, v) => { store[k] = String(v); }, removeItem: k => { delete store[k]; } },
    document: { addEventListener: () => {}, getElementById: () => null, createElement: () => ({}), body: { classList: { toggle() {} } } },
    addEventListener: () => {},
    desktopAPI: { isDesktop: true, readStudyForgeSignals: () => live, writeBmSignals: p => { written.push(JSON.parse(JSON.stringify(p))); return { ok: true }; } }
  };
  ctx.window = ctx;
  vm.createContext(ctx);
  const html = fs.readFileSync(path.join(root, 'index.html'), 'utf8');
  // vendor/ is built by prepare:app and only draws the 3D court, which these tests do not open.
  [...html.matchAll(/<script defer src="([^"]+)"/g)].map(m => m[1]).filter(f => f !== 'src/main.js' && !f.startsWith('vendor/'))
    .forEach(f => vm.runInContext(fs.readFileSync(path.join(root, f), 'utf8'), ctx, { filename: f }));
  return { GM: ctx.GM, store, written, ctx };
}

function signals(human = {}, weights = {}) {
  return {
    schema: 'study-forge-signals/2',
    exportedAt: '2026-12-24T12:00:00.000Z',
    generation: { angleWeights: { if_cond: 1.4, connection: 0.6, visual_cloze: 1, before_if: 1, after_if: 1, if_not: 1, ...weights } },
    human: { samples: 400, recall: 0.9, fragile: 0.05, revised: 0.4, depth: 0.9, challenge: 0.6, rhythm: 0.95, fatigue: { b0_10: { ok: 90, n: 100 }, b45p: { ok: 88, n: 100 } }, ...human }
  };
}

const mean = list => list.reduce((a, b) => a + b, 0) / list.length;
const prospects = (GM, n) => Array.from({ length: n }, () => GM.core.createPlayer({ league: 'DRAFT', isProspect: true, baseOvr: 74, age: 19, nationality: 'FRA' }));

test('a live Study Forge file reaches the net, on new and on loaded careers', () => {
  const first = boot({ live: signals() });
  assert.deepEqual([...first.GM.core.getState().neuralNet.gates], [1.4, 0.6, 1, 1, 1, 1]);
  first.GM.core.saveState();
  const again = boot({ live: signals({}, { if_cond: 0.8 }), storage: first.store });
  assert.equal(again.GM.core.getState().neuralNet.gates[0], 0.8);
  assert.equal(again.GM.bridge.status().origin, 'live');
});

test('broken or hostile Study Forge files cannot get into the career', () => {
  [null, [], 'x', { generation: null }, { schema: 'study-forge-signals/2', generation: { angleWeights: 'x' } }].forEach(live => {
    const { GM } = boot({ live });
    assert.equal(GM.bridge.status().origin, 'bundled');
  });
  const wild = signals({ samples: 'many', recall: 99, fatigue: { b45p: { ok: 500, n: 3 } }, journal: 'private' }, { if_cond: 1e9, connection: NaN, if_not: '<img>' });
  const { GM } = boot({ live: wild });
  const net = GM.core.getState().neuralNet;
  assert.equal(net.gates[0], 2);
  assert.ok(net.gates.every(g => g >= 0.4 && g <= 2));
  const clean = GM.bridge.loadSignals().signals.human;
  assert.equal(clean.recall, 1);
  assert.equal(clean.samples, 0);
  assert.equal(clean.fatigue.b45p.ok, 3);
  assert.equal(clean.journal, undefined);
  assert.equal(GM.bridge.importText('{"schema":"other"}').ok, false);
  assert.equal(GM.bridge.importText('not json').ok, false);
});

test('the export holds counts and timings only, and stays out of the save', () => {
  const { GM, store, written } = boot();
  const state = GM.core.getState();
  state.lastMatch = { decisions: [
    { q: 1, margin: -4, type: 'timeout' }, { q: 2, margin: 2, type: 'sub' }, { q: 3, margin: -1, type: 'pace' }, { q: 4, margin: 0, type: 'sub', auto: true }
  ] };
  GM.bridge.exportSignals();
  GM.bridge.exportSignals();
  const out = written[1];
  assert.equal(out.schema, 'bm-signals/2');
  assert.deepEqual(out.play.byKind.match, { n: 3, scored: 3, ok: 2 }, 'a match counts once and assistant calls do not count');
  const text = JSON.stringify(out);
  state.players.concat(state.teams).forEach(x => assert.ok(!text.includes(x.name)));
  GM.core.saveState();
  assert.equal(JSON.parse(store[GM.core.STORAGE_KEY]).bridgeExport, undefined);
});

test('real clicks are timed and scored', () => {
  const { GM } = boot();
  GM.core.getState();
  GM.actions.setTactic('defense', '2-3 Zone');
  const s = GM.playLog.summary();
  assert.equal(s.samples, 1);
  assert.equal(s.byKind.tactics.n, 1);
});

test('prospects vary, keep valid ratings and follow the career rules', () => {
  const { GM } = boot({ seed: 3 });
  GM.core.getState();
  const list = prospects(GM, 600);
  list.forEach(p => {
    assert.ok(p.pa > p.overall || p.pa === 99);
    assert.ok(p.overall >= 55 && p.pa <= 99);
    assert.equal(p.overall, GM.core.computeOverall(p.buckets, p.archetype));
    GM.newgen.TRAITS.forEach(t => assert.ok(Number.isInteger(p.personality[t]) && p.personality[t] >= 1 && p.personality[t] <= 20));
    assert.ok(p.newgen.growth >= 0.6 && p.newgen.growth <= 1.5);
  });
  const room = list.map(p => p.pa - p.overall).sort((a, b) => a - b);
  assert.ok(room[300] <= 10, `median headroom ${room[300]}`);
  assert.ok(room[590] >= 14, `top headroom ${room[590]}`);
  assert.ok(new Set(list.map(p => p.name)).size > 50);
});

test('Study Forge habits shift prospect character, and no data means no shift', () => {
  const avgPro = live => {
    const { GM } = boot({ seed: 11, live });
    GM.core.getState();
    return mean(prospects(GM, 1500).map(p => p.personality.professionalism));
  };
  const strong = avgPro(signals());
  const weak = avgPro(signals({ recall: 0.3, fragile: 0.8, depth: 0, revised: 0, rhythm: 0.2 }));
  const none = avgPro(null);
  assert.ok(strong > none + 0.7, `${strong} vs ${none}`);
  assert.ok(weak < none - 0.7, `${weak} vs ${none}`);
});

test('older saves keep prospect names and ratings when they gain a character', () => {
  const { GM } = boot();
  const old = { id: 'x', name: 'Old Name', nationality: 'USA', overall: 71, pa: 80, buckets: {} };
  GM.newgen.ensureProspects({ draftClass: [old] });
  assert.equal(old.name, 'Old Name');
  assert.equal(old.overall, 71);
  assert.ok(old.newgen && old.personality);
});

test('press conferences have consequences, follow-ups and memory', () => {
  const { GM } = boot({ seed: 5 });
  const state = GM.core.getState();
  let followUps = 0;
  for (let i = 0; i < 25; i++) {
    const conf = GM.interviews.startConference('general');
    assert.ok(conf.questions.length >= 1);
    while (!conf.done) {
      const q = conf.questions[conf.index];
      assert.ok(!/\{\w+\}/.test(q.text + q.answers.map(a => a.text).join('')), q.text);
      if (q.followUp) followUps += 1;
      GM.interviews.answerQuestion(conf, 'confident');
    }
  }
  assert.ok(followUps > 0);
  assert.ok(state.press.history.length <= 60);
  assert.ok(state.press.history[0].text);
  assert.ok(state.fanApproval <= 99 && state.mediaRep >= 1);
  assert.equal(state.press.pending, null);
});

test('every topic and follow-up has a line for every answer', () => {
  const { GM } = boot();
  const P = GM.data.PRESS;
  Object.values(P.TOPICS).concat(Object.values(P.FOLLOW_UPS)).forEach(t => {
    P.ANSWERS.filter(a => a !== 'evasive').forEach(a => assert.ok(t.a[a]));
  });
});

test('the answer head learns a habit and beats the frequency count', () => {
  const { GM } = boot();
  GM.core.getState();
  const answers = GM.data.PRESS.ANSWERS;
  for (let i = 0; i < 160; i++) {
    const topic = i % 4;
    GM.neural.learnAnswer(answers, topic, 15, 0, answers[topic]);
  }
  const hits = [0, 1, 2, 3].map(t => GM.neural.predictAnswer(answers, t, 15, 0));
  assert.ok(hits.every((h, t) => h.trusted && h.answer === answers[t]));
});

test('a full season runs with invitations and a playable new season', () => {
  const { GM } = boot({ seed: 21 });
  const state = GM.core.getState();
  let invited = 0;
  for (let i = 0; i < 400 && state.season === 1; i++) {
    GM.sim.advanceDay();
    if (state.job.status === 'fired') state.job.status = 'employed';
    if (state.press.pending) {
      invited += 1;
      if (invited % 2) GM.interviews.delegate();
    }
  }
  assert.equal(state.season, 2);
  assert.ok(invited >= 5, `invited ${invited}`);
  assert.ok(state.players.every(p => Number.isFinite(p.overall) && Number.isFinite(p.morale)));
});

test('signal files are written whole and junk is refused', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'bm-link-'));
  const file = path.join(dir, 'exports', 'bm-signals.json');
  writeSignalFile(file, { schema: 'bm-signals/2' });
  assert.equal(readSignalFile(file).schema, 'bm-signals/2');
  assert.deepEqual(fs.readdirSync(path.dirname(file)), ['bm-signals.json']);
  assert.throws(() => writeSignalFile(file, { big: 'x'.repeat(MAX_BYTES) }));
  assert.equal(readSignalFile(file).schema, 'bm-signals/2');
  fs.writeFileSync(file, '{"half":');
  assert.equal(readSignalFile(file), null);
  fs.writeFileSync(file, '[1]');
  assert.equal(readSignalFile(file), null);
  assert.equal(readSignalFile(path.join(dir, 'missing.json')), null);
  fs.rmSync(dir, { recursive: true });
});
