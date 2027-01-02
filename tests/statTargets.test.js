'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const loadGame = require('./loadGame');
const loadUi = require('./loadUi');

function setup(load = loadGame) {
  const GM = load();
  GM.core.resetState();
  const team = GM.core.getUserTeam();
  const rotation = GM.sim.selectRotation(team);
  const five = GM.core.startingFive(team, rotation);
  return { GM, team, rotation, five, usual: GM.core.usualLines(team) };
}

function mean(GM, rotation, id, key, games = 500) {
  let sum = 0;
  for (let i = 0; i < games; i++) sum += GM.sim.simBoxScore(rotation, 112)[id][key];
  return sum / games;
}

/** Players say yes, so a test measures the target and not one person's mood. */
const willing = (p, team) => Object.assign(p, { trust: 90, vision: 90, visionTeam: team.id, personality: { ...p.personality, determination: 15, ambition: 10, professionalism: 15 } });

test('the usual line matches what simulated games give', () => {
  const { GM, rotation, five, usual } = setup();
  five.forEach(p => {
    const got = mean(GM, rotation, p.id, 'pts');
    assert.ok(Math.abs(got - usual[p.id].pts) < 2.5, `${p.name} usually ${usual[p.id].pts}, had ${got}`);
  });
});

test('a target moves a player towards the number, and the score stays the team\'s', () => {
  const { GM, team, rotation, five, usual } = setup();
  const p = willing(five[0], team);
  const want = { pts: Math.round(usual[p.id].pts * 1.25), ast: Math.round(usual[p.id].ast) + 2 };
  const before = { pts: mean(GM, rotation, p.id, 'pts'), ast: mean(GM, rotation, p.id, 'ast') };
  const said = GM.core.tellTargets(team, p.id, want);
  assert.ok(said.ok && said.reply);
  assert.ok(mean(GM, rotation, p.id, 'pts') > before.pts * 1.08);
  assert.ok(mean(GM, rotation, p.id, 'ast') > before.ast * 1.08);
  const lines = GM.sim.simBoxScore(rotation, 112);
  assert.equal(Object.values(lines).reduce((s, l) => s + l.pts, 0), 112);
});

test('asking for less is a ceiling, and an ambitious player does not like it', () => {
  const { GM, team, rotation, five, usual } = setup();
  const p = [...five].sort((a, b) => usual[b.id].pts - usual[a.id].pts)[0];
  willing(p, team).personality.ambition = 18;
  const morale = p.morale;
  const before = mean(GM, rotation, p.id, 'pts');
  const said = GM.core.tellTargets(team, p.id, { pts: Math.round(usual[p.id].pts * 0.6) });
  assert.equal(said.mood, 'sour');
  assert.ok(p.morale < morale);
  const { want } = GM.core.targetsOf(team)[p.id];
  assert.equal(want.pts.most, true);
  assert.equal(GM.core.targetReached(want.pts, want.pts.n), true);
  assert.equal(GM.core.targetReached(want.pts, want.pts.n + 1), false);
  assert.ok(mean(GM, rotation, p.id, 'pts') < before * 0.95);
});

test('the wrong number costs the team, and targets can never be worth much', () => {
  const { GM, team, rotation, five, usual } = setup();
  assert.equal(GM.core.targetWorth(team, rotation), 0);
  const skill = p => GM.core.TARGET_STATS.pts.skill(GM.core.attributesFor(p));
  const poor = [...five].sort((a, b) => skill(a) - skill(b))[0];
  GM.core.tellTargets(team, poor.id, { pts: Math.round(usual[poor.id].pts) + 18 });
  assert.ok(GM.core.targetWorth(team, rotation) < 0);
  rotation.players.forEach(p => GM.core.tellTargets(team, p.id, { pts: 40, reb: 15, ast: 15 }));
  assert.ok(GM.core.targetWorth(team, rotation) >= -1.8 && GM.core.targetWorth(team, rotation) < 0);
});

