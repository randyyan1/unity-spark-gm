'use strict';
// Temporary: where the time goes in the first frames of the Unity match.
const path = require('path');
const { _electron } = require('playwright-core');
const [program, label, quality, ...flags] = process.argv.slice(2);
const pause = ms => new Promise(r => setTimeout(r, ms));

function spy() {
  if (!location.protocol.startsWith('bm-match')) return;
  const p = WebGL2RenderingContext.prototype;
  const log = window.__log = { links: 0, linkMs: 0, slowestLink: 0, frames: [], big: [], began: performance.now() };
  const px = new Uint8Array(4);
  const read = p.readPixels, get = p.getProgramParameter, link = p.linkProgram;
  const settle = gl => { const fb = gl.getParameter(gl.READ_FRAMEBUFFER_BINDING); gl.bindFramebuffer(gl.READ_FRAMEBUFFER, null); read.call(gl, 0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, px); gl.bindFramebuffer(gl.READ_FRAMEBUFFER, fb); };
  let context = null, linkThisFrame = 0;
  p.linkProgram = function (program) {
    context = this;
    settle(this);
    const t = performance.now();
    link.call(this, program);
    get.call(this, program, this.LINK_STATUS);
    const ms = performance.now() - t;
    log.links++; log.linkMs += ms; linkThisFrame += ms; log.slowestLink = Math.max(log.slowestLink, ms);
  };
  const raf = window.requestAnimationFrame;
  window.requestAnimationFrame = cb => raf.call(window, t => {
    const a = performance.now();
    linkThisFrame = 0;
    cb(t);
    const b = performance.now();
    if (context) settle(context);
    const c = performance.now();
    log.frames.push([Math.round(a - log.began), Math.round(b - a), Math.round(c - b), Math.round(linkThisFrame)]);
  });
}

(async () => {
  const app = await _electron.launch({ executablePath: path.resolve(program), args: process.platform === 'linux' ? ['--no-sandbox', ...flags] : flags });
  await app.context().addInitScript(spy);
  const page = await app.firstWindow();
  await page.waitForSelector('.page-head h2', { timeout: 120000 });
  await page.evaluate(q => {
    localStorage.setItem('x', '1');
    while (!GM.sim.nextUserMatch(GM.core.getState())) GM.actions.advanceDay();
    GM.actions.closeModal(); GM.actions.openMatch();
    window.__q = q;
  }, quality);
  const began = Date.now();
  const out = { label, quality };
  const wait = fn => page.waitForFunction(fn, null, { timeout: 200000, polling: 500 });
  try {
    await wait(() => !GM.ui.matchView.session.unity || GM.ui.matchView.session.loaded === 1);
    out.loaded = (Date.now() - began) / 1000;
    if (quality !== 'auto') await page.evaluate(q => GM.ui.matchView.session.unity.send('quality', q), quality);
    await page.evaluate(() => GM.ui.matchView.run('tip'));
    await wait(() => GM.ui.matchView.session.match.clock < 720 || !GM.ui.matchView.session.unity);
    out.clockMoves = (Date.now() - began) / 1000;
    await pause(40000);
    out.after40 = await page.evaluate(() => GM.ui.matchView.session.playback.frame().clock);
  } catch (err) { out.error = String(err).slice(0, 200); }
  out.unity = await page.evaluate(() => !!(GM.ui.matchView.session && GM.ui.matchView.session.unity)).catch(String);
  const frame = page.frames().find(f => f.url().startsWith('bm-match'));
  if (frame) {
    const log = await Promise.race([frame.evaluate(() => ({ ...window.__log, size: [document.querySelector('canvas').width, document.querySelector('canvas').height] })), pause(60000).then(() => 'no answer')]);
    if (log.frames) { out.frames = log.frames.length; log.first = log.frames.slice(0, 25); log.last = log.frames.slice(-8); delete log.frames; }
    out.log = log;
  }
  console.log('MEASURED', JSON.stringify(out));
  await Promise.race([app.close(), pause(20000)]);
  process.exit(0);
})().catch(err => { console.log('MEASURED', label, String(err)); process.exit(1); });
