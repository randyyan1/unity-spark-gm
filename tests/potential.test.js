'use strict';

// Potential classes, and how scouting brings them into view.

const test = require('node:test');
const assert = require('node:assert/strict');
const loadGame = require('../test/loadGame.js');

const start = () => {
  const GM = loadGame();
  return { GM, state: GM.core.getState() };
};

/** A late-ranked prospect the media have written off, who is really a Franchise player. */
function hiddenStar(state) {
  const p = state.draftClass[30];
  p.age = 19;
  p.overall = 68;
  p.pa = 74;
  p.arc.ceiling = 93;
  return p;
}

const readAt = (GM, state, p, known) => {
  p.scoutKnowledge = known;
  return GM.potential.read(state, p);
};

test('90 and above is Franchise, and every rating has one class', () => {
  const { GM } = start();
  const label = r => GM.potential.classOf(r).label;
  assert.deepEqual([99, 90, 89, 86, 85, 81, 80, 77, 76, 73, 72, 69, 68, 40].map(label), [
    'Franchise', 'Franchise', 'Elite', 'Elite', 'Starter', 'Starter', 'Sixth man', 'Sixth man', 'Rotation', 'Rotation', 'Bench', 'Bench', 'G League', 'G League'
  ]);
});

test('more scouting shows a prospect more clearly, in four steps', () => {
  const { GM, state } = start();
  const steps = [0, 45, 80, 100];
  const wide = steps.map(known => {
    const widths = state.draftClass.map(p => {
      const { range } = readAt(GM, state, p, known);
      return range[1] - range[0];
    });
    return GM.core.avg(widths);
  });
  assert.deepEqual(steps.map(known => readAt(GM, state, state.draftClass[5], known).accuracy.label), ['Low', 'Medium', 'High', 'Exact']);
  assert(wide[0] > wide[1] && wide[1] > wide[2] && wide[2] > wide[3], `ranges get narrower: ${wide}`);
  assert.equal(wide[3], 0, 'a full report gives the exact number');
});

test('a late bloomer stays hidden until you scout heavily', () => {
  const { GM, state } = start();
  const p = hiddenStar(state);
  const early = readAt(GM, state, p, 20);
  assert.equal(early.bloomer, false);
  assert(GM.potential.classIndex(early.mid) >= 3, `a first look sees no starter: ${early.cls.label}`);
  assert.equal(readAt(GM, state, p, 60).bloomer, false, 'half a report is not enough to call it');
  const late = readAt(GM, state, p, 100);
  assert.equal(late.cls.label, 'Franchise');
  assert.equal(late.bloomer, true);
  assert.equal(late.media.label, 'Rotation');
  p.pa = 84;
  assert.equal(readAt(GM, state, p, 100).bloomer, false, 'a prospect everyone already rates is no late bloomer');
});

test('sending scouts finds the late bloomer and says so in the inbox', () => {
  const { GM, state } = start();
  const p = hiddenStar(state);
  p.scoutKnowledge = 0;
  state.scouts.forEach(s => assert.equal(GM.sim.assignScout(s.id, p.id).ok, true));
  let days = 0;
  while (GM.potential.knowledge(state, p) < 100 && days < 60) {
    GM.sim.advanceScouting();
    days += 1;
  }
  assert(days > 3 && days < 60, `three scouts needed ${days} days`);
  assert(state.inbox.some(m => m.title === `Late bloomer found: ${p.name}, Franchise potential`));
  assert.equal(GM.sim.assignScout(state.scouts[0].id, p.id).ok, false, 'there is nothing left to learn');
});

test('what you scouted stays with you after the draft, and what you missed stays hidden', () => {
  const { GM, state } = start();
  const p = hiddenStar(state);
  p.scoutKnowledge = 60;
  GM.potential.keepScouting(p);
  p.league = 'NBA';
  p.teamId = state.teams.find(t => t.id !== state.userTeamId).id;
  state.players.push(p);
  assert.equal(GM.potential.knowledge(state, p), 60);
  const { range } = GM.potential.read(state, p);
  assert(range[0] >= p.overall && range[1] < 93, `the ceiling is still a secret: ${range}`);
});

test('players of other clubs can be scouted too', () => {
  const { GM, state } = start();
  const p = state.players.find(x => x.teamId !== state.userTeamId && x.league === 'NBA' && x.age < 24);
  const before = GM.potential.knowledge(state, p);
  assert(before < 60, 'the public knows little about a young player');
  assert.equal(GM.sim.assignScout(state.scouts[0].id, p.id).ok, true);
  GM.sim.advanceScouting();
  assert(GM.potential.knowledge(state, p) > before);
});

test('your coaches learn about your own players day by day', () => {
  const { GM, state } = start();
  const p = state.players.find(x => x.teamId === state.userTeamId && x.age < 24);
  const other = state.players.find(x => x.teamId !== state.userTeamId && x.teamId && x.age < 24);
  const [mine, theirs] = [p, other].map(x => GM.potential.knowledge(state, x));
  for (let i = 0; i < 10; i++) GM.sim.studyOwnPlayers(state);
  assert(GM.potential.knowledge(state, p) > mine);
  assert.equal(GM.potential.knowledge(state, other), theirs);
});

test('potential never sits below the rating, and closes in on it with age', () => {
  const { GM, state } = start();
  state.players.forEach(p => {
    const real = GM.potential.truth(p);
    const { range } = GM.potential.read(state, p);
    assert(real >= p.overall && range[0] >= p.overall, `${p.name}: ${p.overall}, ${range}`);
    if (p.age >= 30) assert.equal(real, p.overall, 'nobody grows after 30');
  });
});

test('a season of training cannot lift a bust past the real potential', () => {
  const { GM, state } = start();
  const p = hiddenStar(state);
  p.arc.ceiling = 71;
  p.pa = 88;
  assert.equal(GM.potential.trainingCap(p), 71);
  p.overall = 73;
  assert.equal(GM.potential.trainingCap(p), 73, 'and it never takes away what is there');
});

test('player search finds a class and sorts by it, using only what you know', () => {
  const { GM, state } = start();
  const rows = GM.sim.searchPlayers({ potential: '1', sort: 'potential' });
  assert(rows.length > 3);
  const mids = rows.map(p => GM.potential.read(state, p));
  assert(mids.every(r => ['Franchise', 'Elite'].includes(r.cls.label)));
  assert(mids.every((r, i) => !i || r.mid <= mids[i - 1].mid));
});

test('with fog of war off, every potential is exact', () => {
  const { GM, state } = start();
  state.fogMode = false;
  assert(state.draftClass.every(p => GM.potential.read(state, p).level === 4));
});

test('old saves without the new fields still read', () => {
  const { GM, state } = start();
  state.players.forEach(p => { delete p.potKnown; });
  state.players.forEach(p => {
    const r = GM.potential.read(state, p);
    assert(r.level >= 1 && r.cls && Number.isFinite(r.mid));
  });
});
