'use strict';

const test = require('node:test');
const assert = require('node:assert');
const loadGame = require('../test/loadGame');

const GM = loadGame();
const { lookOf, ensureNumbers } = GM.core;
const man = (id, extra = {}) => ({ id: `man_${id}`, nationality: 'USA', pos: 'SF', heightCm: 201, age: 25, teamId: 'BOS', buckets: { physical: 78 }, ...extra });
const crowd = Array.from({ length: 1500 }, (_, i) => man(i));
const average = (age, pick) => crowd.reduce((s, p) => s + pick(lookOf(p, age)), 0) / crowd.length;
const plain = v => JSON.parse(JSON.stringify(v));

test('a player keeps his own face for life', () => {
  crowd.slice(0, 50).forEach(p => {
    const [boy, veteran] = [lookOf(p, 19), lookOf(p, 36)];
    ['skin', 'ancestry', 'face', 'iris', 'brows', 'hair', 'lefty', 'heightCm'].forEach(k => assert.deepStrictEqual(plain(boy[k]), plain(veteran[k]), k));
    assert.deepStrictEqual(plain(lookOf(p, 27)), plain(lookOf({ ...p }, 27)));
  });
});

test('no two players share a face', () => {
  assert.strictEqual(new Set(crowd.map(p => JSON.stringify(lookOf(p).face))).size, crowd.length);
});

test('years show on every player', () => {
  crowd.forEach(p => {
    const [boy, man30, veteran] = [19, 30, 38].map(a => lookOf(p, a));
    assert.ok(boy.child > 0.3 && man30.child === 0, 'the boy is gone by 30');
    assert.ok(boy.lines === 0 && man30.lines > 0.15 && veteran.lines > man30.lines, 'lines deepen');
    assert.ok(boy.build.slight > man30.build.slight, 'he fills out');
    assert.ok(boy.hairline <= man30.hairline && man30.hairline <= veteran.hairline, 'hair never grows back');
    assert.ok(boy.grey === 0 && veteran.grey >= man30.grey);
    assert.ok(veteran.old > man30.old + 0.2 && veteran.aged.bags > man30.aged.bags, 'the face itself ages');
  });
  assert.ok(average(19, l => l.weightKg) + 5 < average(27, l => l.weightKg));
  const bearded = age => average(age, l => (['short', 'full'].includes(l.beard.style) ? 1 : 0));
  assert.ok(bearded(19) < 0.05 && bearded(30) > 0.3);
  // At 36 hardly anyone has grey hair. It comes later, and not for everybody at once.
  assert.ok(average(36, l => (l.grey > 0 ? 1 : 0)) < 0.1 && Math.max(...crowd.map(p => lookOf(p, 36).grey)) < 0.1);
  assert.ok(average(42, l => (l.grey > 0.2 ? 1 : 0)) > 0.15 && average(42, l => (l.grey === 0 ? 1 : 0)) > 0.3);
});

test('a bald man stays bald', () => {
  crowd.slice(0, 250).forEach(p => {
    let bald = false;
    for (let age = 18; age <= 42; age++) {
      const now = lookOf(p, age).hairstyle === 'bald';
      assert.ok(now || !bald, `${p.id} grew hair back at ${age}`);
      bald = now;
    }
  });
});

test('looks fit the country', () => {
  const share = (nationality, check) => crowd.filter(p => check(lookOf({ ...p, id: `${p.id}${nationality}`, nationality }))).length / crowd.length;
  assert.ok(share('JPN', l => l.ancestry.asian > 0.5) > 0.75);
  assert.ok(share('NGA', l => l.ancestry.african > 0.8) === 1);
  assert.ok(share('SRB', l => l.ancestry.caucasian === 1) > 0.9);
});

test('club-mates never share a shirt number, and a man keeps his', () => {
  const state = GM.core.getState();
  ensureNumbers(state);
  const clash = () => state.teams.some(t => {
    const worn = state.players.filter(p => p.teamId === t.id).map(p => p.number);
    return new Set(worn).size !== worn.length || worn.some(n => n == null);
  });
  assert.ok(!clash());
  const before = new Map(state.players.map(p => [p.id, p.number]));
  const [a, b] = [state.players.find(p => p.teamId === 'BOS'), state.players.find(p => p.teamId === 'LAL')];
  b.number = a.number;
  b.teamId = 'BOS';
  ensureNumbers(state);
  assert.ok(!clash());
  assert.strictEqual(a.number, before.get(a.id), 'the man who was there first keeps it');
  state.players.filter(p => p !== b).forEach(p => assert.strictEqual(p.number, before.get(p.id)));
});

test('every player has gear of his own, and keeps it', () => {
  const gear = p => plain(lookOf(p).gear);
  const wears = (names, value) => crowd.filter(p => names.some(n => gear(p)[n] === value)).length / crowd.length;
  assert.ok(new Set(crowd.map(p => JSON.stringify(gear(p)))).size > 300, 'plenty of combinations');
  ['full', 'half', 'forearm', 'pad'].forEach(piece => assert.ok(wears(['armL', 'armR'], piece) > 0.02, piece));
  ['tights', 'capri', 'calf', 'knee', 'kneepad'].forEach(piece => assert.ok(wears(['legL', 'legR'], piece) > 0.02, piece));
  ['terry', 'slim', 'tied'].forEach(band => assert.ok(wears(['band'], band) > 0.01, band));
  crowd.forEach(p => assert.strictEqual(lookOf(p).headband, gear(p).band !== 'none'));
  crowd.slice(0, 50).forEach(p => assert.deepStrictEqual(gear(p), gear({ ...p })));
  assert.ok(average(38, l => ([l.gear.legL, l.gear.legR].some(g => g.startsWith('knee')) ? 1 : 0)) > average(22, l => ([l.gear.legL, l.gear.legR].some(g => g.startsWith('knee')) ? 1 : 0)), 'older knees need help');
});

test('a coach can wear a quarter-zip in the club color or one of his own', () => {
  const look = GM.core.defaultLook();
  look.clothes = { ...look.clothes, type: 'zip' };
  const club = GM.core.coachKit(look, 'BOS');
  look.clothes.zip = 'club';
  assert.deepEqual(plain(GM.core.coachKit(look, 'BOS')), plain(club));
  look.clothes.zip = '#25345a';
  const navy = GM.core.coachKit(look, 'BOS');
  assert.equal(navy.outfit.type, 'zip');
  assert.equal(navy.outfit.main, '#25345a');
  assert.notEqual(navy.outfit.tie, navy.outfit.main);
});
