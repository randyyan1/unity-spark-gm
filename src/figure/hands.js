(function (GM) {
  'use strict';

  GM.figure = GM.figure || {};

  /**
   * Closes a hand. The skeleton has one bone for all fingers, which is enough to walk about but not to hold anything,
   * so the skin itself is bent here, finger by finger and joint by joint, before the skeleton moves it.
   *
   * Everything is worked out in the hand's own directions: `along` from the wrist to the knuckles, `across` towards the
   * thumb, and `palm` out of the palm.
   */

  const JOINTS = [0, 0.46, 0.75]; // where the joints are on a finger, as a part of its length from the knuckle
  const SOFT = [0.034, 0.02, 0.016]; // how much skin each joint bends, in metres
  // Which way each part of a finger points in the end, in degrees from `along` towards the palm, for index to little finger.
  const SHAPES = {
    grip: { fingers: [[74, 152, 232], [77, 156, 236], [80, 160, 238], [84, 164, 242]], thumb: { to: [-0.55, 0.5, 0.67], base: 0.5, tip: 34 }, close: 0.14 },
    rest: { fingers: [[22, 46, 62], [26, 52, 70], [31, 58, 76], [36, 64, 82]], thumb: { to: [-0.28, 0.78, 0.54], base: 0.28, tip: 6 } },
    card: { fingers: [[52, 96, 112], [56, 102, 120], [62, 112, 132], [66, 118, 140]], thumb: { to: [-0.3, 0.86, 0.42], base: 0.3, tip: 0 } },
    open: { fingers: [[10, 18, 22], [12, 20, 26], [15, 24, 30], [18, 28, 34]], thumb: { to: [-0.25, 0.88, 0.4], base: 0.25, tip: 4 }, close: -0.08 },
    point: { fingers: [[6, 10, 14], [76, 144, 210], [82, 154, 222], [88, 162, 232]], thumb: { to: [-0.48, 0.54, 0.69], base: 0.46, tip: 28 }, close: 0.1 },
    wave: { fingers: [[6, 12, 16], [8, 14, 18], [10, 18, 24], [14, 22, 28]], thumb: { to: [-0.22, 0.9, 0.38], base: 0.2, tip: 2 }, close: -0.1 },
    sign: { fingers: [[58, 112, 142], [66, 122, 160], [74, 138, 185], [82, 148, 200]], thumb: { to: [-0.46, 0.68, 0.56], base: 0.42, tip: 22 }, close: 0.08 },
    fist: { fingers: [[82, 160, 236], [84, 164, 240], [86, 166, 242], [88, 168, 244]], thumb: { to: [-0.58, 0.44, 0.68], base: 0.56, tip: 38 }, close: 0.18 }
  };
  // The middle of a handle in a closed hand, from the wrist.
  const HANDLE = { along: 0.121, palm: 0.0385, lean: 0.22 };

  const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
  const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
  const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
  const unit = a => { const l = Math.hypot(...a) || 1; return a.map(v => v / l); };
  const mix = (a, b, t) => a.map((v, i) => v + (b[i] - v) * t);
  const smooth = t => { const c = Math.max(0, Math.min(1, t)); return c * c * (3 - 2 * c); };

  /** Turns v round an axis. */
  function spin(v, axis, angle) {
    const [c, s, d] = [Math.cos(angle), Math.sin(angle), dot(axis, v) * (1 - Math.cos(angle))];
    const x = cross(axis, v);
    return v.map((n, i) => n * c + x[i] * s + axis[i] * d);
  }

  /** Groups of points joined by triangles, among those that pass, biggest first. */
  function pieces(count, tris, passes) {
    const up = Int32Array.from({ length: count }, (_, i) => i);
    const top = i => { while (up[i] !== i) i = up[i] = up[up[i]]; return i; };
    tris.forEach(t => { for (let k = 0; k < 3; k++) if (passes(t[k]) && passes(t[(k + 1) % 3])) up[top(t[k])] = top(t[(k + 1) % 3]); });
    const found = new Map();
    for (let i = 0; i < count; i++) if (passes(i)) (found.get(top(i)) || found.set(top(i), []).get(top(i))).push(i);
    return [...found.values()].sort((a, b) => b.length - a.length);
  }

  /** Finds the SkinnedMesh that actually owns hand vertices (never a high-poly garment). */
  function findSkinMesh(figure, side) {
    if (figure.skinMesh && figure.skinMesh.isSkinnedMesh) return figure.skinMesh;
    const handBone = figure.bones[`Hand${side}`];
    const fingerBone = figure.bones[`Fingers${side}`];
    let best = null;
    let bestCount = 0;
    figure.root.traverse(o => {
      if (!o.isSkinnedMesh || !o.skeleton || !o.geometry?.attributes?.skinIndex) return;
      const own = o.skeleton.bones.map((b, i) => (b === handBone || b === fingerBone ? i : -1)).filter(i => i >= 0);
      if (!own.length) return;
      const { skinIndex, skinWeight } = o.geometry.attributes;
      let count = 0;
      for (let i = 0; i < skinIndex.count; i++) {
        let w = 0;
        for (let k = 0; k < 4; k++) if (own.includes(skinIndex.getComponent(i, k))) w += skinWeight.getComponent(i, k);
        if (w >= 0.6) count++;
      }
      if (count > bestCount) { best = o; bestCount = count; }
    });
    return best;
  }

  /** The skin of one hand in the hand's own directions, with its fingers told apart. */
  function read(figure, side) {
    const { at } = figure;
    const mesh = findSkinMesh(figure, side);
    if (!mesh) return null;
    const g = mesh.geometry;
    const own = mesh.skeleton.bones.map((b, i) => (b === figure.bones[`Hand${side}`] || b === figure.bones[`Fingers${side}`] ? i : -1)).filter(i => i >= 0);
    const { position, normal, skinIndex, skinWeight } = g.attributes;
    const wrist = at[`Hand${side}`];
    const along = unit(sub(at[`Fingers${side}`], wrist));

    const ids = [];
    const local = new Int32Array(position.count).fill(-1);
    const places = new Map();
    for (let i = 0; i < position.count; i++) {
      let w = 0;
      for (let k = 0; k < 4; k++) if (own.includes(skinIndex.getComponent(i, k))) w += skinWeight.getComponent(i, k);
      if (w < 0.6) continue;
      local[i] = ids.length;
      ids.push(i);
    }
    if (!ids.length || !g.index) return null;
    const raw = ids.map(i => sub([position.getX(i), position.getY(i), position.getZ(i)], wrist));
    // Points on a seam in the texture are doubled. They count as one here.
    const same = raw.map((p, i) => { const k = p.map(v => Math.round(v * 1e5)).join(); if (!places.has(k)) places.set(k, i); return places.get(k); });
    const tris = [];
    for (let i = 0; i < g.index.count; i += 3) {
      const t = [0, 1, 2].map(k => local[g.index.getX(i + k)]);
      if (t.every(v => v >= 0)) tris.push(t.map(v => same[v]));
    }
    const high = raw.map(p => dot(p, along));
    const long = Math.hypot(...sub(at[`Fingers${side}`], wrist)) / 0.14; // hands come in sizes
    const part = cut => pieces(raw.length, tris, i => same[i] === i && high[i] > cut * long).filter(x => x.length > 40);
    const middleOf = list => list.reduce((s, i) => s.map((v, k) => v + raw[i][k] / list.length), [0, 0, 0]);

    // The three long fingers come apart first, then the little one, and the thumb is off on its own lower down.
    let three = [];
    for (const cut of [0.152, 0.145, 0.138, 0.162]) {
      const found = part(cut).slice(0, 3);
      if (found.length >= 3) { three = found.map(list => ({ list, mid: middleOf(list) })); break; }
    }
    const thumbs = part(0.1);
    let thumb = thumbs[thumbs.length - 1];
    let over, palm, little;
    if (three.length >= 3 && thumb && thumb.length) {
      const toThumb = sub(middleOf(thumb), three.reduce((s, f) => s.map((v, k) => v + f.mid[k] / 3), [0, 0, 0]));
      let far = [0, 0, 0];
      three.forEach(a => three.forEach(b => { const d = sub(a.mid, b.mid); if (Math.hypot(...d) > Math.hypot(...far)) far = d; }));
      if (dot(far, toThumb) < 0) far = far.map(v => -v);
      over = unit(far.map((v, k) => v - along[k] * dot(far, along)));
      palm = cross(along, over);
      if (dot(palm, middleOf(three[0].list)) < 0) palm = palm.map(v => -v);
      three.sort((a, b) => dot(b.mid, over) - dot(a.mid, over));
      const ringAt = dot(three[2].mid, over);
      little = part(0.136).map(list => ({ list, mid: middleOf(list) })).filter(f => dot(f.mid, over) < ringAt - 0.012 * long)[0];
    }
    if (three.length < 3 || !thumb || !thumb.length || !little) {
      // Spatial fallback for low-poly, merged, or non-standard hand topologies.
      let farthest = [0, 0, 0];
      for (let i = 0; i < raw.length; i++) {
        const perp = raw[i].map((v, k) => v - along[k] * high[i]);
        if (Math.hypot(...perp) > Math.hypot(...farthest)) farthest = perp;
      }
      if (Math.hypot(...farthest) < 1e-5) return null;
      over = unit(farthest);
      palm = cross(along, over);
      const upper = [], lower = [];
      for (let i = 0; i < raw.length; i++) {
        if (same[i] !== i) continue;
        const w = dot(raw[i], over);
        if (high[i] > 0.115 * long) upper.push({ i, w });
        else if (w > 0.025 * long && high[i] > 0.03 * long) lower.push(i);
      }
      if (upper.length < 4 || !lower.length) return null;
      const hiMean = upper.reduce((s, e) => s + high[e.i], 0) / upper.length;
      if (lower.reduce((s, i) => s + high[i], 0) / lower.length > hiMean) return null;
      const maxW = Math.max(...upper.map(e => e.w));
      const minW = Math.min(...upper.map(e => e.w));
      const span = Math.max(1e-5, maxW - minW);
      const bins = [[], [], [], []];
      upper.forEach(e => {
        const idx = Math.min(3, Math.max(0, Math.floor(((maxW - e.w) / span) * 4)));
        bins[idx].push(e.i);
      });
      if (bins.some(b => !b.length)) return null;
      three = bins.slice(0, 3).map(list => ({ list, mid: middleOf(list) }));
      little = { list: bins[3], mid: middleOf(bins[3]) };
      thumb = lower;
    }
    const flat = raw.map(p => [dot(p, over), dot(p, along), dot(p, palm)]);
    const turned = ids.map(i => { const n = [normal.getX(i), normal.getY(i), normal.getZ(i)]; return [dot(n, over), dot(n, along), dot(n, palm)]; });
    const all = list => { const set = new Set(list); return flat.map((_, i) => i).filter(i => set.has(same[i])); };
    return { geometry: g, wrist, axes: [over, along, palm], ids, flat, turned, long, thumb: all(thumb), fingers: [...three, little].map(f => all(f.list)) };
  }

  /** The line through the middle of a finger, from the knuckle to the tip, and how far along it each place is. */
  function spine(points, list, from) {
    let tip = from;
    list.forEach(i => { const p = points[i]; if (Math.hypot(...sub(p, from)) > Math.hypot(...sub(tip, from))) tip = p; });
    const way = unit(sub(tip, from));
    const long = dot(sub(tip, from), way);
    const STEPS = 9;
    const bins = Array.from({ length: STEPS }, () => []);
    const first = Math.min(...list.map(i => dot(sub(points[i], from), way)));
    list.forEach(i => bins[Math.min(STEPS - 1, Math.floor(((dot(sub(points[i], from), way) - first) / Math.max(1e-5, long - first)) * STEPS))].push(points[i]));
    const line = [from, ...bins.filter(b => b.length).map(b => b.reduce((s, p) => s.map((v, k) => v + p[k] / b.length), [0, 0, 0]))];
    line[line.length - 1] = mix(line[line.length - 1], tip, 0.6);
    const run = [0];
    for (let i = 1; i < line.length; i++) run.push(run[i - 1] + Math.hypot(...sub(line[i], line[i - 1])));
    const total = run[run.length - 1];
    const spot = s => { let i = 0; while (i < line.length - 2 && run[i + 1] < s) i++; return mix(line[i], line[i + 1], (s - run[i]) / Math.max(1e-6, run[i + 1] - run[i])); };
    const how = p => {
      let [best, s] = [1e9, 0];
      for (let i = 0; i < line.length - 1; i++) {
        const d = sub(line[i + 1], line[i]);
        const dd = dot(d, d) || 1e-9;
        const t = Math.max(i ? 0 : -9, Math.min(i === line.length - 2 ? 9 : 1, dot(sub(p, line[i]), d) / dd));
        const off = Math.hypot(...sub(p, mix(line[i], line[i + 1], t)));
        if (off < best) [best, s] = [off, run[i] + t * (run[i + 1] - run[i])];
      }
      return s;
    };
    return { total, spot, how };
  }

  const handRigs = new WeakMap();

  /** Precomputes invariant bind-pose joints and per-vertex weights before any vertex mutation. */
  function buildRig(figure, side) {
    const hand = read(figure, side);
    if (!hand) return null;
    const { flat, turned, long } = hand;
    const KNUCKLE = [0.13, 0.14, 0.123, 0.114];
    const roots = hand.fingers.map((list, f) => {
      const low = list.reduce((m, i) => Math.min(m, flat[i][1]), 9);
      const base = list.filter(i => flat[i][1] < low + 0.012 * long).map(i => flat[i]);
      const mid = base.reduce((s, p) => s.map((v, k) => v + p[k] / Math.max(1, base.length)), [0, 0, 0]);
      return [mid[0], KNUCKLE[f] * long, 0.004 * long];
    });
    const spines = hand.fingers.map((list, f) => spine(flat, list, roots[f]));
    const ends = spines.map(s => [...JOINTS, 1].map(j => s.spot(j * s.total)));
    const restAngles = ends.map(e => JOINTS.map((_, j) => {
      const d = sub(e[j + 1], e[j]);
      return Math.atan2(d[2], d[1]);
    }));
    const midCenterX = (roots[1][0] + roots[2][0]) / 2;

    const mine = new Int8Array(flat.length).fill(-1);
    hand.fingers.forEach((list, f) => list.forEach(i => { mine[i] = f; }));
    const isThumb = new Uint8Array(flat.length);
    hand.thumb.forEach(i => { isThumb[i] = 1; });

    const base = [0.032 * long, 0.035 * long, 0.022 * long];
    const t = spine(flat, hand.thumb, base);
    const knuckle = t.spot(t.total * 0.5);
    const last = t.spot(t.total * 0.77);
    const tip = t.spot(t.total);
    const was = unit(sub(tip, knuckle));

    const verts = flat.map((p, i) => {
      const f = mine[i];
      const v = { f, isTh: isThumb[i] };
      if (f >= 0) {
        const s = spines[f].how(p);
        const clamped = Math.max(0, Math.min(spines[f].total, s));
        v.wSpread = smooth(s / (0.03 * long));
        v.midX = spines[f].spot(clamped)[0];
        v.w1 = smooth((s - JOINTS[1] * spines[f].total) / (SOFT[1] * long) + 0.5);
        v.w2 = smooth((s - JOINTS[2] * spines[f].total) / (SOFT[2] * long) + 0.5);
      }
      if (!v.isTh) {
        let k = f;
        if (f < 0) {
          k = 0;
          while (k < 3 && p[0] < roots[k + 1][0]) k++;
          if (k < 3 && p[0] < roots[k][0]) k += (roots[k][0] - p[0]) / Math.max(1e-6, roots[k][0] - roots[k + 1][0]);
        }
        const a = Math.floor(k);
        const b = Math.min(3, a + 1);
        const frac = k - a;
        v.kA = a;
        v.kB = b;
        v.kFrac = frac;
        v.root = mix(roots[a], roots[b], frac);
        v.w0 = smooth((p[1] - v.root[1]) / (SOFT[0] * long) + 0.5);
      }
      if (f < 0) {
        const s = t.how(p);
        const off = Math.hypot(...sub(p, t.spot(Math.max(0, Math.min(t.total, s)))));
        const near = v.isTh ? 1 : smooth((0.05 * long - off) / (0.03 * long)) * smooth((s - 0.008) / 0.03);
        if (near > 0) {
          v.near = near;
          v.wt0 = near * smooth(s / (0.06 * long));
          v.wt1 = near * smooth((s - t.total * 0.5) / (0.034 * long) + 0.5);
          v.wt2 = near * smooth((s - t.total * 0.77) / (0.02 * long) + 0.5);
        }
      }
      return v;
    });

    const out = (p, k) => hand.axes[0][k] * p[0] + hand.axes[1][k] * p[1] + hand.axes[2][k] * p[2];
    const inHand = p => [0, 1, 2].map(k => out(p, k));
    const handInfo = {
      along: hand.axes[1],
      palm: hand.axes[2],
      handle: unit(inHand([1, HANDLE.lean, 0])),
      middle: inHand([-0.012 * long, HANDLE.along * long, HANDLE.palm * long])
    };
    return {
      geometry: hand.geometry, wrist: hand.wrist, axes: hand.axes, ids: hand.ids,
      flat, turned, long, ends, restAngles, midCenterX, base, knuckle, last, was, verts, handInfo
    };
  }

  function getRig(figure, side) {
    if (!figure || !figure.bones || !figure.at || !figure.root) return null;
    if (!figure.bones[`Hand${side}`] || !figure.bones[`Fingers${side}`]) return null;
    let map = handRigs.get(figure);
    if (!map) { map = {}; handRigs.set(figure, map); }
    if (!(side in map)) {
      try {
        map[side] = buildRig(figure, side);
      } catch (err) {
        console.warn(`Hand rig unavailable (${side}):`, err);
        map[side] = null;
      }
    }
    return map[side];
  }

  const ACROSS = [1, 0, 0];

  /** Deforms every hand and thumb vertex from the pristine bind-pose rig across all 3 finger and thumb joints. */
  function applyPose(rig, shape) {
    const { flat, turned, ends, restAngles, midCenterX, base, knuckle, last, was, verts } = rig;
    const { fingers, thumb, close = 0 } = shape;
    const turns = fingers.map((degs, f) => {
      const extra = degs.map((deg, j) => (deg * Math.PI) / 180 - restAngles[f][j]);
      return [extra[0], extra[1] - extra[0], extra[2] - extra[1]];
    });

    const want = unit(thumb.to);
    const axis = unit(cross(was, want));
    const swing = Math.acos(Math.max(-1, Math.min(1, dot(was, want))));
    const curl = unit(cross(want, [-0.4, -0.5, -0.6]));
    const back = spin(curl, axis, -swing);
    const tipRad = (thumb.tip * Math.PI) / 180;
    const baseRad = swing * thumb.base;
    const midRad = swing * (1 - thumb.base);

    const { position, normal } = rig.geometry.attributes;
    const ax0 = rig.axes[0], ax1 = rig.axes[1], ax2 = rig.axes[2];
    const wrist = rig.wrist;

    for (let i = 0; i < flat.length; i++) {
      let p = flat[i];
      let n = turned[i];
      const v = verts[i];
      const f = v.f;
      if (f >= 0) {
        const along = close * v.wSpread;
        if (along) {
          p = [p[0] + (p[0] - v.midX) * along + (midCenterX - v.midX) * along * 0.9, p[1], p[2]];
        }
        const a2 = turns[f][2] * v.w2;
        if (Math.abs(a2) >= 1e-4) {
          const j2 = ends[f][2];
          const r = spin(sub(p, j2), ACROSS, a2);
          p = [r[0] + j2[0], r[1] + j2[1], r[2] + j2[2]];
          n = spin(n, ACROSS, a2);
        }
        const a1 = turns[f][1] * v.w1;
        if (Math.abs(a1) >= 1e-4) {
          const j1 = ends[f][1];
          const r = spin(sub(p, j1), ACROSS, a1);
          p = [r[0] + j1[0], r[1] + j1[1], r[2] + j1[2]];
          n = spin(n, ACROSS, a1);
        }
      }
      if (!v.isTh) {
        const a0 = (turns[v.kA][0] + (turns[v.kB][0] - turns[v.kA][0]) * v.kFrac) * v.w0;
        if (Math.abs(a0) >= 1e-4) {
          const r = spin(sub(p, v.root), ACROSS, a0);
          p = [r[0] + v.root[0], r[1] + v.root[1], r[2] + v.root[2]];
          n = spin(n, ACROSS, a0);
        }
      }
      if (v.near) {
        const t2 = tipRad * v.wt2;
        if (Math.abs(t2) >= 1e-4) {
          const r = spin(sub(p, last), back, t2);
          p = [r[0] + last[0], r[1] + last[1], r[2] + last[2]];
          n = spin(n, back, t2);
        }
        const t1 = midRad * v.wt1;
        if (Math.abs(t1) >= 1e-4) {
          const r = spin(sub(p, knuckle), axis, t1);
          p = [r[0] + knuckle[0], r[1] + knuckle[1], r[2] + knuckle[2]];
          n = spin(n, axis, t1);
        }
        const t0 = baseRad * v.wt0;
        if (Math.abs(t0) >= 1e-4) {
          const r = spin(sub(p, base), axis, t0);
          p = [r[0] + base[0], r[1] + base[1], r[2] + base[2]];
          n = spin(n, axis, t0);
        }
      }
      const id = rig.ids[i];
      position.setXYZ(
        id,
        ax0[0] * p[0] + ax1[0] * p[1] + ax2[0] * p[2] + wrist[0],
        ax0[1] * p[0] + ax1[1] * p[1] + ax2[1] * p[2] + wrist[1],
        ax0[2] * p[0] + ax1[2] * p[1] + ax2[2] * p[2] + wrist[2]
      );
      const nx = ax0[0] * n[0] + ax1[0] * n[1] + ax2[0] * n[2];
      const ny = ax0[1] * n[0] + ax1[1] * n[1] + ax2[1] * n[2];
      const nz = ax0[2] * n[0] + ax1[2] * n[1] + ax2[2] * n[2];
      const nl = Math.hypot(nx, ny, nz) || 1;
      normal.setXYZ(id, nx / nl, ny / nl, nz / nl);
    }
    position.needsUpdate = normal.needsUpdate = true;
    return rig.handInfo;
  }

  /** Bends one hand into a shape: 'grip' closes it round a handle, 'card' pinches, 'rest' lets it hang softly. */
  function shapeHand(figure, side, name) {
    const rig = getRig(figure, side);
    if (!rig) return null;
    return applyPose(rig, SHAPES[name] || SHAPES.rest);
  }

  const BASE_FREE = [[20, 44, 60], [25, 50, 68], [30, 56, 74], [35, 62, 80]];
  const seedOf = key => {
    let h = 0;
    const s = String(key || '');
    for (let i = 0; i < s.length; i++) h = (h * 31 + s.charCodeAt(i)) % 997;
    return (h / 997) * Math.PI * 2;
  };

  const prevHandOsc = new WeakMap();

  /**
   * Organic continuous finger + thumb + subtle wrist articulation for live 3D views.
   * Always deforms from the cached pristine bind-pose rig so oscillations never drift or fail after shapeHand().
   */
  function animateHands(figure, seconds, mood = 'idle', holds = null) {
    if (!figure || !figure.bones || !figure.at || !figure.root || seconds == null) return;
    const personSeed = seedOf(figure.look?.key);
    const params = mood === 'talk'
      ? { speed: 2.8, lag: 0.58, a0: 22, a1: 34, a2: 38, closeMid: -0.04, closeAmp: 0.1, wrist: 0.055, knuckle: 0.11 }
      : mood === 'wave'
        ? { speed: 3.4, lag: 0.42, a0: 12, a1: 18, a2: 20, closeMid: -0.08, closeAmp: 0.06, wrist: 0.085, knuckle: 0.06 }
        : mood === 'sign'
          ? { speed: 4.2, lag: 0.35, a0: 8, a1: 12, a2: 14, closeMid: 0.06, closeAmp: 0.04, wrist: 0.075, knuckle: 0.05 }
          : mood === 'point'
            ? { speed: 2.1, lag: 0.5, a0: 6, a1: 10, a2: 12, closeMid: 0.04, closeAmp: 0.04, wrist: 0.045, knuckle: 0.04 }
            : mood === 'table'
              ? { speed: 1.75, lag: 0.75, a0: 14, a1: 22, a2: 26, closeMid: 0.0, closeAmp: 0.07, wrist: 0.035, knuckle: 0.075 }
              : { speed: 1.35, lag: 0.58, a0: 14, a1: 22, a2: 26, closeMid: -0.02, closeAmp: 0.07, wrist: 0.065, knuckle: 0.085 };
    const moodBase = mood === 'wave' ? SHAPES.wave.fingers
      : mood === 'sign' ? SHAPES.sign.fingers
        : mood === 'point' ? SHAPES.point.fingers
          : BASE_FREE;

    ['L', 'R'].forEach((side, sIdx) => {
      const rig = getRig(figure, side);
      const handBone = figure.bones[`Hand${side}`];
      const fingerBone = figure.bones[`Fingers${side}`];
      const basePhase = personSeed + sIdx * 2.15;
      if (rig) {
        const held = holds && holds[side];
        if (held && SHAPES[held]) {
          const ref = SHAPES[held];
          const fingers = ref.fingers.map((degs, f) => {
            const w = Math.sin(seconds * 1.9 + basePhase + f * 0.7);
            const micro = (f === 0 || f === 3) ? 6.5 : 4.2;
            return [degs[0] + w * micro * 0.55, degs[1] + w * micro * 0.85, degs[2] + w * micro];
          });
          const tw = Math.sin(seconds * 1.3 + basePhase + 0.9);
          applyPose(rig, {
            fingers,
            thumb: { to: ref.thumb.to, base: ref.thumb.base, tip: ref.thumb.tip + tw * 4 },
            close: ref.close || 0
          });
          return;
        }

        // Aperiodic golden-ratio harmonics + dwell envelope prevent metronomic robotic waving while preserving expressive range.
        const dwell = 0.76 + 0.24 * Math.sin(seconds * 0.41 + basePhase * 0.65);
        const pulse = Math.pow(Math.max(0, Math.sin(seconds * 0.83 + basePhase * 0.7)), 3);
        const cascadeGain = [0.90, 1.00, 1.12, 1.26];
        const fingers = moodBase.map((degs, f) => {
          const p = seconds * params.speed + basePhase + f * params.lag;
          const wave = (Math.sin(p) * 0.58 + Math.sin(p * 0.618 + f * 0.41) * 0.28 + Math.sin(p * 0.371 + f * 0.73) * 0.14) * dwell
            + (pulse - 0.2) * (mood === 'talk' ? -0.52 : -0.32);
          const g = cascadeGain[f];
          return [
            degs[0] + wave * params.a0 * g,
            degs[1] + wave * params.a1 * g,
            degs[2] + wave * params.a2 * g
          ];
        });
        const tw = Math.sin(seconds * (params.speed * 0.75) + basePhase + 1.2);
        const tw2 = Math.sin(seconds * (params.speed * 0.38) + basePhase + 0.4);
        const thumbTo = mood === 'talk'
          ? [-0.30 + tw * 0.14, 0.755 + tw2 * 0.105, 0.56 + tw * 0.12]
          : mood === 'sign'
            ? [-0.46 + tw * 0.08, 0.68 + tw2 * 0.06, 0.56 + tw * 0.06]
            : [-0.31 + tw * 0.11, 0.76 + tw2 * 0.08, 0.57 + tw * 0.09];
        const thumbTip = (mood === 'sign' ? 22 : 15) + tw * 11;
        const close = params.closeMid + Math.sin(seconds * (params.speed * 0.55) + basePhase) * params.closeAmp;

        applyPose(rig, { fingers, thumb: { to: thumbTo, base: 0.32 + tw2 * 0.08, tip: thumbTip }, close });
      }

      if (handBone) {
        const nextX = Math.sin(seconds * params.speed * 0.8 + basePhase) * params.wrist;
        const nextZ = Math.sin(seconds * params.speed * 0.52 + basePhase + 1.1) * params.wrist * 0.7;
        const prev = prevHandOsc.get(handBone);
        const q = handBone.quaternion;
        const dot = prev && prev.q && q ? q.x * prev.q.x + q.y * prev.q.y + q.z * prev.q.z + q.w * prev.q.w : 0;
        // If stand() reset handBone.quaternion this frame, apply full oscillation; otherwise apply delta.
        const kept = prev && prev.q && Math.abs(dot) > 0.99999;
        handBone.rotateX(kept ? nextX - prev.x : nextX);
        handBone.rotateZ(kept ? nextZ - prev.z : nextZ);
        prevHandOsc.set(handBone, { x: nextX, z: nextZ, q: q ? { x: q.x, y: q.y, z: q.z, w: q.w } : null });
      }
      if (fingerBone) {
        fingerBone.quaternion.identity();
        // Only rotate the fallback paddle bone when per-vertex finger rig is unavailable; avoids double-bending/skewing.
        if (!rig) fingerBone.rotateX(Math.sin(seconds * params.speed + basePhase + 0.4) * params.knuckle);
      }
      if (handBone) handBone.updateMatrixWorld(true);
    });
  }

  Object.assign(GM.figure, { shapeHand, animateHands, HAND_SHAPES: SHAPES });
})(window.GM = window.GM || {});
