'use strict';

// Plays full seasons without a window and checks that the management systems stay in range.

const test = require('node:test');
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const vm = require('vm');

const ROOT = path.resolve(__dirname, '..');
const SEASONS = 3;

function loadGame(store) {
  const sandbox = {
    console,
    addEventListener() {},
    setTimeout,
    clearTimeout,
    localStorage: {
      getItem: key => (key in store ? store[key] : null),
      setItem: (key, value) => { store[key] = value; },
      removeItem: key => { delete store[key]; }
    }
  };
  sandbox.window = sandbox;
  vm.createContext(sandbox);
  const html = fs.readFileSync(path.join(ROOT, 'index.html'), 'utf8');
  [...html.matchAll(/src="(src\/(?:data|core|bridge|sim|match)\/[^"]+)"/g)].forEach(([, file]) => {
    if (file.includes('/court')) return;
    vm.runInContext(fs.readFileSync(path.join(ROOT, file), 'utf8'), sandbox, { filename: file });
  });
  return sandbox.GM;
}

function inRange(value, lo, hi, label) {
  assert(Number.isFinite(value) && value >= lo && value <= hi, `${label} is ${value}, expected ${lo} to ${hi}`);
}

function checkState(GM, state) {
  const ids = new Set();
  state.players.forEach(p => {
    assert(!ids.has(p.id), `${p.name} appears twice`);
    ids.add(p.id);
    if (!p.teamId) return;
    inRange(p.morale, 1, 100, `${p.name} morale`);
    inRange(p.trust, 1, 100, `${p.name} trust`);
    inRange(p.fitness, 40, 100, `${p.name} fitness`);
    inRange(p.overall, 50, 99, `${p.name} overall`);
    Object.entries(GM.core.attributesFor(p)).forEach(([key, v]) => inRange(v, 25, 99, `${p.name} ${key}`));
    Object.entries(p.personality).forEach(([key, v]) => inRange(v, 1, 20, `${p.name} ${key}`));
  });
  state.teams.forEach(team => {
    inRange(team.finances.cash, -400, 900, `${team.short} cash`);
    inRange(team.dynamics.cohesion, 5, 100, `${team.short} cohesion`);
    inRange(GM.sim.familiarityOf(team), 5, 100, `${team.short} familiarity`);
    inRange(GM.core.computeTeamChemistry(team).courtOvrBonus, -9, 9, `${team.short} court bonus`);
  });
  inRange(state.fanApproval, 1, 99, 'fan approval');
}

function testSeasons() {
  const store = {};
  const GM = loadGame(store);
  const state = GM.core.getState();
  for (let n = 0; n < SEASONS; n++) {
    let days = 0;
    while (state.phaseIndex !== 6) {
      assert(days++ < 160, 'season never finished');
      GM.sim.advanceDay();
      if (state.job.status === 'fired') GM.sim.takeNewJob(state.teams.find(t => t.id !== state.userTeamId).id);
      if (days % 10 === 0) checkState(GM, state);
    }
    const labels = state.awards.filter(a => a.season === state.season).map(a => a.label);
    ['Most Valuable Player', 'Finals MVP', 'Executive of the Year'].forEach(l => assert(labels.includes(l), `no ${l} in season ${state.season}`));
    GM.sim.advanceDay();
    checkState(GM, state);
  }
  assert.strictEqual(state.seasonHistory.length, SEASONS);
  assert(Object.values(store)[0].length < 2e6, 'save file is too big for local storage');

  const again = loadGame(store).core.getState();
  assert.strictEqual(again.season, state.season, 'save did not load');
}

function testOldSave() {
  const store = {};
  const GM = loadGame(store);
  const old = JSON.parse(JSON.stringify(GM.core.getState()));
  ['manager', 'concerns', 'requirements', 'shortlist', 'vision', 'staffMarket', 'duties', 'sponsorOffers', 'awards', 'records'].forEach(k => delete old[k]);
  old.teams.forEach(t => {
    ['dynamics', 'training', 'facilities', 'projects', 'sponsors', 'captainId'].forEach(k => delete t[k]);
    delete t.tactics.familiarity;
    ['assistant', 'analyst', 'shootingCoach', 'skillsCoach', 'defenseCoach'].forEach(k => delete t.staff[k]);
  });
  old.players.forEach(p => ['personality', 'trust', 'squadRole', 'clubId', 'trainRating', 'badgeVer'].forEach(k => delete p[k]));
  store[GM.core.STORAGE_KEY] = JSON.stringify(old);
  const fresh = loadGame(store);
  const state = fresh.core.getState();
  fresh.sim.advanceDay();
  checkState(fresh, state);
}

function testTrades() {
  const GM = loadGame({});
  const state = GM.core.getState();
  const mine = GM.core.getTeamPlayers(state.userTeamId, 'NBA').sort((a, b) => a.overall - b.overall);
  const partner = state.teams.find(t => t.id !== state.userTeamId);
  const star = GM.core.getTeamPlayers(partner.id, 'NBA').sort((a, b) => b.overall - a.overall)[0];
  assert.strictEqual(GM.sim.evaluateTrade(partner.id, [mine[0].id], [star.id]).ok, false, 'a club gave away its star');
  mine[0].noTrade = true;
  assert(GM.sim.evaluateTrade(partner.id, [mine[0].id], [star.id]).problems.some(p => p.includes('no-trade')));
  state.phaseIndex = 3;
  state.gamesPlayed = 70;
  assert.strictEqual(GM.sim.tradeWindowOpen(state), false, 'trades open after the deadline');
}

