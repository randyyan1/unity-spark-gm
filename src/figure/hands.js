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
    rest: { fingers: [[30, 66, 88], [35, 74, 98], [40, 80, 104], [44, 84, 108]], thumb: { to: [-0.3, 0.75, 0.58], base: 0.3, tip: 8 } },
    card: { fingers: [[52, 96, 112], [56, 102, 120], [62, 112, 132], [66, 118, 140]], thumb: { to: [-0.3, 0.86, 0.42], base: 0.3, tip: 0 } }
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

  /** The skin of one hand in the hand's own directions, with its fingers told apart. */
  function read(figure, side) {
    const { at } = figure;
    let mesh = null;
    figure.root.traverse(o => { if (o.isSkinnedMesh && (!mesh || o.geometry.attributes.position.count > mesh.geometry.attributes.position.count)) mesh = o; });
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
    const three = part(0.152).slice(0, 3).map(list => ({ list, mid: middleOf(list) }));
    const thumbs = part(0.1);
    const thumb = thumbs[thumbs.length - 1];
    const toThumb = sub(middleOf(thumb), three.reduce((s, f) => s.map((v, k) => v + f.mid[k] / 3), [0, 0, 0]));
    let far = [0, 0, 0];
    three.forEach(a => three.forEach(b => { const d = sub(a.mid, b.mid); if (Math.hypot(...d) > Math.hypot(...far)) far = d; }));
    if (dot(far, toThumb) < 0) far = far.map(v => -v);
    const over = unit(far.map((v, k) => v - along[k] * dot(far, along)));
    let palm = cross(along, over);
    if (dot(palm, middleOf(three[0].list)) < 0) palm = palm.map(v => -v);
    three.sort((a, b) => dot(b.mid, over) - dot(a.mid, over));
    const ringAt = dot(three[2].mid, over);
    const little = part(0.136).map(list => ({ list, mid: middleOf(list) })).filter(f => dot(f.mid, over) < ringAt - 0.012 * long)[0];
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
    list.forEach(i => bins[Math.min(STEPS - 1, Math.floor(((dot(sub(points[i], from), way) - first) / (long - first)) * STEPS))].push(points[i]));
    const line = [from, ...bins.filter(b => b.length).map(b => b.reduce((s, p) => s.map((v, k) => v + p[k] / b.length), [0, 0, 0]))];
    line[line.length - 1] = mix(line[line.length - 1], tip, 0.6);
    const run = [0];
    for (let i = 1; i < line.length; i++) run.push(run[i - 1] + Math.hypot(...sub(line[i], line[i - 1])));
    const total = run[run.length - 1];
    const spot = s => { let i = 0; while (i < line.length - 2 && run[i + 1] < s) i++; return mix(line[i], line[i + 1], (s - run[i]) / (run[i + 1] - run[i])); };
    const how = p => {
      let [best, s] = [1e9, 0];
      for (let i = 0; i < line.length - 1; i++) {
        const d = sub(line[i + 1], line[i]);
        const t = Math.max(i ? 0 : -9, Math.min(i === line.length - 2 ? 9 : 1, dot(sub(p, line[i]), d) / dot(d, d)));
        const off = Math.hypot(...sub(p, mix(line[i], line[i + 1], t)));
        if (off < best) [best, s] = [off, run[i] + t * (run[i + 1] - run[i])];
      }
      return s;
    };
    return { total, spot, how };
  }

  /** Bends one hand into a shape: 'grip' closes it round a handle, 'card' pinches, 'rest' lets it hang softly. */
  function shapeHand(figure, side, name) {
    const hand = read(figure, side);
    const { flat, turned, long } = hand;
    const { fingers, thumb, close = 0 } = SHAPES[name];
    const points = flat.map(p => [...p]);
    const normals = turned.map(n => [...n]);
    const ACROSS = [1, 0, 0];
    const bend = (i, joint, axis, angle) => {
      if (Math.abs(angle) < 1e-4) return;
      points[i] = spin(sub(points[i], joint), axis, angle).map((v, k) => v + joint[k]);
      normals[i] = spin(normals[i], axis, angle);
    };

    // Knuckles sit on a gentle arc. In between, the skin follows its neighbours.
    const KNUCKLE = [0.13, 0.14, 0.123, 0.114];
    const roots = hand.fingers.map((list, f) => {
      const low = list.reduce((m, i) => Math.min(m, flat[i][1]), 9);
      const base = list.filter(i => flat[i][1] < low + 0.012 * long).map(i => flat[i]);
      const mid = base.reduce((s, p) => s.map((v, k) => v + p[k] / base.length), [0, 0, 0]);
      return [mid[0], KNUCKLE[f] * long, 0.004 * long];
    });
    const spines = hand.fingers.map((list, f) => spine(flat, list, roots[f]));
    const turns = spines.map((s, f) => {
      const ends = [...JOINTS, 1].map(j => s.spot(j * s.total));
      const now = JOINTS.map((_, j) => { const d = sub(ends[j + 1], ends[j]); return Math.atan2(d[2], d[1]); });
      const extra = fingers[f].map((deg, j) => (deg * Math.PI) / 180 - now[j]);
      return { ends, by: [extra[0], extra[1] - extra[0], extra[2] - extra[1]] };
    });

    const mine = new Int8Array(flat.length).fill(-1);
    hand.fingers.forEach((list, f) => list.forEach(i => { mine[i] = f; }));
    const isThumb = new Uint8Array(flat.length);
    hand.thumb.forEach(i => { isThumb[i] = 1; });

    // A positive turn round `across` takes `along` towards `palm`, because the three make a right-handed set on one side
    // and a left-handed one on the other, and here they are plain numbers.
    flat.forEach((p, i) => {
      const f = mine[i];
      if (f >= 0) {
        const s = spines[f].how(p);
        // Closed fingers lie against each other, and are pressed a little wider.
        const along = close * smooth(s / (0.03 * long));
        const mid = spines[f].spot(Math.max(0, Math.min(spines[f].total, s)))[0];
        points[i][0] += (p[0] - mid) * along + ((roots[1][0] + roots[2][0]) / 2 - mid) * along * 0.9;
        for (let j = 2; j > 0; j--) bend(i, turns[f].ends[j], ACROSS, turns[f].by[j] * smooth((s - JOINTS[j] * spines[f].total) / (SOFT[j] * long) + 0.5));
      }
      if (isThumb[i]) return;
      // Which knuckle this skin belongs to, as a number between the fingers.
      let k = f;
      if (f < 0) {
        k = 0;
        while (k < 3 && p[0] < roots[k + 1][0]) k++;
        if (k < 3 && p[0] < roots[k][0]) k += (roots[k][0] - p[0]) / (roots[k][0] - roots[k + 1][0]);
      }
      const [a, b] = [Math.floor(k), Math.min(3, Math.floor(k) + 1)];
      const root = mix(roots[a], roots[b], k - a);
      const angle = turns[a].by[0] + (turns[b].by[0] - turns[a].by[0]) * (k - a);
      bend(i, root, ACROSS, angle * smooth((p[1] - root[1]) / (SOFT[0] * long) + 0.5));
    });

    // The thumb swings from its root by the wrist, turns at its knuckle, and closes at the tip.
    const base = [0.032 * long, 0.035 * long, 0.022 * long];
    const t = spine(flat, hand.thumb, base);
    const knuckle = t.spot(t.total * 0.5);
    const last = t.spot(t.total * 0.77);
    const tip = t.spot(t.total);
    const was = unit(sub(tip, knuckle));
    const want = unit(thumb.to);
    const axis = unit(cross(was, want));
    const swing = Math.acos(Math.max(-1, Math.min(1, dot(was, want))));
    const curl = unit(cross(want, [-0.4, -0.5, -0.6]));
    const back = spin(curl, axis, -swing);
    flat.forEach((p, i) => {
      if (mine[i] >= 0) return;
      const s = t.how(p);
      // Skin near the root of the thumb goes with it, less and less towards the palm.
      const off = Math.hypot(...sub(p, t.spot(Math.max(0, Math.min(t.total, s)))));
      const near = isThumb[i] ? 1 : smooth((0.05 * long - off) / (0.03 * long)) * smooth((s - 0.008) / 0.03);
      if (!near) return;
      bend(i, last, back, (thumb.tip * Math.PI) / 180 * near * smooth((s - t.total * 0.77) / (0.02 * long) + 0.5));
      bend(i, knuckle, axis, swing * (1 - thumb.base) * near * smooth((s - t.total * 0.5) / (0.034 * long) + 0.5));
      bend(i, base, axis, swing * thumb.base * near * smooth(s / (0.06 * long)));
    });

    const { position, normal } = hand.geometry.attributes;
    const out = (p, k) => hand.axes[0][k] * p[0] + hand.axes[1][k] * p[1] + hand.axes[2][k] * p[2];
    hand.ids.forEach((id, i) => {
      position.setXYZ(id, ...[0, 1, 2].map(k => out(points[i], k) + hand.wrist[k]));
      normal.setXYZ(id, ...unit([0, 1, 2].map(k => out(normals[i], k))));
    });
    position.needsUpdate = normal.needsUpdate = true;
    // Where a handle goes, for whoever puts something in this hand: from the wrist, before the figure is scaled.
    const inHand = p => [0, 1, 2].map(k => out(p, k));
    return {
      along: hand.axes[1],
      palm: hand.axes[2],
      handle: unit(inHand([1, HANDLE.lean, 0])),
      middle: inHand([-0.012 * long, HANDLE.along * long, HANDLE.palm * long])
    };
  }

  const liveHands = new WeakMap();

  /**
   * Subtle continuous finger articulation for live 3D views so hands never appear frozen like clay.
   * Reuses cached hand rest positions after the first pass.
   */
  function animateHands(figure, seconds, mood = 'idle') {
    if (!figure || !figure.bones || !figure.at || seconds == null) return;
    let cache = liveHands.get(figure);
    if (!cache) {
      cache = [];
      ['L', 'R'].forEach(side => {
        if (!figure.bones[`Hand${side}`] || !figure.bones[`Fingers${side}`]) return;
        try {
          const hand = read(figure, side);
          if (!hand.fingers.every(Boolean) || !hand.thumb.length) return;
          const basePos = hand.ids.map(id => [
            hand.geometry.attributes.position.getX(id),
            hand.geometry.attributes.position.getY(id),
            hand.geometry.attributes.position.getZ(id)
          ]);
          const baseNorm = hand.ids.map(id => [
            hand.geometry.attributes.normal.getX(id),
            hand.geometry.attributes.normal.getY(id),
            hand.geometry.attributes.normal.getZ(id)
          ]);
          const roots = hand.fingers.map(list => {
            const low = list.reduce((m, i) => Math.min(m, hand.flat[i][1]), 9);
            const base = list.filter(i => hand.flat[i][1] < low + 0.014 * hand.long);
            return base.reduce((s, i) => s.map((v, k) => v + hand.flat[i][k] / Math.max(1, base.length)), [0, 0, 0]);
          });
          cache.push({ side, hand, basePos, baseNorm, roots });
        } catch { /* fallback quietly if a figure uses simplified hand topology */ }
      });
      liveHands.set(figure, cache);
    }
    if (!cache.length) return;
    const amp = mood === 'talk' ? 0.14 : 0.075;
    const speed = mood === 'talk' ? 2.4 : 1.15;
    cache.forEach(({ side, hand, basePos, baseNorm, roots }, sIdx) => {
      const { position, normal } = hand.geometry.attributes;
      const out = (p, k) => hand.axes[0][k] * p[0] + hand.axes[1][k] * p[1] + hand.axes[2][k] * p[2];
      const inv = v => [dot(v, hand.axes[0]), dot(v, hand.axes[1]), dot(v, hand.axes[2])];
      // Start from rest buffers so oscillations never drift.
      hand.ids.forEach((id, i) => {
        position.setXYZ(id, basePos[i][0], basePos[i][1], basePos[i][2]);
        normal.setXYZ(id, baseNorm[i][0], baseNorm[i][1], baseNorm[i][2]);
      });
      hand.fingers.forEach((list, f) => {
        const phase = seconds * speed + f * 0.65 + sIdx * 1.4;
        const curl = Math.sin(phase) * amp + Math.sin(phase * 0.43) * amp * 0.4;
        const root = roots[f];
        list.forEach(idx => {
          const id = hand.ids[idx];
          const rel = sub(basePos[idx], hand.wrist);
          const local = inv(rel);
          const dist = Math.max(0, local[1] - root[1]);
          const w = smooth(dist / (0.045 * hand.long));
          const moved = spin(sub(local, root), [1, 0, 0], curl * w).map((v, k) => v + root[k]);
          position.setXYZ(id, ...[0, 1, 2].map(k => out(moved, k) + hand.wrist[k]));
          const nl = inv(baseNorm[idx]);
          const rn = spin(nl, [1, 0, 0], curl * w);
          normal.setXYZ(id, ...unit([0, 1, 2].map(k => out(rn, k))));
        });
      });
      position.needsUpdate = normal.needsUpdate = true;
      // Gently articulate the shared Fingers bone too for larger silhouette motion.
      const fingerBone = figure.bones[`Fingers${side}`];
      if (fingerBone) fingerBone.rotation.x += Math.sin(seconds * speed + sIdx * 1.3) * (mood === 'talk' ? 0.11 : 0.055);
    });
  }

  Object.assign(GM.figure, { shapeHand, animateHands });
})(window.GM = window.GM || {});
