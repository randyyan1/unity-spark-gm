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

test('dialogueEngine expands pool massively with zero leftover tokens and anti-repetition', () => {
  const GM = loadGame();
  assert.ok(GM.dialogueEngine, 'dialogueEngine missing');
  assert.ok(GM.data.DIALOGUE_BANK, 'DIALOGUE_BANK missing');

  const count = GM.dialogueEngine.poolCount();
  assert.ok(count >= 5000, `expected >= 5000 dialogue combinations, got ${count}`);

  const noTokens = (str, label) => {
    assert.equal(typeof str, 'string', `${label} not a string`);
    assert.ok(str.trim().length > 0, `${label} empty`);
    assert.ok(!/\{[a-zA-Z_]+\}/.test(str), `unreplaced token in ${label}: ${str}`);
  };

  // Anti-repetition across consecutive composed lines.
  GM.dialogueEngine.resetMemory();
  const seen = new Set();
  for (let i = 0; i < 8; i++) {
    const line = GM.dialogueEngine.compose('confident', { team: 'Toronto', opp: 'Boston', player: 'Cole' }, { channel: 'test' });
    noTokens(line, `press.confident[${i}]`);
    seen.add(line);
  }
  assert.equal(seen.size, 8, 'expected 8 distinct consecutive composed press lines');

  // Check all press tones & sub-tones.
  for (const tone of ['confident', 'calm', 'accountable', 'demanding', 'evasive', 'tactical', 'shield', 'witty', 'fiery', 'analytical']) {
    noTokens(GM.dialogueEngine.compose(tone, { team: 'Metro', opp: 'Rivals', player: 'Jordan' }), `compose:${tone}`);
  }

  // Check shouts, talks, concerns, meetings, contract lines, and pitches.
  for (const shout of ['encourage', 'demand', 'calm', 'praise', 'focus', 'push', 'share', 'fire']) {
    const s = GM.dialogueEngine.shoutLine(shout, true, 'Metro');
    noTokens(s.call, `shout.call:${shout}`);
    noTokens(s.reaction, `shout.reaction:${shout}`);
  }
  noTokens(GM.dialogueEngine.talkOutcome('Marcus Cole', false, true), 'talkOutcome soft good');
  noTokens(GM.dialogueEngine.talkOutcome('Marcus Cole', true, false), 'talkOutcome harsh bad');
  for (const ch of ['promise', 'explain', 'reassure', 'challenge', 'tactical_role', 'list', 'dismiss']) {
    noTokens(GM.dialogueEngine.concernLine(ch, 'Marcus Cole', true), `concern:${ch}:true`);
    noTokens(GM.dialogueEngine.concernLine(ch, 'Marcus Cole', false), `concern:${ch}:false`);
  }
  for (const mt of ['praise', 'demand', 'relax', 'focus', 'defense', 'unselfish', 'reset', 'championship']) {
    noTokens(GM.dialogueEngine.meetingLine(mt, true), `meeting:${mt}:true`);
    noTokens(GM.dialogueEngine.meetingLine(mt, false), `meeting:${mt}:false`);
  }
  for (const pid of ['winning', 'role', 'legacy', 'city']) {
    const p = GM.dialogueEngine.contractPitch(pid, { first: 'Marcus' });
    assert.ok(p, `missing contract pitch ${pid}`);
    noTokens(p.gm, `pitch.gm:${pid}`);
    noTokens(p.agent, `pitch.agent:${pid}`);
  }
  for (const kind of ['hello', 'cares', 'ask', 'close', 'low', 'role', 'walk', 'signed', 'welcome']) {
    const line = GM.core.contractLine(kind, { first: 'Marcus', cares: 'winning', money: '$22M', years: '4 years', role: 'starter', tie: 'loves the staff' }, `test:${kind}`);
    noTokens(line, `contractLine:${kind}`);
  }
});

