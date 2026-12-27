(function (GM) {
  'use strict';

  GM.figure = GM.figure || {};

  // Sleeves, pads, tights and bands, the same as in the Unity match (unity/Assets/Match/Show/Gear.cs): keep the numbers in step.
  // Places run along the limb: 0 at the shoulder or hip, 1 at the elbow or knee, 2 at the wrist or ankle.

  const LIMBS = [['Arm', 'L'], ['Arm', 'R'], ['Thigh', 'L'], ['Thigh', 'R']];
  const CHAIN = { Arm: ['Arm', 'Forearm', 'Hand', 'Fingers'], Thigh: ['Thigh', 'Shin', 'Foot', 'Toe'] };

  /** From, to, how far it stands off the skin in metres, and 1 if it is padded. */
  const PIECES = {
    full: [0.42, 1.93, 0.0014, 0], half: [0.52, 1.42, 0.0016, 0], forearm: [1.2, 1.93, 0.0014, 0], pad: [0.72, 1.27, 0.0022, 1],
    sock: [1.42, 2.3, 0.0018, 0], tights: [0.1, 1.97, 0.0014, 0], capri: [0.1, 1.4, 0.0014, 0], calf: [1.2, 1.9, 0.0016, 0], knee: [0.7, 1.3, 0.0024, 0], kneepad: [0.74, 1.26, 0.0026, 1]
  };
  const NONE = [0, 0, 0, 0];

  const worn = look => {
    const g = look.gear || {};
    return [g.armL, g.armR, g.legL, g.legR].map(name => PIECES[name] || NONE);
  };
  const tint = (name, team) => ({ white: '#e6e6e3', black: '#1d1d20' }[name] || team);

  const minus = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
  const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
  const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
  const unit = a => { const l = Math.hypot(...a); return a.map(v => v / l); };
  const ease = (a, b, v) => { const t = Math.min(1, Math.max(0, (v - a) / (b - a))); return t * t * (3 - 2 * t); };

  /** For every corner of the skin: which limb it is on, 1 to 4 or 0 for none, and how far along. The same for everyone. */
  function limbsOf(model) {
    if (model.limbs) return model.limbs;
    const skin = model.skin;
    const joints = GM.figure.jointsOf(model, model.rest);
    const index = name => model.bones.findIndex(b => b.name === name);
    const chains = LIMBS.map(([root, side]) => CHAIN[root].map(n => index(n + side)));
    const out = new Float32Array((skin.rest.length / 3) * 2);
    const ends = chains.map(chain => chain.slice(2)); // hand and fingers, foot and toes
    for (let i = 0; i < out.length / 2; i++) {
      let most = 0.3;
      const p = [skin.rest[i * 3], skin.rest[i * 3 + 1], skin.rest[i * 3 + 2]];
      chains.forEach((chain, l) => {
        let w = 0;
        for (let k = i * 4; k < i * 4 + 4; k++) if (chain.includes(skin.bones[k])) w += skin.weights[k] / 255;
        if (w <= most) return;
        most = w;
        const [a, b, c] = chain.map(j => joints[j]);
        const [up, low] = [minus(b, a), minus(c, b)];
        const first = dot(minus(p, a), up) / dot(up, up);
        const second = dot(minus(p, b), low) / dot(low, low);
        const [u, v] = [unit(up), unit(low)];
        const side = dot(minus(p, b), unit([u[0] + v[0], u[1] + v[1], u[2] + v[2]])) / Math.hypot(...up);
        const past = ease(-0.15, 0.15, side);
        out[i * 2] = l + 1;
        let far = first + (1 + second - first) * past;
        // A thumb or a curled finger can lie beside the wrist: it is past the end of any sleeve all the same.
        let end = 0;
        for (let k = i * 4; k < i * 4 + 4; k++) if (ends[l].includes(skin.bones[k])) end += skin.weights[k] / 255;
        far = Math.max(far, far + (2.2 - far) * ease(0.6, 0.95, end));
        out[i * 2 + 1] = Math.min(2.4, Math.max(0, far));
      });
    }
    model.limbs = out;
    return out;
  }

  /** A wristband: towelling pulled over the wrist and turned in at both rims. Points are measured from the elbow. */
  function cuff(T, model, points, joints, side) {
    const [AROUND, RINGS, FROM, TO] = [40, 5, 1.7, 1.9];
    const skin = model.parts.Skin;
    const bone = name => model.bones.findIndex(b => b.name === name + side);
    const mine = [bone('Forearm'), bone('Hand')];
    const [elbow, wrist] = [joints[`Forearm${side}`], joints[`Hand${side}`]];
    const along = unit(minus(wrist, elbow));
    const length = Math.hypot(...minus(wrist, elbow));
    const u = unit(cross(along, [0, 0, 1]));
    const v = cross(along, u);
    const reach = Array.from({ length: RINGS }, () => new Float32Array(AROUND));
    const step = ((TO - FROM) * length) / (RINGS - 1);
    for (let i = 0; i < points.length / 3; i++) {
      let w = 0;
      for (let k = i * 4; k < i * 4 + 4; k++) if (mine.includes(skin.bones[k])) w += skin.weights[k];
      if (w < 128) continue;
      const q = minus([points[i * 3], points[i * 3 + 1], points[i * 3 + 2]], elbow);
      const t = (dot(q, along) - (FROM - 1) * length) / step;
      if (t < -2 || t > RINGS + 1) continue;
      const [x, y] = [dot(q, u), dot(q, v)];
      const a = Math.floor(((Math.atan2(y, x) / (Math.PI * 2)) + 1) * AROUND);
      for (let r = 0; r < RINGS; r++) {
        if (Math.abs(t - r) > 1.3) continue;
        for (let k = a - 3; k <= a + 4; k++) reach[r][k % AROUND] = Math.max(reach[r][k % AROUND], Math.hypot(x, y));
      }
    }
    reach.forEach(ring => {
      for (let k = 0; k < AROUND * 2; k++) if (!ring[k % AROUND]) ring[k % AROUND] = ring[(k + AROUND - 1) % AROUND] || 0.027;
      for (let pass = 0; pass < 4; pass++) {
        const was = Float32Array.from(ring);
        for (let k = 0; k < AROUND; k++) ring[k] = (was[k] * 2 + was[(k + 1) % AROUND] + was[(k + AROUND - 1) % AROUND]) / 4;
      }
    });
    const section = [[-0.02, -0.001], [0.03, 0.0036], [0.16, 0.0054], [0.5, 0.005], [0.84, 0.0054], [0.97, 0.0036], [1.02, -0.001]];
    const [pos, tris] = [[], []];
    section.forEach(([up, out], s) => {
      const t = Math.min(1, Math.max(0, up)) * (RINGS - 1);
      const low = Math.min(RINGS - 2, Math.floor(t));
      for (let k = 0; k < AROUND; k++) {
        const a = (k / AROUND) * Math.PI * 2;
        const far = reach[low][k] + (reach[low + 1][k] - reach[low][k]) * (t - low) + out;
        const down = (FROM - 1 + (TO - FROM) * up) * length;
        for (let c = 0; c < 3; c++) pos.push(along[c] * down + (u[c] * Math.cos(a) + v[c] * Math.sin(a)) * far);
        if (s === section.length - 1) continue;
        const [i, j] = [s * AROUND + k, s * AROUND + ((k + 1) % AROUND)];
        tris.push(i, j, i + AROUND, j, j + AROUND, i + AROUND);
      }
    });
    return shape(T, pos, tris);
  }

  /** The knot of a tied headband, and its two ends. Measured from the head joint; `back` is the middle of the band behind the head. */
  function knot(T, back) {
    const ball = new T.SphereGeometry(0.0135, 14, 10);
    ball.scale(1, 1.1, 0.8);
    ball.translate(...back);
    const ends = [-1, 1].map(side => {
      const [STEPS, length] = [12, side < 0 ? 0.165 : 0.135];
      const [pos, tris] = [[], []];
      for (let s = 0; s < STEPS; s++) {
        const t = s / (STEPS - 1);
        const wide = 0.005 + 0.015 * ease(0, 0.35, t);
        const middle = [back[0] + side * (0.006 + 0.026 * t), back[1] - length * t - 0.004, back[2] - 0.006 - 0.012 * Math.sin(t * 2.6)];
        for (let c = -1; c <= 1; c++) pos.push(middle[0] + c * wide * 0.94, middle[1], middle[2] + c * side * wide * 0.3 - (c ? 0 : 0.0035));
        if (!s) continue;
        for (let c = 0; c < 2; c++) {
          const i = (s - 1) * 3 + c;
          tris.push(i, i + 1, i + 3, i + 1, i + 4, i + 3);
        }
      }
      return shape(T, pos, tris);
    });
    return [ball, ...ends];
  }

  function shape(T, pos, tris) {
    const g = new T.BufferGeometry();
    g.setAttribute('position', new T.Float32BufferAttribute(pos, 3));
    g.setIndex(tris);
    g.computeVertexNormals();
    return g;
  }

  Object.assign(GM.figure, { gear: { worn, tint, limbsOf, cuff, knot } });
})(window.GM = window.GM || {});
