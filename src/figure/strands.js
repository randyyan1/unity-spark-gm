(function (GM) {
  'use strict';

  GM.figure = GM.figure || {};

  // Hair with a direction: flat locks combed over the head, and coils. unity/Assets/Match/Show/Locks.cs grows the same ones
  // for the match, so keep the numbers here and there in step.

  // long and wide in metres, lift is how far the locks stand off the head on the crown, and way where they are combed.
  // side: 1 combs away from a side parting. turns: how often a coil goes round, radius how wide.
  const LOCKS = {
    slick: { area: 0.000034, long: 0.135, wide: 0.0095, lift: 0.008, back: 1, down: 0.15, side: 0.1, faded: 0.05, stray: 0.1 },
    swept: { area: 0.000034, long: 0.115, wide: 0.0095, lift: 0.017, back: 0.5, down: 0.05, side: 1, faded: 0.035, stray: 0.16 },
    quiff: { area: 0.000034, long: 0.09, wide: 0.0095, lift: 0.026, back: 1, down: 0, side: 0.3, faded: 0.014, stray: 0.16, rise: 1 },
    crop: { area: 0.000036, long: 0.042, wide: 0.008, lift: 0.009, back: -0.8, down: 0.2, side: 0.3, faded: 0.016, stray: 0.3 },
    curls: { area: 0.000042, long: 0.034, wide: 0.0036, lift: 0.03, back: 0, down: 0, side: 0.2, faded: 0.004, stray: 0.45, turns: 2.6, radius: 0.0036 }
  };
  const STEPS = 9;

  /** Even places all over the scalp, always the same for the same man. */
  function rootsOn(part, at, normal, grows, area, chance) {
    const out = [];
    let owed = 0.5;
    for (let t = 0; t < part.tris.length; t += 3) {
      const v = [part.tris[t], part.tris[t + 1], part.tris[t + 2]];
      const [a, b, c] = v.map(i => [at[i * 3], at[i * 3 + 1], at[i * 3 + 2]]);
      const [u, w] = [b.map((x, k) => x - a[k]), c.map((x, k) => x - a[k])];
      owed += Math.hypot(u[1] * w[2] - u[2] * w[1], u[2] * w[0] - u[0] * w[2], u[0] * w[1] - u[1] * w[0]) / 2 / area;
      for (; owed >= 1; owed--) {
        let [p, q] = [chance(), chance()];
        if (p + q > 1) [p, q] = [1 - p, 1 - q];
        const mix = list => v.reduce((s, i, k) => s + list[i] * [1 - p - q, p, q][k], 0);
        const inside = mix(grows);
        if (inside < 0.0015) continue;
        out.push({
          at: a.map((x, k) => x + u[k] * p + w[k] * q),
          n: [0, 1, 2].map(k => v.reduce((s, i, j) => s + normal[i * 3 + k] * [1 - p - q, p, q][j], 0)),
          inside, high: mix(part.extra.fade)
        });
      }
    }
    return out;
  }

  const unit = v => { const l = Math.hypot(...v) || 1; return v.map(x => x / l); };
  const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
  const clamp = (v, a, b) => Math.max(a, Math.min(b, v));

  /** `reach(x, y, z)` says how far the head goes in a direction from `middle`. */
  function locksOf(T, style, part, scalp, grows, reach, middle, seed, band) {
    const L = LOCKS[style];
    let state = seed;
    const chance = () => { state = (Math.imul(state, 1103515245) + 12345) >>> 0; return ((state >>> 8) & 0xffff) / 65536; };
    const roots = rootsOn(part, scalp.pos, scalp.normal, grows, L.area, chance);
    const [pos, nrm, dirs, uv, tris] = [[], [], [], [], []];
    const parting = 0.028 * (chance() < 0.5 ? -1 : 1);
    roots.forEach(root => {
      const from = root.at.map((v, k) => v - middle[k]);
      const deep = Math.hypot(...from);
      if (deep < 0.85 * reach(...from.map(v => v / deep)) || root.at[1] < middle[1] - 0.105) return; // the inside of the mouth
      if (root.at[1] < middle[1] - 0.012 && root.at[2] > middle[2] - 0.016) return; // sideburns are clipped short
      const own = [chance() - 0.5, chance() - 0.5, chance() - 0.5, chance()];
      const top = clamp((root.high - 0.3) / 0.5, 0, 1);
      const edge = clamp(root.inside / 0.022, 0.35, 1);
      const long = (L.faded + (L.long - L.faded) * top) * (0.8 + 0.4 * own[3]) * (0.5 + 0.5 * edge);
      const lift = (0.0022 + (L.lift - 0.0022) * top) * (0.55 + 0.75 * chance()) * edge;
      const side = root.at[0] > parting ? 1 : -1;
      const front = clamp((root.at[2] - middle[2]) / 0.08, 0, 1);
      const seedOf = Math.floor(chance() * 64);
      let at = root.at;
      let dir = unit(root.n.map((v, k) => v * (0.35 + (L.rise ? 1.1 * front * top : 0) + (L.turns ? 1.6 : 0)) + own[k] * L.stray * 2));
      const first = pos.length / 3;
      for (let s = 0; s <= STEPS; s++) {
        const t = s / STEPS;
        const out = at.map((v, k) => v - middle[k]);
        const far = Math.hypot(...out);
        const up = out.map(v => v / far);
        // Combed on top; on the sides hair falls back and down.
        const want = unit([
          side * L.side * top + own[0] * L.stray * 2,
          -L.down * top - (1 - top) * 0.75 - t * 0.35 * (1 - top),
          -L.back * (top + (1 - top) * 0.5) - (1 - top) * 0.35 + own[1] * L.stray * 2
        ]);
        if (s) {
          const pull = L.turns ? 0.12 : 0.4;
          dir = unit(dir.map((v, k) => v * (1 - pull) + want[k] * pull));
        }
        const next = at.map((v, k) => v + dir[k] * long / STEPS);
        // Lies on the head at its own height instead of going through it.
        const o = next.map((v, k) => v - middle[k]);
        const d = Math.hypot(...o);
        const press = band == null ? 1 : 1 - 0.92 * Math.exp(-(((next[1] - band) / 0.024) ** 2));
        const least = reach(o[0] / d, o[1] / d, o[2] / d) + lift * press * Math.min(1, 0.12 + t * 2.4) * (L.rise ? 1 - 0.35 * t : 1 - 0.55 * t * t);
        const most = least + 0.012 + (L.rise ? 0.012 * front : 0) + (L.turns ? 0.02 : 0);
        const hold = clamp(d, least, band != null && press < 0.6 ? least + 0.001 : most);
        for (let k = 0; k < 3; k++) next[k] = middle[k] + (o[k] / d) * hold;
        const along = unit(next.map((v, k) => v - at[k]));
        let across = unit(cross(up, along));
        let centre = at;
        let way = along;
        let face = up;
        if (L.turns) {
          // A coil: the lock runs round its own middle line.
          const a = t * L.turns * Math.PI * 2 + own[3] * 6.28;
          const other = unit(cross(along, across));
          const ring = across.map((v, k) => v * Math.cos(a) + other[k] * Math.sin(a));
          const wide = L.radius * Math.min(1, t * 4) * (0.75 + 0.5 * own[3]);
          centre = at.map((v, k) => v + ring[k] * wide);
          way = unit(along.map((v, k) => v * 0.55 + (other[k] * Math.cos(a) - across[k] * Math.sin(a))));
          face = unit(ring.map((v, k) => v * 0.6 + up[k] * 0.4));
          across = unit(cross(face, way));
        }
        const wide = L.wide * (0.75 + 0.5 * own[3]) * (1 - 0.55 * t * t) / 2;
        for (const e of [-1, 1]) {
          pos.push(...centre.map((v, k) => v + across[k] * wide * e));
          nrm.push(...unit(face.map((v, k) => v + across[k] * e * 0.55)));
          dirs.push(...way);
          uv.push((e + 1) / 2 + seedOf * 2, t);
        }
        if (s < STEPS) {
          const i = first + s * 2;
          tris.push(i, i + 1, i + 2, i + 1, i + 3, i + 2);
        }
        at = next;
        dir = L.turns ? dir : along;
      }
    });
    const g = new T.BufferGeometry();
    g.setAttribute('position', new T.Float32BufferAttribute(pos, 3));
    g.setAttribute('normal', new T.Float32BufferAttribute(nrm, 3));
    g.setAttribute('aWay', new T.Float32BufferAttribute(dirs, 3));
    g.setAttribute('uv', new T.Float32BufferAttribute(uv, 2));
    g.setIndex(tris);
    return g;
  }

  Object.assign(GM.figure, { LOCKS, locksOf });
})(window.GM = window.GM || {});
