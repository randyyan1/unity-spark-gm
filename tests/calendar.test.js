'use strict';

const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const loadGame = require('./loadGame');

/** The game with the calendar on it. The parts of a screen are plain text here. */
function withCalendar() {
  const GM = loadGame();
  GM.core.resetState();
  GM.figure = { ...GM.figure, markTag: () => '' };
  GM.ui = {
    ...GM.ui,
    clubVars: () => '',
    button: label => label,
    empty: text => text,
    card: (title, body) => `[${title}]${body}`,
    page: (title, note, tools, body) => body
  };
  vm.runInContext(fs.readFileSync(path.join(__dirname, '../src/ui/views/calendarView.js'), 'utf8'), GM.testWindow);
  const lines = () => GM.views.calendar().split('[Results]').map(half =>
    [...half.matchAll(/<li.*?<\/li>/gs)].map(([li]) => li.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim()));
  return { GM, lines };
}

test('the calendar counts from today and marks the trade deadline and the playoffs', () => {
  const { GM, lines } = withCalendar();
  const state = GM.core.getState();
  let [coming, results] = lines();
  assert.equal(coming.length, GM.data.CBA.REG_GAMES + 2);
  // Clubs have days off between games, so the label follows the day of the game and not its number.
  state.schedule.slice(0, 5).forEach((round, i) => {
    const away = round.gameDay - state.dayOfYear - 1;
    assert.match(coming[i], new RegExp(`^${away === 0 ? 'Today' : away === 1 ? 'Tomorrow' : `In ${away} days`} `));
  });
  assert.equal(coming[GM.sim.DEADLINE_GAME], 'Trade deadline');
  assert.equal(coming.at(-1), 'Playoffs');
  assert.equal(results.length, 0);

  const today = coming[0].replace('Today ', '');
  while (state.gamesPlayed < 2) GM.sim.advanceDay();
  [coming, results] = lines();
  assert.equal(coming.length, GM.data.CBA.REG_GAMES);
  assert.equal(results.length, 2);
  assert.ok(results[1].endsWith(today), 'the first game is at the bottom of the results');
  assert.equal(GM.core.getTeam(state.userTeamId).w, results.filter(r => r.startsWith('Won')).length);
});

test('in the playoffs the calendar shows the next game and names each round', () => {
  const { GM, lines } = withCalendar();
  const state = GM.core.getState();
  while (state.phaseIndex < 4) GM.sim.advanceDay();
  const { a, b } = state.playoffs.series[0];
  state.userTeamId = a;
  assert.equal(lines()[0].length, 2);
  assert.match(lines()[0][1], new RegExp(`^Today ${GM.core.getTeam(b).name}`));
  GM.sim.advanceDay();
  const results = lines()[1];
  assert.equal(results[0], 'Play-in');
  assert.equal(results[2], 'Regular season');
});
