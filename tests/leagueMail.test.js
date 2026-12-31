'use strict';

// League Office mail the GM needs to follow All-Star voting, the break, and the season awards.

const test = require('node:test');
const assert = require('node:assert');
const loadGame = require('./loadGame');

function keepJob(GM, state) {
  state.job = { ...state.job, status: 'employed', firedDay: null };
  GM.core.getUserTeam().ownerPatience = 70;
}

function advanceUntil(GM, state, done, limit = 220) {
  for (let day = 0; day < limit && !done(state); day++) {
    keepJob(GM, state);
    GM.sim.advanceDay();
  }
  assert.ok(done(state), `stopped at games ${state.gamesPlayed}, phase ${state.phaseIndex}`);
  return state;
}

function mail(state, title) {
  return (state.inbox || []).find(item => item.title === title);
}

test('All-Star voting, the break, and season awards each arrive as League Office mail', () => {
  const GM = loadGame();
  const state = GM.core.getState();

  advanceUntil(GM, state, s => s.gamesPlayed >= 24);
  const open = mail(state, 'All-Star voting is open');
  assert.ok(open, 'no opening All-Star voting mail');
  assert.equal(open.category, 'awards');
  assert.match(open.body, /East:/);
  assert.match(open.body, /West:/);
  assert.equal(state.allStarVoteOpenSeason, state.season);

  advanceUntil(GM, state, s => s.gamesPlayed >= 36);
  const update = mail(state, 'All-Star voting update');
  assert.ok(update, 'no All-Star voting update');
  assert.equal(update.category, 'awards');
  assert.match(update.body, /East:/);
  assert.match(update.body, /West:/);

  advanceUntil(GM, state, s => s.gamesPlayed >= 41);
  assert.equal(state.allStarSeason, state.season);
  assert.equal(state.awards.filter(a => a.season === state.season && a.label.startsWith('All-Star')).length, 24);

  advanceUntil(GM, state, s => s.gamesPlayed >= 52);
  const brk = mail(state, 'All-Star break');
  assert.ok(brk, 'no All-Star break mail');
  assert.equal(brk.category, 'awards');
  assert.match(brk.body, /All-Star break/);
  assert.match(brk.body, /East:/);
  assert.match(brk.body, /West:/);
  const stars = state.awards.filter(a => a.season === state.season && a.label.startsWith('All-Star'));
  stars.slice(0, 3).forEach(a => assert.match(brk.body, new RegExp(a.name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'))));

  const before = state.inbox.filter(item => item.title === 'All-Star break').length;
  GM.sim.runCareerDay(state);
  assert.equal(state.inbox.filter(item => item.title === 'All-Star break').length, before);

  advanceUntil(GM, state, s => s.phaseIndex >= 4);
  const awards = mail(state, 'Season awards');
  assert.ok(awards, 'no season awards mail');
  assert.equal(awards.category, 'awards');
  assert.match(awards.body, /Most Valuable Player:/);
  assert.match(awards.body, /Defensive Player of the Year:/);
  assert.match(awards.body, /Executive of the Year:/);
  assert.equal(state.awardsMailSeason, state.season);

  const again = state.inbox.filter(item => item.title === 'Season awards').length;
  GM.sim.runCareerDay(state);
  assert.equal(state.inbox.filter(item => item.title === 'Season awards').length, again);
});
