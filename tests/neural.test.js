'use strict';

// The parts of the network that learn or shape players, played through real seasons.

const test = require('node:test');
const assert = require('node:assert/strict');
const loadGame = require('../test/loadGame.js');

const start = () => {
  const GM = loadGame();
  return { GM, state: GM.core.getState() };
};

const play = (GM, days) => { for (let i = 0; i < days; i++) GM.sim.advanceDay(); };

test('the network learns from every league game and beats the home-court average', () => {
  const { GM, state } = start();
  assert.equal(GM.neural.userOutlook(state).source, 'baseline');
  play(GM, 82);
  const o = GM.neural.outlookStatus(state);
  assert.equal(o.games, 82 * state.teams.length / 2);
  assert(o.netLoss < o.baseLoss - 0.03, `network ${o.netLoss}, home-court average ${o.baseLoss}`);
  const byLevel = [...state.teams].sort((a, b) => b.w - a.w);
  const good = GM.neural.winOutlook(byLevel[0].id, byLevel.at(-1).id);
  const bad = GM.neural.winOutlook(byLevel.at(-1).id, byLevel[0].id);
  assert(good.source === 'neural' && good.homeWin > 0.7 && bad.homeWin < 0.4, `${good.homeWin} and ${bad.homeWin}`);
});

test('what it learned is saved with the career, and a new career starts untrained', () => {
  const { GM, state } = start();
  play(GM, 3);
  const saved = JSON.parse(JSON.stringify(state));
  GM.core.setState(saved);
  assert.equal(GM.neural.outlookStatus(saved).games, 45);
  GM.core.resetState();
  assert.equal(GM.neural.outlookStatus(GM.core.getState()).games, 0);
});

test('a save from before this gets a learning part without losing its network', () => {
  const { GM, state } = start();
  const { W1 } = state.neuralNet;
  delete state.neuralNet.outlook;
  GM.neural.ensureNet(state);
  assert.equal(state.neuralNet.W1, W1);
  assert.equal(GM.neural.outlookStatus(state).games, 0);
});

test('new players come out at the level asked for, and are not all shaped the same way', () => {
  const { GM } = start();
  const made = Array.from({ length: 400 }, () => GM.core.createPlayer({ teamId: null, league: 'FA', baseOvr: 76 }));
  const level = GM.core.avg(made.map(p => p.overall));
  assert(Math.abs(level - 76) < 1, `average ${level}`);
  assert(new Set(made.map(p => p.neuralTag)).size >= 3);
});

test('scout reports tell players apart and never call an unknown player anything', () => {
  const { GM, state } = start();
  const scout = state.scouts[0];
  const views = new Set();
  state.players.filter(p => p.teamId && p.teamId !== state.userTeamId).slice(0, 80).forEach(p => {
    p.potKnown = 100;
    scout.targetId = p.id;
    views.add(GM.sim.fileReport(state, scout, p).notes.match(/ as (.+?), at their best/)[1]);
  });
  assert(views.size >= 3, [...views].join('; '));
  const abroad = state.worldProPlayers[0];
  abroad.scoutKnowledge = 0;
  assert.match(GM.sim.fileReport(state, scout, abroad).notes, /needs a longer look/);
});

test('fan posts about the next game match your chances in it', () => {
  const { GM, state } = start();
  play(GM, 82 - 7);
  const bucket = body => ['favoured', 'tossup', 'underdog'].find(k => GM.data.FAN_POSTS[k]
    .some(t => new RegExp(`^${t.replace(/[.?]/g, '\\$&').replace(/\{\w+\}/g, '.+')}$`).test(body)));
  const seen = new Set();
  state.teams.forEach(t => {
    state.userTeamId = t.id;
    const { win, source } = GM.neural.userOutlook(state);
    assert.equal(source, 'neural');
    const got = bucket(GM.neural.composeSocial(state).body);
    assert.equal(got, win >= 0.6 ? 'favoured' : win <= 0.4 ? 'underdog' : 'tossup');
    seen.add(got);
  });
  assert(seen.size >= 2);
});

test('players lean towards moves that work for them and away from ones that do not', () => {
  const { GM, state } = start();
  const p = state.players.find(x => x.pos === 'PG' && x.league === 'NBA');
  const others = state.players.filter(x => x !== p && x.league === 'NBA').slice(0, 60);
  const before = GM.moves.odds(p, 'dribble');
  for (let game = 0; game < 25; game++) {
    others.forEach(o => ['cross', 'hesi'].forEach(id => GM.moves.learn(o, 'dribble', id, 2, 4)));
    GM.moves.learnGame({ [p.id]: { dribble: { cross: [1, 4], hesi: [4, 4] } } });
  }
  const after = GM.moves.odds(p, 'dribble');
  assert(after.hesi > before.hesi * 1.3, `hesitation ${before.hesi} to ${after.hesi}`);
  assert(after.cross < before.cross, `crossover ${before.cross} to ${after.cross}`);
  assert(Math.abs(Object.values(after).reduce((a, b) => a + b, 0) - 1) < 1e-9);
});

test('nobody uses a move they are not good enough for, and bad results are ignored', () => {
  const { GM, state } = start();
  const p = state.players.find(x => x.pos === 'C' && GM.core.attributesFor(x).pass < 78);
  GM.moves.learn(p, 'pass', 'nolook', 50, 50);
  assert.equal(GM.moves.odds(p, 'pass').nolook, 0);
  const saved = JSON.stringify(p.moves);
  [['pass', 'nothing', 1, 1], ['handle', 'smooth', 1, 1], ['pass', 'chest', NaN, 3], ['pass', 'chest', 1, 0]].forEach(args => GM.moves.learn(p, ...args));
  assert.equal(JSON.stringify(p.moves), saved);
  GM.moves.learnGame({ nobody: { pass: { chest: [1, 1] } } });
});

test('styles change over seasons without anyone being told to, and looks change at most once a year', () => {
  const { GM } = start();
  // A look is settled at the end of a player's first season with results.
  const look = () => new Map(GM.core.getState().players.filter(p => GM.records.openMoves(p)?.look).map(p => [p.id, ['handle', 'form'].map(k => GM.moves.favourite(p, k))]));
  let last = look();
  for (let season = 0; season < 3; season++) {
    const { season: now } = GM.core.getState();
    while (GM.core.getState().season === now) {
      if (GM.core.getState().job) GM.core.getState().job.status = 'employed';
      GM.sim.advanceDay();
    }
    const next = look();
    next.forEach((l, id) => { if (last.has(id)) assert(l.filter((x, i) => x !== last.get(id)[i]).length <= 1); });
    last = next;
  }
  const { players } = GM.core.getState();
  const changed = players.filter(p => GM.records.openMoves(p)?.log.length).length;
  assert(changed > 60 && changed < players.length, `${changed} of ${players.length} players changed something`);
  players.filter(p => p.moves).forEach(p => GM.moves.KINDS.forEach(kind => assert(Object.values(GM.moves.odds(p, kind)).every(v => v >= 0 && v <= 1))));
});
