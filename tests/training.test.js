'use strict';

const test = require('node:test');
const assert = require('node:assert');
const loadGame = require('./loadGame');

const GM = loadGame();
const plain = v => JSON.parse(JSON.stringify(v));

function newGame(days = 0) {
  GM.core.resetState();
  for (let i = 0; i < days; i += 1) GM.sim.advanceDay();
  const state = GM.core.getState();
  return { state, team: GM.core.getUserTeam() };
}

test('a day can be planned ahead and wins over the repeating week', () => {
  const { state, team } = newGame();
  const day = state.dayOfYear + 5;
  const week = plain(team.training.schedule);
  GM.sim.setDayPlan(day, { sessions: ['strength', 'film'], pace: 'hard' });
  assert.deepStrictEqual(plain(GM.sim.dayPlan(state, day).sessions), ['strength', 'film']);
  assert.deepStrictEqual(plain(GM.sim.dayPlan(state, day + 7).sessions), week[(day + 7) % 7], 'only that day changes');
  assert.deepStrictEqual(plain(team.training.schedule), week);
  for (let i = 0; i < 4; i += 1) GM.sim.advanceDay();
  assert.deepStrictEqual(plain(GM.sim.practicePlan(state).sessions), ['strength', 'film'], 'it is the next practice when its day comes');
  assert.match(JSON.stringify(plain(GM.sim.practicePlan(state))), /"pace":"hard"/);
  const before = GM.sim.dayBefore(state);
  GM.sim.advanceDay();
  assert.ok(JSON.stringify(GM.sim.dayReport(state, before).lines).includes('Weight training and film session'), 'the day report names it');
  GM.sim.advanceDay();
  assert.deepStrictEqual(plain(team.training.ahead), {}, 'and is forgotten after it');
});

test('planning a day the way the week has it leaves nothing to remember', () => {
  const { state, team } = newGame();
  const day = state.dayOfYear + 3;
  GM.sim.setDayPlan(day, { sessions: ['rest', 'rest'] });
  GM.sim.setDayPlan(day, { sessions: team.training.schedule[day % 7].slice() });
  assert.deepStrictEqual(plain(team.training.ahead), {});
});

test('the calendar shows who is played on each day', () => {
  const { state } = newGame(4);
  const days = GM.sim.daysAhead(state);
  assert.strictEqual(days.length, 21);
  const next = GM.sim.nextUserMatch(state);
  const games = days.map((d, ahead) => ({ ...d, ahead })).filter(d => d.game);
  assert.ok(games.length >= 7 && games.length < 21, `${games.length} games in three weeks, with days off between them`);
  assert.ok([next.homeId, next.awayId].includes(games[0].game.oppId));
  const { game: planned, ahead } = games[2];
  for (let i = 0; i < ahead; i += 1) GM.sim.advanceDay();
  assert.strictEqual(GM.sim.nextRival(state).id, planned.oppId, 'the third game on the calendar is the one that comes');
});

test('the staff recommend real sessions, with reasons, and never the one beside it', () => {
  const { state } = newGame(6);
  for (let day = state.dayOfYear + 1; day < state.dayOfYear + 22; day += 1) {
    [0, 1].forEach(slot => {
      const beside = GM.sim.dayPlan(state, day).sessions[1 - slot];
      const advice = GM.sim.adviceFor(state, day, slot);
      assert.ok(advice.length >= 2);
      assert.strictEqual(new Set(advice.map(a => a.session)).size, advice.length);
      advice.forEach(a => {
        assert.ok(GM.data.TRAINING_SESSIONS[a.session] && a.why && a.people[0].name);
        assert.notStrictEqual(a.session, beside);
      });
    });
  }
  assert.ok(GM.sim.weekAdvice(state, 0, 0).length >= 2);
});

