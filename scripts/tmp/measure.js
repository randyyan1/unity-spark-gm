// node measure.js <playwright-core path> <electron exe> [args...]
const [pw, exe, ...args] = process.argv.slice(2);
const { _electron } = require(pw);
(async () => {
  const t0 = Date.now(); const at = () => ((Date.now() - t0) / 1000).toFixed(1);
  const app = await _electron.launch({ executablePath: exe, args, timeout: 60000 });
  const page = await app.firstWindow();
  page.on('console', m => console.log(at(), 'console', m.type(), m.text().slice(0, 300)));
  page.on('pageerror', e => console.log(at(), 'pageerror', String(e).slice(0, 300)));
  console.log(at(), 'window');
  // Again from cold, timing every graphics call that holds up the page.
  await app.context().addInitScript(() => {
    const slow = window.__slow = []; const names = [];
    const sum = window.__sum = {};
    const targets = [];
    for (const k of Object.getOwnPropertyNames(WebGL2RenderingContext.prototype)) targets.push([WebGL2RenderingContext.prototype, k]);
    targets.push([CanvasRenderingContext2D.prototype, 'drawImage'], [HTMLCanvasElement.prototype, 'getContext']);
    const toBlob = HTMLCanvasElement.prototype.toBlob;
    HTMLCanvasElement.prototype.toBlob = function (done, ...rest) { const t = performance.now(); return toBlob.call(this, b => { sum.toBlobWait = (sum.toBlobWait || 0) + performance.now() - t; done(b); }, ...rest); };
    let last = performance.now(); window.__stalls = [];
    setInterval(() => { const now = performance.now(); if (now - last > 500) window.__stalls.push([Math.round(last), Math.round(now - last)]); last = now; }, 50);
    for (const [proto, k] of targets) {
      const d = Object.getOwnPropertyDescriptor(proto, k);
      if (typeof d.value !== 'function') continue;
      proto[k] = function (...a) {
        const t = performance.now(); const r = d.value.apply(this, a); const ms = performance.now() - t;
        sum[k] = (sum[k] || 0) + ms;
        if (ms > 40) slow.push([k, Math.round(t), Math.round(ms)]);
        return r;
      };
    }
  });
  const t1 = Date.now();
  await page.reload({ waitUntil: 'commit' });
  await page.waitForFunction(() => document.querySelectorAll('.figure-stage.ready').length > 0, null, { timeout: 150000 }).catch(() => console.log('no live models after reload'));
  console.log('reload to live', Date.now() - t1, JSON.stringify(await page.evaluate(() => ({ gpu: (() => { const gl = document.createElement('canvas').getContext('webgl2'); return gl.getParameter(gl.getExtension('WEBGL_debug_renderer_info').UNMASKED_RENDERER_WEBGL) + ' parallel ' + !!gl.getExtension('KHR_parallel_shader_compile'); })(), totals: Object.entries(window.__sum).map(([k, v]) => [k, Math.round(v)]).filter(e => e[1] > 100).sort((a, b) => b[1] - a[1]), stalls: window.__stalls, slow: window.__slow.slice(0, 40) }))));
  await app.close();
})().catch(e => { console.log(String(e)); process.exit(1); });
