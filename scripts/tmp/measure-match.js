'use strict';
// Temporary: why the first match on a Windows PC loads slowly. node measure-match.js <exe> <label> <plain|timed> [flags]
const path = require('path');
const { _electron } = require('playwright-core');
const [program, label, mode, ...flags] = process.argv.slice(2);
const pause = ms => new Promise(r => setTimeout(r, ms));

function spy(timed) {
  if (!location.protocol.startsWith('bm-match')) return;
  const p = WebGL2RenderingContext.prototype;
  const began = performance.now();
  const at = () => Math.round(performance.now() - began);
  const log = window.__log = { calls: {}, slow: [], gaps: [], links: 0, linkMs: 0, firstDraws: 0, firstDrawMs: 0, slowSteps: [] };
  const px = new Uint8Array(4);
  const { readPixels, getProgramParameter } = p;
  const settle = gl => { const fb = gl.getParameter(gl.READ_FRAMEBUFFER_BINDING); gl.bindFramebuffer(gl.READ_FRAMEBUFFER, null); readPixels.call(gl, 0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, px); gl.bindFramebuffer(gl.READ_FRAMEBUFFER, fb); };
  const step = (what, ms) => { if (ms > 100) log.slowSteps.push([at(), what, Math.round(ms)]); };
  let current = null; const drawn = new Set();
  for (const name of Object.getOwnPropertyNames(p)) {
    const d = Object.getOwnPropertyDescriptor(p, name);
    if (typeof d.value !== 'function') continue;
    const real = d.value;
    p[name] = function (...args) {
      if (timed && name === 'linkProgram') {
        settle(this);
        const t = performance.now(); real.apply(this, args); getProgramParameter.call(this, args[0], this.LINK_STATUS);
        const ms = performance.now() - t; log.links++; log.linkMs += ms; step('link', ms); return;
      }
      if (name === 'useProgram') current = args[0];
      if (timed && name.startsWith('draw') && name !== 'drawBuffers' && current && !drawn.has(current)) {
        drawn.add(current); settle(this);
        const t = performance.now(); const r = real.apply(this, args); settle(this);
        const ms = performance.now() - t; log.firstDraws++; log.firstDrawMs += ms; step('first draw', ms); return r;
      }
      const t = performance.now(); const r = real.apply(this, args); const ms = performance.now() - t;
      log.calls[name] = (log.calls[name] || 0) + ms;
      if (ms > 100) log.slow.push([at(), name, Math.round(ms)]);
      return r;
    };
  }
  let last = performance.now();
  const beat = () => { const now = performance.now(); if (now - last > 400) log.gaps.push([Math.round(last - began), Math.round(now - last)]); last = now; setTimeout(beat, 20); };
  beat();
}

(async () => {
  const app = await _electron.launch({ executablePath: path.resolve(program), args: process.platform === 'linux' ? ['--no-sandbox', ...flags] : flags });
  await app.context().addInitScript(spy, mode === 'timed');
  const page = await app.firstWindow();
  await page.waitForSelector('.page-head h2', { timeout: 60000 });
  await page.evaluate(() => {
    window.__steps = []; window.__t = performance.now();
    addEventListener('message', e => { const m = e.data && e.data.bm; if (typeof m === 'string') { let j; try { j = JSON.parse(m); } catch { return; } const n = j.type + (j.progress !== undefined ? ':' + j.progress.toFixed(2) : ''); if (window.__steps.length < 40 && !window.__steps.some(s => s[1] === n)) window.__steps.push([Math.round(performance.now() - window.__t), n]); } });
    while (!GM.sim.nextUserMatch(GM.core.getState())) GM.actions.advanceDay();
    GM.actions.closeModal(); GM.actions.openMatch();
  });
  const began = Date.now(); const out = { label, mode };
  try { await page.waitForFunction(() => !GM.ui.matchView.session.unity || GM.ui.matchView.session.loaded === 1, null, { timeout: 90000, polling: 200 }); } catch (e) { out.error = String(e).slice(0, 120); }
  out.loaded = (Date.now() - began) / 1000;
  await pause(3000);
  out.steps = await page.evaluate(() => window.__steps);
  const frame = page.frames().find(f => f.url().startsWith('bm-match'));
  const log = frame && await Promise.race([frame.evaluate(() => window.__log), pause(30000).then(() => null)]);
  if (log) { log.calls = Object.entries(log.calls).filter(c => c[1] > 20).sort((a, b) => b[1] - a[1]).slice(0, 8).map(([n, ms]) => [n, Math.round(ms)]); log.slow = log.slow.slice(0, 25); log.gaps = log.gaps.slice(0, 25); }
  console.log('MEASURED', JSON.stringify({ ...out, log }));
  await Promise.race([app.close(), pause(10000)]);
  process.exit(0);
})().catch(err => { console.log('MEASURED', label, String(err)); process.exit(1); });
