'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const loadGame = require('./loadGame');

const newMatch = (GM, seed, options = {}) => GM.match.createMatch({ homeId: 'BOS', awayId: 'LAL', userTeamId: 'BOS', seed, ...options });

test('a coached game adds up: score, quarters, minutes and box score agree', () => {
  const GM = loadGame();
  for (let seed = 1; seed <= 25; seed++) {
    const m = newMatch(GM, seed);
    m.autoSubs = seed % 2 === 0;
    m.simToEnd();
    assert.ok(m.over);
    assert.notEqual(m.sides[0].score, m.sides[1].score);
    const length = 48 + Math.max(0, m.q - 4) * 5;
    m.sides.forEach((side, i) => {
      assert.equal(m.teamStats(i).pts, side.score);
      assert.equal(side.byQuarter.reduce((a, b) => a + (b || 0), 0), side.score);
      const minutes = Object.keys(side.players).reduce((sum, id) => sum + m.box[id].min, 0);
      assert.ok(Math.abs(minutes - length * 5) < 3, `minutes ${minutes}`);
      assert.equal(new Set(side.lineup).size, 5);
    });
  }
});

test('subs wait for a stoppage, then the new player is on the floor', () => {
  const GM = loadGame();
  const m = newMatch(GM, 3);
  const side = m.sides[0];
  const outId = side.lineup[0];
  const inId = m.bench(side)[0].id;
  assert.equal(m.queueSub(outId, inId).ok, true);
  assert.ok(side.lineup.includes(outId));
  for (let i = 0; i < 12 && side.subQueue.length; i++) m.nextPossession();
  assert.ok(side.lineup.includes(inId) && !side.lineup.includes(outId));
  assert.equal(m.queueSub(outId, inId).ok, false);
});

test('coaching commands change the game state and are recorded', () => {
  const GM = loadGame();
  const m = newMatch(GM, 4);
  m.setTactic('defense', '2-3 Zone');
  m.setMatchup(m.sides[1].lineup[0], m.sides[0].lineup[4]);
  m.setDouble(m.sides[1].lineup[1]);
  m.callPlay('iso', m.sides[0].lineup[2]);
  assert.equal(m.shout('calm').ok, true);
  assert.equal(m.shout('calm').ok, false);
  assert.equal(m.callTimeout().ok, true);
  assert.equal(m.sides[0].timeouts, 6);
  const map = m.matchupsFor(m.sides[0], m.sides[1]);
  assert.equal(map[m.sides[1].lineup[0]], m.sides[0].lineup[4]);
  assert.equal(new Set(Object.values(map)).size, 5);
  assert.deepEqual([...m.decisions].map(d => d.type), ['defense', 'matchup', 'double', 'play', 'shout', 'timeout']);
  let record;
  do record = m.nextPossession(); while (record.side !== 0);
  assert.equal(record.play, 'iso');
  assert.equal(m.sides[0].play.type, 'auto');
});

test('playback acts out every possession and lands on the engine score', () => {
  const GM = loadGame();
  const m = newMatch(GM, 9);
  const playback = GM.match.createPlayback(m);
  let record;
  let cut = true;
  while ((record = m.nextPossession())) {
    playback.load(record, { cut });
    cut = record.clockStart % 2 < 1;
    let steps = 0;
    while (!playback.done && steps++ < 3000) {
      const frame = playback.update(1 / 15);
      frame.players.forEach(p => {
        assert.ok(Number.isFinite(p.x + p.y + p.z + p.heading));
        assert.ok(Math.abs(p.x) < 53 && Math.abs(p.z) < 35);
      });
    }
    assert.ok(playback.done);
    assert.deepEqual([...playback.frame().score], [...record.score]);
  }
});

test('a coached result replaces the scheduled game and the rest of the round is played', () => {
  const GM = loadGame();
  const state = GM.core.getState();
  const fixture = GM.sim.nextUserMatch(state);
  const m = GM.match.createMatch({ ...fixture, userTeamId: state.userTeamId, seed: 5 });
  m.simToEnd();
  const live = m.toResult();
  GM.sim.advanceDay({ liveMatch: live });
  assert.equal(state.gamesPlayed, 1);
  const round = state.schedule[0].games;
  assert.ok(round.every(g => g.played));
  const mine = round.find(g => g.homeId === fixture.homeId);
  assert.deepEqual([mine.hScore, mine.aScore], [live.hScore, live.aScore]);
  assert.ok(state.teams.every(t => t.w + t.l === 1 && t.gw + t.gl === 1));
  const scorer = Object.keys(live.box).sort((a, b) => live.box[b].pts - live.box[a].pts)[0];
  assert.equal(GM.core.findPlayerById(scorer).pts, live.box[scorer].pts);
  assert.ok(Array.isArray(state.lastMatch.decisions));
});

test('a coached playoff game counts in the series', () => {
  const GM = loadGame();
  const state = GM.core.getState();
  state.gamesPlayed = 82;
  state.phaseIndex = 5;
  GM.sim.setupPlayoffs();
  const fixture = GM.sim.nextUserMatch(state);
  assert.equal(fixture.isPlayoff, true);
  const m = GM.match.createMatch({ ...fixture, userTeamId: state.userTeamId, seed: 6 });
  m.simToEnd();
  const live = m.toResult();
  GM.sim.advanceDay({ liveMatch: live });
  const series = state.playoffs.series.find(x => x.a === fixture.homeId);
  assert.deepEqual([series.aw, series.bw], live.hScore > live.aScore ? [1, 0] : [0, 1]);
});

test('every club still has a playable roster after several seasons', () => {
  const GM = loadGame();
  const state = GM.core.getState();
  for (let season = 0; season < 5; season++) {
    for (let day = 0; day < 140 && state.phaseIndex !== 6; day++) {
      state.job = { status: 'employed', firedDay: null };
      GM.core.getUserTeam().ownerPatience = 70;
      GM.sim.advanceDay();
    }
    assert.equal(state.phaseIndex, 6);
    GM.sim.advanceDay();
    GM.sim.fillRosters(state, { includeUser: true });
    state.teams.forEach(t => {
      const size = GM.core.getTeamPlayers(t.id, 'NBA').length;
      assert.ok(size >= 8 && size <= 15, `${t.id} has ${size}`);
    });
    assert.equal(new Set(state.players.map(p => p.id)).size, state.players.length);
    assert.equal(state.draftClass.length, GM.data.DRAFT.CLASS_SIZE);
  }
});

test('the assistant replaces a tired guard with a guard, even when the best player on the bench is a center', () => {
  const GM = loadGame();
  const m = newMatch(GM, 11);
  const side = m.sides[0];
  const tired = side.players[side.lineup.find(id => side.players[id].pos === 'SG')];
  const [center, guard, ...rest] = Object.values(side.players).filter(p => !side.lineup.includes(p.id));
  Object.assign(center, { pos: 'C', overall: 85, energy: 95 });
  Object.assign(guard, { pos: 'SG', overall: 76, energy: 95 });
  rest.forEach(p => { p.overall = 60; });
  tired.energy = 40;
  const note = m.advice().find(n => n.action.type === 'sub' && n.action.outId === tired.id);
  assert.equal(note.action.inId, guard.id);
});
