'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const loadGame = require('./loadGame');

const goal = GM => GM.core.getState().board.objectives.find(o => o.metric === 'payroll').target;

test('normal careers start with realistic club budgets and migration does not overwrite them', () => {
  const GM = loadGame();
  const state = GM.core.getState();
  const team = GM.core.getUserTeam();
  const expected = GM.core.wageBudgetFor(team, GM.core.getTeamPayroll(team.id));
  assert.equal(team.finances.wageBudget, expected);
  assert.equal(goal(GM), expected);
  assert.ok(!state.testWages);
  GM.core.migrateState(state);
  assert.equal(team.finances.wageBudget, expected);
});

test('opting into test wage mode sets the $300M budget and survives migration, and manual edits persist', () => {
  const GM = loadGame();
  const state = GM.core.getState();
  GM.sim.setTestWageMode(true);
  assert.equal(GM.core.getUserTeam().finances.wageBudget, 300);
  assert.equal(goal(GM), 300);
  GM.sim.setWageBudget('350');
  GM.core.migrateState(state);
  assert.equal(GM.core.getUserTeam().finances.wageBudget, 350);
  assert.equal(goal(GM), 350);
  GM.sim.setWageBudget('');
  assert.equal(GM.core.getUserTeam().finances.wageBudget, 350);
});

test('the budget decides what you can offer', () => {
  const GM = loadGame();
  const team = GM.core.getUserTeam();
  const star = GM.core.getState().worldProPlayers[0];
  const pay = GM.core.getTeamPayroll(team.id);
  GM.sim.setWageBudget(pay + 5);
  assert.match(GM.sim.offerContract(star.id, 1, 40).message, /wage budget/);
  GM.sim.setWageBudget(pay + 60);
  assert.doesNotMatch(GM.sim.offerContract(star.id, 1, 40).message, /wage budget/);
});

test('when opted in, the testing budget follows the user to a new club', () => {
  const GM = loadGame();
  const state = GM.core.getState();
  GM.sim.setTestWageMode(true);
  const old = GM.core.getUserTeam();
  const next = state.teams.find(t => t.id !== old.id);
  assert.ok(GM.sim.takeNewJob(next.id).ok);
  assert.equal(next.finances.wageBudget, 300);
  assert.equal(goal(GM), 300);
  assert.equal(old.finances.wageBudget, GM.core.wageBudgetFor(old, GM.core.getTeamPayroll(old.id)));
});

test('a non-two-way G League salary hits the cap sheet and the migrate path the same way', () => {
  const GM = loadGame();
  const state = GM.core.getState();
  const team = GM.core.getUserTeam();
  const farmHands = state.players.filter(p => p.teamId === team.id && p.league === 'GLEAGUE');
  assert.ok(farmHands.length, 'the club has a G League player');
  farmHands.forEach(p => { p.twoWay = true; });
  const farm = farmHands[0];
  farm.salary = 7;
  const twoWayPay = GM.core.getTeamPayroll(team.id);
  farm.twoWay = false;
  const capPay = GM.core.getTeamPayroll(team.id);
  assert.equal(capPay, GM.core.getTeamPayroll(team.id, state));
  assert.ok(capPay > twoWayPay, 'a non-two-way G League salary counts against the cap');
  const nbaOnly = Math.round(state.players.filter(p => p.teamId === team.id && p.league === 'NBA').reduce((s, p) => s + (p.salary || 0), 0));
  assert.equal(twoWayPay, nbaOnly);
  delete team.finances;
  GM.core.migrateState(state);
  assert.equal(team.finances.wageBudget, GM.core.wageBudgetFor(team, capPay));
  farm.twoWay = true;
  delete team.finances;
  GM.core.migrateState(state);
  assert.equal(GM.core.getTeamPayroll(team.id), twoWayPay);
  assert.equal(team.finances.wageBudget, GM.core.wageBudgetFor(team, twoWayPay));
});

test('a high payroll does not empty the cash while in test wage mode', () => {
  const GM = loadGame();
  GM.sim.setTestWageMode(true);
  const team = GM.core.getUserTeam();
  GM.core.getTeamPlayers(team.id, 'NBA')[0].salary += 100;
  const before = team.finances.expenseYtd;
  GM.sim.applyGameFinance(team, { home: true, won: true });
  const most = GM.data.CBA.LUXURY_TAX / 120 + GM.sim.staffBill(team) / 82;
  assert.ok(team.finances.expenseYtd - before <= most + 0.01);
});

test('a raise the board grants is real money, not the testing budget', () => {
  const GM = loadGame();
  const state = GM.core.getState();
  const fin = GM.core.getUserTeam().finances;
  const before = fin.wageBudget;
  GM.sim.setWageBudget(before + 8, state, { granted: true });
  assert.equal(fin.wageBudget, before + 8);
  assert.ok(!state.testWages);
  GM.sim.setTestWageMode(true, state);
  assert.equal(fin.wageBudget, GM.data.TEST_WAGE_BUDGET);
  GM.sim.setTestWageMode(false, state);
  assert.ok(!state.testWages && fin.wageBudget < GM.data.TEST_WAGE_BUDGET);
});
