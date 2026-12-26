'use strict';

const test = require('node:test');
const assert = require('node:assert');
const loadGame = require('../test/loadGame');

const GM = loadGame();
const plain = v => JSON.parse(JSON.stringify(v));

function newGame(days = 0) {
  GM.core.resetState();
  for (let i = 0; i < days; i += 1) GM.sim.advanceDay();
  const state = GM.core.getState();
  return { state, team: GM.core.getUserTeam() };
}

test('a day can be planned ahead and wins over the repeating week', () => {
  const { state, team } = newGame();
  const day = state.dayOfYear + 5;
  const week = plain(team.training.schedule);
  GM.sim.setDayPlan(day, { sessions: ['strength', 'film'], pace: 'hard' });
  assert.deepStrictEqual(plain(GM.sim.dayPlan(state, day).sessions), ['strength', 'film']);
  assert.deepStrictEqual(plain(GM.sim.dayPlan(state, day + 7).sessions), week[(day + 7) % 7], 'only that day changes');
  assert.deepStrictEqual(plain(team.training.schedule), week);
  for (let i = 0; i < 4; i += 1) GM.sim.advanceDay();
  assert.deepStrictEqual(plain(GM.sim.practicePlan(state).sessions), ['strength', 'film'], 'it is the next practice when its day comes');
  assert.match(JSON.stringify(plain(GM.sim.practicePlan(state))), /"pace":"hard"/);
  const before = GM.sim.dayBefore(state);
  GM.sim.advanceDay();
  assert.ok(JSON.stringify(GM.sim.dayReport(state, before).lines).includes('Weight training and film session'), 'the day report names it');
  GM.sim.advanceDay();
  assert.deepStrictEqual(plain(team.training.ahead), {}, 'and is forgotten after it');
});

test('planning a day the way the week has it leaves nothing to remember', () => {
  const { state, team } = newGame();
  const day = state.dayOfYear + 3;
  GM.sim.setDayPlan(day, { sessions: ['rest', 'rest'] });
  GM.sim.setDayPlan(day, { sessions: team.training.schedule[day % 7].slice() });
  assert.deepStrictEqual(plain(team.training.ahead), {});
});

test('the calendar shows who is played on each day', () => {
  const { state } = newGame(4);
  const days = GM.sim.daysAhead(state);
  assert.strictEqual(days.length, 21);
  const next = GM.sim.nextUserMatch(state);
  assert.ok([next.homeId, next.awayId].includes(days[0].game.oppId));
  const planned = days[3].game;
  for (let i = 0; i < 3; i += 1) GM.sim.advanceDay();
  assert.strictEqual(GM.sim.nextRival(state).id, planned.oppId, 'the game shown three days ahead is the one that comes');
});

test('the staff recommend real sessions, with reasons, and never the one beside it', () => {
  const { state } = newGame(6);
  for (let day = state.dayOfYear + 1; day < state.dayOfYear + 22; day += 1) {
    [0, 1].forEach(slot => {
      const beside = GM.sim.dayPlan(state, day).sessions[1 - slot];
      const advice = GM.sim.adviceFor(state, day, slot);
      assert.ok(advice.length >= 2);
      assert.strictEqual(new Set(advice.map(a => a.session)).size, advice.length);
      advice.forEach(a => {
        assert.ok(GM.data.TRAINING_SESSIONS[a.session] && a.why && a.people[0].name);
        assert.notStrictEqual(a.session, beside);
      });
    });
  }
  assert.ok(GM.sim.weekAdvice(state, 0, 0).length >= 2);
});

test('tired legs change what the fitness coach says', () => {
  const { state } = newGame(3);
  const said = () => GM.sim.adviceFor(state, state.dayOfYear + 1, 0).find(a => a.people.some(p => p.post === 'fitnessCoach'));
  const mine = GM.core.getTeamPlayers(state.userTeamId);
  mine.forEach(p => { p.fitness = 50; });
  assert.ok(['rest', 'recovery'].includes(said().session));
  assert.match(said().why, /50 fitness/);
});

test('the staff can plan a week that lifts, installs and rests', () => {
  const { state } = newGame(3);
  assert.strictEqual(GM.sim.planWeekByStaff(state).ok, true);
  const week = GM.sim.daysAhead(state).slice(0, 7).flatMap(x => x.sessions);
  assert.ok(week.includes('strength'));
  assert.ok(week.some(id => ['rest', 'recovery'].includes(id)));
  const load = week.reduce((s, id) => s + GM.data.TRAINING_SESSIONS[id].load, 0);
  assert.ok(load < 14, `load ${load}`);
});

