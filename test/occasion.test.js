'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const loadGame = require('./loadGame');

test('a plain night is regular season with no giveaway, and a rivalry is marked', () => {
  const GM = loadGame();
  const night = GM.match.occasionFor({ homeId: 'BOS', awayId: 'DEN', label: 'Game 12 of 82' });
  assert.ok(['regular', 'opener'].includes(night.kind));
  assert.equal(night.rivalry, false);
  assert.match(night.chant, /^LET'S GO CELTICS$/);
  const rival = GM.match.occasionFor({ homeId: 'BOS', awayId: 'LAL', label: 'Game 12 of 82' });
  assert.equal(rival.rivalry, true);
  assert.equal(rival.rival, 'LAKERS');
});

test('a playoff game gives every seat a shirt and a towel and knows the series score from the home side', () => {
  const GM = loadGame();
  const series = { a: 'LAL', b: 'BOS', aw: 3, bw: 2 };
  const night = GM.match.occasionFor({ homeId: 'BOS', awayId: 'LAL', isPlayoff: true, series, label: 'Semifinals, game 6' });
  assert.equal(night.kind, 'playoffs');
  assert.equal(night.round, 'Semifinals');
  assert.equal(night.homeWins, 2);
  assert.equal(night.awayWins, 3);
  assert.equal(night.game, 6);
  assert.match(night.giveaway, /^#[0-9a-f]{6}$/i);
  assert.match(night.towel, /^#[0-9a-f]{6}$/i);
  assert.notEqual(night.giveaway, night.towel);
  const finals = GM.match.occasionFor({ homeId: 'BOS', awayId: 'LAL', isPlayoff: true, series: { a: 'BOS', b: 'LAL', aw: 0, bw: 0 }, label: 'NBA Finals, game 1' });
  assert.equal(finals.kind, 'finals');
  const playIn = GM.match.occasionFor({ homeId: 'BOS', awayId: 'LAL', isPlayoff: true, series: { a: 'BOS', b: 'LAL', aw: 0, bw: 0, playIn: 'seventh' }, label: 'Play-in, game 1' });
  assert.equal(playIn.kind, 'playin');
});

test('the Unity spec carries the night', () => {
  const GM = loadGame();
  const spec = GM.match.createSpec({ homeId: 'BOS', awayId: 'LAL', userTeamId: 'BOS', seed: 3, isPlayoff: true, series: { a: 'BOS', b: 'LAL', aw: 1, bw: 1 }, label: 'Quarterfinals, game 3' });
  assert.equal(spec.occasion.kind, 'playoffs');
  assert.equal(spec.occasion.game, 3);
  assert.ok(Array.isArray(spec.occasion.watch));
  // Unity reads numbers and strings only: no undefined fields.
  JSON.parse(JSON.stringify(spec.occasion), (k, v) => { assert.notEqual(v, undefined, k); return v; });
});
