'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const loadGame = require('./loadGame');
const loadUi = require('./loadUi');

function roster(GM) {
  const team = GM.core.getUserTeam();
  const rotation = GM.sim.selectRotation(team);
  const players = rotation.players
    .filter(p => (rotation.minutesById[p.id] || 0) >= 18)
    .slice()
    .sort((a, b) => b.overall - a.overall);
  return { team, players, best: players[0], other: players[players.length - 1] };
}

function ratesOver(GM, team, ids, games = 36) {
  const rotation = GM.sim.selectRotation(team);
  const totals = Object.fromEntries(ids.map(id => [id, { pts: 0, min: 0 }]));
  for (let i = 0; i < games; i++) {
    const lines = GM.sim.simBoxScore(rotation, 112);
    ids.forEach(id => {
      totals[id].pts += lines[id]?.pts || 0;
      totals[id].min += lines[id]?.min || 0;
    });
  }
  return Object.fromEntries(ids.map(id => [id, totals[id].pts / Math.max(1, totals[id].min)]));
}

test('with no order, the better player still scores more', () => {
  const GM = loadGame();
  GM.core.resetState();
  const { team, best, other } = roster(GM);
  assert.equal(GM.core.offenseOrder(team).set, false);
  const rates = ratesOver(GM, team, [best.id, other.id]);
  assert.ok(rates[best.id] > rates[other.id], `${best.name} ${rates[best.id]} vs ${other.name} ${rates[other.id]}`);
});

test('the coach can build around a lesser player and give him the shots', () => {
  const GM = loadGame();
  GM.core.resetState();
  const { team, best, other } = roster(GM);
  GM.core.setOffenseOrder(team, 'builtAround', other.id);
  const order = GM.core.offenseOrder(team);
  assert.equal(order.builtAround, other.id);
  assert.equal(order.first, other.id);
  assert.equal(team.tactics.playerInstructions[other.id].playmaking, 'creator');
  assert.equal(team.tactics.playerInstructions[best.id].playmaking, 'finisher');
  const rates = ratesOver(GM, team, [best.id, other.id]);
  assert.ok(rates[other.id] > rates[best.id], `${other.name} ${rates[other.id]} should score faster than ${best.name} ${rates[best.id]}`);
});

test('a second option scores more than a finisher of similar standing', () => {
  const GM = loadGame();
  GM.core.resetState();
  const { team, players, best } = roster(GM);
  const second = players[1];
  const finisher = players[2];
  GM.core.setOffenseOrder(team, 'builtAround', best.id);
  GM.core.setOffenseOrder(team, 'second', second.id);
  assert.equal(GM.core.shotRole(team, second.id), 'second');
  assert.equal(GM.core.shotRole(team, finisher.id), 'finisher');
  const rates = ratesOver(GM, team, [second.id, finisher.id], 48);
  assert.ok(rates[second.id] > rates[finisher.id], `${second.name} ${rates[second.id]} vs ${finisher.name} ${rates[finisher.id]}`);
});

test('Primary Creator becomes the first option', () => {
  const GM = loadGame();
  GM.core.resetState();
  const { team, other } = roster(GM);
  team.tactics.playerInstructions = { [other.id]: { playmaking: 'creator' } };
  GM.core.orderFromDirective(team, other.id, 'playmaking', 'creator');
  assert.equal(GM.core.offenseOrder(team).first, other.id);
  assert.equal(GM.core.shotRole(team, other.id), 'first');
});

test('a coached fallback game gives the chosen option more shots', () => {
  const GM = loadGame();
  GM.core.resetState();
  const { team, best } = roster(GM);
  const starters = GM.core.startingFive(team, GM.sim.selectRotation(team)).slice().sort((a, b) => a.overall - b.overall);
  const other = starters[0].id === best.id ? starters[1] : starters[0];
  GM.core.setOffenseOrder(team, 'builtAround', other.id);
  let chosen = 0;
  let star = 0;
  for (let seed = 1; seed <= 8; seed++) {
    const match = GM.match.createMatch({ homeId: team.id, awayId: team.id === 'BOS' ? 'LAL' : 'BOS', userTeamId: team.id, seed });
    match.simToEnd();
    chosen += match.box[other.id]?.fga || 0;
    star += match.box[best.id]?.fga || 0;
  }
  assert.ok(chosen > star, `chosen ${other.name} ${chosen} shots, best player ${best.name} ${star}`);
});

test('the match spec carries the coach\'s shot order', () => {
  const GM = loadGame();
  GM.core.resetState();
  const { team, other } = roster(GM);
  GM.core.setOffenseOrder(team, 'builtAround', other.id);
  const spec = GM.match.createSpec({ homeId: team.id, awayId: team.id === 'BOS' ? 'LAL' : 'BOS', userTeamId: team.id, seed: 3 });
  const side = spec.teams.find(t => t.id === team.id);
  assert.equal(side.tactics.offenseOrder.first, other.id);
  assert.equal(side.tactics.offenseOrder.builtAround, other.id);
  assert.equal(side.tactics.offenseOrder.set, true);
  const chosen = side.players.find(p => p.id === other.id);
  const best = Math.max(...GM.core.getTeamPlayers(team.id, 'NBA').map(p => p.overall || 0));
  assert.ok(chosen.overall >= Math.min(99, best + 2), `chosen match overall ${chosen.overall} should lead the club's best ${best}`);
  assert.equal(GM.core.findPlayerById(other.id).overall, other.overall);
});

test('the game plan screen lets the coach choose who the offense runs through', () => {
  const GM = loadUi();
  GM.core.resetState();
  GM.actions.setNav('tactics');
  const text = GM.testDocument.getElementById('main-content').textContent.replace(/\s+/g, ' ');
  assert.match(text, /Who we play through/);
  assert.match(text, /Built around/);
  assert.match(text, /Takes the shots/);
  const { other } = roster(GM);
  GM.actions.setOffenseOrder('builtAround', other.id);
  const after = GM.testDocument.getElementById('main-content').textContent.replace(/\s+/g, ' ');
  assert.match(after, new RegExp(other.name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')));
  assert.equal(GM.core.offenseOrder(GM.core.getUserTeam()).first, other.id);
});