test('tired legs change what the fitness coach says', () => {
  const { state } = newGame(3);
  const said = () => GM.sim.adviceFor(state, state.dayOfYear + 1, 0).find(a => a.people.some(p => p.post === 'fitnessCoach'));
  const mine = GM.core.getTeamPlayers(state.userTeamId);
  mine.forEach(p => { p.fitness = 50; });
  assert.ok(['rest', 'recovery'].includes(said().session));
  assert.match(said().why, /50 fitness/);
});

test('the staff can plan a week that lifts, installs and rests', () => {
  const { state } = newGame(3);
  assert.strictEqual(GM.sim.planWeekByStaff(state).ok, true);
  const week = GM.sim.daysAhead(state).slice(0, 7).flatMap(x => x.sessions);
  assert.ok(week.includes('strength'));
  assert.ok(week.some(id => ['rest', 'recovery'].includes(id)));
  const load = week.reduce((s, id) => s + GM.data.TRAINING_SESSIONS[id].load, 0);
  assert.ok(load < 14, `load ${load}`);
});

test('film: three clips a day, each with one right answer', () => {
  const { state } = newGame();
  const seen = new Set();
  for (let i = 0; i < 12; i += 1) {
    const clips = GM.sim.filmClips(state);
    assert.strictEqual(clips.length, 3);
    clips.forEach(c => {
      seen.add(c.id);
      assert.strictEqual(new Set(c.options.map(o => o[0])).size, 3, c.id);
      assert.ok(c.options.some(o => o[0] === c.right) && c.why && c.facts.length, c.id);
      assert.ok(!c.board || GM.data.BOARDS[c.board], c.board);
    });
    GM.sim.advanceDay();
  }
  assert.deepStrictEqual([...seen].sort(), ['attack', 'edge', 'last', 'star', 'stop']);
});

test('every set and defense has a drawing that fits the board', () => {
  [...Object.keys(GM.data.OFFENSE_NEEDS), ...Object.keys(GM.data.DEFENSE_NEEDS)].forEach(name => {
    const b = GM.data.BOARDS[name];
    assert.strictEqual(b.at.length, 5, name);
    [...b.at, ...Object.values(b.run).flat()].forEach(([x, y]) => assert.ok(x >= 0 && x <= 50 && y >= 0 && y <= 38, name));
  });
});

test('film is once a day, and a good one teaches the plan more than a poor one', () => {
  const learned = right => {
    const { state, team } = newGame();
    const film = GM.sim.openFilm('led');
    film.clips.forEach(c => GM.sim.answerClip(film, right ? c.right : ''));
    GM.sim.finishFilm(film);
    assert.strictEqual(GM.sim.simulateFilm().ok, false);
    const { offense, familiarity } = team.tactics;
    const before = familiarity.offense[offense];
    state.dayOfYear += 1;
    GM.sim.setDayPlan(state.dayOfYear, { sessions: ['rest', 'rest'] });
    GM.sim.applyTrainingTick(state);
    assert.strictEqual(GM.sim.filmDone(state), null);
    return familiarity.offense[offense] - before;
  };
  assert.ok(learned(true) > learned(false));
});

test('weights: a program adds to its ratings when the squad lifts, up to a limit, and fades', () => {
  const { state } = newGame();
  const p = GM.core.getTeamPlayers(state.userTeamId, 'NBA').find(x => GM.core.attributesFor(x).strength < 85);
  const base = GM.core.attributesFor(p).strength;
  const team = GM.core.getUserTeam();
  assert.strictEqual(GM.sim.setWeights(p.id, 'strength').ok, true);
  GM.sim.weightsDay(state, team, 0);
  assert.ok(!p.gym, 'nothing without a session');
  for (let i = 0; i < 80; i += 1) { p.fitness = 90; GM.sim.weightsDay(state, team, 1); }
  assert.ok(p.gym.strength > 4 && p.gym.strength <= 6);
  assert.strictEqual(GM.core.attributesFor(p).strength, base + Math.round(p.gym.strength), 'ratings follow at once');
  for (let i = 0; i < 1000; i += 1) GM.sim.weightsDay(state, team, 0);
  assert.ok(!p.gym);
  assert.strictEqual(GM.core.attributesFor(p).strength, base);
});

