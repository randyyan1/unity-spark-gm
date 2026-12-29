'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const loadGame = require('./loadGame');

const ROOT = path.join(__dirname, '..');

function runScript(GM, relPath) {
  vm.runInContext(fs.readFileSync(path.join(ROOT, relPath), 'utf8'), GM.testWindow, { filename: relPath });
}

test('play catalog has 24 valid intricate plays and preserves classic IDs', () => {
  const GM = loadGame();
  const plays = GM.data.PLAYBOOK_PLAYS;
  const cats = new Set(GM.data.PLAYBOOK_CATEGORIES);
  const ids = Object.keys(plays);
  assert.equal(ids.length, 24);
  for (const classic of ['pnr', 'iso', 'post', 'three', 'cut']) {
    assert.ok(plays[classic], `missing classic play ${classic}`);
  }
  for (const id of ids) {
    const p = plays[id];
    assert.equal(p.id, id);
    assert.ok(p.label && p.short && p.hint && p.wants && p.engine, `missing metadata on ${id}`);
    assert.ok(cats.has(p.category), `invalid category ${p.category} on ${id}`);
    assert.equal(p.mix.length, 3);
    const sum = p.mix[0] + p.mix[1] + p.mix[2];
    assert.ok(Math.abs(sum - 1) < 0.001, `mix sum ${sum} on ${id}`);
    assert.equal(p.diagram.at.length, 5, `diagram.at length on ${id}`);
    assert.ok(Array.isArray(p.diagram.screens) && Array.isArray(p.diagram.cuts) && Array.isArray(p.diagram.passes));
  }
  for (const offense of Object.keys(GM.data.OFFENSE_NEEDS)) {
    assert.equal(GM.data.DEFAULT_PLAYBOOKS[offense].length, 6, `default playbook length for ${offense}`);
    for (const id of GM.data.DEFAULT_PLAYBOOKS[offense]) {
      assert.ok(plays[id], `default play ${id} exists for ${offense}`);
    }
  }
});

test('playbook management enforces bounds, reorder, and top-6 usage ranking', () => {
  const GM = loadGame();
  const team = GM.core.getUserTeam();
  team.tactics.playbook = [];
  team.tactics.playUsage = {};
  const seeded = GM.core.ensurePlaybook(team);
  assert.equal(seeded.length, 6);

  // Add plays up to MAX_PLAYBOOK (12)
  const extras = Object.keys(GM.data.PLAYBOOK_PLAYS).filter(id => !seeded.includes(id));
  for (let i = 0; i < 6; i++) {
    const res = GM.core.togglePlaybookPlay(team, extras[i]);
    assert.equal(res.ok, true);
    assert.equal(res.added, true);
  }
  assert.equal(team.tactics.playbook.length, 12);
  const fullRes = GM.core.togglePlaybookPlay(team, extras[6]);
  assert.equal(fullRes.ok, false);

  // Usage ranking surfaces most-used plays into top 6, breaking ties by playbook order
  const pickLateA = extras[4];
  const pickLateB = extras[5];
  GM.core.recordPlayUsage(team, pickLateB);
  GM.core.recordPlayUsage(team, pickLateB);
  GM.core.recordPlayUsage(team, pickLateB);
  GM.core.recordPlayUsage(team, pickLateA);
  const top6 = GM.core.matchPlaybook(team, 6);
  assert.equal(top6.length, 6);
  assert.equal(top6[0], pickLateB);
  assert.equal(top6[1], pickLateA);

  // Reordering works
  const firstBefore = team.tactics.playbook[0];
  const secondBefore = team.tactics.playbook[1];
  assert.equal(GM.core.movePlaybookPlay(team, secondBefore, -1), true);
  assert.equal(team.tactics.playbook[0], secondBefore);
  assert.equal(team.tactics.playbook[1], firstBefore);

  // Cannot remove last remaining play
  while (team.tactics.playbook.length > 1) {
    const last = team.tactics.playbook[team.tactics.playbook.length - 1];
    assert.equal(GM.core.togglePlaybookPlay(team, last).ok, true);
  }
  assert.equal(GM.core.togglePlaybookPlay(team, team.tactics.playbook[0]).ok, false);

  GM.core.resetPlaybook(team);
  assert.equal(team.tactics.playbook.length, 6);
  GM.core.resetPlaybookUsage(team);
  assert.equal(Object.keys(team.tactics.playUsage).length, 0);
});

