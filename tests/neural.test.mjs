import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';

const root = path.join(import.meta.dirname, '..');

// Loads the game's data, core, bridge and simulation scripts in index.html order, without the UI.
function loadGame({ store = {}, desktopAPI } = {}) {
  const html = fs.readFileSync(path.join(root, 'index.html'), 'utf8');
  const files = [...html.matchAll(/<script defer src="(src\/(?:data|core|bridge|sim)\/[^"]+)"/g)].map(m => m[1]);
  const saved = new Map(Object.entries(store));
  const ctx = vm.createContext({
    console, Math, Date, JSON, desktopAPI,
    setTimeout: () => 1, clearTimeout: () => {},
    localStorage: {
      getItem: k => (saved.has(k) ? saved.get(k) : null),
      setItem: (k, v) => saved.set(k, v),
      removeItem: k => saved.delete(k)
    }
  });
  ctx.window = ctx;
  files.forEach(f => vm.runInContext(fs.readFileSync(path.join(root, f), 'utf8'), ctx, { filename: f }));
  return { GM: ctx.GM, saved };
}

function playSeason(GM) {
  const state = GM.core.getState();
  for (let day = 0; day < 120 && state.gamesPlayed < 82; day++) {
    state.job.status = 'employed'; // a losing run can get the GM fired, which stops the clock
    GM.sim.advanceDay();
  }
  assert.equal(state.gamesPlayed, 82);
  return state;
}

const signals = weight => ({
  source: 'study-forge',
  exportedAt: '2026-12-25T00:00:00.000Z',
  generation: { angleWeights: { if_cond: weight, if_not: 1, before_if: 1, after_if: 1, visual_cloze: 1, connection: 1 } }
});

test('win outlook starts on the baseline, then learns from league games and beats it', () => {
  const { GM } = loadGame();
  const state = GM.core.getState();
  assert.equal(GM.neural.userOutlook().source, 'baseline');
  playSeason(GM);
  const status = GM.neural.outlookStatus(state);
  assert.ok(status.games >= 300);
  assert.ok(status.trusted);
  assert.ok(status.netLoss < status.baseLoss - 0.1, `${status.netLoss} vs ${status.baseLoss}`);
});

test('the network is not used while it does worse than the baseline', () => {
  const { GM } = loadGame();
  const state = playSeason(GM);
  state.gamesPlayed = 10;
  state.neuralNet.outlook.netLoss = state.neuralNet.outlook.baseLoss + 0.1;
  assert.equal(GM.neural.userOutlook().source, 'baseline');
});

test('what the network learned survives save and reload, and older saves gain the new head', () => {
  const { GM, saved } = loadGame();
  playSeason(GM);
  const games = GM.neural.outlookStatus(GM.core.getState()).games;
  const again = loadGame({ store: Object.fromEntries(saved) }).GM;
  assert.equal(again.neural.outlookStatus(again.core.getState()).games, games);

  const [key, raw] = [...saved].find(([, v]) => v.includes('"neuralNet"') && v.includes('"teams"'));
  const old = JSON.parse(raw);
  delete old.neuralNet.outlook;
  const migrated = loadGame({ store: { [key]: JSON.stringify(old) } }).GM;
  assert.equal(migrated.neural.outlookStatus(migrated.core.getState()).games, 0);
});

test('a new career starts with an untrained outlook', () => {
  const { GM } = loadGame();
  playSeason(GM);
  GM.core.resetState();
  assert.equal(GM.neural.outlookStatus(GM.core.getState()).games, 0);
});

test('generated players keep their talent level and scouts disagree by player', () => {
  const { GM } = loadGame();
  const players = Array.from({ length: 400 }, () => GM.core.createPlayer({ teamId: 'x', baseOvr: 75 }));
  const drift = players.reduce((sum, p) => sum + p.overall - 75, 0) / players.length;
  assert.ok(Math.abs(drift) < 1.2, `average rating drift ${drift}`);
  assert.ok(new Set(players.map(p => p.neuralTag)).size >= 4);
  const scout = { id: 's1', name: 'Scout', accuracy: 100 };
  const room = players.find(p => p.pa - p.overall >= 8);
  const done = players.find(p => p.pa - p.overall <= 2);
  assert.match(GM.neural.scoutJudgment(room, scout), /upside lean/);
  assert.match(GM.neural.scoutJudgment(done, scout), /role lean/);
});

test('the bridge prefers live Study Forge signals and bounds what it accepts', () => {
  const live = loadGame({ desktopAPI: { readStudyForgeSignals: () => signals(1.7) } }).GM;
  assert.equal(live.core.getState().neuralNet.gates[0], 1.7);
  assert.equal(live.bridge.status().origin, 'live');
  assert.equal(live.bridge.status().exportedAt, '2026-12-25T00:00:00.000Z');

  const wild = loadGame({ desktopAPI: { readStudyForgeSignals: () => signals(500) } }).GM;
  assert.equal(wild.core.getState().neuralNet.gates[0], 2);

  const none = loadGame({ desktopAPI: { readStudyForgeSignals: () => null } }).GM;
  assert.equal(none.bridge.status().origin, 'bundled');
});
