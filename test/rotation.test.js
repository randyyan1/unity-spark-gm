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
  GM.core.setMinutes(team, starter.p.id, 40);
  GM.core.setMinutes(team, sub.p.id, 12);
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
  GM.core.setMinutes(team, last, 30);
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
