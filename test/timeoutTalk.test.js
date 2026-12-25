'use strict';

// Players ask the coach questions in timeouts, play on the answers, and learn the coach's vision over time.

const test = require('node:test');
const assert = require('node:assert/strict');
const loadGame = require('./loadGame');

const newMatch = (GM, seed) => GM.match.createMatch({ homeId: 'BOS', awayId: 'LAL', userTeamId: 'BOS', seed });

function playFor(m, trips) {
  for (let i = 0; i < trips && !m.over; i++) m.nextPossession();
}

test('players on the floor ask questions that fit their type, each with answers that are real orders', () => {
  const GM = loadGame();
  const m = newMatch(GM, 4);
  playFor(m, 40);
  const { questions } = GM.match.timeoutQuestions(m, 0, {});
  assert.ok(questions.length >= 1 && questions.length <= 3);
  const floor = m.sides[0].lineup;
  questions.forEach(q => {
    assert.ok(floor.includes(q.from.id), 'only players on the floor ask');
    assert.ok(q.text.length > 10);
    assert.ok(q.answers.length >= 2);
    q.answers.forEach(a => a.orders.forEach(([cmd]) => assert.ok(['tactic', 'play', 'focus', 'matchup', 'double'].includes(cmd))));
  });
});

test('an answer changes how the team plays', () => {
  const GM = loadGame();
  const m = newMatch(GM, 9);
  playFor(m, 30);
  const before = JSON.stringify(m.sides[0].tactics) + JSON.stringify(m.sides[0].play) + m.sides[0].focusTarget + m.sides[0].doubleId + JSON.stringify(m.sides[0].matchups);
  const { questions } = GM.match.timeoutQuestions(m, 0, {});
  const q = questions[0];
  const answer = q.answers.find(a => a.orders.length);
  answer.orders.forEach(([cmd, a, b, c]) => {
    if (cmd === 'tactic') m.setTactic(a, b);
    if (cmd === 'play') m.callPlay(a, b, c);
    if (cmd === 'focus') m.setFocus(a);
    if (cmd === 'matchup') m.setMatchup(a, b);
    if (cmd === 'double') m.setDouble(a);
  });
  const after = JSON.stringify(m.sides[0].tactics) + JSON.stringify(m.sides[0].play) + m.sides[0].focusTarget + m.sides[0].doubleId + JSON.stringify(m.sides[0].matchups);
  assert.notEqual(after, before);
});

test('a question answered the same way twice is learned and not asked again, except in crunch time', () => {
  const GM = loadGame();
  const m = newMatch(GM, 12);
  playFor(m, 30);
  let vision = { level: 0, answers: {} };
  const first = GM.match.timeoutQuestions(m, 0, vision).questions[0];
  const id = first.answers[0].id;
  vision = GM.match.answerQuestion(vision, first, id).vision;
  const again = GM.match.answerQuestion(vision, first, id);
  assert.equal(again.mood, 'again');
  vision = again.vision;
  assert.ok(vision.level > 0);
  const later = GM.match.timeoutQuestions(m, 0, vision);
  assert.ok(!later.questions.some(q => q.key === first.key), 'learned question is skipped');
  assert.ok(later.learned.some(l => l.key === first.key));

  // Crunch time: a tie with a minute left in the fourth.
  m.q = 4;
  m.clock = 60;
  m.sides[1].score = m.sides[0].score;
  const late = GM.match.timeoutQuestions(m, 0, vision);
  assert.ok(late.clutch);
  assert.ok(late.questions.some(q => q.key === first.key), 'crunch time brings the question back');

  const changed = GM.match.answerQuestion(vision, first, first.answers[1].id);
  assert.equal(changed.mood, 'changed');
  assert.ok(changed.vision.level < vision.level + 1);
});

test('the team grasp of the plan adds to the coach and plan edge', () => {
  const GM = loadGame();
  const team = GM.core.getTeam('BOS');
  const opp = GM.core.getTeam('LAL');
  delete team.tactics.vision;
  const without = GM.sim.tacticalEdge(team, opp).total;
  team.tactics.vision = { level: 100, answers: {} };
  const withVision = GM.sim.tacticalEdge(team, opp).total;
  assert.ok(withVision > without);
});
