// Draws the lettering of every club's uniform for the Unity match: unity/Assets/Match/Resources/kits.bytes.
// Each word, digit and letter is stored as the distance to its edge, so the match can draw it at any size and put a rim round
// it. Show/Kits.cs reads the file. Run it after a change to uniformData.js or uniform.js:   node scripts/build-kits.js
const fs = require('fs');
const path = require('path');
const { chromium } = require('playwright');

const ROOT = path.join(__dirname, '..');
const RANGE = 0.15; // how far from the edge the distance is kept, in letter heights

(async () => {
  const browser = await chromium.launch();
  const page = await browser.newPage();
  const css = fs.readFileSync(path.join(ROOT, 'styles/fonts.css'), 'utf8').replace(/url\((['"]?)(?!data:)([^)'"]+)\1\)/g, (_, q, file) => `url(data:font/woff2;base64,${fs.readFileSync(path.join(ROOT, 'styles', file)).toString('base64')})`);
  await page.setContent(`<style>${css}</style>`);
  for (const file of ['data/uniformData.js', 'figure/uniform.js']) await page.addScriptTag({ path: path.join(ROOT, 'src', file) });
  const items = await page.evaluate(async range => {
    const { FONTS, lettering, letter, numbersOf, stroke } = window.GM.figure.uniform;
    await lettering();
    for (const [family, weight] of Object.values(FONTS)) if (!document.fonts.check(`${weight} 40px "${family}"`)) throw new Error(`${family} did not load.`);
    const FAR = 1e20;
    // Squared distance to the nearest marked pixel, one line at a time (Felzenszwalb and Huttenlocher).
    const line = (f, n, d, v, z) => {
      let k = 0;
      v[0] = 0; z[0] = -FAR; z[1] = FAR;
      for (let q = 1; q < n; q++) {
        let s;
        do { const r = v[k]; s = (f[q] - f[r] + q * q - r * r) / (q - r) / 2; } while (s <= z[k] && --k > -1);
        k++;
        v[k] = q; z[k] = s; z[k + 1] = FAR;
      }
      for (let q = 0, j = 0; q < n; q++) { while (z[j + 1] < q) j++; d[q] = f[v[j]] + (q - v[j]) ** 2; }
    };
    const distance = (on, w, h) => {
      const g = Float64Array.from(on, x => (x ? 0 : FAR)), n = Math.max(w, h), f = new Float64Array(n), d = new Float64Array(n), v = new Int32Array(n), z = new Float64Array(n + 1);
      for (let x = 0; x < w; x++) { for (let y = 0; y < h; y++) f[y] = g[y * w + x]; line(f, h, d, v, z); for (let y = 0; y < h; y++) g[y * w + x] = d[y]; }
      for (let y = 0; y < h; y++) { for (let x = 0; x < w; x++) f[x] = g[y * w + x]; line(f, w, d, v, z); for (let x = 0; x < w; x++) g[y * w + x] = d[x]; }
      return g;
    };
    /** Draws at `fine` pixels a unit, keeps one in `skip`. Units are those of printFor in figure.js for words, and letter heights for the rest. */
    const make = (key, value, tall, most, font, shape, fine, skip, extra = {}) => {
      const wide = Math.ceil((most * 1.3 + tall) * fine / skip) * skip, high = Math.ceil(tall * 3.2 * fine / skip) * skip;
      const c = document.createElement('canvas');
      c.width = wide; c.height = high;
      const g = c.getContext('2d', { willReadFrequently: true });
      const size = letter(g, value, wide / 2, high / 2, tall * fine, most * fine, font, shape, (p, ch) => {
        p.lineJoin = 'round';
        p.lineWidth = stroke(font, tall * fine);
        if (p.lineWidth && stroke(font, 1)) p.strokeText(ch, 0, 0);
        p.fillText(ch, 0, 0);
      });
      const px = g.getImageData(0, 0, wide, high).data, on = new Uint8Array(wide * high), off = new Uint8Array(wide * high);
      let x0 = wide, x1 = 0, y0 = high, y1 = 0;
      for (let i = 0; i < on.length; i++) {
        on[i] = px[i * 4 + 3] > 127; off[i] = !on[i];
        if (on[i]) { const x = i % wide, y = (i / wide) | 0; x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, y); y1 = Math.max(y1, y); }
      }
      const far = range * tall * fine, cut = (v, d) => Math.floor((v + d) / skip) * skip;
      x0 = Math.max(0, cut(x0, -far)); y0 = Math.max(0, cut(y0, -far)); x1 = Math.min(wide, cut(x1, far + skip)); y1 = Math.min(high, cut(y1, far + skip));
      const out = distance(on, wide, high), inn = distance(off, wide, high), w = (x1 - x0) / skip, h = (y1 - y0) / skip, data = [];
      for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
        const i = (y0 + y * skip + (skip >> 1)) * wide + x0 + x * skip + (skip >> 1);
        data.push(Math.max(0, Math.min(255, Math.round(127.5 + 127.5 * (Math.sqrt(inn[i]) - Math.sqrt(out[i])) / far))));
      }
      return { key, box: [(x0 - wide / 2) / fine, (y0 - high / 2) / fine, (x1 - x0) / fine, (y1 - y0) / fine, size / fine], tall, w, h, data, ...extra };
    };
    const all = [];
    for (const [id, cut] of Object.entries(window.GM.data.UNIFORMS)) {
      all.push(make(`w:${id}`, cut.word, cut.font === 'script' ? 96 : 74, 318, cut.font, cut, 4, 5, { collar: ['double', 'solid', 'thin'].indexOf(cut.collar), side: ['panel', 'solid', 'twin', 'none'].indexOf(cut.side), digits: numbersOf(id) }));
    }
    for (const font of new Set(Object.keys(window.GM.data.UNIFORMS).map(numbersOf))) for (const ch of '0123456789') all.push(make(`${font}:${ch}`, ch, 1, 2, font, {}, 400, 4));
    for (const ch of "ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789'-.") all.push(make(`name:${ch}`, ch, 1, 2, 'block', {}, 240, 5));
    return all;
  }, RANGE);
  await browser.close();
  const text = s => Buffer.concat([Buffer.from([Buffer.byteLength(s)]), Buffer.from(s)]);
  const parts = [];
  const head = Buffer.alloc(6);
  head.writeUInt16LE(items.length, 0);
  head.writeFloatLE(RANGE, 2);
  parts.push(head);
  for (const it of items) {
    const b = Buffer.alloc(30);
    [...it.box, it.tall].forEach((v, i) => b.writeFloatLE(v, i * 4));
    b[24] = it.collar || 0; b[25] = it.side || 0;
    b.writeUInt16LE(it.w, 26); b.writeUInt16LE(it.h, 28);
    parts.push(text(it.key), text(it.digits || ''), b, Buffer.from(it.data));
  }
  const file = Buffer.concat(parts);
  fs.writeFileSync(path.join(ROOT, 'unity/Assets/Match/Resources/kits.bytes'), file);
  console.log(`${items.length} pieces, ${(file.length / 1e6).toFixed(2)} MB`);
})().catch(err => { console.error(err); process.exit(1); });
