'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const loadGame = require('../test/loadGame');

test('players do not talk the coach round in circles about the set', () => {
  const GM = loadGame();
  const state = GM.core.getState();
  let ideas = 0;
  for (let game = 0; game < 12; game++) {
    const m = GM.match.createMatch({ ...GM.sim.nextUserMatch(state), userTeamId: state.userTeamId, seed: 100 + game });
    m.autoCoach = true;
    const us = m.sides[m.userSide];
    const defenses = new Set();
    const left = new Set();
    while (!m.over) {
      m.nextPossession();
      const before = us.tactics.offense;
      const { asked } = GM.match.questions(m);
      // Drawing the huddle again shows the same questions.
      assert.deepEqual(GM.match.questions(m).asked.map(q => q.text), asked.map(q => q.text));
      asked.filter(q => q.topic === 'counter-set').forEach(q => {
        ideas++;
        assert.ok(!defenses.has(q.about), `asked twice against ${q.about}`);
        defenses.add(q.about);
        const next = q.options[0].orders[0][2];
        assert.ok(!left.has(next), `back to ${next}`);
        left.add(before);
        GM.match.answerQuestion(m, q, 'switch');
        assert.equal(us.tactics.offense, next);
      });
    }
  }
  assert.ok(ideas > 0, 'nobody ever brought up a set');
});
