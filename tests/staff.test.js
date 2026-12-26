'use strict';

const test = require('node:test');
const assert = require('node:assert');
const loadGame = require('../test/loadGame');

const fresh = () => {
  const GM = loadGame();
  const state = GM.core.getState();
  GM.sim.ensureSystems(state);
  const team = GM.core.getUserTeam();
  team.finances.cash = 500;
  team.prestige = 99;
  return { GM, state, team };
};

const candidate = (GM, state, post, rating = 80) => {
  const c = { id: GM.core.nextId(), name: 'Test Coach', post, rating, age: 40, strength: 'Guards', wage: 1, years: 2 };
  state.staffMarket.push(c);
  return c;
};

test('you are the head coach, with two assistants and every job filled', () => {
  const { GM, state, team } = fresh();
  assert.ok(GM.staff.lead(team, 'headCoach').you);
  assert.notStrictEqual(GM.staff.lead(team, 'assistantOffense').id, GM.staff.lead(team, 'assistantDefense').id);
  Object.keys(GM.data.STAFF_POSTS).forEach(post => assert.ok(GM.staff.lead(team, post), post));
  assert.ok(!GM.staff.coaches(team).some(p => p.you || GM.data.STAFF_POSTS[p.post].office));
  state.teams.filter(t => t !== team).forEach(t => assert.ok(!t.staff.headCoach.you));
});

test('twenty coaches is the limit, and analysts are not counted', () => {
  const { GM, state, team } = fresh();
  const posts = Object.keys(GM.data.STAFF_POSTS).filter(p => p !== 'headCoach' && !GM.data.STAFF_POSTS[p].office);
  for (let i = 0; i < 60; i++) GM.sim.hireStaff(candidate(GM, state, posts[i % posts.length]).id);
  assert.strictEqual(GM.staff.coaches(team).length, 20);
  assert.strictEqual(GM.staff.people(team, 'assistantOffense').length, 1);
  const room = posts.find(p => GM.staff.people(team, p).length < GM.data.STAFF_POSTS[p].max);
  assert.match(GM.sim.hireStaff(candidate(GM, state, room).id).message, /20 coaches/);
  assert.ok(GM.sim.hireStaff(candidate(GM, state, 'gameAnalyst').id).ok);
  assert.ok(GM.sim.hireStaff(candidate(GM, state, 'assistantDefense').id).ok, 'an assistant can still be replaced');
  assert.strictEqual(GM.staff.coaches(team).length, 20);
});

test('letting someone go costs half the contract and leaves the job empty until you hire', () => {
  const { GM, state, team } = fresh();
  const trainer = GM.staff.lead(team, 'trainer');
  Object.assign(trainer, { wage: 2, years: 3 });
  assert.ok(GM.sim.letStaffGo(trainer.id).ok);
  assert.strictEqual(team.finances.cash, 497);
  GM.sim.ensureSystems(state);
  assert.strictEqual(GM.staff.lead(team, 'trainer'), null);
  assert.strictEqual(GM.staff.rating(team, 'trainer'), 60);
  assert.ok(GM.staff.voice(team, 'trainer').name);
  assert.ok(GM.sim.backroomAdvice().some(t => /athletic trainer/.test(t.text)));
  assert.ok(!GM.sim.letStaffGo('coach').ok, 'you cannot let yourself go');
});

test('the game runs with nobody on the staff', () => {
  const { GM, state, team } = fresh();
  GM.staff.everyone(team).filter(p => !p.you).forEach(p => GM.sim.letStaffGo(p.id));
  assert.strictEqual(GM.staff.everyone(team).length, 1);
  Object.keys(state.duties).forEach(k => { state.duties[k] = true; });
  GM.sim.backroomAdvice();
  for (let i = 0; i < 8; i++) GM.sim.advanceDay();
  GM.sim.rollStaffContracts(state);
  assert.strictEqual(GM.staff.everyone(team).length, 1);
});

test('a specialist counts for more with the players he suits, and helpers add a little', () => {
  const { GM, state, team } = fresh();
  Object.assign(GM.staff.lead(team, 'shootingCoach'), { rating: 80, strength: 'Bigs' });
  assert.strictEqual(GM.staff.rating(team, 'shootingCoach', { pos: 'PG', age: 28 }), 80);
  assert.strictEqual(GM.staff.rating(team, 'shootingCoach', { pos: 'C', age: 28 }), 86);
  GM.sim.hireStaff(candidate(GM, state, 'shootingCoach', 80).id);
  const guard = GM.staff.rating(team, 'shootingCoach', { pos: 'PG', age: 28 });
  assert.ok(guard > 86 && guard < 88, `${guard}`);
  assert.deepStrictEqual(Array.from(GM.sim.coachesFor(team, 'shooting'), p => p.role), ['Shooting coach', 'Shooting coach']);
});

test('staff from an old save keep their names, and the old head coach becomes an assistant', () => {
  const { GM, state, team } = fresh();
  const old = (name, rating) => ({ id: name, name, rating, specialty: 'Set Plays', wage: 1.5, years: 2 });
  team.staff = { headCoach: old('Head', 82), assistant: old('Second', 77), analyst: old('Numbers', 75), trainer: old('Doc', 80), scoutLead: old('Scout', 79) };
  delete team.crew;
  delete team.staffed;
  state.staffMarket = [{ ...old('Free', 70), role: 'trainer' }];
  GM.sim.ensureSystems(state);
  assert.strictEqual(team.staff.assistantOffense.name, 'Second');
  assert.strictEqual(team.staff.assistantDefense.name, 'Head');
  assert.strictEqual(team.staff.gameAnalyst.name, 'Numbers');
  assert.ok(team.staff.fitnessCoach && team.staff.filmCoach && !team.staff.assistant && !team.staff.analyst);
  assert.ok(state.staffMarket.every(c => c.post));
});

test('changing club puts you on the new bench and a new head coach on the old one', () => {
  const { GM, state, team } = fresh();
  const next = state.teams.find(t => t !== team);
  GM.sim.takeNewJob(next.id);
  assert.ok(next.staff.headCoach.you);
  assert.ok(!team.staff.headCoach.you);
});
