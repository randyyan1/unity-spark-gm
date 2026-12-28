'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const loadGame = require('./loadGame');

function start() {
  const GM = loadGame();
  return { GM, core: GM.core, team: GM.core.getUserTeam(), league: GM.core.getState().players.filter(p => p.league === 'NBA') };
}

test('a player keeps his rating at home, gains a little at best and drops far from it', () => {
  const { core, league } = start();
  const effects = (from, to) => league.filter(p => p.pos === from).map(p => core.placeEffect(p, to));
  const mean = list => list.reduce((a, b) => a + b, 0) / list.length;
  core.POSITIONS.forEach(pos => assert.ok(effects(pos, pos).every(e => e === 0)));
  const guards = [...effects('PG', 'SG'), ...effects('SG', 'PG')];
  assert.ok(guards.some(e => e > 0) && guards.some(e => e < 0));
  assert.ok(Math.max(...guards) <= 4);
  assert.ok(mean(effects('PG', 'SG')) > mean(effects('PG', 'SF')) && mean(effects('PG', 'SF')) > mean(effects('PG', 'PF')) && mean(effects('PG', 'PF')) > mean(effects('PG', 'C')) - 0.01);
  assert.ok(mean(effects('C', 'PG')) < -15);
});

test('moving a player trades positions within his unit and leaves the profile alone', () => {
  const { core, team } = start();
  const { starters, second } = core.unitsOf(team);
  for (const unit of [starters, second]) {
    const [a, b] = [unit[0], unit[3]];
    const [from, to, was] = [core.placeOf(team, a), core.placeOf(team, b), [a.pos, a.overall]];
    assert.ok(core.setSpot(team, a.id, to));
    assert.deepEqual([core.placeOf(team, a), core.placeOf(team, b)], [to, from]);
    assert.deepEqual([a.pos, a.overall], was);
    core.setSpot(team, a.id, from);
    assert.equal(core.placeOf(team, b), to);
  }
  assert.equal(Object.keys(team.tactics.spots).length, 0);
});

test('a guard at center weakens the club in simulated games and in the match', () => {
  const { GM, core, team } = start();
  const strength = () => GM.sim.teamStrength(team, GM.sim.selectRotation(team));
  const spec = () => GM.match.createSpec({ ...GM.sim.nextUserMatch(core.getState()), userTeamId: team.id, seed: 1 }).teams.find(t => t.id === team.id);
  const [guard] = core.unitsOf(team).starters;
  const man = () => spec().players.find(p => p.id === guard.id);
  const [strong, before] = [strength(), man()];
  core.setSpot(team, guard.id, 'C');
  const after = man();
  assert.ok(strength() < strong - 2);
  assert.equal(after.pos, 'C');
  assert.equal(after.overall, core.ratingAt(guard, 'C'));
  assert.ok(Math.abs(after.takeover - before.takeover - core.placeEffect(guard, 'C')) < 1e-9);
  assert.equal(spec().starters[4], guard.id);
});

test('a substitute brought in plays where the starter did', () => {
  const { core, team } = start();
  const { starters, second } = core.unitsOf(team);
  const [out, sub] = [starters[0], second[4]];
  core.bringIn(team, out.id, sub.id);
  assert.ok(core.unitsOf(team).starters.includes(sub));
  assert.equal(core.placeOf(team, sub), out.pos);
  assert.equal(core.placeOf(team, out), out.pos);
});

test('only your own club moves players', () => {
  const { core, team, league } = start();
  const rival = league.find(p => p.teamId !== team.id && p.pos === 'PG');
  const club = core.getTeam(rival.teamId);
  club.tactics.spots = { [rival.id]: 'C' };
  assert.equal(core.effectFor(club, rival), 0);
});
