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
  await page.waitForSelector('.page-head h2', { timeout: 280000 }).then(() => console.log(at(), 'home'), e => console.log(at(), 'no home'));
  await page.waitForFunction(() => document.querySelectorAll('.figure-stage.ready').length > 0, null, { timeout: 200000 }).then(() => console.log(at(), 'live models'), () => console.log(at(), 'no live models'));
  console.log(at(), JSON.stringify(await page.evaluate(() => {
    const gl = document.createElement('canvas').getContext('webgl2'); const d = gl && gl.getExtension('WEBGL_debug_renderer_info');
    return { gpu: gl && gl.getParameter(d.UNMASKED_RENDERER_WEBGL), parallel: !!(gl && gl.getExtension('KHR_parallel_shader_compile')), cores: navigator.hardwareConcurrency, left: GM.figure.photosLeft(),
      long: performance.getEntriesByType('longtask').length, nav: performance.getEntriesByType('navigation')[0].domContentLoadedEventEnd | 0 };
  })));
  // Again from cold, timing every graphics call that holds up the page.
  await app.context().addInitScript(() => {
    const slow = window.__slow = []; const names = [];
    for (const k of Object.getOwnPropertyNames(WebGL2RenderingContext.prototype)) {
      const d = Object.getOwnPropertyDescriptor(WebGL2RenderingContext.prototype, k);
      if (typeof d.value !== 'function') continue;
      WebGL2RenderingContext.prototype[k] = function (...a) {
        const t = performance.now(); const r = d.value.apply(this, a); const ms = performance.now() - t;
        if (ms > 40) slow.push([k, Math.round(t), Math.round(ms)]);
        return r;
      };
    }
  });
  const t1 = Date.now();
  await page.reload({ waitUntil: 'commit' });
  await page.waitForFunction(() => document.querySelectorAll('.figure-stage.ready').length > 0, null, { timeout: 150000 }).catch(() => console.log('no live models after reload'));
  console.log('reload to live', Date.now() - t1, JSON.stringify(await page.evaluate(() => window.__slow.slice(0, 60))));
  await app.close();
})().catch(e => { console.log(String(e)); process.exit(1); });
