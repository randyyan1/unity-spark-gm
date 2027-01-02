'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const loadGame = require('./loadGame');

test('all 50 archetypes have valid weights, family, rarity, positions, and shapes', () => {
  const GM = loadGame();
  const names = Object.keys(GM.data.ARCHETYPES);
  assert.equal(names.length, 50);
  const families = new Set(['Shot Creator', '3&D Wing', 'Rim Runner', 'Floor General', 'Two-Way Anchor']);
  const rarities = new Set(['common', 'uncommon', 'rare', 'unicorn']);
  const attrKeys = new Set(Object.keys(GM.data.ATTRIBUTES));

  names.forEach(name => {
    const def = GM.data.ARCHETYPES[name];
    const sum = Object.values(def.weights).reduce((s, v) => s + v, 0);
    assert.ok(Math.abs(sum - 1) < 1e-6, `${name} weights sum to ${sum}`);
    assert.ok(families.has(def.family), `${name} family ${def.family}`);
    assert.ok(rarities.has(def.rarity), `${name} rarity ${def.rarity}`);
    assert.ok(def.positions.length > 0 && def.positions.every(p => GM.core.POSITIONS.includes(p)), `${name} positions`);
    const shape = GM.data.ARCHETYPE_SHAPE[name];
    assert.ok(shape && Object.keys(shape).length > 0, `${name} shape`);
    Object.keys(shape).forEach(k => assert.ok(attrKeys.has(k), `${name} invalid shape key ${k}`));
  });

  // Rarity distribution check across sampled players
  const counts = { common: 0, uncommon: 0, rare: 0, unicorn: 0 };
  for (let i = 0; i < 4000; i++) {
    const pos = GM.core.POSITIONS[i % 5];
    const a = GM.core.archetypeFor(pos);
    counts[GM.core.archetypeRarity(a)] += 1;
  }
  assert.ok(counts.common > counts.uncommon && counts.uncommon > counts.rare && counts.rare > counts.unicorn, JSON.stringify(counts));
});

test('posLabel renders MAIN|SEC and season minutes update p.pos while keeping lookOf stable', () => {
  const GM = loadGame();
  const state = GM.core.getState();
  const team = GM.core.getUserTeam();
  const p = GM.core.getTeamPlayers(team.id, 'NBA').find(x => x.pos === 'PG');
  assert.ok(p);

  const labelBefore = GM.core.posLabel(p);
  assert.match(labelBefore, /^PG(\|(SG|SF|PF|C))?$/);
  // First call initializes lazy fields like shoes; subsequent look must stay identical across position change.
  GM.core.lookOf(p);
  const beforeLook = GM.core.lookOf(p);

  // Move player to SG and log heavy minutes at SG over the season.
  GM.core.setSpot(team, p.id, 'SG');
  assert.equal(p.pos, 'PG');
  for (let g = 0; g < 20; g++) {
    GM.core.recordPositionMinutes(team, [p], { [p.id]: 30 });
  }
  GM.core.updateMainPositions(state, { endOfSeason: false });

  assert.equal(p.pos, 'SG');
  assert.equal(p.bornPos, 'PG');
  assert.equal(GM.core.posLabel(p), 'SG|PG');
  assert.equal(team.tactics.spots[p.id], undefined);
  const afterLook = GM.core.lookOf(p);
  assert.equal(afterLook.key, beforeLook.key);
  assert.deepEqual(afterLook.face, beforeLook.face);
  assert.deepEqual(afterLook.build, beforeLook.build);
});

test('playing 5-Out Pace and Switch Everything naturally grows relevant skills and raises fit', () => {
  const GM = loadGame();
  const state = GM.core.getState();
  const team = GM.core.getUserTeam();
  team.tactics.offense = '5-Out Pace';
  team.tactics.defense = 'Switch Everything';
  // Fit runs from -1 to 1, so it takes somebody with room to rise in both plans.
  const p = state.players.filter(x => x.league === 'NBA' && x.age <= 25).find(x => {
    x.tacticSkill = {};
    x.buckets = { shooting: 70, technical: 70, physical: 70, iq: 70 };
    const five = [GM.core.attributesFor(x)];
    return Math.abs(GM.core.setFits('offense', five)['5-Out Pace']) < 0.9 && Math.abs(GM.core.setFits('defense', five)['Switch Everything']) < 0.9;
  });
  p.teamId = team.id;
  p.overall = GM.core.computeOverall(p.buckets, p.archetype);
  const before = { ...GM.core.attributesFor(p) };
  const rot = { players: [p], minutesById: { [p.id]: 34 } };

  for (let g = 0; g < 55; g++) {
    GM.core.gameTeaches(rot, team);
  }
  const after = GM.core.attributesFor(p);
  assert.ok(p.tacticSkill.three > 1.5 && p.tacticSkill.pass > 1.5 && p.tacticSkill.vision > 1, JSON.stringify(p.tacticSkill));
  assert.ok(p.tacticSkill.perimD > 2 && p.tacticSkill.agility > 1.5, JSON.stringify(p.tacticSkill));
  assert.ok(after.three > before.three && after.pass > before.pass && after.perimD > before.perimD);
  assert.ok(GM.core.setFits('offense', [after])['5-Out Pace'] > GM.core.setFits('offense', [before])['5-Out Pace']);
  assert.ok(GM.core.setFits('defense', [after])['Switch Everything'] > GM.core.setFits('defense', [before])['Switch Everything']);
});

test('tactic and skill evolution mutates a player into a fitting archetype without dropping overall', () => {
  const GM = loadGame();
  const state = GM.core.getState();
  const team = GM.core.getUserTeam();
  team.tactics.offense = '5-Out Pace';
  team.tactics.defense = 'Switch Everything';
  const p = GM.core.createPlayer({
    teamId: team.id,
    league: 'NBA',
    pos: 'PF',
    archetype: 'Rim Runner',
    age: 22,
    baseOvr: 78
  });
  state.players.push(p);
  p.buckets = { shooting: 86, technical: 82, physical: 74, iq: 80 };
  p.overall = GM.core.computeOverall(p.buckets, p.archetype);
  p.pa = 88;
  p.tacticSkill = { three: 7.5, pass: 6.0, vision: 5.5, handle: 4.5, offball: 4.0, perimD: 4.5 };
  const oldOvr = p.overall;

  const res = GM.core.maybeMutateArchetype(state, p, team);
  assert.ok(res, 'expected archetype mutation');
  assert.notEqual(p.archetype, 'Rim Runner');
  assert.equal(p.wasArchetype, 'Rim Runner');
  assert.ok(p.overall >= oldOvr, `overall dropped from ${oldOvr} to ${p.overall}`);
});
