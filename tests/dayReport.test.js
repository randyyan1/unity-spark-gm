'use strict';

// What the day screen shows, and moving on several days at a time.

const test = require('node:test');
const assert = require('node:assert');
const loadGame = require('./loadGame');

const mine = (state, g) => g.homeId === state.userTeamId || g.awayId === state.userTeamId;

/** Plays one day and returns what the day screen would show for it. */
function day(GM, state) {
  const before = GM.sim.dayBefore(state);
  GM.sim.advanceDay();
  return GM.sim.dayReport(state, before);
}

function keepJob(GM, state) {
  state.job = { ...state.job, status: 'employed', firedDay: null };
  GM.core.getUserTeam().ownerPatience = 70;
}

test('a season day reports your game, the other games and six lines of news', () => {
  const GM = loadGame();
  const state = GM.core.getState();
  let restDays = 0;
  for (let i = 0; i < 20; i++) {
    const played = state.gamesPlayed;
    const report = day(GM, state);
    if (state.gamesPlayed === played) {
      restDays += 1;
      assert.equal(report.match, null);
      assert.deepEqual(report.results, []);
      assert.ok(report.lines.every(([label, text]) => label && text && !/undefined|NaN|null/.test(text)), JSON.stringify(report.lines));
      continue;
    }
    const round = state.schedule[state.gamesPlayed - 1].games;
    const own = round.find(g => mine(state, g));
    assert.equal(report.newSeason, false);
    assert.equal(report.day, state.dayOfYear);
    assert.deepEqual([report.match.homeId, report.match.hScore, report.match.aScore], [own.homeId, own.hScore, own.aScore]);
    assert.equal(report.won, (own.homeId === state.userTeamId) === (own.hScore > own.aScore));
    assert.equal(report.results.length, round.length - 1);
    assert.ok(report.results.every(g => !mine(state, g) && g.hScore > 0));
    assert.equal(report.lines.length, 6);
    assert.ok(report.lines.every(([label, text]) => label && text && !/undefined|NaN|null/.test(text)), JSON.stringify(report.lines));
  }
  assert.ok(restDays > 0, 'the season has days off');
});

test('playoff days report only the games of that day', () => {
  const GM = loadGame();
  const state = GM.core.getState();
  for (let i = 0; i < 400 && state.phaseIndex < 5; i++) {
    keepJob(GM, state);
    GM.sim.advanceDay();
  }
  assert.equal(state.phaseIndex, 5);
  for (let i = 0; i < 40 && state.phaseIndex === 5; i++) {
    keepJob(GM, state);
    const next = GM.sim.nextUserMatch(state);
    const report = day(GM, state);
    assert.equal(!!report.match, !!next, 'your game is there when you have one');
    assert.ok(report.results.length <= state.teams.length / 2);
    const pairs = report.results.map(g => [g.homeId, g.awayId].sort().join('-'));
    assert.equal(new Set(pairs).size, pairs.length, 'nobody plays twice in a day');
  }
  assert.equal(state.phaseIndex, 6);
});

test('the turn of the year reports the new season, not old results', () => {
  const GM = loadGame();
  const state = GM.core.getState();
  GM.sim.advanceUntil('offseason', true);
  keepJob(GM, state);
  GM.sim.finishDraft(state);
  const { season } = state;
  const report = day(GM, state);
  assert.equal(state.season, season + 1);
  assert.equal(report.newSeason, true);
  assert.deepEqual(report.results, []);
  assert.equal(report.match, null);
  assert.ok(report.lines.every(([label, text]) => label && !/undefined|NaN|null/.test(text)), JSON.stringify(report.lines));
});

test('a run of days can be stopped at any day and leaves no holiday behind', () => {
  const GM = loadGame();
  const state = GM.core.getState();
  const run = GM.sim.startAdvance('month', true);
  for (let i = 0; i < 5; i++) GM.sim.advanceStep(run);
  assert.equal(run.done, false);
  assert.equal(run.days, 5);
  assert.equal(state.gamesPlayed, state.schedule.filter(r => r.gameDay <= state.dayOfYear).length);
  assert.equal(state.onHoliday, false);
  assert.match(GM.sim.advanceNote(run), /5 days played\. You stopped here\./);
  assert.match(GM.sim.advanceUntil('week', true).message, /7 days played\. Reached: one week\./);
});

test('your games are listed in order, with the next playoff game at the end', () => {
  const GM = loadGame();
  const state = GM.core.getState();
  assert.deepEqual(GM.sim.userGames(state).map(g => g.no), Array.from({ length: 82 }, (_, i) => i + 1));
  GM.sim.advanceUntil('playoffs', true);
  const games = GM.sim.userGames(state);
  const next = GM.sim.nextUserMatch(state);
  assert.equal(games.length, next ? 83 : 82);
  assert.ok(games.slice(0, 82).every(g => g.played));
  if (next) assert.ok(!games[82].played);
});