test('injury prevention lowers the risk, and the coach sends the old and the fragile there', () => {
  const { state } = newGame();
  const team = GM.core.getUserTeam();
  const p = GM.core.getTeamPlayers(team.id, 'NBA')[0];
  p.age = 34;
  assert.strictEqual(GM.sim.weightAdvice(p).program, 'protect');
  const before = GM.sim.injuryRisk(p).value;
  GM.sim.takeWeightAdvice();
  assert.strictEqual(p.weights, 'protect');
  for (let i = 0; i < 10; i += 1) { p.fitness = 90; GM.sim.weightsDay(state, team, 1); }
  assert.ok(GM.sim.injuryRisk(p).value < before);
});

test('film: players ask, and the numbers beside the question hold the answer', () => {
  const { state } = newGame();
  const seen = new Set();
  for (let i = 0; i < 6; i += 1) {
    const film = GM.sim.openFilm('led');
    assert.strictEqual(film.asks.length, 2);
    assert.notStrictEqual(film.asks[0].playerId, film.asks[1].playerId);
    film.asks.forEach(q => {
      seen.add(q.id);
      assert.ok(q.facts.length && q.options.some(o => o[0] === q.right) && q.options.at(-1)[0] === (q.helper ? 'staff' : 'later'), q.id);
      assert.strictEqual(GM.core.findPlayerById(q.playerId).teamId, state.userTeamId);
    });
    GM.sim.advanceDay();
  }
  assert.strictEqual(seen.size >= 4, true, [...seen].join());
  const marked = said => {
    newGame();
    const film = GM.sim.openFilm('led');
    film.clips.forEach((c, i) => { GM.sim.answerClip(film, i ? c.right : ''); const q = GM.sim.questionNow(film); if (q) GM.sim.answerQuestion(film, q, said(q)); });
    assert.strictEqual(GM.sim.questionNow(film), null);
    GM.sim.finishFilm(film);
    return GM.core.getState().film.score;
  };
  assert.ok(marked(q => q.right) > marked(q => q.options.find(o => o[0] !== q.right)[0]));
});

test('film: assistants read clips and take questions, and good ones are right more often', () => {
  const { team } = newGame();
  const film = GM.sim.openFilm('led');
  const share = rating => {
    ['assistantOffense', 'assistantDefense'].forEach(post => { team.staff[post].rating = rating; });
    const dice = [...Array(200).keys()].map(i => (i + 0.5) / 200);
    return film.clips.reduce((n, clip) => n + dice.filter(d => GM.sim.filmTake(clip, () => d).pick === clip.right).length, 0) / (200 * film.clips.length);
  };
  assert.ok(share(92) > share(62) + 0.2);
  const take = GM.sim.filmTake(film.clips[0]);
  assert.ok(GM.match.crewInRoom(team)[take.index].name.endsWith(take.name));
  const q = film.asks[0];
  q.helper.sees = 1;
  assert.strictEqual(GM.sim.answerQuestion(film, q, 'staff').right, true);
  assert.strictEqual(film.lift, 2, 'worth less than the coach getting it right');
  team.staff.assistantOffense = team.staff.assistantDefense = null;
  assert.strictEqual(GM.sim.filmTake(film.clips[0]), null);
  assert.ok(GM.sim.openFilm('led').asks.every(x => x.options.at(-1)[0] === 'later'));
});

