'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const loadGame = require('./loadGame');

const TONES = ['confident', 'calm', 'accountable', 'demanding', 'evasive'];
const everyone = s => [...s.players, ...s.worldProPlayers, ...s.draftClass];
const clean = text => assert.ok(text && !/[{}]|undefined|null|NaN/.test(text), text);
const past = (p, id) => { p.story = { ...p.story, past: id }; delete p.story.felt; };

test('every past in the backstory matrix points at things that exist', () => {
  const GM = loadGame();
  Object.entries(GM.data.STORY.PASTS).forEach(([id, row]) => {
    Object.entries(row.needs).forEach(([k, v]) => assert.ok(GM.story.NEEDS.includes(k) && Math.abs(v) <= 1, `${id} ${k}`));
    Object.keys(row.voice).forEach(k => assert.ok(TONES.includes(k), `${id} ${k}`));
    Object.keys(row.moves).forEach(k => {
      const [kind, move] = k.split('.');
      assert.ok((GM.data.MOVES[kind] || []).some(m => m.id === move), `${id} ${k}`);
    });
    assert.ok(!row.only || ['college', 'abroad', 'moved', 'tall', 'short', 'small', 'undrafted'].includes(row.only), id);
  });
  assert.deepEqual(Object.keys(GM.data.STORY.GEAR).sort(), Object.keys(GM.data.STORY.PASTS).sort());
  assert.deepEqual(Object.keys(GM.data.STORY.TOWNS).sort(), Object.keys(GM.data.NAMES).sort());
});

test('everyone has a story that reads well and stays the same', () => {
  const GM = loadGame();
  const state = GM.core.getState();
  const before = everyone(state).map(p => JSON.stringify(p.story));
  everyone(state).forEach(p => {
    const { label, text } = GM.story.tell(p);
    [label, text, GM.story.quote(p), GM.story.believer(p), p.story.town, p.story.school].forEach(clean);
    assert.ok(p.story.years[0] < p.story.years[1], p.story.years.join());
    if (p.draft && p.league !== 'DRAFT') assert.equal(p.story.years[1], p.draft.year);
    if (GM.data.STORY.PASTS[p.story.past].only === 'college') assert.ok([...GM.data.STORY.COLLEGES.big, ...GM.data.STORY.COLLEGES.small].includes(p.story.school));
  });
  GM.core.migrateState(state);
  assert.deepEqual(everyone(state).map(p => JSON.stringify(p.story)), before);
  const small = everyone(state).filter(p => p.story.past === 'small_town').map(p => p.story.town);
  assert.equal(new Set(small).size, small.length, 'two first pros from one small town');
});

test('an older save gets stories, and its network keeps what it learned', () => {
  const GM = loadGame();
  const state = GM.core.getState();
  const p = state.players[0];
  everyone(state).forEach(x => { delete x.story; });
  const ctx = { won: true, night: 0, topic: 'p_big_night' };
  GM.playerVoice.learnFromAnswer(state, p, 'calm', ctx, { media: 1, fan: 0, squad: 0 });
  const head = state.neuralNet.voiceHead;
  const size = head.W[0].length;
  head.W.forEach(r => { r.length -= GM.story.NEEDS.length; });
  state.neuralNet.moves = { league: {}, fit: { 'dribble.cross': [0.1, 0, 0, 0, 0, 0, 0] } };
  GM.core.migrateState(state);
  assert.ok(everyone(state).every(x => x.story));
  GM.playerVoice.learnFromAnswer(state, p, 'calm', ctx, { media: 1, fan: 0, squad: 0 });
  assert.equal(state.neuralNet.voiceHead, head);
  assert.equal(head.n, 2);
  assert.ok(head.W.every(r => r.length === size && r.every(Number.isFinite)));
  GM.moves.learn(p, 'dribble', 'cross', 3, 5);
  Object.values(GM.moves.odds(p, 'dribble')).forEach(v => assert.ok(Number.isFinite(v)));
  assert.equal(state.neuralNet.moves.fit['dribble.cross'].length, 7 + GM.story.NEEDS.length);
});

