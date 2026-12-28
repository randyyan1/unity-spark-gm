'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const loadGame = require('../test/loadGame');

const clean = text => assert.ok(!/\{|undefined|null|NaN/.test(text), text);

/** Answers everything, checking that no fact is missing from any line. */
function talk(GM, conf, pick = 'calm') {
  const answer = conf.tv ? GM.interviews.answerTv : GM.interviews.answerQuestion;
  while (!conf.done) {
    const q = conf.questions[conf.index];
    [q.text, ...q.answers.map(a => a.text)].forEach(clean);
    assert.ok(answer(conf, pick));
  }
  return conf;
}

function coach(GM, onHalf) {
  const state = GM.core.getState();
  const m = GM.match.createMatch({ ...GM.sim.nextUserMatch(state), userTeamId: state.userTeamId });
  m.autoCoach = true;
  let half = false;
  while (!m.over) {
    m.nextPossession();
    if (!half && m.breakPending && m.breakPending.half) {
      half = true;
      if (onHalf) onHalf(m);
    }
  }
  return m;
}

test('every row of the matrix has a reader, and every cell a question with all its answers', () => {
  const GM = loadGame();
  const { ROWS, SLOTS, TV } = GM.data.INTERVIEWS;
  const sitDown = { ...GM.data.PRESS_AGENDA.TOPICS, ...GM.data.PRESS.TOPICS };
  const ids = new Set();
  ROWS.forEach(row => {
    assert.ok(!ids.has(row.id), row.id);
    ids.add(row.id);
    assert.equal(typeof GM.interviews.READERS[row.id], 'function', row.id);
    Object.entries(row.cells).forEach(([slot, [weight, topic]]) => {
      const source = SLOTS[slot].tv ? TV[topic] : sitDown[topic];
      assert.ok(source, `${row.id} ${slot} ${topic}`);
      assert.ok(weight > 0 && weight <= 10);
      (SLOTS[slot].tv ? ['calm', 'confident', 'demanding'] : ['calm', 'confident', 'demanding', 'accountable']).forEach(a => assert.ok(source.a[a], `${topic} ${a}`));
    });
  });
});

test('the sit-down is offered once before each game, four hours before the tip', () => {
  const GM = loadGame();
  const state = GM.core.getState();
  const first = GM.interviews.invitation(state);
  assert.equal(first.slot, 'pressPre');
  const day = GM.interviews.gameDay(state);
  const hours = t => (parseInt(t, 10) % 12) * 60 + Number(t.match(/:(\d+)/)[1]) + (t.endsWith('PM') ? 720 : 0);
  assert.equal(hours(day.tip) - hours(day.press), 240);
  const conf = talk(GM, GM.interviews.startConference());
  assert.ok(conf.questions.some(q => q.row === 'opener'));
  assert.equal(GM.interviews.invitation(state), null);
  GM.sim.advanceDay();
  const post = GM.interviews.invitation(state);
  assert.equal(post.slot, 'pressPost');
  GM.interviews.skip();
  assert.equal(GM.interviews.invitation(state).slot, 'pressPre');
});

test('a coached game has interviews on air, and the room afterwards knows what was said', () => {
  const GM = loadGame();
  const state = GM.core.getState();
  assert.ok(GM.interviews.onAirDue(state, 'tvPre'));
  talk(GM, GM.interviews.startTv('tvPre', null), 'confident');
  GM.interviews.markAired(state, 'tvPre', true);
  assert.ok(!GM.interviews.onAirDue(state, 'tvPre'));
  const m = coach(GM, live => assert.equal(talk(GM, GM.interviews.startTv('tvHalf', live), 'demanding').log.length, 1));
  const post = talk(GM, GM.interviews.startTv('tvPost', m));
  const mine = m.sides[m.userSide].score;
  assert.equal(post.facts.us, mine);
  assert.ok(post.questions.some(q => ['win', 'close_win', 'big_win', 'loss', 'close_loss', 'big_loss', 'comeback', 'collapse'].includes(q.row)));
  GM.interviews.markAired(state, 'tvPost', true);
  GM.sim.advanceDay({ liveMatch: m.toResult() });
  assert.equal(state.press.lastGame.us, mine);
  assert.equal(state.press.lastGame.key, post.key);
  const ctx = GM.interviews.gather(state, 'pressPost', { type: 'postmatch' });
  assert.ok(GM.interviews.READERS.said_half(ctx));
  if (!GM.interviews.invitation(state).big) assert.equal(GM.interviews.skipCost(state), 0);
});

test('one interview never asks about the same thing or the same player twice', () => {
  const GM = loadGame();
  const state = GM.core.getState();
  for (let i = 0; i < 25; i++) {
    const conf = GM.interviews.startConference();
    const rows = conf.questions.map(q => GM.data.INTERVIEWS.ROWS.find(r => r.id === q.row).theme);
    assert.equal(new Set(rows).size, rows.length, rows.join());
    talk(GM, conf, ['calm', 'confident', 'accountable', 'demanding', 'evasive'][i % 5]);
    GM.sim.advanceDay();
    if (state.job.status === 'fired') state.job.status = 'employed';
  }
});

test('a dodged question comes back hotter, and a calm answer cools it', () => {
  const GM = loadGame();
  const state = GM.core.getState();
  const conf = GM.interviews.startConference();
  const [a, b] = conf.questions.map(q => q.row);
  GM.interviews.answerQuestion(conf, 'evasive');
  assert.ok(state.press.heat[a] > 0);
  while (conf.questions[conf.index].row !== b) GM.interviews.answerQuestion(conf, 'calm');
  GM.interviews.answerQuestion(conf, 'calm');
  assert.ok(state.press.heat[b] < 0);
});

test('the matrix board fills the moments still to come', () => {
  const GM = loadGame();
  const state = GM.core.getState();
  const before = GM.interviews.board(state);
  assert.ok(before.some(r => r.cells.pressPre) && before.some(r => r.cells.tvPre));
  GM.sim.advanceDay();
  const after = GM.interviews.board(state);
  assert.ok(after.some(r => r.cells.pressPost) && !after.some(r => r.cells.pressPre));
  after.forEach(r => Object.values(r.cells).forEach(v => assert.ok(v > 0 && v <= 1)));
});

test('a conference nobody held makes way for the next pregame interview', () => {
  const GM = loadGame();
  const state = GM.core.getState();
  while (!state.press.pending) GM.sim.advanceDay();
  assert.equal(GM.interviews.invitation(state).slot, 'pressPost');
  GM.interviews.settle(state);
  assert.equal(GM.interviews.invitation(state).slot, 'pressPre');
  assert.equal(GM.interviews.pregame(state).status, 'open');
});

test('a match night that was given up starts over in the press room', () => {
  const GM = loadGame();
  const state = GM.core.getState();
  const talk = () => { const conf = GM.interviews.startConference(); while (!conf.done) GM.interviews.answerQuestion(conf, 'calm'); };
  assert.equal(GM.interviews.beginNight(state).status, 'open');
  talk();
  // Talking in the afternoon and then going to the match does not ask you twice.
  assert.equal(GM.interviews.beginNight(state).status, 'done');
  GM.interviews.enterArena(state);
  GM.interviews.markAired(state, 'tvPre', true);
  assert.equal(GM.interviews.beginNight(state).status, 'open');
  assert.ok(GM.interviews.onAirDue(state, 'tvPre'));
  // Saves from before this was kept only know that the television was there.
  talk();
  GM.interviews.markAired(state, 'tvPre', true);
  delete state.press.pre.started;
  assert.equal(GM.interviews.beginNight(state).status, 'open');
});
