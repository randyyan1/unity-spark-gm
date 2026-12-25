'use strict';

// The coach and the plan decide games: a weaker team with a great coach and the right system can beat better teams.

const test = require('node:test');
const assert = require('node:assert');
const loadGame = require('./loadGame');

/** Plays a series of simulated games without touching standings, and returns how often the first team wins. */
function winRate(GM, a, b, games = 200) {
  const state = GM.core.getState();
  let wins = 0;
  for (let i = 0; i < games; i++) {
    const res = GM.sim.playGame(a.id, b.id);
    if (res.hScore > res.aScore) wins += 1;
    // Keep both squads fresh, so only the coach and the plan change between runs.
    state.players.forEach(p => { if (p.teamId === a.id || p.teamId === b.id) { p.injury = null; p.fitness = 95; p.form = 74; p.morale = 76; } });
  }
  return wins / games;
}

function setup(GM) {
  const state = GM.core.getState();
  const teams = [...state.teams].sort((x, y) => GM.core.getTeamPlayers(y.id, 'NBA').reduce((n, p) => n + p.overall, 0) - GM.core.getTeamPlayers(x.id, 'NBA').reduce((n, p) => n + p.overall, 0));
  return { strong: teams[0], weak: teams[teams.length - 1] };
}

test('tempo is five plain choices, each with its own pace', () => {
  const GM = loadGame();
  assert.equal(GM.sim.TEMPOS.length, 5);
  assert.equal(GM.sim.tempoOf(103).id, 'balanced');
  assert.equal(GM.sim.tempoOf(90).id, 'grind');
  assert.equal(GM.sim.tempoOf(112).id, 'run');
});

test('the edge from coach and plan has reasons and stays in a sane range', () => {
  const GM = loadGame();
  const { strong, weak } = setup(GM);
  const edge = GM.sim.tacticalEdge(weak, strong);
  assert.ok(edge.total >= -6 && edge.total <= 9, `edge ${edge.total}`);
  assert.ok(edge.reasons.length >= 3);
  assert.ok(edge.reasons.every(r => typeof r.text === 'string' && r.text.length > 10));
});

test('a weak team with a great coach and a counter plan wins far more than with a poor coach and the wrong plan', () => {
  const GM = loadGame();
  const { strong, weak } = setup(GM);
  strong.staff.headCoach.rating = 74;
  strong.tactics.offense = '5-Out Pace';
  strong.tactics.defense = 'Drop Coverage';

  const plan = (coach, offense, defense, known) => {
    weak.staff.headCoach.rating = coach;
    Object.assign(weak.tactics, { offense, defense, pace: 97 });
    weak.tactics.familiarity = { offense: { [offense]: known }, defense: { [defense]: known } };
  };

  plan(70, 'Pick & Roll Spread', 'Drop Coverage', 25);
  const poor = winRate(GM, weak, strong);
  plan(95, 'Motion 2K', 'Switch Everything', 95);
  const great = winRate(GM, weak, strong);
  assert.ok(great - poor > 0.2, `poor coach ${poor}, great coach ${great}`);
  assert.ok(great > 0.4, `a great coach should make the weakest team competitive, won ${great}`);
});