function testPromises() {
  const GM = loadGame({});
  const state = GM.core.getState();
  const p = GM.core.getTeamPlayers(state.userTeamId, 'NBA')[9];
  p.squadRole = 'starter';
  p.avgMin = 2;
  state.duties.rotation = false;
  state.concerns.unshift({ id: 'c1', playerId: p.id, kind: 'minutes', openedAt: GM.sim.clock(state), status: 'open' });
  assert(GM.sim.answerConcern('c1', 'promise').ok);
  const promise = state.promises.find(x => x.playerId === p.id);
  const trust = p.trust;
  promise.dueAt = GM.sim.clock(state) - 1;
  GM.sim.runDynamicsDay(state);
  assert.strictEqual(promise.status, 'Broken');
  assert(p.trust < trust - 15, 'a broken promise should cost trust');
}

function testContracts() {
  const GM = loadGame({});
  const state = GM.core.getState();
  const p = GM.core.getTeamPlayers(state.userTeamId, 'NBA')[7];
  GM.core.getUserTeam().finances.wageBudget = 400;
  const ask = GM.sim.contractDemand(p);
  assert.strictEqual(GM.sim.offerContract(p.id, 1, 1).ok, false, 'player took a silly offer');
  p.talkRounds = null;
  p.noTalksUntil = 0;
  assert(GM.sim.offerContract(p.id, ask.years, ask.salary * 1.15, { squadRole: ask.squadRole, option: 'player' }).ok, 'player refused a generous offer');
  assert.strictEqual(p.option, 'player');
  const rival = state.players.find(x => x.teamId && x.teamId !== state.userTeamId);
  assert.strictEqual(GM.sim.offerContract(rival.id, 2, 50).ok, false, "signed another club's player");
  const overseas = state.worldProPlayers[0];
  const need = GM.sim.contractDemand(overseas);
  assert(GM.sim.offerContract(overseas.id, need.years, need.salary * 1.15, { squadRole: need.squadRole }).ok);
  assert(state.players.includes(overseas) && !state.worldProPlayers.includes(overseas), 'overseas signing did not join the roster');
}

function testRatings() {
  const GM = loadGame({});
  const { players } = GM.core.getState();
  const mean = (pos, key) => GM.core.avg(players.filter(p => p.pos === pos).map(p => GM.core.attributesFor(p)[key]));
  assert(mean('PG', 'handle') > mean('C', 'handle') + 15, 'guards should handle the ball better than centers');
  assert(mean('C', 'block') > mean('PG', 'block') + 15, 'centers should block more shots than guards');
  const p = players[0];
  p.hotStreak = 0;
  assert.strictEqual(GM.core.takeoverOf(p).active, false);
  p.hotStreak = 3;
  assert.strictEqual(GM.core.takeoverOf(p).active, true);
}

function testScouting() {
  const GM = loadGame({});
  const state = GM.core.getState();
  assert(GM.sim.sendScoutTo(state.draftClass[0].id).ok);
  assert(state.scouts.some(s => s.targetId === state.draftClass[0].id));
  assert(GM.sim.runScoutTick().ok);
  assert.strictEqual(GM.sim.runScoutTick().ok, false, 'extra scouting should be once a day');
}

function testBadges() {
  const GM = loadGame({});
  const state = GM.core.getState();
  state.players.forEach(p => p.badges.forEach(b => assert(b.tier <= GM.core.badgeCap(p, GM.core.badgeDef(b.id)), `${p.name} can't have ${b.id} at tier ${b.tier}`)));
  const mine = GM.core.getTeamPlayers(state.userTeamId, 'NBA');
  const p = mine.find(x => GM.sim.growableBadges(x).length);
  const { def } = GM.sim.growableBadges(p)[0];
  const tier = () => p.badges.find(b => b.id === def.id)?.tier || 0;
  const before = tier();
  assert(GM.sim.spendBadgeToken(p.id, def.id).ok);
  assert.strictEqual(tier(), before + 1);
  p.badgeTokens = 0;
  assert.strictEqual(GM.sim.spendBadgeToken(p.id, def.id).ok, false, 'spent a token they do not have');

  const flawed = mine[0];
  flawed.injury = null;
  flawed.badges = [{ id: 'reaches_in', tier: 1 }];
  GM.sim.setBadgeFocus(flawed.id, 'reaches_in');
  state.dayOfYear = 7;
  for (let i = 0; i < 17; i++) GM.sim.runBadgeDay(state);
  assert(!flawed.badges.some(b => b.id === 'reaches_in'), 'a flaw should be coachable');

  const old = mine[1];
  old.badges = [{ id: 'limitless_range', tier: 3 }];
  old.buckets.shooting = 50;
  for (let i = 0; i < 3; i++) GM.sim.runBadgeDay(state);
  assert(!old.badges.some(b => b.id === 'limitless_range'), 'badges should fade with the ratings');
}

[testRatings, testBadges, testScouting, testTrades, testPromises, testContracts, testOldSave, testSeasons].forEach(run => test(run.name, run));