test('press, TV, talks, shouts, huddle topics, and asks expose expanded options cleanly', () => {
  const GM = loadGame();
  const state = GM.core.getState();

  assert.equal(Object.keys(GM.data.TALK_TOPICS).length, 24);
  assert.equal(Object.keys(GM.data.TALK_TONES).length, 6);
  assert.equal(Object.keys(GM.match.SHOUTS).length, 8);

  // Press conference exposes 7 answers + sub-tone answering + cycleAnswers.
  const conf = GM.interviews.startConference('general');
  assert.ok(conf.questions.length > 0);
  const prQ = conf.questions.find(q => !q.player);
  assert.ok(prQ, 'expected coach question');
  assert.equal(prQ.answers.length, 7);
  const beforeTexts = prQ.answers.map(a => a.text).join('|');
  GM.interviews.cycleAnswers(prQ, 1, false);
  assert.equal(prQ.answers.length, 7);
  assert.notEqual(prQ.answers.map(a => a.text).join('|'), beforeTexts, 'cycleAnswers should refresh press text');
  const subAns = prQ.answers.find(a => a.sub);
  assert.ok(subAns, 'expected rotating sub-tone press answer');
  const prEntry = GM.interviews.answerQuestion(conf, subAns.id, { save: false });
  assert.ok(prEntry && prEntry.answer, 'sub-tone press answer should resolve cleanly');

  // TV interview exposes 6 answers.
  const tvMatch = GM.match.createMatch(state.userTeamId, state.teams.find(t => t.id !== state.userTeamId).id);
  const tvConf = GM.interviews.startTv('tvPre', tvMatch);
  const tvQ = tvConf.questions.find(q => !q.player);
  if (tvQ) assert.equal(tvQ.answers.length, 6);

  // Speech expansion exposes 8 opening options & cycles cleanly.
  const talk = GM.match.openTalk(tvMatch, 'pre');
  assert.equal(talk.step.id, 'open');
  assert.equal(talk.step.options.length, 8);
  const spBefore = talk.step.options[0].label;
  GM.match.cycleSpeechOptions(talk);
  assert.equal(talk.step.options.length, 8);
  assert.notEqual(talk.step.options[0].label, spBefore);

  // questions.js source contains at least 20 topics.
  const qSrc = fs.readFileSync(path.join(ROOT, 'src/match/questions.js'), 'utf8');
  const topicCount = (qSrc.match(/^\s{6}topic:/gm) || []).length;
  assert.ok(topicCount >= 20, `expected >= 20 huddle topics, got ${topicCount}`);

  // asks.js handles all 8 meeting themes and 7 concern choices without throwing.
  const team = GM.core.getUserTeam();
  const player = GM.core.getTeamPlayers(team.id, 'NBA')[0];
  state.concerns = [{ id: 'c_test', playerId: player.id, kind: 'minutes', status: 'open' }];
  GM.actions = GM.actions || {};
  GM.actions.holdTeamMeeting = () => ({ ok: true });
  GM.actions.answerConcern = () => ({ ok: true });
  GM.ui = Object.assign(GM.ui || {}, { confirmLevel: () => 'all', confirm() {}, waitingChanges: () => [] });
  if (!GM.testWindow.document) GM.testWindow.document = { activeElement: null };
  runScript(GM, 'src/ui/asks.js');
  for (const tone of ['demand', 'praise', 'relax', 'focus', 'defense', 'unselfish', 'reset', 'championship']) {
    assert.doesNotThrow(() => GM.actions.holdTeamMeeting(tone), `holdTeamMeeting(${tone}) threw`);
  }
  for (const ch of ['promise', 'explain', 'reassure', 'challenge', 'tactical_role', 'list', 'dismiss']) {
    assert.doesNotThrow(() => GM.actions.answerConcern('c_test', ch), `answerConcern(${ch}) threw`);
  }
  const asksSrc = fs.readFileSync(path.join(ROOT, 'src/ui/asks.js'), 'utf8');
  for (const key of ['focus:', 'defense:', 'unselfish:', 'reset:', 'championship:', 'reassure:', 'challenge:', 'tactical_role:']) {
    assert.ok(asksSrc.includes(key), `asks.js missing ${key}`);
  }
});

