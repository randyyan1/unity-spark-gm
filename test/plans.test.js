'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const loadGame = require('./loadGame');

test('every philosophy says something about how players decide', () => {
  const { data } = loadGame();
  data.PHILOSOPHIES.forEach(p => {
    assert.deepEqual(Object.keys(p.habits).sort(), Array.from(data.HABITS, h => h.id).sort(), p.label);
    assert.ok(Object.values(p.habits).every(v => [-1, 0, 1].includes(v)) && Object.values(p.habits).some(v => v), p.label);
  });
});

test('players ask in timeouts, play by the answer and learn from it', () => {
  const GM = loadGame();
  const fixture = GM.sim.nextUserMatch(GM.core.getState());
  const m = GM.match.createMatch({ ...fixture, userTeamId: GM.core.getUserTeam().id });
  const { asked } = GM.match.questions(m);
  assert.ok(asked.length > 0);
  const q = asked[0];
  const p = m.sides[m.userSide].players[q.playerId];
  const before = p.vision;
  const reply = GM.match.answerQuestion(m, q, q.options.find(o => o.right)?.id || q.options[0].id);
  assert.ok(reply.line);
  assert.ok(p.vision > before);
});

test('set against set decides between equals and fades when one squad is far better', () => {
  const GM = loadGame();
  const [a, b] = GM.core.getState().teams;
  const { evenness, planPoints } = GM.core;
  assert.equal(evenness(80, 80), 1);
  assert.equal(evenness(80, 84), 0.5);
  assert.ok(evenness(74, 84) < 0.2);

  // What the best and worst answer to the same defense are apart, with everything about the squads left alone.
  const swing = gap => {
    const rotA = GM.sim.selectRotation(a);
    const rotB = GM.sim.selectRotation(b);
    rotA.players.forEach(p => { p.overall = 80; });
    rotB.players.forEach(p => { p.overall = 80 + gap; });
    const points = GM.data.COUNTERS;
    const real = points['5-Out Pace'];
    a.tactics.offense = '5-Out Pace';
    b.tactics.defense = 'Drop Coverage';
    const worth = v => { points['5-Out Pace'] = { ...real, 'Drop Coverage': v }; return planPoints(a, b, rotA, rotB)[0]; };
    const out = worth(0.8) - worth(-0.8);
    points['5-Out Pace'] = real;
    return out;
  };
  const level = swing(0);
  assert.ok(level > 3 && level < 5, `${level} points between equals`);
  assert.ok(swing(10) < level / 5);
});

test('the squad weighs more than the matchup, and a wrong set costs less than the right one gives', () => {
  const GM = loadGame();
  const w = GM.data.PLAN_WEIGHTS;
  assert.ok(w.fit > w.counter);
  const edge = fit => GM.core.planEdge({ fit, balance: 0, known: 55, vision: 55, coach: 78 });
  assert.ok(edge(1) > 0 && edge(-1) < 0 && -edge(-1) < edge(1));
});

test('a five that lacks a job is worth less than one that covers them all', () => {
  const GM = loadGame();
  const keys = Object.keys(GM.core.attributesFor(GM.core.getState().players[0]));
  const player = tweak => ({ ...Object.fromEntries(keys.map(k => [k, 78])), ...tweak });
  const big = { block: 92, interiorD: 92, orb: 90, drb: 92, three: 55, handle: 45, vision: 50, perimD: 60 };
  const guard = { block: 40, interiorD: 45, orb: 40, drb: 50, three: 90, handle: 92, vision: 90, perimD: 86 };
  const mixed = GM.core.squadBalance([guard, guard, guard, big, big].map(player));
  const bigs = GM.core.squadBalance([big, big, big, big, big].map(player));
  assert.ok(mixed.worth > bigs.worth);
  assert.ok(bigs.short.some(j => ['creator', 'spacing', 'stopper'].includes(j.id)));
});

