'use strict';

const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');

/** The live model with the page, the studio and the clock played by stand-ins. */
async function open({ noCard }) {
  const shots = [], signs = {}, page = { hidden: false, focused: true, hasFocus: () => page.focused, getElementById: () => null, body: {} };
  let next = null, nap = null, now = 1000;
  const canvas = {
    clientWidth: 600, clientHeight: 700, width: 300, height: 150, isConnected: true, offsetParent: {}, addEventListener() {},
    getContext: () => ({ clearRect() {}, drawImage() {} })
  };
  const box = { isConnected: true, querySelector: () => canvas, closest: s => (s.includes('#front') ? {} : null), classList: { add() {} } };
  const framing = { centre: [0, 1, 0], tall: 1 };
  const GM = {
    core: { appearanceOf: () => ({}) },
    figure: {
      noCard, load: async () => ({}), openWardrobe: async () => true, create: () => ({ dispose() {} }), kitFor: () => ({}), ready: async () => {},
      framing: () => framing, stand() {}, shoot: (figure, w, h) => { shots.push(w / h); return { canvas: {}, top: 0 }; }
    }
  };
  const window = { GM, devicePixelRatio: 1, addEventListener: (sign, f) => { signs[sign] = f; } };
  const code = fs.readFileSync(path.join(__dirname, '../src/figure/liveView.js'), 'utf8');
  new Function('window', 'document', 'matchMedia', 'requestAnimationFrame', 'cancelAnimationFrame', 'setTimeout', 'clearTimeout', 'performance', 'MutationObserver', code)(
    window, page, () => ({ matches: false }), f => { next = f; return 1; }, () => {},
    (f, ms) => { nap = { f, at: now + ms }; return 1; }, () => { nap = null; }, { now: () => now }, class { observe() {} });
  GM.figure.watchStages();
  const man = await GM.figure.standIn(box, { id: 'coach', age: 40, isCoach: true }, 'full');
  await new Promise(r => setImmediate(r));
  const run = ms => {
    for (const end = now + ms; now < end;) {
      now += 16;
      if (nap && now >= nap.at) nap.f();
      const f = next;
      next = null;
      if (f) f(now);
    }
  };
  return { canvas, man, shots, run, page, signs };
}

const shape = c => (c.width / c.height).toFixed(2);

test('a model that holds still is drawn again when the window goes to full screen', async () => {
  for (const noCard of [true, false]) {
    const { canvas, man, shots, run } = await open({ noCard });
    man.still = true;
    run(100);
    const before = shots.length;
    assert.strictEqual(shape(canvas), '0.86');
    run(1000);
    assert.strictEqual(shots.length, before, 'it rests while nothing changes');
    Object.assign(canvas, { clientWidth: 1300, clientHeight: 900 });
    run(400);
    assert.strictEqual(shape(canvas), '1.44', 'the picture has the shape of its box');
    assert.strictEqual(shots.at(-1).toFixed(2), '1.44', 'and was drawn in that shape');
    const after = shots.length;
    run(1000);
    assert.strictEqual(shots.length, after, 'then it rests again');
  }
});

test('without a graphics card it waits until the window has settled', async () => {
  const { canvas, shots, run } = await open({ noCard: true });
  run(100);
  const before = shots.length;
  for (let i = 1; i <= 10; i++) {
    canvas.clientWidth += 40;
    run(32);
  }
  assert.strictEqual(shots.length, before);
  run(300);
  assert.strictEqual(shots.length, before + 1);
});

test('it rests after 15 seconds without input or without focus, and wakes again', async () => {
  const { canvas, man, shots, run, page, signs } = await open({ noCard: false });
  const drawn = ms => { const n = shots.length; run(ms); return shots.length - n; };
  signs.pointermove();
  assert.ok(drawn(10000) > 150, 'it breathes');
  run(6000);
  assert.strictEqual(drawn(20000), 0, 'nothing is drawn at rest');
  Object.assign(canvas, { clientWidth: 1300, clientHeight: 900 });
  assert.strictEqual(drawn(1000), 1, 'one picture for full screen');
  assert.strictEqual(shape(canvas), '1.44');
  signs.pointermove();
  assert.ok(drawn(1000) > 15, 'input wakes it');
  page.focused = false;
  run(100);
  assert.strictEqual(drawn(5000), 0, 'it rests behind another window');
  page.focused = true;
  signs.focus();
  assert.ok(drawn(1000) > 15, 'focus wakes it');
  assert.deepStrictEqual([man.still, man.detail, man.slow], [false, 1, 0], 'rests do not count as a slow computer');
});
