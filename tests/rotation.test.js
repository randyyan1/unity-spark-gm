'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const loadGame = require('./loadGame');

const ids = list => list.map(x => (x.p || x).id);
const sum = minutes => Object.values(minutes).reduce((s, m) => s + m, 0);

function start() {
  const GM = loadGame();
  const team = GM.core.getUserTeam();
  return { GM, team, depth: () => GM.core.depthOf(team), tonight: () => GM.sim.selectRotation(team), five: () => GM.core.startingFive(team, GM.sim.selectRotation(team)) };
}

test('minutes are shared out to exactly 240', () => {
  const { GM } = start();
  for (const list of [[32, 32, 32, 32, 32], [40, 40, 38, 30, 20, 10], [2, 2, 2, 2, 2, 2], [42, 42, 42, 42, 42, 42, 42, 20], [30, 28, 0, 31, 9, 17, 22, 4, 4]]) {
    const out = GM.core.shareOut(Object.fromEntries(list.map((m, i) => [`p${i}`, m])));
    assert.equal(sum(out), 240, String(list));
    list.forEach((m, i) => assert.ok(m ? out[`p${i}`] >= 1 && out[`p${i}`] <= 48 : out[`p${i}`] === 0));
  }
});

test('two players trade places, and the chosen five start whoever plays more', () => {
  const { GM, team, depth, five } = start();
  const before = depth();
  const [starter, sub] = [before.five[1], before.bench[0]];
  const others = [...before.five, ...before.bench].filter(r => r !== starter && r !== sub).map(r => [r.p.id, r.minutes]);
  GM.core.swapPlaces(team, starter.p.id, sub.p.id);
  assert.ok(ids(five()).includes(sub.p.id) && !ids(five()).includes(starter.p.id));
  const after = Object.fromEntries([...depth().five, ...depth().bench].map(r => [r.p.id, r.minutes]));
  others.forEach(([id, minutes]) => assert.equal(after[id], minutes));

  // A sixth man who plays more than a starter still comes off the bench.
  GM.core.setMinutes(team, sub.p.id, 12);
  GM.core.setMinutes(team, starter.p.id, 40);
  assert.ok(ids(five()).includes(sub.p.id));
  const fixture = GM.sim.nextUserMatch(GM.core.getState());
  const spec = GM.match.createSpec({ ...fixture, userTeamId: team.id, seed: 1 });
  assert.ok(spec.teams.find(t => t.id === team.id).starters.includes(sub.p.id));
});

test('changing one player moves nobody else, on the screen or in minutes', () => {
  const { GM, team, depth } = start();
  const last = depth().bench.at(-1).p.id;
  GM.core.setMinutes(team, last, 0);
  GM.core.swapPlaces(team, depth().bench[0].p.id, depth().bench[1].p.id);
  const order = ids(depth().bench);
  GM.core.setMinutes(team, depth().five[0].p.id, 6);
  GM.core.setMinutes(team, last, 20);
  assert.deepEqual(ids(depth().bench), order);
  GM.core.evenOut(team);
  assert.equal([...depth().five, ...depth().bench].reduce((s, r) => s + r.minutes, 0), 240);
});

test('an injured starter is covered, plays nothing, and gets the place back', () => {
  const { GM, team, depth, tonight, five } = start();
  GM.core.swapPlaces(team, depth().bench[0].p.id, depth().bench[1].p.id);
  const hurt = depth().five[0];
  const chosen = ids(depth().five);
  hurt.p.injury = { name: 'Ankle sprain', daysLeft: 5 };
  assert.equal(five().length, 5);
  assert.ok(!ids(five()).includes(hurt.p.id));
  assert.ok(!tonight().minutesById[hurt.p.id]);
  assert.equal(sum(tonight().minutesById), 240);
  hurt.p.injury = null;
  assert.deepEqual(ids(five()).sort(), chosen.sort());
});

test('a chosen starter stays on for the first minutes with a better man on the bench', () => {
  const { GM, team, depth } = start();
  const worst = depth().bench.at(-1).p;
  GM.core.swapPlaces(team, depth().five[0].p.id, worst.id);
  worst.overall = 60;
  const fixture = GM.sim.nextUserMatch(GM.core.getState());
  const m = GM.match.createMatch({ homeId: fixture.homeId, awayId: fixture.awayId, userTeamId: team.id });
  const side = m.sides.find(s => s.id === team.id);
  let trips = 0;
  while (!m.over && m.box[worst.id].min < 3 && trips < 60) { assert.ok(side.lineup.includes(worst.id)); m.nextPossession(); trips++; }
  assert.ok(m.box[worst.id].min >= 3);
});

test('the staff can take the rotation back', () => {
  const { GM, team, depth, five } = start();
  GM.core.swapPlaces(team, depth().five[0].p.id, depth().bench.at(-1).p.id);
  GM.sim.autoRotation(team);
  const most = Object.entries(GM.sim.selectRotation(team).minutesById).sort((a, b) => b[1] - a[1]).slice(0, 5).map(x => x[0]);
  assert.deepEqual([...ids(five())].sort(), [...most].sort());
});