test('the match gets the same weights and faded matchups as the season', () => {
  const GM = loadGame();
  const [a, b] = GM.core.getState().teams;
  const { plan, teams } = GM.match.createSpec({ homeId: a.id, awayId: b.id, userTeamId: a.id, seed: 1 });
  const even = GM.core.evenness(GM.core.levelOf(a), GM.core.levelOf(b));
  ['fit', 'misfit', 'fitScale', 'counter', 'know'].forEach(k => assert.equal(plan[k], GM.data.PLAN_WEIGHTS[k]));
  assert.ok(Math.abs(plan.counters[0] - GM.data.COUNTERS['5-Out Pace']['Drop Coverage'] * even) < 1e-9);
  [...plan.offense, ...plan.defense].forEach(s => assert.ok(Number.isFinite(s.level), s.name));
  teams.forEach(t => assert.ok(Number.isFinite(t.balance)));
});

test('a philosophy leaves sets, tempo and match plan alone, and can be edited', () => {
  const fs = require('node:fs');
  const path = require('node:path');
  const vm = require('node:vm');
  const GM = loadGame();
  GM.ui = { ...(GM.ui || {}), renderAll() {}, showToast() {} };
  ['src/ui/planChoices.js', 'src/ui/actions.js'].forEach(file => {
    vm.runInContext(fs.readFileSync(path.join(__dirname, '..', file), 'utf8'), GM.testWindow, { filename: file });
  });
  const ut = GM.core.getUserTeam();
  ['bad', undefined].forEach(v => assert.equal(GM.core.tempoOf(v).pace, 100));
  assert.equal(GM.core.tempoOf('105').pace, 105);
  const rest = () => JSON.stringify([ut.tactics.offense, ut.tactics.defense, ut.tactics.pace, ut.tactics.matchPlan]);
  const before = rest();
  const html = tactics => GM.ui.planStyles(tactics, id => `data-id="${id}"`, id => v => `data-habit="${id}:${v}"`);

  GM.data.PHILOSOPHIES.forEach(phil => {
    GM.actions.setPhilosophy(phil.id);
    assert.equal(rest(), before, phil.label);
    assert.deepEqual({ ...GM.core.habitsOf(ut.tactics) }, { ...phil.habits }, phil.label);
    const flat = { philosophy: phil.id, ...GM.core.habitsOf(ut.tactics) };
    [ut.tactics, flat].forEach(t => {
      assert.match(html(t), new RegExp(`data-id="${phil.id}" class="on"`));
      assert.doesNotMatch(html(t), /edited/);
    });
  });

  GM.actions.setPhilosophy('grit');
  GM.actions.setHabit('risk', 1);
  assert.deepEqual({ ...GM.core.habitsOf(ut.tactics) }, { shot: 1, ball: 0, look: -1, star: 0, risk: 1 });
  assert.match(html(ut.tactics), /edited/);
  const fixture = GM.sim.nextUserMatch(GM.core.getState());
  const m = GM.match.createMatch({ ...fixture, userTeamId: ut.id });
  assert.equal(m.sides[m.userSide].tactics.risk, 1);
  m.setTactic('risk', '-1');
  assert.equal(m.sides[m.userSide].tactics.risk, -1);
  const { teams } = GM.match.createSpec({ ...fixture, userTeamId: ut.id });
  assert.equal(teams.find(t => t.id === ut.id).tactics.risk, 1);
});

test('tactics for the next games give the usual plan back', () => {
  const GM = loadGame();
  const { tactics } = GM.core.getUserTeam();
  const usual = JSON.stringify([tactics.offense, tactics.pace, tactics.matchPlan, tactics.philosophy, tactics.habits]);
  const now = () => JSON.stringify([tactics.offense, tactics.pace, tactics.matchPlan, tactics.philosophy, tactics.habits]);
  GM.core.planFor(tactics, 2);
  Object.assign(tactics, { offense: 'Horns Flare', pace: 110, habits: { shot: -1 } });
  tactics.matchPlan.crashBoards = 'Crash';
  const changed = now();
  const play = () => {
    const next = GM.sim.nextUserMatch(GM.core.getState());
    GM.sim.simGamePair(next.homeId, next.awayId);
  };
  play();
  assert.equal(now(), changed);
  assert.equal(tactics.short.left, 1);
  play();
  assert.equal(now(), usual);
  assert.equal(tactics.short, undefined);
});
