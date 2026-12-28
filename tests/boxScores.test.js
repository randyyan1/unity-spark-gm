'use strict';

const test = require('node:test');
const assert = require('node:assert');
const loadGame = require('../test/loadGame');

const shots = l => (l.fgm - l.tpm) * 2 + l.tpm * 3 + l.ftm;

function check(GM, game) {
  [[game.book.home, game.hScore], [game.book.away, game.aScore]].forEach(([text, score]) => {
    const lines = GM.sim.readSide(text);
    assert.ok(lines.length >= 5);
    assert.equal(GM.sim.sideTotal(lines).pts, score);
    lines.forEach(l => {
      assert.equal(shots(l), l.pts, `${l.name}'s shots add up`);
      assert.ok(l.fga >= l.fgm && l.tpa >= l.tpm && l.fta >= l.ftm && l.fga >= l.tpa && l.pf <= 6);
      assert.ok(Object.entries(l).every(([key, v]) => key === 'id' || key === 'name' || (Number.isInteger(v) && v >= 0)));
    });
  });
}

test('every game of your club keeps a box score, playoffs too, until the next schedule', () => {
  const GM = loadGame();
  GM.core.resetState();
  const state = GM.core.getState();
  GM.core.getTeamPlayers(state.userTeamId, 'NBA').forEach(p => { p.overall = 97; });
  for (let i = 0; i < 260 && state.phaseIndex < 6; i++) GM.sim.advanceDay();
  assert.equal(state.phaseIndex, 6);
  const season = state.schedule.flatMap(r => r.games);
  const mine = season.filter(g => g.homeId === state.userTeamId || g.awayId === state.userTeamId);
  const all = [...mine, ...GM.sim.userPlayoffGames(state)];
  assert.ok(all.length > mine.length, 'the club reached the playoffs');
  all.forEach(g => {
    check(GM, g);
    assert.equal(GM.sim.bookedGame(state, g.day).book.home, g.book.home, 'a day finds its own game');
  });
  assert.equal(season.filter(g => g.book).length, mine.length, 'other clubs keep none');
  const size = JSON.stringify(all.map(g => g.book)).length;
  assert.ok(size < 150_000, `${size} characters`);
  const teams = all.flatMap(g => [g.book.home, g.book.away]).map(t => GM.sim.sideTotal(GM.sim.readSide(t)));
  const mean = key => teams.reduce((s, t) => s + t[key], 0) / teams.length;
  const near = (key, lo, hi) => assert.ok(mean(key) > lo && mean(key) < hi, `${key} ${mean(key).toFixed(1)}`);
  near('fga', 80, 98);
  near('tpa', 26, 42);
  near('fta', 17, 31);
  near('to', 10, 17);
  near('pf', 15, 24);
});

test('a game you coached keeps what happened on the floor', () => {
  const GM = loadGame();
  GM.core.resetState();
  const state = GM.core.getState();
  const m = GM.match.createMatch({ ...GM.sim.nextUserMatch(state), userTeamId: state.userTeamId });
  m.simToEnd();
  const live = m.toResult();
  GM.sim.advanceDay({ liveMatch: live });
  const game = state.schedule[0].games.find(g => g.book);
  check(GM, game);
  assert.deepEqual(JSON.parse(JSON.stringify(game.book.q)), JSON.parse(JSON.stringify(live.quarters)));
  GM.sim.readSide(game.book.home).forEach(l => {
    assert.equal(l.fga, live.box[l.id].fga);
    assert.equal(l.to, live.box[l.id].to);
  });
});
