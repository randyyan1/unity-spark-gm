'use strict';

const test = require('node:test');
const assert = require('node:assert');
const loadGame = require('./loadGame');

const squadOf = (GM, id) => GM.core.getTeamPlayers(id, 'NBA').sort((a, b) => b.overall - a.overall);
const chats = (GM, kind) => GM.core.getState().fanTalk.chats.filter(c => !kind || c.k === kind);

/** Nothing half-filled, no line twice, and nobody answering themselves. */
function readsWell(GM, chat) {
  const list = GM.fans.messages(chat);
  assert.ok(list.length >= 3, `${chat.k}: ${list.length} messages`);
  assert.equal(new Set(chat.say.map(code => code.replace(/^\d+/, ''))).size, chat.say.length, 'each line once');
  list.forEach((m, i) => assert.notEqual(m.name, list[i - 1]?.name));
  list.forEach(m => assert.doesNotMatch(m.text, /[{}|]|undefined|NaN|null/, m.text));
  assert.doesNotMatch(chat.title, /undefined|NaN|null/);
}

function swap(GM, mine, theirs) {
  const state = GM.core.getState();
  const other = state.teams.find(t => t.id !== state.userTeamId);
  GM.core.getUserTeam().finances.wageBudget = 999;
  state.trade = { partnerId: other.id, outIds: [squadOf(GM, state.userTeamId)[mine].id], inIds: [squadOf(GM, other.id)[theirs].id] };
  state.players.forEach(p => { Object.assign(p, { noTrade: false, salary: 2 }); });
  const names = [state.trade.outIds[0], state.trade.inIds[0]].map(id => GM.core.findPlayerById(id).name);
  const done = GM.sim.executeTrade({ agreed: true });
  assert.ok(done.ok, done.message);
  return names;
}

test('fans hate losing the best player for a reserve and love it the other way round', () => {
  const GM = loadGame();
  const state = GM.core.getState();
  state.fanApproval = 60;
  const [star, reserve] = swap(GM, 0, 9);
  let [chat] = chats(GM, 'trade');
  assert.equal(chat.title, `${star} for ${reserve}`);
  assert.equal(chat.tone, -2);
  assert.equal(state.fanApproval, 57);
  assert.equal(chat.lift, -3);
  readsWell(GM, chat);
  swap(GM, 9, 0);
  [chat] = chats(GM, 'trade');
  assert.equal(chat.tone, 2);
  assert.equal(state.fanApproval, 60);
});

test('every game you play has a chat with the real score, and old ones make way', () => {
  const GM = loadGame();
  const state = GM.core.getState();
  for (let i = 1; i <= 20; i++) {
    while (state.gamesPlayed < i) GM.sim.advanceDay();
    const m = state.lastMatch;
    const home = m.homeId === state.userTeamId;
    const [us, them] = home ? [m.hScore, m.aScore] : [m.aScore, m.hScore];
    const chat = chats(GM).find(c => c.k === (us > them ? 'win' : 'loss'));
    assert.equal(chat.day, state.dayOfYear);
    assert.equal(chats(GM)[0].day, state.dayOfYear, 'the newest day is on top');
    assert.ok(chat.title.endsWith(`${us}-${them}`));
    readsWell(GM, chat);
  }
  const games = [...chats(GM, 'win'), ...chats(GM, 'loss')];
  assert.equal(games.length, 14);
  assert.ok(games.filter(c => c.unread).length <= 1);
});

test('fans react to picks, ticket prices, injuries and your words', () => {
  const GM = loadGame();
  const state = GM.core.getState();
  const [star] = squadOf(GM, state.userTeamId);
  GM.fans.hurt(state, star, 30);
  GM.fans.drafted(state, { ...star, draft: { rank: 5 } }, 20);
  GM.sim.setTicketPrice(140);
  const conf = GM.interviews.startConference();
  while (!conf.done) GM.interviews.answerQuestion(conf, conf.questions[conf.index].answers[0].id);
  GM.fans.runFanDay(state);
  ['hurt', 'drafted', 'dearer', 'talk'].forEach(kind => {
    assert.equal(chats(GM, kind).length, 1, kind);
    readsWell(GM, chats(GM, kind)[0]);
  });
  GM.fans.runFanDay(state);
  assert.equal(chats(GM, 'dearer').length, 1, 'a price is news once');
});

test('an older save gets a chat without losing its mail, and a new club brings new fans', () => {
  const GM = loadGame();
  const state = GM.core.getState();
  for (let i = 0; i < 6; i++) GM.sim.advanceDay();
  delete state.fanTalk;
  state.socials.unshift({ id: 'x', type: 'fan', author: 'Old', body: 'Old post' });
  const mail = state.socials.filter(s => s.type === 'mail').length;
  GM.sim.ensureSystems(state);
  assert.equal(state.socials.length, mail);
  assert.equal(chats(GM)[0].k, 'buzz');
  state.userTeamId = state.teams.find(t => t.id !== state.userTeamId).id;
  GM.fans.ensure(state);
  assert.equal(chats(GM)[0].k, 'start');
  assert.equal(chats(GM, 'buzz').length, 0);
});

test('a whole season reads well and stays small in the save', () => {
  const GM = loadGame();
  const state = GM.core.getState();
  const seen = new Map();
  for (let day = 0; day < 400 && state.phaseIndex < 6; day++) {
    state.job = { ...state.job, status: 'employed', firedDay: null };
    GM.core.getUserTeam().ownerPatience = 70;
    GM.sim.advanceDay();
    chats(GM).forEach(c => seen.set(c.id, c));
  }
  seen.forEach(c => readsWell(GM, c));
  const last = [...seen.values()].filter(c => ['title', 'out'].includes(c.k));
  assert.equal(last.length, 1, 'the season ends once');
  assert.ok(JSON.stringify(state.fanTalk).length < 30000);
  assert.ok(seen.size >= 180, `${seen.size} chats in a season`);
});

test('rumours, trade demands, honours and moves elsewhere get people talking', () => {
  const GM = loadGame();
  const state = GM.core.getState();
  const [star, second] = squadOf(GM, state.userTeamId);
  const other = state.teams.find(t => t.id !== state.userTeamId);
  const [theirs] = squadOf(GM, other.id);
  GM.fans.rumor(state, other, star, theirs);
  GM.fans.wantsOut(state, second);
  GM.fans.award(state, star, 'All-Star (East)');
  GM.fans.award(state, second, 'All-Star (East)');
  GM.fans.leagueMove(state, { ...theirs, overall: 92 }, other);
  ['rumor', 'wants', 'award', 'league'].forEach(kind => {
    assert.equal(chats(GM, kind).length, 1, kind);
    readsWell(GM, chats(GM, kind)[0]);
  });
});

test('every topic has something to say on each side', () => {
  const { FAN_TOPICS, FAN_LINES } = loadGame().data;
  FAN_TOPICS.forEach(t => ['up', 'mid', 'down'].forEach(side => assert.ok(FAN_LINES[t.k][side].length >= 2, `${t.k} ${side}`)));
});
