'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const loadGame = require('../test/loadGame');

const plain = v => JSON.parse(JSON.stringify(v));

/** How careers were saved before the records got short. */
const LONG = {
  moves: {
    was: { dribble: 'legs', shot: 'pullup', finish: 'cradle', pass: 'chest' },
    log: [[7, 'pass', 'chest'], [12, 'form', 'drift'], [5, 'handle', 'tall']],
    dribble: { behind: [7, 116], legs: [-0.5, 98] },
    finish: { cradle: [12.3, 90] },
    look: { handle: 'tall', form: 'compact' }
  },
  history: [
    { season: 8, team: 'PHI', gp: 82, pts: 21, reb: 2.1, ast: 3.4, ovr: 85 },
    { season: 7, team: 'FA', gp: 3, pts: 0, reb: 0.3, ast: 0, ovr: 70 }
  ],
  draft: {
    year: 2020, slot: 74, seenOvr: 64, stock: 66, rank: 70, lastRank: 73, openRank: 64, measured: { wingspanCm: 195, vertical: 29, sprint: 3.55, shooting: 46 },
    worked: false, no: null, round: null, teamId: 'IND', ovr: 63, pa: 72, undrafted: true
  }
};

test('a career saved in the long form opens with the same moves, seasons and draft story', () => {
  const GM = loadGame();
  const state = GM.core.getState();
  const [p, fresh] = state.players;
  Object.assign(p, plain(LONG));
  GM.core.migrateState(state);

  assert.deepEqual(plain(GM.records.openMoves(p)), LONG.moves);
  assert.equal(GM.moves.favourite(p, 'handle'), 'tall');
  assert.deepEqual(plain(GM.records.seasonsOf(p)), LONG.history);
  assert.deepEqual(plain(p.draft), { year: 2020, slot: 74, rank: 70, no: null, round: null, teamId: 'IND', undrafted: true });
  assert.equal(GM.records.openMoves(fresh), null);
  assert(!('moves' in p) && !('history' in p), 'an older copy of the game must not find these');

  const once = JSON.stringify([p.moveBook, p.seasons, p.draft]);
  GM.core.migrateState(state);
  assert.equal(JSON.stringify([p.moveBook, p.seasons, p.draft]), once);
  assert(once.length < JSON.stringify(Object.values(LONG)).length / 2);
});

test('a career that went back to an older copy in between keeps its moves and gets both parts of its history', () => {
  const GM = loadGame();
  const state = GM.core.getState();
  const [p] = state.players;
  Object.assign(p, plain(LONG));
  GM.core.migrateState(state);
  const newer = { ...LONG.history[0], season: 9, team: 'MIA' };
  Object.assign(p, { history: [newer], moves: { was: LONG.moves.was, log: [] } });
  GM.core.migrateState(state);
  assert.deepEqual(plain(GM.records.seasonsOf(p)), [newer, ...LONG.history]);
  assert.deepEqual(plain(GM.records.openMoves(p)), LONG.moves);
});

test('a career opened on draft night keeps what the draft still needs', () => {
  const GM = loadGame();
  const state = GM.core.getState();
  const [p] = state.players;
  p.draft = { ...plain(LONG.draft), year: state.draft.year };
  state.draft.stage = 'undrafted';
  GM.core.migrateState(state);
  assert.equal(p.draft.ovr, 63);
  state.draft.stage = 'done';
  GM.core.migrateState(state);
  assert.equal(p.draft.ovr, undefined);
});

test('every move and look can be kept and read back', () => {
  const GM = loadGame();
  Object.entries(GM.data.MOVES).forEach(([kind, list]) => list.forEach(({ id }) => {
    const p = {};
    const moves = { was: { dribble: 'cross', shot: 'catch', finish: 'layup', pass: 'chest' }, log: [[10, kind, id]] };
    if (GM.moves.KINDS.includes(kind)) {
      moves.was[kind] = id;
      moves[kind] = { [id]: [-3.5, 40] };
    }
    GM.records.keepMoves(p, moves);
    assert.deepEqual(plain(GM.records.openMoves(p)), moves);
  }));
});
