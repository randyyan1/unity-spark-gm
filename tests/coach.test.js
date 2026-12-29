'use strict';

const test = require('node:test');
const assert = require('node:assert');
const loadGame = require('./loadGame');

/** Just enough of IndexedDB for the shelf that careers are kept on. */
function fakeShelf(GM) {
  const stores = {};
  const later = (request, value) => { setImmediate(() => { request.result = value; if (request.onupgradeneeded) request.onupgradeneeded(); if (request.onsuccess) request.onsuccess(); }); return request; };
  const store = name => ({
    put: (value, key) => { stores[name].set(key, JSON.parse(JSON.stringify(value))); },
    get: key => later({}, stores[name].get(key)),
    getAll: () => later({}, [...stores[name].values()]),
    delete: key => { stores[name].delete(key); }
  });
  const db = {
    createObjectStore: name => { stores[name] = new Map(); },
    transaction: () => {
      const deal = { objectStore: store };
      setTimeout(() => deal.oncomplete(), 15);
      return deal;
    }
  };
  GM.testWindow.indexedDB = { open: () => later({}, db) };
  GM.testWindow.shelfOf = name => stores[name];
}

function game({ shelf = true } = {}) {
  const GM = loadGame();
  if (shelf) fakeShelf(GM);
  return GM;
}

const coach = (GM, extra = {}) => ({ name: 'Ada Coach', age: 40, nationality: 'FRA', look: GM.core.defaultLook(), background: 'analyst', attrs: { ...GM.data.MANAGER_BACKGROUNDS.analyst.attrs }, points: 3, style: { offense: 'Triangle Split', defense: '2-3 Zone' }, ...extra });

test('a new career starts with the coach and club that were chosen', async () => {
  const GM = game();
  assert.equal(GM.core.currentCareer(), null, 'looking for a career must not make one');
  const result = await GM.core.beginCareer({ coach: coach(GM), teamId: 'DEN', fog: false });
  const state = GM.core.getState();
  assert.ok(result.ok);
  assert.equal(state.userTeamId, 'DEN');
  assert.equal(state.fogMode, false);
  assert.equal(state.manager.name, 'Ada Coach');
  assert.equal(state.manager.background, 'analyst');
  assert.equal(GM.core.getUserTeam().tactics.offense, 'Triangle Split');
  assert.equal(GM.core.getUserTeam().tactics.defense, '2-3 Zone');
});

test('starting and loading careers keeps the others', async () => {
  const GM = game();
  await GM.core.beginCareer({ coach: coach(GM, { name: 'First' }), teamId: 'BOS' });
  const first = GM.core.currentCareer().id;
  const stars = GM.core.getState().players.slice(0, 5).map(p => p.name).join();
  await GM.core.beginCareer({ coach: coach(GM, { name: 'Second' }), teamId: 'LAL' });
  let list = await GM.core.listCareers();
  assert.deepEqual([...list.map(c => c.coach.name)], ['Second', 'First']);
  assert.ok((await GM.core.openCareer(first)).ok);
  assert.equal(GM.core.getState().manager.name, 'First');
  assert.equal(GM.core.getState().players.slice(0, 5).map(p => p.name).join(), stars);
  list = await GM.core.listCareers();
  assert.equal(list.length, 2);
  await GM.core.deleteCareer(first);
  assert.equal(GM.core.currentCareer(), null);
  assert.deepEqual([...(await GM.core.listCareers()).map(c => c.coach.name)], ['Second']);
});

test('a career that cannot be put aside is never replaced', async () => {
  const GM = game({ shelf: false });
  assert.ok((await GM.core.beginCareer({ coach: coach(GM, { name: 'Only' }), teamId: 'BOS' })).ok, 'the first career needs no shelf');
  const warn = GM.testWindow.console.warn;
  GM.testWindow.console.warn = () => {};
  const second = await GM.core.beginCareer({ coach: coach(GM, { name: 'Other' }), teamId: 'LAL' });
  GM.testWindow.console.warn = warn;
  assert.equal(second.ok, false);
  assert.equal(GM.core.getState().manager.name, 'Only');
});

test('the coach can be changed at any time, his past only before the first game', async () => {
  const GM = game();
  await GM.core.beginCareer({ coach: coach(GM), teamId: 'BOS' });
  const state = GM.core.getState();
  GM.sim.updateCoach(coach(GM, { background: 'coach', attrs: { ...GM.data.MANAGER_BACKGROUNDS.coach.attrs } }));
  assert.equal(state.manager.background, 'coach');

  state.gamesPlayed = 10;
  state.manager.record.w = 7;
  const look = { ...state.manager.look, hairstyle: 'bald' };
  const attrs = { ...state.manager.attrs, tactics: state.manager.attrs.tactics + 2, people: 1 };
  GM.sim.updateCoach(coach(GM, { name: 'Renamed', background: 'agent', look, attrs }));
  assert.equal(state.manager.name, 'Renamed');
  assert.equal(state.manager.look.hairstyle, 'bald');
  assert.equal(state.manager.background, 'coach', 'the background stays');
  assert.equal(state.manager.points, 1, 'two points were spent');
  assert.equal(state.manager.attrs.people, GM.data.MANAGER_BACKGROUNDS.coach.attrs.people, 'nothing can be taken back');
  assert.equal(state.manager.record.w, 7);
  GM.sim.updateCoach(coach(GM, { attrs: { ...state.manager.attrs, tactics: state.manager.attrs.tactics + 5 } }));
  assert.equal(state.manager.points, 1, 'more points than he has buys nothing');
});