test('pregameKit produces varied off-court interview outfits and never returns game uniforms', () => {
  const GM = loadGame();
  runScript(GM, 'src/figure/figure.js');
  const team = GM.core.getUserTeam();
  const roster = GM.core.getTeamPlayers(team.id, 'NBA');
  assert.ok(roster.length >= 6);

  const types = new Set();
  let sawCasualShoes = false;
  for (const p of roster) {
    const kit = GM.figure.pregameKit(p, team.id);
    assert.ok(kit && kit.outfit, `missing outfit on ${p.name}`);
    assert.ok(['suit', 'zip', 'crew', 'track', 'polo', 'shirt'].includes(kit.outfit.type), `unexpected outfit type ${kit.outfit.type}`);
    assert.equal(kit.collar, undefined, 'pregameKit should not return a jersey collar');
    assert.equal(kit.number, undefined, 'pregameKit should not return a jersey number');
    types.add(kit.outfit.type);
    if (kit.outfit.casualShoes) sawCasualShoes = true;
  }
  assert.ok(types.size >= 3, `expected varied outfit types, got ${[...types].join(', ')}`);
  assert.ok(sawCasualShoes, 'expected at least one casual outfit keeping sneakers');
});

test('hands.js exposes expressive shapes and animates safely across moods without NaNs', () => {
  const GM = loadGame();
  runScript(GM, 'src/figure/hands.js');
  assert.ok(GM.figure.HAND_SHAPES, 'HAND_SHAPES missing');
  for (const k of ['open', 'point', 'wave', 'sign', 'fist']) {
    assert.ok(GM.figure.HAND_SHAPES[k], `missing hand shape ${k}`);
  }

  const fakeBone = () => ({
    q: { x: 0, y: 0, z: 0 },
    quaternion: { identity() { this.x = 0; this.y = 0; this.z = 0; } },
    rotateX(v) { assert.ok(Number.isFinite(v)); this.q.x += v; },
    rotateZ(v) { assert.ok(Number.isFinite(v)); this.q.z += v; },
    updateMatrixWorld() {}
  });
  const fig = {
    look: { key: 'test_player' },
    root: { traverse() {} },
    at: { HandL: [0, 0, 0], FingersL: [0, 0.1, 0], HandR: [0, 0, 0], FingersR: [0, 0.1, 0] },
    bones: { HandL: fakeBone(), FingersL: fakeBone(), HandR: fakeBone(), FingersR: fakeBone() }
  };
  for (const mood of ['idle', 'talk', 'table', 'wave', 'sign', 'point']) {
    for (let t = 0; t <= 4; t += 0.5) {
      GM.figure.animateHands(fig, t, mood);
      assert.ok(Number.isFinite(fig.bones.HandL.q.x) && Number.isFinite(fig.bones.HandR.q.z));
    }
  }
});

test('arrivalCutscene builds 4 non-static cameras, pregame players with 4-phase choreography, and disposes safely', () => {
  const GM = loadGame();
  runScript(GM, 'src/figure/arrivalCutscene.js');
  const ac = GM.figure.arrivalCutscene;
  assert.ok(ac && ac.buildPlan && ac.mount, 'arrivalCutscene missing');

  const team = GM.core.getUserTeam();
  const plan = ac.buildPlan({ teamId: team.id });
  assert.equal(plan.cameras.length, 4);
  for (const cam of plan.cameras) {
    assert.ok(cam.durationSec >= 4, `short camera duration on ${cam.id}`);
    const move = Math.hypot(
      cam.endPos[0] - cam.startPos[0],
      cam.endPos[1] - cam.startPos[1],
      cam.endPos[2] - cam.startPos[2]
    );
    assert.ok(move > 1.5, `camera ${cam.id} appears static (${move})`);
  }

  assert.ok(plan.players.length >= 5 && plan.players.length <= 6);
  for (const p of plan.players) {
    assert.ok(p.outfit && p.outfit.type, `missing pregame outfit on arrival player ${p.name}`);
    assert.equal(p.phases.map(x => x.name).join(','), 'bus_exit,walk,autograph,tunnel_enter');
  }

  // Headless mount with null container is safe and disposable.
  const handle = ac.mount(null, { teamId: team.id });
  assert.ok(handle && handle.plan);
  assert.doesNotThrow(() => handle.setProgress(50, 'Opening arena…'));
  assert.doesNotThrow(() => handle.dispose());
});
