'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const loadGame = require('../test/loadGame');

const clean = text => assert.ok(text && !/[{}]|undefined|null|NaN/.test(text), text);

test('every player keeps the same agent, and the agent can be drawn', () => {
  const GM = loadGame();
  const seen = new Set();
  GM.core.getState().players.forEach(p => {
    const agent = GM.core.agentOf(p);
    assert.deepEqual(agent, GM.core.agentOf(p));
    seen.add(agent.name);
    const look = GM.core.appearanceOf(agent, agent.age);
    assert.ok(look.skin && look.heightCm === agent.look.heightCm, agent.name);
    assert.ok(GM.core.coachKit(GM.core.ownClothes(p), p.teamId).outfit.type);
  });
  assert.equal(seen.size, GM.data.AGENTS.length);
});

test('every line in the office has its blanks filled', () => {
  const GM = loadGame();
  const say = { first: 'Sam', cares: 'winning', money: '$10M', years: '3 years', role: 'starter', tie: 'grew up supporting you' };
  Object.keys(GM.data.CONTRACT_LINES).filter(k => k !== 'extras').forEach(kind => {
    for (let i = 0; i < 30; i++) clean(GM.core.contractLine(kind, say, `${i}`));
  });
  assert.equal(GM.core.contractLine('low', say, '1'), GM.core.contractLine('low', say, '1'));
});

test('an offer says how the other side took it', () => {
  const GM = loadGame();
  const state = GM.core.getState();
  const team = GM.core.getUserTeam();
  team.finances.wageBudget = 900;
  const [a, b, c] = GM.core.getTeamPlayers(team.id, 'NBA');
  [a, b, c].forEach(p => { p.wantsOut = false; });
  const make = (p, share, more = {}) => {
    const ask = GM.sim.contractDemand(p);
    return GM.sim.offerContract(p.id, ask.years, ask.salary * share, { squadRole: ask.squadRole, ...more });
  };

  assert.equal(GM.sim.offerContract(a.id, 1, 5000).answer, undefined); // over the budget, so it never reached them
  assert.equal(make(a, 0.85).answer, 'low');
  assert.equal(a.talkRounds, 2);
  assert.equal(make(a, 1.3).answer, 'signed');

  assert.equal(make(b, 0.3).answer, 'low');
  assert.equal(make(b, 0.3).answer, 'walk');
  assert.match(GM.sim.talksBlocked(b), /broken off talks/);
  assert.equal(make(b, 2).ok, false);

  assert.equal(GM.sim.talksBlocked(c), '');
  c.wantsOut = true;
  assert.match(GM.sim.talksBlocked(c), /asked for a trade/);
  assert.match(GM.sim.talksBlocked(state.players.find(p => p.teamId && p.teamId !== team.id)), /under contract elsewhere/);
  assert.match(GM.sim.talksBlocked(state.draftClass[0]), /through the draft/);
});

test('season-end expiring players can be renegotiated over the wage budget without double-counting salary', () => {
  const GM = loadGame();
  const state = GM.core.getState();
  const team = GM.core.getUserTeam();
  state.phaseIndex = 6;
  const p = GM.core.getTeamPlayers(team.id, 'NBA')[0];
  p.wantsOut = false;
  p.noTalksUntil = null;
  p.talkRounds = null;
  p.contractYears = 1;
  p.salary = Math.max(p.salary || 0, 12);
  // Put payroll strictly over wageBudget so a naive payroll + offer check would reject re-signing.
  team.finances.wageBudget = Math.max(50, GM.core.getTeamPayroll(team.id) - 10);
  const ask = GM.sim.contractDemand(p);
  const room = GM.sim.reSignRoom(team.id, p);
  assert.ok(room >= ask.salary, `expected Bird room ${room} >= ask ${ask.salary}`);
  const offerSal = Number((ask.salary * 1.05).toFixed(1));
  const res = GM.sim.offerContract(p.id, ask.years, offerSal, { squadRole: ask.squadRole });
  assert.equal(res.ok, true, res.message);
  assert.equal(res.answer, 'signed');
  assert.equal(p.reSignedThisOffseason, true);
  assert.equal(p.contractYears, ask.years);
});

