'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const loadGame = require('./loadGame');

const newMatch = (GM, seed, options = {}) => GM.match.createMatch({ homeId: 'BOS', awayId: 'LAL', userTeamId: 'BOS', seed, ...options });

function toHalf(m) {
  while (!(m.breakPending && m.breakPending.half) && !m.over) m.nextPossession();
}

/** Goes through a whole talk, taking the option `pick` chooses at each step. */
function talkThrough(GM, m, moment, pick, options) {
  const talk = GM.match.openTalk(m, moment, options);
  const steps = [];
  while (talk.step) {
    steps.push(talk.step);
    assert.ok(GM.match.sayInTalk(m, talk, pick(talk.step).id));
  }
  return { talk, steps };
}
const best = step => step.options.reduce((a, b) => (b.right > a.right ? b : a));
const worst = step => step.options.reduce((a, b) => (b.right < a.right ? b : a));

test('every talk has real choices, with no broken text and no hidden 1 to 20 numbers', () => {
  const GM = loadGame();
  for (let seed = 1; seed <= 12; seed++) {
    const m = newMatch(GM, seed);
    const read = [];
    const look = ({ talk, steps }) => { read.push(talk.setting); steps.forEach(step => { assert.ok(step.options.length >= 2, step.id); step.options.forEach(o => read.push(o.label, o.hint)); }); };
    look(talkThrough(GM, m, 'pre', best));
    toHalf(m);
    look(talkThrough(GM, m, 'half', best));
    m.simToEnd();
    look(talkThrough(GM, m, 'post', best));
    read.forEach(text => { assert.ok(text && text.length > 3); assert.doesNotMatch(text, /undefined|NaN|\[object|null/); });
    assert.equal(new Set(m.talks.map(t => t.moment)).size, 3);
  }
});

test('words that fit lift the team, words that miss gain next to nothing, and neither goes past the limit', () => {
  const GM = loadGame();
  let [good, bad] = [0, 0];
  for (let seed = 1; seed <= 10; seed++) {
    [best, worst].forEach(pick => {
      const m = newMatch(GM, seed);
      toHalf(m);
      const side = m.sides[0];
      const before = Object.fromEntries(Object.values(side.players).map(p => [p.id, p.confidence]));
      talkThrough(GM, m, 'half', pick);
      const moved = Object.values(side.players).map(p => p.confidence - before[p.id]);
      moved.forEach(d => assert.ok(Math.abs(d) <= 8.001, `moved ${d}`));
      const sum = moved.reduce((a, b) => a + b, 0);
      if (pick === best) good += sum; else bad += sum;
      Object.values(m.moraleDelta).forEach(d => assert.ok(Math.abs(d) <= 3));
    });
  }
  assert.ok(good > 200 && bad < good * 0.15, `good ${good}, bad ${bad}`);
});

test('the change asked for at the half is the plan of the second half', () => {
  const GM = loadGame();
  let changed = 0;
  for (let seed = 1; seed <= 8; seed++) {
    const m = newMatch(GM, seed);
    toHalf(m);
    const talk = GM.match.openTalk(m, 'half');
    GM.match.sayInTalk(m, talk, talk.step.options[0].id);
    const o = talk.step.options.find(x => (x.orders[0] || [])[0] === 'setTactic');
    if (!o) continue;
    GM.match.sayInTalk(m, talk, o.id);
    const [, field, value] = o.orders[0];
    assert.equal(String(m.sides[0].tactics[field]), value);
    changed++;
  }
  assert.ok(changed > 0);
});

test('the same opening twice running falls flat', () => {
  const GM = loadGame();
  const total = heard => {
    const m = newMatch(GM, 4);
    const talk = GM.match.openTalk(m, 'pre', { heard });
    return GM.match.sayInTalk(m, talk, 'ours').reactions.reduce((s, r) => s + r.delta, 0);
  };
  assert.ok(total({ pre: 'ours' }) < total({}));
});

test('rest, film and the last words of the night carry over to the saved game', () => {
  const GM = loadGame();
  const state = GM.core.getState();
  const m = newMatch(GM, 6, { userTeamId: state.userTeamId, homeId: state.userTeamId, awayId: state.teams.find(t => t.id !== state.userTeamId).id });
  m.simToEnd();
  const talk = GM.match.openTalk(m, 'post');
  while (talk.step) GM.match.sayInTalk(m, talk, talk.step.id === 'next' ? 'film' : best(talk.step).id);
  const player = GM.core.getTeamPlayers(state.userTeamId, 'NBA').find(p => !m.box[p.id] || m.box[p.id].min === 0);
  const before = player && GM.core.visionOf(player);
  GM.sim.commitLiveGame(m.toResult());
  assert.ok(state.lastTalks.post);
  if (player) assert.ok(GM.core.visionOf(player) > before);
});

test('a member of staff can give the talk: a better one reads the room better, and none of them counts for as much as you', () => {
  const GM = loadGame();
  const hits = { 60: 0, 90: 0 };
  let [mine, theirs] = [0, 0];
  for (let seed = 1; seed <= 25; seed++) {
    Object.keys(hits).forEach(rating => {
      const m = newMatch(GM, seed);
      toHalf(m);
      const talk = GM.match.openTalk(m, 'half');
      const by = { name: `Coach ${rating}`, role: 'assistant', rating: Number(rating) };
      while (talk.step) {
        const line = GM.match.staffLine(m, talk, by);
        if (line === best(talk.step)) hits[rating]++;
        assert.ok(GM.match.sayInTalk(m, talk, line.id, by));
      }
    });
    const gain = by => {
      const m = newMatch(GM, seed);
      const talk = GM.match.openTalk(m, 'pre');
      return GM.match.sayInTalk(m, talk, best(talk.step).id, by).reactions.reduce((a, r) => a + r.delta, 0);
    };
    mine += gain();
    theirs += gain({ name: 'Coach', role: 'assistant', rating: 90 });
  }
  assert.ok(hits[90] > hits[60] + 8, JSON.stringify(hits));
  assert.ok(theirs < mine && theirs > mine * 0.6, `yours ${mine}, theirs ${theirs}`);
});

test('the people in the locker room are your own staff, in the order Unity is told about them', () => {
  const GM = loadGame();
  const team = GM.core.getUserTeam();
  const crew = GM.match.crewInRoom(team);
  assert.ok(crew.length >= 4 && crew[0].role === 'assistantOffense');
  const other = GM.core.getState().teams.find(t => t.id !== team.id);
  assert.equal(GM.match.crewInRoom(other).length, 0);
});
