'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const loadGame = require('../test/loadGame');
const wordsOf = require('../scripts/commentary/list-words');

/** What the announcers have recordings of, from the file the game ships. */
function recorded() {
  const data = fs.readFileSync(path.join(__dirname, '..', 'data', 'voices', 'announcers.bin'));
  return JSON.parse(data.subarray(8, 8 + data.readUInt32LE(4)).toString('utf8'));
}
const clips = recorded();
const has = (who, words) => !!clips[who][words];
const spoken = call => call.pieces.join(' ');

function newBooth(GM, seed, options = {}) {
  const match = GM.match.createMatch({ homeId: 'BOS', awayId: 'LAL', userTeamId: 'BOS', seed });
  match.autoCoach = true;
  return { match, booth: GM.match.createBooth({ match, has, ...options }) };
}

test('every word the announcers can say has been recorded', () => {
  const missing = Object.entries(wordsOf(loadGame())).flatMap(([who, words]) => words.filter(([text]) => !has(who, text)).map(([text]) => `${who}: ${text}`));
  assert.deepEqual(missing.slice(0, 10), [], 'make the voices again, see scripts/commentary/README.md');
});

test('whole games are called, with names and scores that fit the news', () => {
  const GM = loadGame();
  for (let seed = 1; seed <= 6; seed++) {
    const { match, booth } = newBooth(GM, seed);
    assert.ok(booth.welcome().length >= 3);
    let shown = match.events.length;
    let baskets = 0;
    let named = 0;
    while (!match.over) {
      match.nextPossession();
      const events = match.events.slice(shown);
      shown = match.events.length;
      events.forEach(e => booth.hear([e]).forEach((call, i) => {
        assert.ok(call.pieces.every(words => has(call.who, words)), spoken(call));
        if (e.type !== 'score' || i) return;
        baskets++;
        const { name } = match.sideOf(e.playerId).players[e.playerId];
        if (call.pieces.some(words => name.endsWith(words.slice(0, -1)))) named++;
      }));
      if (match.breakPending) assert.ok(booth.stop(match.breakPending.half ? 'half' : 'quarter', -1).length >= 2);
    }
    assert.ok(baskets > 50 && named === baskets, `${named} of ${baskets} baskets named the scorer`);
    assert.ok(booth.farewell().some(call => call.kind === 'goodnight'));
  }
});

test('the score is read out with the leader first and the right numbers', () => {
  const GM = loadGame();
  const { match, booth } = newBooth(GM, 3);
  match.sides[0].score = 98;
  match.sides[1].score = 104;
  match.q = 3;
  assert.equal(spoken(booth.stop('quarter', -1)[1]), 'Lakers, one oh 4, Celtics, 98.');
});

test('a player nobody recorded is left out rather than called by the wrong name', () => {
  const GM = loadGame();
  const { match, booth } = newBooth(GM, 4);
  const p = match.sides[0].players[match.sides[0].lineup[0]];
  p.name = 'Test Zzyzx';
  const calls = booth.hear([{ q: 1, clock: '10:00', type: 'score', text: 'Test Zzyzx hits the three. BOS 3-0 LAL.', hScore: 3, aScore: 0, teamId: 'BOS', playerId: p.id, pts: 3 }]);
  assert.ok(calls.every(call => call.kind !== 'three'));
});

test('a skipped quarter is not read out play by play', () => {
  const GM = loadGame();
  const { match, booth } = newBooth(GM, 5);
  const from = match.events.length;
  for (let i = 0; i < 25; i++) match.nextPossession();
  assert.equal(booth.hear(match.events.slice(from)).length, 0);
});

test('one voice at a time, big moments cut in, and late calls are dropped', () => {
  const GM = loadGame();
  let now = 0;
  let playing = null;
  const said = [];
  const queue = GM.match.createQueue((call, done) => {
    assert.equal(playing, null, 'two voices at once');
    playing = done;
    said.push(call.id);
    return () => { playing = null; };
  }, () => now);
  const end = () => { const done = playing; playing = null; done(); };
  const call = (id, rank, until = 2) => ({ id, rank, until });
  queue.say([call('miss', 1), call('chat', 0)]);
  queue.say([call('dunk', 2)]);
  end();
  assert.deepEqual(said, ['miss', 'dunk'], 'the chat belonged to an older play');
  queue.say([call('long', 1), call('stale', 1)]);
  now = 5;
  end();
  assert.deepEqual(said, ['miss', 'dunk', 'long']);
  assert.equal(queue.busy(), false);
  queue.say([call('last', 3)]);
  queue.hush();
  assert.equal(playing, null);
});