test('film: three clips a day, each with one right answer', () => {
  const { state } = newGame();
  const seen = new Set();
  for (let i = 0; i < 12; i += 1) {
    const clips = GM.sim.filmClips(state);
    assert.strictEqual(clips.length, 3);
    clips.forEach(c => {
      seen.add(c.id);
      assert.strictEqual(new Set(c.options.map(o => o[0])).size, 3, c.id);
      assert.ok(c.options.some(o => o[0] === c.right) && c.why && c.facts.length, c.id);
      assert.ok(!c.board || GM.data.BOARDS[c.board], c.board);
    });
    GM.sim.advanceDay();
  }
  assert.deepStrictEqual([...seen].sort(), ['attack', 'edge', 'last', 'star', 'stop']);
});

test('every set and defense has a drawing that fits the board', () => {
  [...Object.keys(GM.data.OFFENSE_NEEDS), ...Object.keys(GM.data.DEFENSE_NEEDS)].forEach(name => {
    const b = GM.data.BOARDS[name];
    assert.strictEqual(b.at.length, 5, name);
    [...b.at, ...Object.values(b.run).flat()].forEach(([x, y]) => assert.ok(x >= 0 && x <= 50 && y >= 0 && y <= 38, name));
  });
});

test('film is once a day, and a good one teaches the plan more than a poor one', () => {
  const learned = right => {
    const { state, team } = newGame();
    const film = GM.sim.openFilm('led');
    film.clips.forEach(c => GM.sim.answerClip(film, right ? c.right : ''));
    GM.sim.finishFilm(film);
    assert.strictEqual(GM.sim.simulateFilm().ok, false);
    const { offense, familiarity } = team.tactics;
    const before = familiarity.offense[offense];
    state.dayOfYear += 1;
    GM.sim.setDayPlan(state.dayOfYear, { sessions: ['rest', 'rest'] });
    GM.sim.applyTrainingTick(state);
    assert.strictEqual(GM.sim.filmDone(state), null);
    return familiarity.offense[offense] - before;
  };
  assert.ok(learned(true) > learned(false));
});

test('weights: a program adds to its ratings when the squad lifts, up to a limit, and fades', () => {
  const { state } = newGame();
  const p = GM.core.getTeamPlayers(state.userTeamId, 'NBA').find(x => GM.core.attributesFor(x).strength < 85);
  const base = GM.core.attributesFor(p).strength;
  const team = GM.core.getUserTeam();
  assert.strictEqual(GM.sim.setWeights(p.id, 'strength').ok, true);
  GM.sim.weightsDay(state, team, 0);
  assert.ok(!p.gym, 'nothing without a session');
  for (let i = 0; i < 80; i += 1) { p.fitness = 90; GM.sim.weightsDay(state, team, 1); }
  assert.ok(p.gym.strength > 4 && p.gym.strength <= 6);
  assert.strictEqual(GM.core.attributesFor(p).strength, base + Math.round(p.gym.strength), 'ratings follow at once');
  for (let i = 0; i < 1000; i += 1) GM.sim.weightsDay(state, team, 0);
  assert.ok(!p.gym);
  assert.strictEqual(GM.core.attributesFor(p).strength, base);
});

test('injury prevention lowers the risk, and the coach sends the old and the fragile there', () => {
  const { state } = newGame();
  const team = GM.core.getUserTeam();
  const p = GM.core.getTeamPlayers(team.id, 'NBA')[0];
  p.age = 34;
  assert.strictEqual(GM.sim.weightAdvice(p).program, 'protect');
  const before = GM.sim.injuryRisk(p).value;
  GM.sim.takeWeightAdvice();
  assert.strictEqual(p.weights, 'protect');
  for (let i = 0; i < 10; i += 1) { p.fitness = 90; GM.sim.weightsDay(state, team, 1); }
  assert.ok(GM.sim.injuryRisk(p).value < before);
});

test('the staff can recommend a session on the first days of a season', () => {
  const { state } = newGame();
  [0, 1, 2, 3].forEach(day => assert.ok(GM.sim.adviceFor(state, day, 0).length >= 2, `day ${day}`));
});
