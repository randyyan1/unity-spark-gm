'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const loadGame = require('../test/loadGame');

const clean = text => assert.ok(text && !/[{}]|undefined|null|NaN/.test(text), text);

function start() {
  const GM = loadGame();
  const state = GM.core.getState();
  const mine = state.players.filter(p => p.teamId === state.userTeamId && p.league === 'NBA');
  const other = state.players.find(p => p.teamId && p.teamId !== state.userTeamId && p.league === 'NBA' && p.age >= 30 && p.overall >= 80 && !p.injury);
  return { GM, state, mine, other };
}

test('a scout, then staff, then you can watch a target, even one whose potential is known', () => {
  const { GM, state, mine, other } = start();
  assert.equal(GM.targets.add(mine[0].id).ok, false);
  assert.equal(GM.targets.add(other.id).ok, true);
  assert.equal(GM.targets.add(other.id).ok, false);
  const t = GM.targets.of(state, other.id);
  assert.equal(GM.targets.send(other.id, 'you').ok, false, 'your people go first');
  assert.equal(GM.targets.send(other.id, state.scouts[0].id).ok, true);
  GM.sim.advanceDay();
  assert.ok(t.seen > 0);
  assert.equal(state.scouts[0].targetId, other.id);
  const coach = GM.staff.everyone(GM.core.getUserTeam()).find(p => !p.you);
  const before = GM.staff.rating(GM.core.getUserTeam(), coach.post);
  assert.equal(GM.targets.send(other.id, coach.id).ok, true);
  assert.notEqual(state.scouts[0].targetId, other.id);
  assert.ok(GM.staff.rating(GM.core.getUserTeam(), coach.post) <= before);
  while (t.seen < 40) GM.sim.advanceDay();
  other.injury = null;
  assert.equal(GM.targets.send(other.id, 'you').ok, true);
  const seen = t.seen;
  GM.sim.advanceDay();
  assert.ok(t.seen >= Math.min(100, seen + 30));
  const mail = state.inbox.find(m => m.title === `You watched ${other.name}`);
  clean(mail.body);
  assert.ok(GM.targets.tripBar(state, other.id), 'not two days running');
});

test('talking about a target makes them keener and cheaper, and it wears off', () => {
  const { GM, state, other } = start();
  const ask = GM.sim.contractDemand(other).salary;
  const price = () => GM.sim.evaluateTrade(other.teamId, [], [other.id]).asking;
  const cost = price();
  GM.targets.add(other.id);
  const keen = GM.targets.interest(state, other);
  assert.equal(GM.targets.speak(other.id, 'place').ok, true);
  assert.equal(GM.targets.speak(other.id, 'praise').ok, false, 'one headline at a time');
  assert.ok(GM.targets.interest(state, other) > keen);
  assert.ok(GM.sim.contractDemand(other).salary < ask);
  assert.ok(price() < cost);
  const t = GM.targets.of(state, other.id);
  t.pull = 50;
  assert.ok(GM.sim.contractDemand(other).salary > ask * 0.85, 'never more than a fair discount');
  GM.targets.runDay(state);
  assert.ok(t.pull < 50);
});

test('reporters ask about a target you talked about, and the target hears the answer', () => {
  const { GM, state, other } = start();
  GM.targets.add(other.id);
  assert.equal(GM.targets.inTheNews(state), null);
  GM.targets.speak(other.id, 'praise');
  state.press.heat.target = 90;
  const conf = GM.interviews.startConference('prematch');
  const q = conf.questions.find(x => x.row === 'target');
  assert.ok(q);
  [q.text, ...q.answers.map(a => a.text)].forEach(clean);
  conf.questions = [q];
  const { pull } = GM.targets.of(state, other.id);
  assert.equal(GM.interviews.answerQuestion(conf, 'confident').reaction.name, other.name);
  assert.ok(GM.targets.of(state, other.id).pull > pull);
});

