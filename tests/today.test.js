'use strict';

const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const loadGame = require('../test/loadGame');

const ROOT = path.join(__dirname, '..');
const read = file => fs.readFileSync(path.join(ROOT, file), 'utf8');

/** The game with the one button that moves it on, and a window that draws nothing. */
function withButton() {
  const GM = loadGame();
  GM.core.resetState();
  GM.ui = { ...GM.ui, fullWindow: () => ({}) };
  vm.runInContext(read('src/ui/todayScreen.js'), GM.testWindow);
  return GM;
}

test('the button follows the schedule: practice, film, match, then the next day', () => {
  const GM = withButton();
  const state = GM.core.getState();
  const label = () => GM.ui.nextUp(state).label;
  GM.sim.setDayPlan(2, { sessions: ['shooting', 'skills'] });
  assert.equal(label(), 'Practice');
  GM.sim.simulatePractice();
  assert.equal(label(), 'Film');
  GM.sim.simulateFilm();
  assert.equal(label(), 'Match day');
  GM.sim.setDayPlan(3, { sessions: ['rest', 'rest'] });
  GM.sim.advanceDay();
  assert.equal(label(), 'Film', 'a rest day has no practice');
});

test('without a game the button just continues, and in the summer it names the next step', () => {
  const GM = withButton();
  const state = GM.core.getState();
  state.phaseIndex = 5;
  state.playoffs = { series: [], name: 'Finals' };
  assert.equal(GM.ui.nextUp(state).label, 'Continue');
  state.phaseIndex = 6;
  assert.equal(GM.ui.nextUp(state).label, GM.sim.nextDraftStep(state));
});

test('every stylesheet of the page is packed into the app', () => {
  const { files } = JSON.parse(read('package.json')).build;
  const sheets = [...read('index.html').matchAll(/href="(styles\/[^"]+)"/g)].map(m => m[1]);
  assert.deepEqual(sheets.filter(s => !files.includes(s)), []);
});

test('the day runs in order by the clock, also when the game is in the afternoon', () => {
  const GM = loadGame();
  GM.core.resetState();
  const minutes = text => { const [, h, m, half] = text.match(/(\d+):(\d+) (AM|PM)/); return (h % 12) * 60 + Number(m) + (half === 'PM' ? 720 : 0); };
  const state = GM.core.getState();
  const tips = new Set();
  for (let i = 0; i < 25; i++) {
    const day = GM.interviews.gameDay(state);
    const times = ['practice', 'film', 'press', 'air', 'tip', 'after'].map(k => minutes(day[k]));
    assert.deepEqual(times, [...times].sort((a, b) => a - b), JSON.stringify(day));
    tips.add(day.tip);
    GM.sim.advanceDay();
  }
  assert.ok(tips.has('3:30 PM'), 'no afternoon game was checked');
});