test('the coach gets older and greyer, and keeps what was chosen for him', () => {
  const GM = game();
  const look = { ...GM.core.defaultLook(), hairstyle: 'quiff', tone: 3, heightCm: 178 };
  const young = GM.core.coachLook(look, 44);
  const old = GM.core.coachLook(look, 66);
  assert.ok(old.grey > young.grey && old.lines > young.lines);
  assert.equal(old.hairstyle, 'quiff');
  assert.equal(old.skin, young.skin);
  assert.equal(old.heightCm, 178);
  assert.notEqual(old.key, young.key, 'a new picture is taken when he changes');
  assert.notEqual(GM.core.coachLook({ ...look, beard: 'none' }, 44).key, young.key);
  for (let i = 0; i < 40; i++) {
    const any = GM.core.coachLook(GM.core.randomLook(50), 50);
    assert.ok(/^#[0-9a-f]{6}$/.test(any.skin) && Object.values(any.build).every(v => v >= 0 && v <= 1));
  }
});

test('his clothes follow the club, and he walks into the match', async () => {
  const GM = game();
  await GM.core.beginCareer({ coach: coach(GM), teamId: 'BOS' });
  const { manager } = GM.core.getState();
  manager.look.clothes.type = 'zip';
  assert.equal(GM.core.coachKit(manager.look, 'BOS').outfit.main, GM.data.TEAM_COLORS.BOS[0]);
  assert.equal(GM.core.coachKit(manager.look, 'LAL').outfit.main, GM.data.TEAM_COLORS.LAL[0]);
  const spec = GM.match.createSpec({ homeId: 'BOS', awayId: 'LAL', userTeamId: 'BOS' });
  assert.equal(spec.teams[0].coachLook.skin, GM.core.coachLook(manager.look, manager.age).skin);
  assert.equal(spec.teams[0].coachLook.outfit, 'zip');
  assert.equal(spec.teams[0].coachLook.cloth, GM.data.TEAM_COLORS.BOS[0]);
  assert.ok(['suit', 'shirt', 'zip'].includes(spec.teams[1].coachLook.outfit), 'the other coach is dressed too');
});

test('an older save gets a coach, a birthday every season, and his style at the next club', () => {
  const GM = game();
  const state = GM.core.getState();
  delete state.manager.look;
  delete state.manager.age;
  GM.core.migrateState(state);
  assert.ok(state.manager.look && state.manager.age === 44);
  GM.sim.closeCareerYear(state);
  assert.equal(state.manager.age, 45);
  state.manager.style = { offense: 'Horns Flare', defense: 'Full-Court Press' };
  GM.sim.takeNewJob('OKC');
  assert.equal(GM.core.getUserTeam().tactics.offense, 'Horns Flare');
});

test('a career from an older version is kept as it was before it is changed, once, and goes when the career is deleted', async () => {
  const GM = game();
  const wait = () => new Promise(resolve => setTimeout(resolve, 60));
  await GM.core.beginCareer({ coach: coach(GM), teamId: 'DEN' });
  const state = GM.core.getState();
  const id = state.careerId;
  state.players[0].history = [{ season: 1, team: 'DEN', gp: 80, pts: 20, reb: 5, ast: 4, ovr: 85 }];
  const { localStorage } = GM.testWindow;
  const old = JSON.stringify(state);
  const kept = () => GM.testWindow.shelfOf('careers').get(`before:${id}`);

  GM.core.dropState();
  localStorage.setItem('unity_spark_gm_state_v1', old);
  assert.equal(GM.records.seasonsOf(GM.core.getState().players[0])[0].team, 'DEN');
  await wait();
  assert.equal(kept(), old);
  assert.equal((await GM.core.listCareers()).length, 1, 'the untouched copy is not a career of its own');

  // Changed again by an older copy: the first original stays.
  GM.core.dropState();
  localStorage.setItem('unity_spark_gm_state_v1', old.replace('"pts":20', '"pts":21'));
  GM.core.getState();
  await wait();
  assert.equal(kept(), old);

  await GM.core.deleteCareer(id);
  assert.equal(kept(), undefined);
});