test('your players give an opinion, speak up only if they trust you, and suggest names', () => {
  const { GM, state, mine, other } = start();
  GM.targets.add(other.id);
  const t = GM.targets.of(state, other.id);
  mine.forEach(m => {
    clean(GM.targets.askAbout(m.id, other.id).said);
    clean(GM.targets.askForName(m.id).said);
  });
  assert.ok(t.seen > 0);
  const [a, b] = mine.filter(m => m.pos !== other.pos);
  a.trust = 100;
  b.trust = 1;
  const yes = GM.targets.askToVouch(a.id, other.id);
  assert.equal(yes.ok, true);
  clean(yes.said);
  assert.ok(t.pull > 0);
  assert.equal(GM.targets.askToVouch(a.id, other.id).ok, false);
  if (!GM.targets.linkOf(b, other)) assert.equal(GM.targets.askToVouch(b.id, other.id).ok, false);
});

test('a target who joins you, or a new job, clears the list', () => {
  const { GM, state, other } = start();
  GM.targets.add(other.id);
  GM.targets.send(other.id, state.scouts[0].id);
  GM.sim.movePlayer(other, state.userTeamId);
  GM.targets.runDay(state);
  assert.equal(state.targets.length, 0);
  assert.notEqual(state.scouts[0].targetId, other.id);
});

test('every player has a club history that ends where they are, and moves are added to it', () => {
  const { GM, state, other } = start();
  state.players.forEach(p => {
    const spans = GM.clubs.spans(p);
    if (p.teamId) assert.equal(spans[spans.length - 1].id, p.teamId, p.clubLog);
    spans.forEach((s, i) => assert.ok(s.to === null ? i === spans.length - 1 : s.to >= s.from, p.clubLog));
  });
  assert.ok(state.players.some(p => GM.clubs.spans(p).length > 2), 'veterans have been around');
  const from = other.teamId;
  GM.sim.movePlayer(other, state.userTeamId);
  GM.clubs.note(state);
  const spans = GM.clubs.spans(other);
  assert.equal(spans[spans.length - 1].id, state.userTeamId);
  assert.equal(spans[spans.length - 2].id, from);
  assert.ok(GM.story.formerClubs(other).includes(from));
});

test('scouts always have somebody to watch, and follow the assignment and focus they are given', () => {
  const { GM, state } = start();
  const busy = () => state.scouts.forEach(s => assert.ok(GM.core.findPlayerById(s.targetId), s.name));
  busy();
  const [a, b, c] = state.scouts;
  const watched = s => GM.core.findPlayerById(s.targetId);
  GM.sim.setScoutJob(a.id, 'where', 'league');
  GM.sim.setScoutJob(a.id, 'age', '22');
  GM.sim.setScoutJob(b.id, 'where', 'draft');
  GM.sim.setScoutJob(b.id, 'look', 'late');
  assert.equal(GM.sim.setScoutJob(b.id, 'look', 'nonsense').ok, false);
  const pick = state.draftClass.find(p => !state.scouts.some(s => s.targetId === p.id));
  GM.sim.assignScout(c.id, pick.id);
  GM.sim.setScoutJob(c.id, 'where', 'world');
  assert.equal(c.targetId, pick.id, 'your own pick comes first');
  for (let day = 0; day < 40; day++) {
    if (!GM.sim.jobIsDone(state, a)) assert.ok(watched(a).teamId && Math.floor(watched(a).age) <= 22);
    if (!GM.sim.jobIsDone(state, b)) assert.equal(watched(b).league, 'DRAFT');
    GM.sim.advanceDay();
    busy();
  }
  assert.notEqual(c.targetId, pick.id);
  GM.sim.assignScout(c.id, state.draftClass.find(p => GM.potential.knowledge(state, p) < 50).id);
  GM.sim.freeScout(c.id);
  assert.equal(c.auto, true);
  busy();
});

test('a saved career with targets and scout assignments opens again as it was', () => {
  const { GM, state, other } = start();
  GM.targets.add(other.id);
  GM.sim.setScoutJob(state.scouts[0].id, 'where', 'rival');
  GM.sim.setScoutJob(state.scouts[1].id, 'look', 'late');
  const saved = JSON.parse(JSON.stringify(state));
  saved.scouts.forEach(s => { s.targetId = null; });
  GM.core.dropState();
  GM.testWindow.localStorage.setItem(GM.core.STORAGE_KEY, JSON.stringify(saved));
  const again = GM.core.getState();
  assert.notEqual(again, state);
  assert.equal(again.targets[0].id, other.id);
  assert.equal(again.scouts[0].job.where, 'rival');
  again.scouts.forEach(s => assert.ok(s.targetId));
});
