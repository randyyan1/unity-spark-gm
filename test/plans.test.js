'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const loadGame = require('./loadGame');

test('jobs always share out exactly 240 minutes', () => {
  const GM = loadGame();
  const ids = GM.data.MINUTE_ROLES.map(r => r.id);
  for (const size of [6, 8, 10, 13]) {
    for (let shift = 0; shift < ids.length; shift++) {
      const jobs = Object.fromEntries(Array.from({ length: size }, (_, i) => [`p${i}`, i < 6 ? ids[(i + shift) % 5] : ids[(i + shift) % ids.length]]));
      const rows = GM.core.shareMinutes(jobs);
      assert.equal(rows.reduce((s, r) => s + r.minutes, 0), 240);
      rows.forEach(r => assert.ok(r.minutes >= 0 && r.minutes <= 42));
    }
  }
});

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