test('match engine runs intricate playbook plays and matchSpec serializes playbook', () => {
  const GM = loadGame();
  const state = GM.core.getState();
  const team = GM.core.getUserTeam();
  const customBook = ['spain_pnr', 'elevator', 'hammer', 'chicago', 'horns_twist', 'high_low'];
  team.tactics.playbook = customBook.slice();
  team.tactics.playUsage = {};

  const fixture = GM.sim.nextUserMatch(state);
  const spec = GM.match.createSpec({ ...fixture, userTeamId: team.id, seed: 42 });
  const userSpec = spec.teams[spec.userSide];
  assert.deepEqual(Array.from(userSpec.tactics.playbook), customBook);

  const m = GM.match.createMatch({ ...fixture, userTeamId: team.id, seed: 42 });
  assert.ok(GM.match.PLAYS.spain_pnr && GM.match.PLAYS.elevator);

  const tested = ['spain_pnr', 'elevator', 'hammer', 'chicago', 'horns_twist', 'high_low', 'mismatch_hunt', 'ghost_screen'];
  for (const id of tested) {
    m.callPlay(id, null, false);
    assert.equal(m.sides[m.userSide].play.type, id);
    const rec = m.nextPossession();
    assert.ok(rec && rec.segments.length > 0, `possession resolved for ${id}`);
  }

  // Auto mode draws from team playbook
  const seen = new Set();
  for (let i = 0; i < 40 && !m.over; i++) {
    const rec = m.nextPossession();
    if (rec && rec.side === m.userSide) seen.add(rec.play);
  }
  assert.ok(customBook.some(id => seen.has(id)), `expected auto mode to draw from playbook, saw ${[...seen].join(',')}`);
});

test('Head-to-Head renders team OVR rating without removing existing markup', () => {
  const GM = loadGame();
  const state = GM.core.getState();
  const ut = GM.core.getUserTeam();
  const next = GM.sim.nextUserMatch(state);
  const home = next.homeId === ut.id;
  const opp = GM.core.getTeam(home ? next.awayId : next.homeId);

  GM.ui = GM.ui || {};
  GM.ui.clubVars = () => '';
  GM.ui.ovr = n => `<span class="ovr"><b>${n}</b></span>`;
  GM.ui.knownRating = p => p.overall;
  GM.ui.portrait = p => `<img alt="${p.name}">`;
  GM.ui.button = (l, oc, c) => `<button class="${c}" onclick="${oc}">${l}</button>`;
  GM.ui.select = () => '';
  GM.ui.empty = () => '';
  GM.ui.chipGLeague = () => '';
  GM.ui.row = () => '';
  GM.ui.tag = () => '';
  GM.ui.fanGlimpse = () => '';
  GM.ui.meter = () => '';
  GM.ui.statBand = () => '';
  GM.ui.money = () => '';
  GM.ui.tabBar = () => '';
  GM.ui.table = () => '';
  GM.ui.crest = () => '';
  GM.ui.margin = () => '';
  GM.ui.chipComp = () => '';
  GM.ui.moodTag = () => '';
  GM.ui.objectiveRow = () => '';
  GM.ui.playerCell = () => '';
  GM.ui.page = (t, s, tabs, body) => `<main>${tabs}${body}</main>`;
  GM.ui.tabs = () => '';
  GM.ui.card = (t, b, r) => `<section><h3>${t}</h3>${r || ''}${b}</section>`;
  GM.figure = { stage: p => `<div class="figure-stage" data-figure="${p.id}"></div>` };

  runScript(GM, 'src/ui/views/homeView.js');
  const html = GM.views.home();
  const topEight = id => Math.round(GM.core.avg([...GM.core.getTeamPlayers(id, 'NBA').map(p => p.overall), ...Array(8).fill(70)].sort((a, b) => b - a).slice(0, 8)));

  assert.ok(html.includes('class="mu-rating"'), 'homeView includes .mu-rating');
  assert.ok(html.includes(`<b>${topEight(ut.id)}</b>`), 'homeView shows user team rating');
  assert.ok(html.includes(`<b>${topEight(opp.id)}</b>`), 'homeView shows opp team rating');
  assert.ok(html.includes('class="mu-star"'), 'existing .mu-star preserved');
  assert.ok(html.includes('class="mu-bar"'), 'existing .mu-bar preserved');
  assert.ok(html.includes(`Team rating ${GM.core.avg([...GM.core.getTeamPlayers(ut.id, 'NBA').map(p => p.overall), ...Array(8).fill(70)].sort((a, b) => b - a).slice(0, 8)).toFixed(0)} against`), 'existing .mu-bar copy preserved');

  // Verify dayScreen duel rating
  GM.testWindow.document = { getElementById: () => null, createElement: () => ({ id: '', className: '', setAttribute() {}, addEventListener() {}, appendChild() {}, classList: { remove() {}, add() {} }, querySelectorAll: () => [] }), body: { appendChild() {} }, activeElement: null };
  GM.ui.loadBar = () => '';
  GM.ui.setLoadBar = () => {};
  GM.ui.crest = () => '';
  runScript(GM, 'src/ui/dayScreen.js');
  let captured = '';
  const origCreate = GM.testWindow.document.createElement;
  GM.testWindow.document.createElement = () => {
    const el = origCreate();
    Object.defineProperty(el, 'innerHTML', { get: () => captured, set: v => { captured = v; } });
    return el;
  };
  GM.ui.playDay({ day: 1, match: { ...next, hScore: 100, aScore: 95 }, results: [], lines: [] }, () => {});
  assert.ok(captured.includes('class="duel-rating"'), 'dayScreen includes .duel-rating');
  assert.ok(captured.includes(`<b>${topEight(ut.id)}</b>`) && captured.includes(`<b>${topEight(opp.id)}</b>`), 'dayScreen shows both team ratings');
  assert.ok(captured.includes('class="duel-side left'), 'existing duel-side preserved');
});