test('film: praise and criticism suit some people and not others, twice a session', () => {
  const { state, team } = newGame();
  const squad = GM.core.getTeamPlayers(team.id, 'NBA').filter(p => !p.injury).sort((a, b) => b.overall - a.overall);
  const [driven, volatile, hot] = squad;
  Object.assign(GM.core.ensurePersonality(driven), { determination: 17, professionalism: 15, temperament: 14 });
  Object.assign(GM.core.ensurePersonality(volatile), { determination: 6, professionalism: 6, temperament: 3 });
  [driven, volatile].forEach(p => { p.form = 66; p.morale = 75; });
  Object.assign(hot, { form: 85, morale: 75 });
  const film = GM.sim.openFilm('led');
  assert.strictEqual(GM.sim.speakTo(film, driven.id, 'criticize').well, true);
  assert.ok(driven.form > 66);
  assert.strictEqual(GM.sim.speakTo(film, volatile.id, 'criticize').well, false);
  assert.ok(volatile.morale < 75);
  assert.strictEqual(GM.sim.speakTo(film, hot.id, 'praise'), null, 'two people are enough for one session');
  state.dayOfYear += 1;
  const again = GM.sim.openFilm('led');
  assert.ok(!GM.sim.filmPeople(again).players.some(p => p.id === driven.id), 'nobody is singled out two days running');
  assert.strictEqual(GM.sim.speakTo(again, hot.id, 'praise').well, true);
  assert.ok(hot.morale > 75);
});

test('film: a word to one of the staff shows in the work for a few days', () => {
  const { state, team } = newGame();
  const film = GM.sim.openFilm('led');
  const one = GM.sim.filmPeople(film).crew[0];
  const c = GM.staff.find(team, one.id);
  const before = GM.staff.rating(team, c.post);
  const said = GM.sim.speakTo(film, one.id, one.deserved < 0 ? 'criticize' : 'praise');
  assert.strictEqual(said.well, true);
  assert.strictEqual(said.index, 0);
  assert.ok(GM.staff.rating(team, c.post) > before);
  state.dayOfYear += 4;
  assert.strictEqual(GM.staff.rating(team, c.post), before);
});

test('film: two clips can be added, never the same one twice', () => {
  newGame();
  const film = GM.sim.openFilm('led');
  GM.sim.answerClip(film, '');
  const pick = GM.sim.clipsToAdd(film)[0];
  assert.strictEqual(GM.sim.addClip(film, pick.key), true);
  assert.strictEqual(film.clips[1].key, pick.key, 'it comes next');
  assert.ok(GM.sim.addClip(film, GM.sim.clipsToAdd(film)[0].key));
  assert.strictEqual(GM.sim.clipsToAdd(film).length, 0);
  assert.strictEqual(film.clips.length, 5);
  assert.strictEqual(new Set(film.clips.map(c => c.key)).size, 5);
});

test('film: the court is told what to play for every clip', () => {
  const { state } = newGame(4);
  const rival = GM.sim.nextRival(state);
  const clips = GM.sim.allClips(state);
  const spec = plain(GM.match.createFilmSpec(rival.id, clips, 3));
  assert.deepStrictEqual(spec.teams.map(t => t.id), [state.userTeamId, rival.id]);
  assert.strictEqual(spec.film.clips.length, clips.length);
  spec.film.clips.forEach((c, i) => {
    assert.ok(['score', 'stop', 'board'].includes(c.want) && [0, 1].includes(c.side), clips[i].id);
    if (c.playerId) assert.ok(spec.teams[c.side].players.some(p => p.id === c.playerId), 'the man it is about is there');
    if (c.board) assert.ok(c.board.at.length === 10 && c.board.runs.every(r => r.path.length % 2 === 0));
  });
  const last = GM.sim.filmClips(state)[0];
  assert.strictEqual(last.id, 'last');
  assert.strictEqual(GM.match.createFilmSpec(last.oppId, [last], 3).teams[1].id, last.oppId);
});

test('the staff can recommend a session on the first days of a season', () => {
  const { state } = newGame();
  [0, 1, 2, 3].forEach(day => assert.ok(GM.sim.adviceFor(state, day, 0).length >= 2, `day ${day}`));
});

