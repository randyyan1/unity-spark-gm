'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const loadGame = require('../test/loadGame');

/** One press conference where every question gets the same answer. */
function press(GM, answer) {
  const conf = GM.interviews.startConference('prematch');
  while (!conf.done) assert.ok(GM.interviews.answerQuestion(conf, answer));
  return conf;
}

const reporters = GM => GM.interviews.ensurePress(GM.core.getState()).journalists;
const by = (GM, style) => reporters(GM).find(j => j.style === style);

test('each kind of reporter likes to hear something else', () => {
  const after = answer => {
    const GM = loadGame();
    for (let i = 0; i < 12; i++) press(GM, answer);
    return style => by(GM, style).relation;
  };
  const demanding = after('demanding');
  const calm = after('calm');
  assert.ok(demanding('tabloid') > 58, `tabloid ${demanding('tabloid')}`);
  assert.ok(calm('tabloid') < 45, `tabloid ${calm('tabloid')}`);
  assert.ok(calm('analyst') > demanding('analyst'));
  const none = after('evasive');
  ['friendly', 'analyst', 'probing', 'tabloid'].forEach(style => assert.ok(none(style) < 40, `${style} ${none(style)}`));
});

test('a reporter who likes you asks nicely and one who does not never does', () => {
  const GM = loadGame();
  const press = GM.interviews.ensurePress(GM.core.getState());
  // Every wording used is kept with where it came from: s for a sharp one, f for a friendly one.
  const share = relation => {
    let hard = 0;
    for (let i = 0; i < 20; i++) {
      press.phrasings = [];
      reporters(GM).forEach(j => { j.relation = relation; });
      GM.interviews.startConference('prematch');
      hard += press.phrasings.filter(id => /:s\d/.test(id)).length;
    }
    return hard;
  };
  assert.ok(share(20) > share(85));
});

test('what you say reaches the owner, the staff and the player it is about', () => {
  const GM = loadGame();
  const state = GM.core.getState();
  const team = GM.core.getUserTeam();
  const p = GM.core.getTeamPlayers(team.id, 'NBA')[0];
  const ask = (topic, answer, playerId = null) => {
    const conf = GM.interviews.startConference('prematch');
    const answers = conf.questions[0].answers;
    conf.questions = [{ ...conf.questions[0], topic, playerId, answers }];
    return GM.interviews.answerQuestion(conf, answer);
  };
  const { of, last } = GM.bonds;
  const owner = of('owner', team);
  ask('money', 'accountable');
  assert.ok(of('owner', team) > owner);
  ask('board', 'demanding');
  assert.equal(last('owner', team).why, 'You complained about the club in public');
  const coach = GM.bonds.staffOf(team)[0];
  ask('result_loss', 'accountable');
  assert.ok(of('staff', coach) > GM.bonds.START.staff);
  const trust = of('player', p);
  ask('star_slump', 'confident', p.id);
  assert.ok(of('player', p) > trust);
  assert.equal(last('player', p).why, 'You backed them in public');
  assert.ok(state.bondLog.length <= 40);
});

test('what you do counts too', () => {
  const GM = loadGame();
  const team = GM.core.getUserTeam();
  const [gone, ...left] = GM.bonds.staffOf(team);
  assert.ok(GM.sim.letStaffGo(gone.id).ok);
  assert.ok(left.every(p => GM.bonds.of('staff', p) < GM.bonds.START.staff));
  const before = GM.staff.rating(team, left[0].post);
  left[0].bond = 98;
  assert.ok(GM.staff.rating(team, left[0].post) > before);
  team.ownerBond = 95;
  assert.equal(GM.bonds.grace(team, 0.1), 1);
  assert.ok(GM.bonds.favour(team) > 0.1);
  team.ownerBond = 10;
  assert.equal(GM.bonds.grace(team, 0.1), -1);
  assert.equal(GM.bonds.grace(team, 0.9), 0);
});

test('a reporter with an opinion of you writes about it', () => {
  const GM = loadGame();
  const state = GM.core.getState();
  Object.assign(state, { gamesPlayed: 20, dayOfYear: 40 });
  assert.equal(GM.bonds.column(state), null);
  reporters(GM)[0].relation = 10;
  const fans = state.fanApproval;
  const piece = GM.bonds.column(state);
  assert.equal(piece.likes, false);
  assert.ok(!/[{}]/.test(piece.title + state.socials[0].body));
  assert.ok(state.fanApproval < fans);
  assert.equal(GM.bonds.column(state), null, 'not every day');
});

test('a player comes to the microphone before some games', () => {
  const GM = loadGame();
  const state = GM.core.getState();
  let guests = 0;
  for (let i = 0; i < 24; i++) {
    const conf = GM.interviews.startTv('tvPre', null);
    if (conf.star) {
      guests += 1;
      const p = GM.core.findPlayerById(conf.star);
      assert.equal(p.teamId, state.userTeamId);
      assert.ok(conf.questions[0].player);
      assert.ok(!conf.questions[1].player, 'you are still asked something');
      const entry = GM.interviews.answerTv(conf);
      assert.ok(entry.answer.length > 5 && !/[{}]/.test(entry.question + entry.answer + conf.open));
    } else assert.equal(conf.questions.length, 2);
    GM.sim.simulateDays ? GM.sim.simulateDays(1) : GM.sim.advanceDay();
  }
  assert.ok(guests >= 3 && guests <= 21, `${guests} of 24`);
});
