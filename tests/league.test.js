'use strict';

// The shape of the league: 30 clubs, the play-in, the lottery, expansion and careers that began with eight clubs.

const test = require('node:test');
const assert = require('node:assert/strict');
const loadGame = require('../test/loadGame.js');

const start = () => {
  const GM = loadGame();
  return { GM, state: GM.core.getState() };
};

function play(GM, state, until) {
  for (let day = 0; day < 400 && !until(); day++) {
    state.job = { status: 'employed' };
    GM.core.getUserTeam().ownerPatience = 70;
    GM.sim.advanceDay();
  }
  assert(until(), 'the season got there');
}

const sizes = (state, key) => [...new Set(state.teams.map(t => t[key]))].map(v => state.teams.filter(t => t[key] === v).length).sort();

/** Every club has a squad, a place in the table and one game in every round. */
function checkLeague(GM, state, clubs) {
  assert.equal(state.teams.length, clubs);
  assert.deepEqual(sizes(state, 'conf'), [clubs / 2, clubs / 2]);
  const divisions = sizes(state, 'div');
  assert.equal(divisions.length, 6);
  assert(divisions[5] - divisions[0] <= 1, `divisions of ${divisions}`);
  GM.sim.fillRosters(state, { includeUser: true });
  state.schedule.forEach(r => assert.equal(new Set(r.games.flatMap(g => [g.homeId, g.awayId])).size, clubs));
  state.teams.forEach(t => {
    const size = GM.core.getTeamPlayers(t.id, 'NBA').length;
    assert(size >= 8 && size <= 15, `${t.id} has ${size} players`);
  });
  const ids = new Set(state.teams.map(t => t.id));
  assert(state.players.every(p => !p.teamId || ids.has(p.teamId)));
}

/** A career as it was before the league had 30 clubs. */
function eightClubs(GM, state) {
  const old = ['BOS', 'MIL', 'PHI', 'LAL', 'DAL', 'DEN', 'OKC', 'MIA'].filter(id => state.teams.some(t => t.id === id));
  state.teams = state.teams.filter(t => old.includes(t.id));
  state.teams.forEach(t => { delete t.conf; delete t.div; });
  state.players = state.players.filter(p => !p.teamId || old.includes(p.teamId));
  state.schedule = GM.sim.generateSchedule(state.teams);
  state.draftClass = state.draftClass.slice(0, 40);
  state.draftPicks = state.draftPicks.filter(p => old.includes(p.from) && old.includes(p.owner));
  return state;
}

test('a new career starts with all 30 NBA clubs, in two conferences of three divisions', () => {
  const { GM, state } = start();
  checkLeague(GM, state, 30);
  assert.deepEqual(sizes(state, 'div'), [5, 5, 5, 5, 5, 5]);
  assert.equal(new Set(state.teams.map(t => t.name)).size, 30);
  assert(state.teams.every(t => GM.data.TEAM_COLORS[t.id]), 'every club has its colours');
  assert.equal(state.expansion || null, null, 'nothing grows by itself');
});

test('the play-in settles seeds 7 and 8, and its loser enters the lottery', () => {
  const { GM, state } = start();
  play(GM, state, () => state.phaseIndex === 4);
  const { series, seedNo } = state.playoffs;
  const seeds = conf => Object.keys(seedNo).filter(id => GM.core.getTeam(id).conf === conf).sort((a, b) => seedNo[a] - seedNo[b]);
  GM.core.CONFERENCES.forEach(conf => {
    const ids = seeds(conf);
    const pair = kind => { const s = series.find(x => x.conf === conf && x.playIn === kind); return [s.a, s.b]; };
    assert.deepEqual(pair('seventh'), ids.slice(6, 8));
    assert.deepEqual(pair('alive'), ids.slice(8, 10));
  });
  play(GM, state, () => state.phaseIndex === 5);
  const { past, playInLosers } = state.playoffs;
  const first = state.playoffs.series;
  assert.equal(first.length, 8);
  const inPlayoffs = new Set(first.flatMap(s => [s.a, s.b]));
  assert.equal(inPlayoffs.size, 16);
  first.forEach(s => assert.equal(GM.core.getTeam(s.a).conf, GM.core.getTeam(s.b).conf));
  past[0].series.filter(s => s.playIn !== 'alive').forEach(s => assert(inPlayoffs.has(s.winner)));
  const field = GM.sim.lotteryOdds(state);
  assert.equal(Object.keys(field).length, 16);
  assert.equal(playInLosers.length, 2);
  playInLosers.forEach(id => assert(field[id] > 0));
});

