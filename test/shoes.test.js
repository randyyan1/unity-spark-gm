const test = require('node:test');
const assert = require('node:assert');
const GM = require('./loadGame')();

const league = () => GM.core.getState().players.filter(p => p.league === 'NBA');

test('players choose different shoes and keep them', () => {
  const picked = league().map(p => GM.shoes.of(p).model.id);
  assert.ok(new Set(picked).size > 10);
  assert.deepEqual(league().map(p => GM.shoes.of(p).model.id), picked);
  league().forEach(p => {
    const w = GM.shoes.worn(p);
    assert.ok(w.look >= 0 && w.look < 6 && w.colours.length === 3);
  });
});

test('a season in a shoe teaches the league, and a few players switch', () => {
  const state = GM.core.getState();
  const before = new Map(league().map(p => [p.id, GM.shoes.of(p).model.id]));
  const learned = JSON.stringify(GM.neural.ensureNet().shoes.fit);
  GM.shoes.endSeason(state);
  const changed = league().filter(p => GM.shoes.of(p).model.id !== before.get(p.id)).length;
  assert.ok(changed > 0 && changed < league().length / 4, `${changed} changed`);
  assert.notEqual(JSON.stringify(GM.neural.ensureNet().shoes.fit), learned);
});
