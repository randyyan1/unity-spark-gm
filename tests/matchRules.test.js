'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const loadGame = require('./loadGame');

const ROOT = path.join(__dirname, '..');
const SPEC_CS = fs.readFileSync(path.join(ROOT, 'unity/Assets/Match/Engine/Spec.cs'), 'utf8');
const ENGINE_CS = [
  'MatchSim.cs',
  'MatchSim.Ball.cs',
  'MatchSim.Defence.cs',
  'MatchSim.Offence.cs'
].map(name => fs.readFileSync(path.join(ROOT, 'unity/Assets/Match/Engine', name), 'utf8')).join('\n');

const TACTIC_FIELDS = ['offense', 'defense', 'pace', 'threeVolume', 'defIntensity', 'crashBoards', 'philosophy', 'playbook'];

function rowOf(rows, name) {
  return rows.find(row => row.name === name);
}

const CS_DEFAULTS = {
  mix: 0, shot: 0, rate: 0.28, extraVariance: 0,
  crashers: 2, oreb: 1, boxOut: 1, leak: 0, retreat: 0.6,
  make: 0, to: 0, foul: 0, drain: 1, foulMult: 1, tight: 0, hot: 1
};

function builtInRow(kind, name) {
  const block = SPEC_CS.match(new RegExp(`${kind} = new\\[\\][\\s\\S]*?name = "${name}"([^}]*)\\}`));
  assert.ok(block, `Spec.cs ${kind} ${name}`);
  const row = { ...CS_DEFAULTS, name };
  for (const [, key, value] of block[1].matchAll(/(\w+) = (-?[0-9.]+)f?/g)) row[key] = Number(value);
  return row;
}

test('a fixed spec agrees between JavaScript and the Unity spec on tactics, rotation, and playbook ids', () => {
  const GM = loadGame();
  const home = GM.core.getTeam('BOS');
  const away = GM.core.getTeam('LAL');
  home.tactics.offense = 'Horns Flare';
  home.tactics.defense = 'Switch Everything';
  home.tactics.pace = 108;
  home.tactics.matchPlan = { threeVolume: 'High', defIntensity: 'Aggressive', crashBoards: 'Crash', restStars: false };
  home.tactics.playbook = ['spain_pnr', 'elevator', 'hammer', 'chicago', 'horns_twist', 'high_low'];
  home.tactics.playUsage = { hammer: 4, spain_pnr: 2 };
  away.tactics.offense = '5-Out Pace';
  away.tactics.defense = '2-3 Zone';
  away.tactics.pace = 96;
  away.tactics.matchPlan = { threeVolume: 'Low', defIntensity: 'Conservative', crashBoards: 'Get Back', restStars: false };
  away.tactics.playbook = ['drive_kick', 'pick_pop', 'ghost_screen', 'hammer', 'chicago', 'iso'];

  const fixture = { homeId: 'BOS', awayId: 'LAL', userTeamId: 'BOS', seed: 7 };
  const spec = GM.match.createSpec(fixture);
  const match = GM.match.createMatch(fixture);

  assert.equal(spec.seed, 7);
  assert.ok(spec.rules && spec.rules.threeVolume.length === 3);

  spec.teams.forEach((side, i) => {
    const js = match.sides[i];
    TACTIC_FIELDS.forEach(field => {
      assert.deepEqual(js.tactics[field], side.tactics[field], `${side.id} ${field}`);
    });
    assert.deepEqual([...js.lineup], [...side.starters], `${side.id} starters`);
    assert.deepEqual([...js.tactics.playbook], [...side.tactics.playbook], `${side.id} playbook`);
    side.players.forEach(p => {
      assert.equal(js.players[p.id].targetMin, p.targetMin, `${p.id} targetMin`);
    });
    const rotation = GM.sim.selectRotation(GM.core.getTeam(side.id));
    side.players.forEach(p => {
      assert.equal(p.targetMin, rotation.minutesById[p.id] || 0, `${p.id} spec minutes`);
    });
  });

  ['threeVolume', 'defIntensity', 'crashBoards', 'playbook', 'targetMin', 'starters', 'rules'].forEach(field => {
    assert.match(SPEC_CS, new RegExp(`\\b${field}\\b`), `Spec.cs is missing ${field}`);
  });
});

test('league sim, the JavaScript fallback, and Unity share one tactic table', () => {
  const GM = loadGame();
  const packed = GM.data.packedTacticRules();
  const spec = GM.match.createSpec({ homeId: 'BOS', awayId: 'LAL', userTeamId: 'BOS', seed: 7 });
  assert.deepEqual(spec.rules, packed);

  ['threeVolume', 'crashBoards', 'defIntensity'].forEach(kind => {
    Object.entries(GM.data.TACTIC_RULES[kind]).forEach(([name, row]) => {
      const packedRow = rowOf(packed[kind], name);
      const csRow = builtInRow(kind, name);
      Object.entries(row).forEach(([key, value]) => {
        assert.equal(packedRow[key], value, `${kind} ${name} ${key}`);
        assert.equal(csRow[key], value, `Spec.cs ${kind} ${name} ${key}`);
      });
    });
  });

  assert.match(ENGINE_CS, /rules\.Three\(/);
  assert.match(ENGINE_CS, /rules\.Crash\(/);
  assert.match(ENGINE_CS, /rules\.Intensity\(/);
  assert.doesNotMatch(ENGINE_CS, /threeVolume == "High" \? 0\.09f/);
  assert.doesNotMatch(ENGINE_CS, /crashBoards == "Crash" \? 3/);

  const matchSim = fs.readFileSync(path.join(ROOT, 'src/sim/matchSim.js'), 'utf8');
  const matchEngine = fs.readFileSync(path.join(ROOT, 'src/match/matchEngine.js'), 'utf8');
  assert.match(matchSim, /tacticRule\('threeVolume'/);
  assert.match(matchEngine, /GM\.data\.tacticRule\('threeVolume'/);
  assert.match(matchEngine, /GM\.data\.tacticRule\('crashBoards'/);
  assert.match(matchEngine, /GM\.data\.tacticRule\('defIntensity'/);
  assert.match(matchEngine, /GM\.match\.ordersOf/);
  assert.equal(GM.data.tacticRule('threeVolume', 'High').mix, 0.09);
  assert.equal(GM.data.tacticRule('threeVolume', 'Low').mix, -0.11);
});
