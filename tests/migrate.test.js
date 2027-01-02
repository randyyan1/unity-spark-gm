'use strict';

const fs = require('fs');
const path = require('path');
const test = require('node:test');
const assert = require('node:assert/strict');
const loadGame = require('./loadGame');

const FIXTURE = path.join(__dirname, 'fixtures', 'save-before-player-highs.json');
const HIGH_KEYS = ['pts', 'reb', 'ast', 'stl', 'blk', 'tpm'];
const plain = v => JSON.parse(JSON.stringify(v));

function loadFixture() {
  return JSON.parse(fs.readFileSync(FIXTURE, 'utf8'));
}

function everyPlayer(state) {
  return [...(state.players || []), ...(state.worldProPlayers || []), ...(state.draftClass || [])];
}

function assertHighs(p, label) {
  HIGH_KEYS.forEach(key => {
    // A zero is left out of the save.
    assert.ok(p.gameHighs && (p.gameHighs[key] ?? 1) > 0, `${label} gameHighs.${key}`);
    assert.ok(p.seasonHighs && (p.seasonHighs[key] ?? 1) > 0, `${label} seasonHighs.${key}`);
  });
}

test('migrate steps are named, and defaults stay last', () => {
  const GM = loadGame();
  const names = GM.core.MIGRATE_STEPS.map(step => step.name);
  assert.deepEqual(plain(names), ['short-records', 'thirty-club-league', 'player-highs', 'defaults']);
  assert.equal(names[names.length - 1], 'defaults');
  assert.equal(GM.core.SCHEMA_VERSION, 3);
  GM.core.MIGRATE_STEPS.forEach(step => {
    assert.equal(typeof step.name, 'string');
    assert.equal(typeof step.apply, 'function');
    assert.equal(typeof step.version, 'number');
  });
});

test('a new career is saved at the current schema version with player highs', () => {
  const GM = loadGame();
  const state = GM.core.getState();
  assert.equal(state.schemaVersion, GM.core.SCHEMA_VERSION);
  everyPlayer(state).forEach(p => assertHighs(p, p.name));
});

test('a fixture save from before gameHighs and seasonHighs existed loads with those fields filled', () => {
  const GM = loadGame();
  const state = loadFixture();
  assert.equal(state.schemaVersion, undefined);
  assert.ok(state.teams?.length && state.players?.length, 'fixture is a real career');
  everyPlayer(state).forEach(p => {
    assert.equal(p.gameHighs, undefined, `${p.name} was saved before gameHighs`);
    assert.equal(p.seasonHighs, undefined, `${p.name} was saved before seasonHighs`);
  });

  GM.core.migrateState(state);

  assert.equal(state.schemaVersion, GM.core.SCHEMA_VERSION);
  everyPlayer(state).forEach(p => {
    assertHighs(p, p.name);
    HIGH_KEYS.forEach(key => {
      assert.equal(p.gameHighs[key] ?? 0, 0);
      assert.equal(p.seasonHighs[key] ?? 0, 0);
    });
  });
  assert.ok(state.players[0].form != null);
  assert.ok(state.teams[0].finances);
  assert.ok(state.teams[0].tactics.matchPlan);
});

test('migration keeps highs that a later game already recorded', () => {
  const GM = loadGame();
  const state = loadFixture();
  const star = state.players[0];
  star.gameHighs = { pts: 41, reb: 12, ast: 9, stl: 3, blk: 2, tpm: 6 };
  star.seasonHighs = { pts: 38, reb: 11, ast: 8, stl: 2, blk: 1, tpm: 5 };

  GM.core.migrateState(state);

  assert.deepEqual(plain(star.gameHighs), { pts: 41, reb: 12, ast: 9, stl: 3, blk: 2, tpm: 6 });
  assert.deepEqual(plain(star.seasonHighs), { pts: 38, reb: 11, ast: 8, stl: 2, blk: 1, tpm: 5 });
});

test('migrating a current save twice leaves schema version and highs unchanged', () => {
  const GM = loadGame();
  const state = loadFixture();
  GM.core.migrateState(state);
  const once = JSON.stringify({
    schemaVersion: state.schemaVersion,
    highs: everyPlayer(state).map(p => [p.id, p.gameHighs, p.seasonHighs])
  });
  GM.core.migrateState(state);
  const twice = JSON.stringify({
    schemaVersion: state.schemaVersion,
    highs: everyPlayer(state).map(p => [p.id, p.gameHighs, p.seasonHighs])
  });
  assert.equal(twice, once);
});
