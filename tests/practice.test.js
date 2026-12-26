'use strict';

const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const loadGame = require('../test/loadGame');
const unityMatch = require('../electron/unityMatch');

const GM = loadGame();
const plain = v => JSON.parse(JSON.stringify(v));

function newGame() {
  GM.core.resetState();
  const state = GM.core.getState();
  return { state, team: GM.core.getUserTeam() };
}

/** The same dice every time. */
function dice(seed = 7) {
  let a = seed;
  return () => { a = (a * 16807) % 2147483647; return a / 2147483647; };
}

const squadFitness = state => state.players.filter(p => p.teamId === state.userTeamId).reduce((s, p) => s + p.fitness, 0);

test('the next practice follows the weekly schedule until the coach changes it', () => {
  const { state, team } = newGame();
  const day = (state.dayOfYear + 1) % 7;
  team.training.schedule[day] = ['shooting', 'defense'];
  assert.deepStrictEqual(plain(GM.sim.practicePlan(state).sessions), ['shooting', 'defense']);
  assert.deepStrictEqual(plain(GM.sim.practicePlan(state).drills), ['spots', 'sets', 'shell', 'ones']);
  GM.sim.setPracticePlan({ sessions: ['scrimmage', 'defense'] });
  GM.sim.setPracticePlan({ pace: 'hard' });
  assert.deepStrictEqual(plain(GM.sim.practicePlan(state).sessions), ['scrimmage', 'defense']);
  assert.strictEqual(GM.sim.practicePlan(state).pace, 'hard');
  assert.deepStrictEqual(plain(team.training.schedule[day]), ['shooting', 'defense'], 'the week itself stays as it was');
  state.dayOfYear += 1;
  assert.strictEqual(GM.sim.practicePlan(state).pace, 'normal', 'a change lasts one practice');
});

test('one practice a day, and none on a rest day', () => {
  const { state } = newGame();
  GM.sim.setPracticePlan({ sessions: ['rest', 'bonding'] });
  assert.ok(GM.sim.practiceBar(state));
  assert.strictEqual(GM.sim.simulatePractice().ok, false);
  GM.sim.setPracticePlan({ sessions: ['shooting', 'skills'] });
  assert.strictEqual(GM.sim.practiceBar(state), '');
  assert.strictEqual(GM.sim.simulatePractice().ok, true);
  assert.ok(GM.sim.practiceDone(state));
  assert.strictEqual(GM.sim.simulatePractice().ok, false);
  state.dayOfYear += 1;
  assert.ok(!GM.sim.practiceDone(state));
});

test('every drill gives a coach something to say, and the right word is worth more', () => {
  const { state } = newGame();
  const rng = dice();
  const right = new Set();
  Object.keys(GM.data.DRILLS).forEach(id => {
    for (let i = 0; i < 40; i += 1) {
      const practice = GM.sim.openPractice('led');
      const result = GM.sim.simulateDrill(id, practice.groups, rng);
      const point = GM.sim.coachingPoint(id, result, practice.groups);
      assert.ok(point && point.text && point.why, id);
      assert.strictEqual(new Set(point.options.map(o => o[0])).size, 3, id);
      assert.ok(point.options.some(o => o[0] === point.right), `${id}: ${point.right}`);
      assert.ok(!point.playerId || practice.groups.flat().some(p => p.id === point.playerId));
      const wrong = point.options.find(o => o[0] !== point.right)[0];
      const [good, bad] = [point.right, wrong].map(said => GM.sim.closeDrill(GM.sim.openPractice('led'), id, result, point, said));
      assert.ok(good.score > bad.score || good.score === 100, id);
      assert.strictEqual(good.right, true);
      right.add(`${id}:${point.right}`);
    }
  });
  // The numbers decide what is right. If one answer always won there would be nothing to read.
  assert.ok(right.size >= 14, [...right].join(' '));
  assert.ok(state.practice === undefined || state.practice === null);
});

test('a drill the coach cut short still counts, and one nobody ran has nothing to discuss', () => {
  newGame();
  const { groups } = GM.sim.openPractice('led');
  const none = { kind: 'shooting', players: Object.fromEntries(groups.flat().map(p => [p.id, [0, 0]])) };
  assert.strictEqual(GM.sim.coachingPoint('spots', none, groups), null);
  const side = { rim: [0, 0], mid: [0, 0], three: [0, 0], ast: 0, to: 0, oreb: 0 };
  ['ones', 'sets', 'shell', 'scrimmage'].forEach(id => {
    const empty = { kind: GM.data.DRILLS[id].kind, reps: [], score: [0, 0], sides: [side, side], box: {} };
    assert.strictEqual(GM.sim.coachingPoint(id, empty, groups), null, id);
    const mark = GM.sim.judgeDrill(id, empty, groups).mark;
    assert.ok(Number.isFinite(mark), id);
  });
});