test('own work: a chosen skill grows for good, faster when young, and passes the training limit', () => {
  const { state } = newGame();
  const squad = GM.core.getTeamPlayers(state.userTeamId, 'NBA');
  const p = squad.find(x => GM.core.attributesFor(x).three < 75);
  p.age = 21;
  p.pa = p.overall;
  const was = { three: GM.core.attributesFor(p).three, overall: p.overall };
  p.trainingFocus = 'three';
  assert.strictEqual(GM.sim.workOf(p), 'three');
  for (let i = 0; i < 110; i += 1) GM.sim.workDay(p, 'three', 1, 75, true);
  assert.ok(p.skill.three >= 5 && p.skill.three <= 10, `${p.skill.three}`);
  assert.ok(GM.core.attributesFor(p).three >= was.three + 5);
  assert.ok(p.overall > was.overall && p.overall <= was.overall + 3, `${was.overall} to ${p.overall}`);
  assert.ok(state.inbox.some(m => m.entityId === p.id && /three-point up/.test(m.title)), 'the inbox says so');
  const kept = p.skill.three;
  p.trainingFocus = 'Balanced';
  for (let i = 0; i < 10; i += 1) GM.sim.advanceDay();
  assert.strictEqual(p.skill.three, kept, 'it does not fade');

  const old = squad.find(x => x !== p);
  const years = age => { old.age = age; delete old.skill; for (let i = 0; i < 60; i += 1) GM.sim.workDay(old, 'passing', 1, 75, false); return old.skill.pass; };
  assert.ok(years(21) > years(28) && years(28) > years(34));
  for (let i = 0; i < 3000; i += 1) Object.keys(GM.data.SKILL_WORK).forEach(id => GM.sim.workDay(old, id, 1, 90, true));
  assert.ok(Object.values(old.skill).reduce((a, b) => a + b, 0) < 36, 'nobody learns everything');
});

test('own work: the staff see the biggest gap, and saves from before still know their focus', () => {
  const { state } = newGame();
  const squad = GM.core.getTeamPlayers(state.userTeamId);
  GM.sim.takeWorkAdvice();
  squad.forEach(p => {
    assert.ok(GM.sim.workOf(p) in GM.data.SKILL_NEEDS[p.pos]);
    assert.ok(GM.sim.workAdvice(p).why);
  });
  assert.strictEqual(GM.sim.workOf({ pos: 'C', trainingFocus: 'Defense' }), 'interior');
  assert.strictEqual(GM.sim.workOf({ pos: 'PG', trainingFocus: 'Shooting' }), 'three');
  assert.strictEqual(GM.sim.workOf({ pos: 'PG', trainingFocus: 'Balanced' }), null);
});

test('mentoring: the staff pair young players with somebody who does them good, three to a mentor', () => {
  const { state, team } = newGame();
  const squad = GM.core.getTeamPlayers(state.userTeamId);
  squad.forEach((p, i) => {
    GM.core.ensurePersonality(p);
    p.age = i < 5 ? 21 : 29;
    const v = i < 5 ? 10 : i < 7 ? 18 : 3;
    Object.assign(p.personality, { professionalism: v, determination: v, temperament: v, leadership: v });
  });
  const advice = GM.sim.mentorAdvice(team);
  assert.strictEqual(Object.keys(advice).length, 5);
  assert.ok(Object.values(advice).every(a => [squad[5].id, squad[6].id].includes(a.mentorId) && /^[A-Z][a-z]+ \d+$/.test(a.why)), 'never one who does harm');
  GM.sim.takeMentorAdvice();
  assert.ok(team.training.mentoring.every(g => g.menteeIds.length <= 3));
  assert.deepStrictEqual(team.training.mentoring.flatMap(g => plain(g.menteeIds)).sort(), squad.slice(0, 5).map(p => p.id).sort());
  squad.slice(5).forEach(p => Object.assign(p.personality, { professionalism: 3, determination: 3, temperament: 3, leadership: 3 }));
  assert.strictEqual(Object.keys(GM.sim.mentorAdvice(team)).length, 0, 'nobody is better than a bad example');
});