test('studio framing preserves visible height differences between guards and centers', () => {
  const GM = loadGame();
  const makeVec = (x, y, z) => ({
    x, y, z,
    setFromMatrixPosition(m) { this.x = m.x; this.y = m.y; this.z = m.z; return this; }
  });
  GM.testWindow.THREE = { Vector3: function () { return makeVec(0, 0, 0); } };
  runScript(GM, 'src/figure/studio.js');

  const visGuard = GM.figure.visualHeightCm(183);
  const visCenter = GM.figure.visualHeightCm(221);
  assert.ok(visCenter - visGuard > 50, `expected amplified spread > 50cm, got ${visCenter - visGuard}`);

  const mkFig = heightCm => {
    const vis = GM.figure.visualHeightCm(heightCm);
    const h = vis / 100;
    return {
      look: { heightCm },
      visualHeightCm: vis,
      bones: {
        Head: { matrixWorld: { x: 0, y: h * 0.88, z: 0 } },
        ArmL: { matrixWorld: { x: 0.22 * (h / 2), y: h * 0.72, z: 0 } },
        ArmR: { matrixWorld: { x: -0.22 * (h / 2), y: h * 0.72, z: 0 } }
      }
    };
  };
  const gFig = mkFig(183);
  const cFig = mkFig(221);

  const gFull = GM.figure.framing(gFig, 'full');
  const cFull = GM.figure.framing(cFig, 'full');
  assert.equal(gFull.tall, cFull.tall);
  assert.equal(gFull.tall, 2.52);
  assert.deepEqual(gFull.centre, cFull.centre);

  const gBust = GM.figure.framing(gFig, 'bust');
  const cBust = GM.figure.framing(cFig, 'bust');
  // Guard head sits noticeably lower in its bust viewport than center head
  const gHeadRel = (gFig.bones.Head.matrixWorld.y - gBust.centre[1]) / gBust.tall;
  const cHeadRel = (cFig.bones.Head.matrixWorld.y - cBust.centre[1]) / cBust.tall;
  assert.ok(cHeadRel > gHeadRel + 0.15, `expected center head higher in bust frame (${cHeadRel.toFixed(3)} vs ${gHeadRel.toFixed(3)})`);
});

test('tacticsView renders Playbook tab with diagrams and 6 in-game slots', () => {
  const GM = loadGame();
  const state = GM.core.getState();
  state.ui.tacTab = 'playbook';
  GM.ui = GM.ui || {};
  GM.ui.page = (t, s, tabs, body) => `<main>${tabs}${body}</main>`;
  GM.ui.tabs = (k, cur, items) => items.map(([id, l]) => `<button data-tab="${id}">${l}</button>`).join('');
  GM.ui.card = (t, b, r) => `<section><h3>${t}</h3>${r || ''}${b}</section>`;
  GM.ui.tabBar = () => '';
  runScript(GM, 'src/ui/views/tacticsView.js');

  const html = GM.views.tactics();
  assert.ok(html.includes('data-tab="playbook"'), 'Playbook tab present');
  assert.ok(html.includes('class="pb-diagram"'), 'SVG play diagrams rendered');
  assert.equal((html.match(/class="pb-slot on">In-Game #/g) || []).length >= 6, true, 'at least 6 active In-Game slots highlighted');
});