test('leaving early hands the last drills to the staff', () => {
  const { state } = newGame();
  GM.sim.setPracticePlan({ sessions: ['shooting', 'defense'] });
  const practice = GM.sim.openPractice('led');
  const result = GM.sim.simulateDrill('spots', practice.groups);
  GM.sim.closeDrill(practice, 'spots', result, null, null);
  GM.sim.finishPractice(practice);
  const done = GM.sim.practiceDone(state);
  assert.strictEqual(done.marks.length, 4);
  assert.deepStrictEqual(plain(done.marks.map(m => !!m.staff)), [false, true, true, true]);
  assert.ok(done.effect > 0.6 && done.effect < 1.5);
});

test('a hard practice costs more fitness than a light one', () => {
  const left = pace => {
    const { state } = newGame();
    state.players.forEach(p => { p.fitness = 80; });
    GM.sim.setPracticePlan({ sessions: ['defense', 'scrimmage'], pace });
    GM.sim.simulatePractice();
    state.dayOfYear += 1;
    GM.sim.applyTrainingTick(state);
    return squadFitness(state);
  };
  assert.ok(left('light') > left('hard'));
});

test('the day report says how practice went', () => {
  const { state } = newGame();
  const line = () => {
    const before = GM.sim.dayBefore(state);
    GM.sim.advanceDay();
    return JSON.stringify(GM.sim.dayReport(state, before));
  };
  GM.sim.setPracticePlan({ sessions: ['shooting', 'defense'] });
  GM.sim.simulatePractice();
  assert.match(line(), new RegExp(`The staff led practice, graded ${state.practice.grade.replace('+', '\\+')}: shooting and defense`));
  assert.ok(!line().includes('graded'), 'the day after is an ordinary one');
});

test('practice sends the Unity court two groups of five in an empty building', () => {
  const { state } = newGame();
  GM.sim.setPracticePlan({ sessions: ['shooting', 'scrimmage'] });
  const practice = GM.sim.openPractice('led');
  const spec = GM.match.createPracticeSpec(practice, 5);
  assert.strictEqual(spec.practice.drills.length, practice.drills.length);
  spec.practice.drills.forEach(d => assert.ok(['shooting', 'ones', 'offense', 'defense', 'sprints', 'scrimmage'].includes(d.kind)));
  assert.strictEqual(spec.occasion.kind, 'practice');
  assert.strictEqual(spec.userSide, 0);
  const club = GM.core.getUserTeam();
  assert.deepStrictEqual(plain(spec.teams.map(t => [t.name, t.shortName, t.group])), [[club.name, club.short, '1ST'], [club.name, club.short, '2ND']], 'the building keeps the club\'s name');
  spec.teams.forEach((t, i) => {
    assert.strictEqual(t.players.length, 5);
    assert.deepStrictEqual(plain(t.players.map(p => p.id)), plain(practice.groups[i].map(p => p.id)));
  });
  assert.strictEqual(state.players.filter(p => practice.groups.flat().some(q => q.id === p.id && q.staff)).length, 0);
});

test('staff fill in when a squad cannot make two fives', () => {
  const { state } = newGame();
  state.players.filter(p => p.teamId === state.userTeamId).slice(7).forEach(p => { p.teamId = null; });
  const { groups } = GM.sim.openPractice('led');
  assert.deepStrictEqual(plain(groups.map(g => g.length)), [5, 5]);
  assert.strictEqual(groups.flat().filter(p => p.staff).length, 3);
  assert.strictEqual(GM.match.createPracticeSpec(GM.sim.openPractice('led'), 5).teams[1].players.length, 5);
  assert.strictEqual(GM.sim.simulatePractice().ok, true);
  assert.ok(Object.keys(state.practice.bonus).length > 0);
});

test('only a match build that has practice in it is asked to run one', () => {
  const root = fs.mkdtempSync(path.join(require('node:os').tmpdir(), 'bm-build-'));
  assert.strictEqual(unityMatch.knows('PracticeScene', root), false);
  const newer = fs.mkdtempSync(path.join(require('node:os').tmpdir(), 'bm-build-'));
  fs.mkdirSync(path.join(newer, 'Build'));
  fs.writeFileSync(path.join(newer, 'Build', 'web.data'), Buffer.from('\0Cutscenes\0PracticeScene\0'));
  assert.strictEqual(unityMatch.knows('PracticeScene', newer), true);
});
