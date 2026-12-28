'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const loadGame = require('./loadGame');

test('every philosophy is made of real choices', () => {
  const { data } = loadGame();
  data.PHILOSOPHIES.forEach(p => {
    assert.ok(data.OFFENSE_NEEDS[p.offense] && data.DEFENSE_NEEDS[p.defense], p.label);
    assert.ok(data.TEMPOS.some(t => t.pace === p.pace), p.label);
    assert.ok(data.THREE_VOLUME.includes(p.threeVolume) && data.DEF_INTENSITY.includes(p.defIntensity) && data.CRASH_BOARDS.includes(p.crashBoards), p.label);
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

test('selecting any philosophy still lets tempo change freely and matches both team and flat tactics', () => {
  const fs = require('node:fs');
  const path = require('node:path');
  const vm = require('node:vm');
  const GM = loadGame();
  GM.ui = { ...(GM.ui || {}), renderAll() {}, showToast() {} };
  ['src/ui/planChoices.js', 'src/ui/actions.js'].forEach(file => {
    vm.runInContext(fs.readFileSync(path.join(__dirname, '..', file), 'utf8'), GM.testWindow, { filename: file });
  });
  const ut = GM.core.getUserTeam();
  assert.equal(GM.core.tempoOf(undefined).pace, 100);
  assert.equal(GM.core.tempoOf('bad').pace, 100);
  assert.equal(GM.core.tempoOf('105').pace, 105);

  GM.data.PHILOSOPHIES.forEach(phil => {
    GM.actions.setPhilosophy(phil.id);
    assert.equal(ut.tactics.pace, phil.pace, phil.label);
    assert.equal(ut.tactics.matchPlan.threeVolume, phil.threeVolume, phil.label);
    const teamHtml = GM.ui.planStyles(ut.tactics, id => `data-id="${id}"`);
    const flatHtml = GM.ui.planStyles({ ...ut.tactics, ...ut.tactics.matchPlan }, id => `data-id="${id}"`);
    assert.match(teamHtml, new RegExp(`data-id="${phil.id}" class="on"`), `team match for ${phil.id}`);
    assert.match(flatHtml, new RegExp(`data-id="${phil.id}" class="on"`), `flat match for ${phil.id}`);

    GM.data.TEMPOS.forEach(t => {
      GM.actions.setPace(t.pace);
      assert.strictEqual(ut.tactics.pace, t.pace);
      assert.equal(GM.core.tempoOf(ut.tactics.pace).pace, t.pace);
      GM.actions.setTactic('pace', String(t.pace));
      assert.strictEqual(ut.tactics.pace, t.pace);
    });
  });
});

