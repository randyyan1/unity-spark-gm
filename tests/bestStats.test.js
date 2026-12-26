'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const loadGame = require('../test/loadGame');

test('steals, blocks and threes add up over a season like they do in the league', () => {
  const GM = loadGame();
  const state = GM.core.getState();
  for (let i = 0; i < 25; i++) GM.sim.advanceDay();
  const nba = state.players.filter(p => p.league === 'NBA' && p.extra);
  const games = state.teams.reduce((n, t) => n + t.w + t.l, 0);
  const team = key => nba.reduce((n, p) => n + p.extra[key], 0) / games;
  assert.ok(team('stl') > 5.5 && team('stl') < 11, `steals ${team('stl')}`);
  assert.ok(team('blk') > 3 && team('blk') < 8, `blocks ${team('blk')}`);
  assert.ok(team('tpm') > 8.5 && team('tpm') < 17, `threes ${team('tpm')}`);
  nba.forEach(p => assert.ok(p.extra.tpm * 3 <= p.pts, p.name));
});

test('a player is shown where he stands out, not always points, rebounds and assists', () => {
  const GM = loadGame();
  const state = GM.core.getState();
  const [p] = GM.core.getTeamPlayers(state.userTeamId, 'NBA');
  assert.deepEqual(GM.sim.bestStats(state, { ...p, gp: 0, history: [] }).length, 0);
  for (let i = 0; i < 12; i++) GM.sim.advanceDay();
  const wall = { ...p, gp: 10, minTotal: 300, pts: 80, reb: 170, ast: 5, extra: { gp: 10, stl: 1, blk: 60, tpm: 0 } };
  const best = GM.sim.bestStats(state, wall);
  assert.equal(best.length, 3);
  assert.deepEqual([...best.slice(0, 2).map(s => s.key)].sort(), ['blk', 'reb']);
  // A career begun before these were counted shows the three it has.
  assert.deepEqual([...GM.sim.bestStats(state, { ...wall, extra: undefined }).map(s => s.key)].sort(), ['ast', 'pts', 'reb']);
});