test('three numbers at most, nonsense is dropped, and nothing asked clears him', () => {
  const { GM, team, five } = setup();
  const id = five[0].id;
  GM.core.tellTargets(team, id, { pts: 20, reb: 5, ast: 5, stl: 2, luck: 9, blk: 'x' });
  assert.deepEqual(Object.keys(GM.core.targetsOf(team)[id].want), ['pts', 'reb', 'ast']);
  assert.equal(GM.core.tellTargets(team, id, {}).cleared, true);
  assert.deepEqual(Object.keys(GM.core.targetsOf(team)), []);
  const other = GM.core.getState().teams.find(t => t.id !== team.id);
  assert.equal(GM.core.tellTargets(other, GM.core.getTeamPlayers(other.id, 'NBA')[0].id, { pts: 20 }).ok, false);
});

test('a player who leaves takes no target with him, and a club you leave has none', () => {
  const { GM, team, five } = setup();
  GM.core.tellTargets(team, five[0].id, { pts: 25 });
  const state = GM.core.getState();
  const other = state.teams.find(t => t.id !== team.id);
  state.userTeamId = other.id;
  assert.equal(Object.keys(GM.core.targetsOf(team)).length, 0);
  state.userTeamId = team.id;
  five[0].teamId = other.id;
  assert.equal(Object.keys(GM.core.targetsOf(team)).length, 0);
});

test('a played game keeps what was asked and what came of it', () => {
  const { GM, team, five } = setup();
  GM.core.tellTargets(team, five[0].id, { pts: 2 });
  const other = GM.core.getState().teams.find(t => t.id !== team.id);
  const result = GM.sim.simGamePair(team.id, other.id);
  const [[id, key, n, most, got]] = result.book.asked;
  assert.deepEqual([id, key, n], [five[0].id, 'pts', GM.core.targetsOf(team)[five[0].id].want.pts.n]);
  const rec = GM.core.targetsOf(team)[id];
  assert.equal(rec.games, 1);
  assert.equal(rec.met, (most ? got <= n : got >= n) ? 1 : 0);
});

test('a coached match hears the targets: the word he starts with and the ratings he leans on', () => {
  const { GM, team, five, usual } = setup();
  const p = willing(five[0], team);
  const fixture = { homeId: team.id, awayId: GM.core.getState().teams.find(t => t.id !== team.id).id, userTeamId: team.id, seed: 5 };
  const rate = () => GM.match.createSpec(fixture).teams[0].players.find(x => x.id === p.id).ratings;
  const before = rate();
  GM.core.tellTargets(team, p.id, { ast: Math.round(usual[p.id].ast) + 4 });
  assert.ok(rate().pass > before.pass || before.pass === 99);
  const match = GM.match.createMatch(fixture);
  assert.equal(match.sides[0].players[p.id].brief.kind, 'feed');
  assert.ok(Object.values(match.sides[1].players).every(x => x.brief.kind === ''));
});

test('the tactics screen sets a target, tells the player and shows his answer', () => {
  const { GM, team, five } = setup(loadUi);
  GM.actions.setNav('tactics');
  GM.actions.openStatTargets(five[0].id);
  const text = () => GM.testDocument.getElementById('main-content').textContent.replace(/\s+/g, ' ');
  assert.match(text(), /Usually/);
  GM.actions.nudgeStatTarget(five[0].id, 'pts', 1);
  assert.equal(Object.keys(GM.core.targetsOf(team)).length, 0, 'nothing is said before you tell him');
  GM.actions.tellStatTargets(five[0].id);
  const rec = GM.core.targetsOf(team)[five[0].id];
  assert.ok(rec.want.pts.n > 0);
  assert.ok(text().includes(rec.reply), 'his answer is on the screen');
  GM.actions.dropStatTarget(five[0].id, 'pts');
  GM.actions.tellStatTargets(five[0].id);
  assert.equal(Object.keys(GM.core.targetsOf(team)).length, 0);
});