test('giving out minutes can never go over 240 or onto an injured player', () => {
  const { GM, team, depth } = start();
  const total = () => [...depth().five, ...depth().bench].reduce((s, r) => s + r.minutes, 0);
  const minutesOf = id => [...depth().five, ...depth().bench].find(r => r.p.id === id).minutes;
  GM.core.evenOut(team);
  assert.equal(total(), 240);
  const last = depth().bench.at(-1).p;
  assert.equal(GM.core.setMinutes(team, last.id, 10), false);
  assert.equal(total(), 240);
  const donor = depth().five[0].p;
  const donorMin = minutesOf(donor.id);
  GM.core.setMinutes(team, donor.id, donorMin - 6);
  assert.equal(total(), 234);
  GM.core.setMinutes(team, last.id, 20);
  assert.equal(minutesOf(last.id), 6);
  assert.equal(total(), 240);
  last.injury = { name: 'Knee soreness', daysLeft: 4 };
  GM.core.setMinutes(team, last.id, 10);
  assert.equal(minutesOf(last.id), 0);
  assert.ok(total() <= 240);
});

test('staff automatically edit minutes on G League call-up and send-down', () => {
  const { GM, team, depth } = start();
  const state = GM.core.getState();
  const total = () => [...depth().five, ...depth().bench].reduce((s, r) => s + r.minutes, 0);
  const minutesOf = id => [...depth().five, ...depth().bench].find(r => r.p.id === id)?.minutes || 0;
  let kid = state.players.find(p => p.teamId === team.id && p.league === 'GLEAGUE' && !p.injury);
  if (!kid) {
    kid = GM.core.getTeamPlayers(team.id, 'NBA').sort((a, b) => a.overall - b.overall)[0];
    kid.league = 'GLEAGUE';
  }
  const toggle = p => {
    const promoted = p.league !== 'NBA';
    p.league = promoted ? 'NBA' : 'GLEAGUE';
    p.calledUp = promoted;
    if (!promoted) p.targetMpg = 0;
    GM.sim.adjustRotation(team, promoted ? { promotedId: p.id } : {});
  };
  state.duties.rotation = true;
  toggle(kid);
  assert.equal(kid.league, 'NBA');
  assert.ok(minutesOf(kid.id) > 0);
  assert.equal(total(), 240);
  GM.sim.runStaffDay(state);
  assert.ok(minutesOf(kid.id) > 0);
  assert.equal(total(), 240);
  toggle(kid);
  assert.equal(kid.league, 'GLEAGUE');
  assert.equal(total(), 240);

  state.duties.rotation = false;
  GM.core.saveDepth(team, depth());
  toggle(kid);
  assert.equal(kid.league, 'NBA');
  assert.ok(minutesOf(kid.id) > 0);
  assert.equal(total(), 240);
  toggle(kid);
  assert.equal(kid.league, 'GLEAGUE');
  assert.equal(total(), 240);
});

test('a league sim with no saved rotation uses the same minutes as the rotation screen', () => {
  const { GM, team, depth, tonight } = start();
  team.tactics.rotation = [];
  team.tactics.starters = [];
  team.tactics.matchPlan.restStars = false;
  GM.core.getTeamPlayers(team.id, 'NBA').forEach(p => { p.injury = null; });
  const screen = Object.fromEntries([...depth().five, ...depth().bench].map(r => [r.p.id, r.minutes]));
  const sim = tonight().minutesById;
  const playing = Object.keys(sim).filter(id => sim[id] > 0);
  assert.ok(playing.length >= 5);
  playing.forEach(id => assert.equal(sim[id], screen[id], id));
  Object.entries(screen).forEach(([id, minutes]) => {
    if (minutes > 0) assert.equal(sim[id], minutes, id);
  });
  const other = GM.core.getState().teams.find(t => t.id !== team.id);
  other.tactics.rotation = [];
  other.tactics.starters = [];
  other.tactics.matchPlan = other.tactics.matchPlan || {};
  other.tactics.matchPlan.restStars = false;
  GM.core.getTeamPlayers(other.id, 'NBA').forEach(p => { p.injury = null; });
  const otherScreen = GM.core.minutesOf(other);
  const otherSim = GM.sim.selectRotation(other).minutesById;
  Object.keys(otherSim).forEach(id => assert.equal(otherSim[id], otherScreen[id], id));
});

test('staff automatically edit minutes when a player is injured or recovers', () => {
  const { GM, team, depth } = start();
  const state = GM.core.getState();
  const total = () => [...depth().five, ...depth().bench].reduce((s, r) => s + r.minutes, 0);
  const minutesOf = id => [...depth().five, ...depth().bench].find(r => r.p.id === id)?.minutes || 0;
  state.duties.rotation = false;
  const starter = depth().five[0].p;
  GM.core.saveDepth(team, depth());
  assert.ok(minutesOf(starter.id) > 0);
  GM.sim.hurtPlayer(state, starter);
  assert.equal(minutesOf(starter.id), 0);
  assert.equal(total(), 240);
  starter.injury.daysLeft = 1;
  const rand = Math.random;
  Math.random = () => 0.99;
  try {
    GM.sim.runInjuryDay(state);
  } finally {
    Math.random = rand;
  }
  assert.equal(starter.injury, null);
  assert.ok(minutesOf(starter.id) > 0);
  assert.equal(total(), 240);
});