test('a past changes needs, demands, voice and moves', () => {
  const GM = loadGame();
  const state = GM.core.getState();
  const team = GM.core.getUserTeam();
  const p = GM.core.getTeamPlayers(team.id, 'NBA').sort((a, b) => a.overall - b.overall)[6]; // good enough to ask for more than the minimum
  Object.assign(p.story, { town: 'Omaha, Nebraska', fan: null, school: 'nowhere' });
  Object.assign(p, { avgMin: 0, squadRole: 'star' });
  past(p, 'prodigy');
  const spoiled = { morale: GM.sim.happinessFactors(state, p, team).minutes, ask: GM.sim.contractDemand(p), voice: GM.playerVoice.prior(p), moves: GM.moveStart.odds(p, 'dribble') };
  past(p, 'walk_on');
  const humble = { morale: GM.sim.happinessFactors(state, p, team).minutes, ask: GM.sim.contractDemand(p), voice: GM.playerVoice.prior(p), moves: GM.moveStart.odds(p, 'dribble') };
  assert.ok(spoiled.morale <= humble.morale);
  assert.equal(spoiled.ask.salary, GM.sim.marketSalary(p));
  assert.equal(humble.ask.salary, GM.sim.marketSalary(p));
  assert.ok(spoiled.voice[0] > humble.voice[0]);
  assert.ok(humble.moves.hesi > spoiled.moves.hesi);

  p.story.fan = team.id;
  const fan = GM.sim.contractDemand(p);
  assert.equal(fan.salary, GM.sim.marketSalary(p));
  assert.equal(fan.ties.length, 1);
});

test('going without something makes it matter more', () => {
  const GM = loadGame();
  const p = GM.core.getState().players[0];
  past(p, 'left_home');
  const before = GM.story.needs(p).minutes;
  for (let i = 0; i < 80; i++) GM.story.live(p, { minutes: -6 });
  const hungry = GM.story.needs(p).minutes;
  assert.ok(hungry > before + 0.2 && hungry <= before + 0.4);
  for (let i = 0; i < 400; i++) GM.story.live(p, { minutes: 0 });
  assert.equal(GM.story.needs(p).minutes, before);
});

test('the road here is a question in a prospect interview, and scouting tells the story too', () => {
  const GM = loadGame();
  const state = GM.core.getState();
  const [a, b] = state.draftClass;
  assert.ok(!GM.story.known(state, a));
  const r = GM.newgen.interviewProspect(a.id, 'past');
  assert.ok(r.ok && r.quote.includes(GM.story.quote(a)));
  assert.ok(GM.story.known(state, a) && !GM.newgen.readFully(a));
  b.scoutKnowledge = 40;
  assert.ok(GM.story.known(state, b));
});

test('late starters really are late more often', () => {
  const GM = loadGame();
  const state = GM.core.getState();
  const late = { hint: [0, 0], rest: [0, 0] };
  for (let i = 0; i < 8; i++) {
    const cls = GM.draftClass.buildClass(state);
    cls.forEach(p => {
      GM.story.of(p);
      const row = late[GM.data.STORY.PASTS[p.story.past].hint ? 'hint' : 'rest'];
      row[0] += p.newgen.curve === 'late' ? 1 : 0;
      row[1] += 1;
    });
  }
  assert.ok(late.hint[0] / late.hint[1] > (late.rest[0] / late.rest[1]) * 1.4, JSON.stringify(late));
});

test('reporters ask about a homecoming and a former club, and a seated player answers', () => {
  const GM = loadGame();
  const state = GM.core.getState();
  while (GM.interviews.nextGame(state).home) GM.sim.advanceDay();
  const next = GM.interviews.nextGame(state);
  const p = GM.core.getTeamPlayers(state.userTeamId, 'NBA').filter(x => !x.injury).sort((a, b) => b.overall - a.overall)[0];
  p.nationality = next.oppId === 'TOR' ? 'CAN' : 'USA';
  p.story.town = GM.data.STORY.TOWNS[p.nationality].find(t => t.club === next.oppId).name;
  p.arrived = { season: state.season, day: 0, from: next.oppId };
  const ctx = GM.interviews.gather(state, 'pressPre', { type: 'prematch' });
  assert.equal(GM.interviews.READERS.homecoming(ctx).playerId, p.id);
  assert.ok(GM.interviews.READERS.old_club(ctx));
  clean(GM.interviews.READERS.past(ctx) ? GM.interviews.READERS.past(ctx).vars.story : 'nobody fit');
  const seat = GM.interviews.seatOptions(state, 'prematch').find(o => o.id === p.id);
  assert.equal(seat.story, 'p_home');
  const conf = GM.interviews.startConference('prematch', { seatId: p.id });
  const asked = conf.questions.filter(q => q.player).map(q => q.topic);
  assert.deepEqual([...asked], ['p_home', 'p_story']);
  const answers = [];
  while (!conf.done) {
    clean(conf.questions[conf.index].text);
    answers.push(GM.interviews.answerQuestion(conf, 'calm').answer);
  }
  answers.forEach(clean);
  assert.ok(answers.includes(GM.story.quote(p)));
});
