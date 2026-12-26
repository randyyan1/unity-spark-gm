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