test('losing on purpose does not pay: the three worst clubs have fewer chances than the next ones', () => {
  const { GM, state } = start();
  state.teams.forEach((t, i) => { t.w = 10 + i * 2; t.l = 72 - i * 2; });
  const odds = GM.sim.lotteryOdds(state);
  const table = GM.sim.draftTable(state).map(t => t.id);
  assert(table.slice(0, 3).every(id => odds[id] < odds[table[3]]));
  state.phaseIndex = 6;
  for (let i = 0; i < 40; i++) {
    state.draft.stage = 'season';
    GM.sim.advanceDraft(state);
    const spots = state.draft.lottery.map(x => x.teamId);
    table.slice(0, 3).forEach(id => assert(spots.indexOf(id) < 12, `${id} fell to ${spots.indexOf(id) + 1}`));
    const [last, before] = state.lotteryLog;
    if (before) assert.notEqual(last[0], before[0], 'nobody wins it two years running');
  }
});

test('two clubs can join before the first game, once a season, and only when you ask', () => {
  const { GM, state } = start();
  const before = new Map(state.teams.map(t => [t.id, GM.core.getTeamPlayers(t.id, 'NBA').length]));
  const kept = GM.sim.protectedIds(state);
  assert.equal(GM.sim.expandLeague([{ id: 'LVG' }, { id: 'LVG' }]).ok, false, 'one city cannot join twice');
  assert.equal(GM.sim.expandLeague([{ id: 'LVG' }]).ok, false, 'conferences stay level, so clubs join in twos');
  assert(GM.sim.expandLeague([{ id: 'LVG', nickname: '<b>Aces</b> of the desert forever' }, { id: 'SEA', nickname: '' }]).ok);
  checkLeague(GM, state, 32);
  assert.match(GM.core.getTeam('LVG').name, /^Las Vegas [^<>]{1,18}$/);
  assert.equal(GM.core.getTeam('SEA').name, 'Seattle SuperSonics');
  before.forEach((size, id) => assert(size - GM.core.getTeamPlayers(id, 'NBA').length <= 1, `${id} lost more than one`));
  kept.forEach(id => assert.equal(GM.core.findPlayerById(id).teamId, state.userTeamId));
  assert.equal(state.draftPicks.filter(p => p.from === 'SEA').length, 2 * 4);

  // The other clubs lose one player a season at most, so the next two wait for the summer.
  assert.equal(GM.sim.expandLeague([{ id: 'STL' }, { id: 'KCK' }]).ok, false);
  assert.equal(state.expansion.season, state.season + 1);
  assert(GM.sim.cancelExpansion().ok);
  GM.data.EXPANSION.MOST_CLUBS = 32;
  assert.equal(GM.sim.announceExpansion([{ id: 'STL' }, { id: 'KCK' }]).ok, false, 'there is a limit');
});

test('expansion announced during a season waits for the summer, follows your list, and can be called off', () => {
  const { GM, state } = start();
  GM.sim.advanceDay();
  assert(GM.sim.announceExpansion([{ id: 'LVG' }, { id: 'SEA' }]).ok);
  assert.equal(state.teams.length, 30);
  assert.equal(GM.sim.holdExpansionDraft().ok, false, 'not while a season is on');
  assert(GM.sim.cancelExpansion().ok);
  assert.equal(state.expansion, null);

  assert(GM.sim.announceExpansion([{ id: 'LVG' }, { id: 'SEA' }]).ok);
  const [first] = GM.sim.protectedIds(state);
  assert(GM.sim.toggleProtected(first).ok);
  assert(!GM.sim.protectedIds(state).includes(first));
  assert(GM.sim.toggleProtected(first).ok);
  assert(GM.sim.protectedIds(state).includes(first));
  play(GM, state, () => state.season === 2);
  checkLeague(GM, state, 32);
  assert.equal(state.expansion, null);
  assert.deepEqual([...state.expansionLog[0].clubs], ['LVG', 'SEA']);
  const from = state.expansionLog[0].picks.map(p => p.from);
  assert.equal(new Set(from).size, from.length, 'nobody loses two players');
  play(GM, state, () => state.phaseIndex === 6);
});

test('a career with eight clubs gets the other 22 before its next season', () => {
  const { GM, state } = start();
  eightClubs(GM, state);
  const mine = GM.core.getTeamPlayers(state.userTeamId, 'NBA').map(p => p.id);
  const fresh = JSON.parse(JSON.stringify(state));

  // Before the first game it grows as soon as it is opened.
  GM.core.migrateState(fresh);
  GM.core.setState(fresh);
  checkLeague(GM, fresh, 30);
  mine.forEach(id => assert.equal(fresh.players.find(p => p.id === id).teamId, fresh.userTeamId));
  assert.match(fresh.inbox[0].title, /30 NBA clubs/);

  // During a season it finishes with eight clubs and a small bracket first.
  const later = JSON.parse(JSON.stringify(state));
  later.gamesPlayed = 1;
  GM.core.migrateState(later);
  GM.core.setState(later);
  assert.equal(later.teams.length, 8);
  assert.equal(GM.sim.expansionStatus(later).ok, false, 'the NBA clubs come first');
  play(GM, later, () => later.phaseIndex === 6);
  assert.equal(later.playoffs.past.length, 2);
  play(GM, later, () => later.season === 2);
  checkLeague(GM, later, 30);
  play(GM, later, () => later.phaseIndex === 6);
});
