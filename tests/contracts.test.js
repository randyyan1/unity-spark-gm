'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const loadGame = require('./loadGame');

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
  const say = { first: 'Sam', cares: 'winning', money: '$10M', years: '3 years', role: 'starter', tie: 'grew up supporting you', room: '$12M' };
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
  assert.equal(make(a, 0.86 - GM.sim.contractGoodwill(a)).answer, 'low'); // a little too low, whoever he is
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


test('deals run up to five years with your own players and four with new ones, option year included', () => {
  const GM = loadGame();
  const state = GM.core.getState();
  const team = GM.core.getUserTeam();
  team.finances.wageBudget = 900;
  const own = GM.core.getTeamPlayers(team.id, 'NBA')[0];
  Object.assign(own, { age: 27, overall: 86, wantsOut: false });
  assert.equal(GM.sim.contractDemand(own).years, 5);
  const sign = (p, years, option) => GM.sim.offerContract(p.id, years, 200, { squadRole: 'star', option });
  assert.ok(sign(own, 9).ok);
  assert.equal(own.contractYears, 5);
  assert.ok(sign(own, 5, 'player').ok);
  assert.equal(own.contractYears, 4);
  assert.ok(sign(own, 3, 'team').ok);
  assert.equal(own.contractYears, 3);

  GM.core.getTeamPlayers(team.id, 'NBA').slice(-2).forEach(p => Object.assign(p, { teamId: null, league: 'FA' }));
  const free = state.players.find(p => !p.teamId && p.league === 'FA');
  Object.assign(free, { age: 27, overall: 86, noTalksUntil: null });
  assert.equal(GM.sim.contractDemand(free).years, 4);
  const signed = sign(free, 5);
  assert.ok(signed.ok, signed.message);
  assert.equal(free.contractYears, 4);
});

test('an opening ask follows market value, and a pitch lowers it', () => {
  const GM = loadGame();
  const state = GM.core.getState();
  const team = GM.core.getUserTeam();
  const p = GM.core.getTeamPlayers(team.id, 'NBA').sort((a, b) => b.overall - a.overall)[0];
  p.wantsOut = false;
  p.noTalksUntil = null;
  p.talkRounds = null;
  GM.sim.clearContractPitch(p);
  const q = GM.core.ensurePersonality(p);
  Object.assign(q, { ambition: 10, loyalty: 10 });
  p.trust = 60;
  state.manager.attrs.negotiation = 10;
  team.w = 41;
  team.l = 41;
  const market = GM.sim.marketSalary(p);
  const opening = GM.sim.contractDemand(p).salary;
  assert.equal(opening, market);

  const pitched = GM.sim.applyContractPitch(p.id, 'winning');
  assert.ok(pitched.salary < opening, `pitch should lower the ask from ${opening} to ${pitched.salary}`);
  assert.equal(GM.sim.contractDemand(p).salary, pitched.salary);
  assert.equal(GM.sim.applyContractPitch(p.id, 'winning'), null);
  assert.equal(GM.sim.contractDemand(p).salary, pitched.salary);

  team.finances.wageBudget = 900;
  const refused = GM.sim.offerContract(p.id, pitched.years, Math.max(1, pitched.salary - 4), { squadRole: pitched.squadRole });
  assert.equal(refused.ok, false);
  assert.match(refused.message, new RegExp(`\\$${pitched.salary}M`));
});

test('players read the cap loosely, and they refuse when they think the club cannot pay', () => {
  const GM = loadGame();
  const state = GM.core.getState();
  const team = GM.core.getUserTeam();
  const star = state.worldProPlayers.slice().sort((a, b) => b.overall - a.overall)[0];
  star.noTalksUntil = null;
  star.talkRounds = null;
  const ask = GM.sim.contractDemand(star).salary;
  const payroll = GM.core.getTeamPayroll(team.id);

  team.finances.wageBudget = payroll + Math.max(1, ask - 8);
  const short = GM.sim.contractCapTalk(star);
  assert.equal(short.refuse, true, `believed room ${short.believed} should look short of ${ask}`);
  assert.ok(Math.abs(short.believed - short.room) <= 1.2, `the cap read should stay close to the books: ${short.believed} vs ${short.room}`);
  assert.match(short.message, /cap|room|short of/i);
  const refused = GM.sim.offerContract(star.id, 2, Math.min(ask, Math.max(1, short.room)), { squadRole: 'star' });
  assert.equal(refused.ok, false);
  assert.equal(refused.answer, 'cap');
  assert.match(refused.message, /will not deal/);

  team.finances.wageBudget = 900;
  const open = GM.sim.contractCapTalk(star);
  assert.equal(open.refuse, false);
  assert.equal(GM.sim.contractDemand(star).salary, GM.sim.marketSalary(star));
  assert.equal(GM.sim.talksBlocked(star), '');

  const own = GM.core.getTeamPlayers(team.id, 'NBA').find(p => (p.contractYears || 0) <= 1) || GM.core.getTeamPlayers(team.id, 'NBA')[0];
  own.wantsOut = false;
  own.noTalksUntil = null;
  own.contractYears = 1;
  team.finances.wageBudget = Math.max(50, GM.core.getTeamPayroll(team.id) - 10);
  const bird = GM.sim.contractCapTalk(own);
  assert.ok(GM.sim.reSignRoom(team.id, own) >= GM.sim.contractDemand(own).salary, 'Bird room should still cover the ask');
  assert.equal(bird.refuse, false, bird.message);
});

test('stars get long deals, old players and the end of the bench short ones', () => {
  const GM = loadGame();
  const years = (age, overall) => GM.sim.dealLength({ age, overall }, true);
  assert.deepEqual([years(26, 88), years(26, 78), years(32, 78), years(37, 78), years(28, 70)], [5, 4, 3, 1, 2]);
  const left = GM.core.getState().players.filter(p => p.league === 'NBA').map(p => p.contractYears);
  assert.ok(left.every(n => n >= 1 && n <= 5) && left.includes(4));
});

test('every ask opens at market value, and who the player is decides how far under it he signs', () => {
  const GM = loadGame();
  const team = GM.core.getUserTeam();
  const p = GM.core.getTeamPlayers(team.id, 'NBA')[0];
  const q = GM.core.ensurePersonality(p);
  Object.assign(q, { loyalty: 18, ambition: 6 });
  p.trust = 90;
  const ask = GM.sim.contractDemand(p).salary;
  const loyal = GM.sim.contractGoodwill(p);
  Object.assign(q, { loyalty: 4, ambition: 18 });
  p.trust = 20;
  const cold = GM.sim.contractGoodwill(p);
  assert.ok(loyal > cold + 0.05, `${loyal} vs ${cold}`);
  assert.ok(loyal <= 0.14 && cold >= -0.05);
  assert.equal(GM.sim.contractDemand(p).salary, ask, 'the opening ask does not move');
});
