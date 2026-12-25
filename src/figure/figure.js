(function (GM) {
  'use strict';

  GM.figure = GM.figure || {};

  // Dresses the shaped body in skin, hair and a uniform, and stands it up on a skeleton.

  // Lengths in metres. top and side are hair on the crown and round the ears; curl is how clumped it grows.
  const CUTS = {
    bald: { stubble: 0.12 },
    buzz: { stubble: 0.8, top: 0.0042, side: 0.003, curl: 0.1, layers: 6 },
    fade: { stubble: 0.85, top: 0.013, side: 0.0016, curl: 0.55, layers: 10, faded: true },
    hightop: { stubble: 0.85, top: 0.066, side: 0.0025, curl: 0.75, layers: 22, flat: 1, faded: true },
    afro: { stubble: 0.9, top: 0.062, side: 0.044, curl: 0.95, layers: 22 },
    curls: { stubble: 0.85, top: 0.034, side: 0.0035, curl: 1, layers: 18, faded: true, dense: 0.95 },
    crop: { stubble: 0.7, top: 0.016, side: 0.007, curl: 0.2, layers: 12, comb: 0.9 },
    braids: { stubble: 0.35, top: 0.0085, side: 0.0075, curl: 0.35, layers: 10, rows: 3.9 },
    dreads: { stubble: 0.8, top: 0.012, side: 0.01, curl: 0.8, layers: 8, locs: true },
    quiff: { stubble: 0.7, top: 0.03, side: 0.005, curl: 0.12, layers: 20, comb: -0.9, faded: true },
    slick: { stubble: 0.45, card: 'short04' },
    swept: { stubble: 0.45, card: 'short01' }
  };
  const FACIAL = {
    none: { shade: 0, len: [0, 0, 0] },
    stubble: { shade: 0.5, len: [0, 0, 0] },
    goatee: { shade: 0.25, len: [0, 0.0055, 0.0045] },
    short: { shade: 0.7, len: [0.0042, 0.0058, 0.0042] },
    full: { shade: 0.8, len: [0.0125, 0.0165, 0.0065] }
  };
  const MAX_LAYERS = 22;

  const textures = new Map();

  function picture(T, model, name) {
    if (!textures.has(name)) {
      const t = new T.Texture(model.images[name]);
      t.colorSpace = T.SRGBColorSpace;
      t.anisotropy = 4;
      t.needsUpdate = true;
      textures.set(name, t);
    }
    return textures.get(name);
  }

  const prints = new Map();

  /** The club's short name and the player's number, front on the left half and back on the right. */
  function printFor(T, kit) {
    const key = JSON.stringify(kit);
    if (prints.has(key)) return prints.get(key);
    const canvas = document.createElement('canvas');
    canvas.width = 1024;
    canvas.height = 720;
    const g = canvas.getContext('2d');
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    const text = (value, x, y, size) => {
      g.font = `800 ${size}px 'Barlow Condensed', 'Arial Narrow', sans-serif`;
      g.lineWidth = size * 0.09;
      g.lineJoin = 'round';
      g.strokeStyle = kit.outline;
      g.strokeText(value, x, y);
      g.fillStyle = kit.ink;
      g.fillText(value, x, y);
    };
    text(kit.short, 256, 258, 92);
    text(kit.number, 256, 395, 190);
    text(kit.number, 768, 330, 260);
    const t = new T.CanvasTexture(canvas);
    t.flipY = false;
    t.colorSpace = T.SRGBColorSpace;
    t.anisotropy = 8;
    if (prints.size > 60) {
      prints.forEach(old => old.dispose());
      prints.clear();
    }
    prints.set(key, t);
    return t;
  }

  const light = hex => [1, 3, 5].reduce((s, i, k) => s + parseInt(hex.slice(i, i + 2), 16) * [0.3, 0.59, 0.11][k], 0) / 255;

  function kitFor(p, look) {
    const [primary, secondary] = (p.teamId && GM.data.TEAM_COLORS[p.teamId]) || ['#3b3f49', '#c9ced8'];
    const far = Math.abs(light(primary) - light(secondary)) > 0.28;
    const ink = far ? secondary : light(primary) > 0.55 ? '#14161c' : '#ffffff';
    const team = p.teamId ? GM.core.getTeam(p.teamId) : null;
    return { main: primary, trim: far ? secondary : ink, ink, outline: light(primary) > 0.55 ? '#ffffff' : '#0c0d11', short: team ? team.short : '', number: String(look.number) };
  }

  function geometryFor(T, model, part, pos, normal, layers = 0) {
    const g = layers ? new T.InstancedBufferGeometry() : new T.BufferGeometry();
    g.setAttribute('position', new T.BufferAttribute(pos, 3));
    g.setAttribute('normal', new T.BufferAttribute(normal, 3));
    g.setAttribute('uv', new T.BufferAttribute(part.uv, 2));
    g.setAttribute('skinIndex', new T.BufferAttribute(part.bones, 4));
    g.setAttribute('skinWeight', new T.BufferAttribute(part.weights, 4, true));
    g.setIndex(new T.BufferAttribute(part.tris, 1));
    if (layers) {
      g.instanceCount = layers;
      g.setAttribute('aLayer', new T.InstancedBufferAttribute(Float32Array.from({ length: layers }, (_, i) => (i + 1) / layers), 1));
    }
    if (part.extra.hair) {
      if (!part.packed) {
        const pack = keys => Float32Array.from({ length: part.n * 4 }, (_, i) => part.extra[keys[i % 4]][i >> 2]);
        part.packed = { grow: pack(['hair', 'recede', 'crown', 'fade']), beard: pack(['beard', 'goatee', 'stache', 'ao']), rest: part.rest || GM.figure.place(part, model.rest) };
      }
      g.setAttribute('aGrow', new T.BufferAttribute(part.packed.grow, 4));
      g.setAttribute('aBeard', new T.BufferAttribute(part.packed.beard, 4));
      g.setAttribute('aCloth', new T.BufferAttribute(part.extra.jersey, 1));
      g.setAttribute('aRest', new T.BufferAttribute(part.packed.rest, 3));
    }
    if (part.extra.edge) {
      g.setAttribute('aEdge', new T.BufferAttribute(part.extra.edge, 1));
      g.setAttribute('aWaist', new T.BufferAttribute(part.extra.waist || new Float32Array(part.n).fill(1), 1));
    }
    return g;
  }

  /** Locs: tapered strands hanging from points spread over the scalp. */
  function locs(T, model, scalpPos, scalpNormal, look, head) {
    const part = model.parts.Scalp;
    const roots = [];
    for (let i = 0; i < part.n; i++) {
      if (part.extra.hair[i] - look.hairline * 0.062 * part.extra.recede[i] < 0.008) continue;
      const p = [scalpPos[i * 3], scalpPos[i * 3 + 1], scalpPos[i * 3 + 2]];
      if (roots.every(r => Math.hypot(r.p[0] - p[0], r.p[1] - p[1], r.p[2] - p[2]) > 0.0165)) roots.push({ p, n: [scalpNormal[i * 3], scalpNormal[i * 3 + 1], scalpNormal[i * 3 + 2]], i });
    }
    const SIDES = 7;
    const STEPS = 11;
    const pos = [];
    const nrm = [];
    const uv = [];
    const tris = [];
    const chance = k => GM.core.hash01(`${look.number}:${look.skin}:${k}`);
    const length = 0.1 + chance('loc') * 0.1;
    roots.forEach((r, n) => {
      const start = pos.length / 3;
      const [nx, ny, nz] = r.n;
      const front = Math.max(0, r.p[2] - head[2] - 0.02) * 9;
      // Leaves the scalp low and away from a side parting, falls clear of the face, then hangs.
      const over = Math.max(0, ny);
      const side = r.p[0] > 0.012 + 0.01 * chance(`${n}p`) ? 1 : -1;
      const out = [nx * 0.9 + side * over * 0.75, ny * 0.3, nz * 0.7 - front * 0.55 - over * 0.25];
      const long = length * (0.85 + chance(`${n}l`) * 0.3) * (1 + over * 0.5);
      const sway = [(chance(`${n}x`) - 0.5) * 0.35, 0, (chance(`${n}z`) - 0.5) * 0.35];
      let at = [r.p[0] - nx * 0.004, r.p[1] - ny * 0.004, r.p[2] - nz * 0.004];
      let dir = out;
      for (let s = 0; s <= STEPS; s++) {
        const t = s / STEPS;
        const width = (0.0046 + chance(`${n}w`) * 0.0012) * (1 - 0.35 * t) * (0.94 + 0.12 * Math.sin(s * 2.4 + n)) * (s === STEPS ? 0.45 : 1);
        const len = Math.hypot(...dir) || 1;
        const d = dir.map(v => v / len);
        const a = Math.abs(d[1]) > 0.9 ? [1, 0, 0] : [0, 1, 0];
        let u = [d[1] * a[2] - d[2] * a[1], d[2] * a[0] - d[0] * a[2], d[0] * a[1] - d[1] * a[0]];
        const ul = Math.hypot(...u);
        u = u.map(v => v / ul);
        const v = [d[1] * u[2] - d[2] * u[1], d[2] * u[0] - d[0] * u[2], d[0] * u[1] - d[1] * u[0]];
        for (let k = 0; k < SIDES; k++) {
          const w = (k / SIDES) * Math.PI * 2;
          const q = [0, 1, 2].map(i => u[i] * Math.cos(w) + v[i] * Math.sin(w));
          pos.push(at[0] + q[0] * width, at[1] + q[1] * width, at[2] + q[2] * width);
          nrm.push(...q);
          uv.push(k / SIDES, t * long * 60);
        }
        if (s < STEPS) {
          for (let k = 0; k < SIDES; k++) {
            const [a0, a1] = [start + s * SIDES + k, start + s * SIDES + ((k + 1) % SIDES)];
            tris.push(a0, a0 + SIDES, a1, a1, a0 + SIDES, a1 + SIDES);
          }
        }
        at = at.map((c, i) => c + (d[i] * long) / STEPS);
        // Slide round the head instead of through it.
        const c = [at[0] - head[0], at[1] - head[1] - 0.045, at[2] - head[2] - 0.012];
        const squash = [c[0] / 0.088, c[1] / 0.118, c[2] / 0.108];
        const inside = Math.hypot(...squash);
        if (inside < 1.06 && at[1] > head[1] - 0.02) at = [head[0] + (c[0] / inside) * 1.06, head[1] + 0.045 + (c[1] / inside) * 1.06, head[2] + 0.012 + (c[2] / inside) * 1.06];
        else if (at[1] <= head[1] - 0.02) {
          const neckR = Math.hypot(at[0] - head[0], at[2] - head[2] + 0.012);
          if (neckR < 0.076) { at[0] = head[0] + ((at[0] - head[0]) / neckR) * 0.076; at[2] = head[2] - 0.012 + ((at[2] - head[2] + 0.012) / neckR) * 0.076; }
        }
        dir = [d[0] * 0.72 + sway[0] * 0.2, d[1] * 0.72 - 0.42, d[2] * 0.72 + sway[2] * 0.2 - (at[2] > head[2] + 0.06 ? 0.16 : 0)];
      }
    });
    const g = new T.BufferGeometry();
    g.setAttribute('position', new T.Float32BufferAttribute(pos, 3));
    g.setAttribute('normal', new T.Float32BufferAttribute(nrm, 3));
    g.setAttribute('uv', new T.Float32BufferAttribute(uv, 2));
    g.setIndex(tris);
    return g;
  }

  // The eye line above the head joint, and how far a headband drops towards the back of the head.
  const EYE_LINE = 0.0446;
  const tilt = z => Math.max(0, 0.05 - z) * 0.13;

  const ONE = { value: 1 };

  /** Builds a player. `full` adds the legs and shoes; a portrait does without them. */
  function create(model, look, kit, { full = false } = {}) {
    const T = window.THREE;
    const F = GM.figure;
    const M = F.materials;
    const made = [];
    const root = new T.Group();
    const body = F.bodyFor(model, look);
    const joints = F.jointsOf(model, body);

    const bones = model.bones.map((b, i) => {
      const bone = new T.Bone();
      bone.name = b.name;
      const up = b.parent < 0 ? [0, 0, 0] : joints[b.parent];
      bone.position.set(joints[i][0] - up[0], joints[i][1] - up[1], joints[i][2] - up[2]);
      return bone;
    });
    model.bones.forEach((b, i) => (b.parent < 0 ? root : bones[b.parent]).add(bones[i]));
    root.updateMatrixWorld(true);
    const skeleton = new T.Skeleton(bones);
    const byName = Object.fromEntries(bones.map(b => [b.name, b]));
    const at = Object.fromEntries(model.bones.map((b, i) => [b.name, joints[i]]));

    const wear = (geometry, material, shadow = true) => {
      const mesh = new T.SkinnedMesh(geometry, material);
      mesh.bind(skeleton, root.matrixWorld);
      mesh.frustumCulled = false;
      mesh.castShadow = shadow;
      mesh.receiveShadow = true;
      root.add(mesh);
      made.push(geometry, material);
      return mesh;
    };

    const place = name => F.place(model.parts[name], body);
    const simple = name => {
      const pos = place(name);
      return geometryFor(T, model, model.parts[name], pos, F.normalsOf(pos, model.parts[name].tris, model.parts[name].weld));
    };

    const cut = CUTS[look.hairstyle] || CUTS.buzz;
    const facial = FACIAL[look.beard.style] || FACIAL.none;
    const colour = hex => new T.Color(hex);
    const hairTone = { value: colour(look.hair) };
    const dark = look.tight ? 'dark' : 'light';
    const shared = { uHairTone: hairTone, uHairline: { value: look.hairline } };

    // ---- skin
    const skinPart = model.parts.Skin;
    const skinPos = place('Skin');
    const skinNormal = F.normalsOf(skinPos, skinPart.tris, skinPart.weld);
    const skinMaterial = M.skin(T, {
      ...shared,
      uHead0: { value: picture(T, model, `head_${dark}_young`) },
      uHead1: { value: picture(T, model, `head_${dark}_mid`) },
      uHead2: { value: picture(T, model, `head_${dark}_old`) },
      uBody0: { value: picture(T, model, `body_${dark}_young`) },
      uBody1: { value: picture(T, model, `body_${dark}_old`) },
      uTone: { value: colour(look.skin) },
      uLines: { value: look.lines },
      uStubble: { value: cut.stubble || 0 },
      uBeardShade: { value: facial.shade * look.beard.amount },
      uGrey: { value: look.grey },
      uContrast: { value: look.tight ? 0.8 : 1 }
    });
    const round = F.rounded(model.skin, skinPos, skinNormal);
    wear(geometryFor(T, model, model.skin, round.pos, round.normal), skinMaterial);
    const patchOf = name => {
      const pos = place(name);
      return { pos, normal: F.skinNormals(model, model.parts[name], skinPart, skinNormal) };
    };
    const scalp = patchOf('Scalp');
    wear(geometryFor(T, model, model.parts.Scalp, scalp.pos, scalp.normal), skinMaterial);

    // ---- hair and beard
    const bandY = at.Head[1] + EYE_LINE + 0.068;
    const crownY = scalp.pos.reduce((m, v, i) => (i % 3 === 1 && v > m ? v : m), -9);
    const furry = (name, p, layers, extra) => wear(geometryFor(T, model, model.parts[name], p.pos, p.normal, Math.min(MAX_LAYERS, layers)), M.fur(T, {
      ...shared,
      uTop: { value: cut.top || 0 }, uSide: { value: cut.side || 0 }, uFlat: { value: cut.flat || 0 }, uCeiling: { value: crownY + 0.03 },
      uCurl: { value: cut.curl || 0 }, uRows: { value: cut.rows || 0 }, uDense: { value: cut.dense || 1 }, uComb: { value: cut.comb || 0 },
      uBandY: { value: look.headband ? bandY : -9 }, uBandZ: { value: at.Head[2] + 0.012 }, uIsBeard: { value: 0 }, uBeardLen: { value: new T.Vector3() }, uGrey: { value: look.grey }, ...extra
    }), false);
    if (cut.layers) furry('Scalp', scalp, cut.layers, {});
    const beardLen = facial.len.map(v => v * look.beard.amount);
    if (Math.max(...beardLen) > 0.001) {
      furry('Chin', patchOf('Chin'), facial.len[0] > 0.01 ? 16 : 8, {
        uIsBeard: ONE, uBeardLen: { value: new T.Vector3(...beardLen) }, uGrey: { value: look.beardGrey }, uCurl: { value: look.tight ? 0.75 : 0.25 }, uRows: { value: 0 }
      });
    }
    if (cut.card) {
      wear(simple(`Hair_${cut.card}`), M.cards(T, { ...shared, uCard: { value: picture(T, model, `hair_${cut.card}`) }, uGrey: { value: look.grey }, uKeep: { value: 2.4 } }));
    }
    if (cut.locs) {
      const mesh = new T.Mesh(locs(T, model, scalp.pos, scalp.normal, look, at.Head), new T.MeshPhysicalMaterial({ color: colour(look.hair).lerp(colour('#77716b'), look.grey * 0.7), roughness: 0.75, specularIntensity: 0.4 }));
      mesh.position.set(-at.Head[0], -at.Head[1], -at.Head[2]);
      mesh.castShadow = mesh.receiveShadow = true;
      mesh.frustumCulled = false;
      byName.Head.add(mesh);
      made.push(mesh.geometry, mesh.material);
    }
    const browTone = { value: colour(look.hair).multiplyScalar(0.75) };
    wear(simple(`Brows${look.brows + 1}`), M.cards(T, { uHairTone: browTone, uCard: { value: picture(T, model, `brows${look.brows + 1}`) }, uGrey: { value: look.grey * 0.6 }, uKeep: { value: 0 }, uThick: { value: 0.017 } }, 0.2), false);
    wear(simple('Lashes'), M.cards(T, { uHairTone: { value: colour('#120d0b') }, uCard: { value: picture(T, model, 'lashes') }, uGrey: { value: 0 }, uKeep: { value: 0 } }, 0.3), false);

    // ---- eyes
    const eyes = simple('Eyes');
    if (!model.eyeUv) model.eyeUv = model.parts.Eyes.uv.map((v, i) => (i % 2 ? 1 - v : v));
    eyes.setAttribute('uv', new T.BufferAttribute(model.eyeUv, 2));
    wear(eyes, M.eye(T, picture(T, model, `eye_${{ lightbrown: 'brownlight' }[look.iris] || look.iris}`)), false);

    // ---- uniform
    const dye = { uMain: { value: colour(kit.main) }, uTrim: { value: colour(kit.trim) }, uSecond: { value: colour(kit.main) }, uPrint: { value: printFor(T, kit) } };
    wear(simple('Jersey'), M.cloth(T, { ...dye, uHasPrint: ONE, uBand: { value: 0.012 } }), false);
    if (full) {
      wear(simple('Shorts'), M.cloth(T, { ...dye, uHasPrint: { value: 0 }, uBand: { value: 0.014 } }));
      const shoeUv = simple('Shoes');
      shoeUv.setAttribute('uv', new T.BufferAttribute(model.parts.Shoes.uv.map((v, i) => (i % 2 ? 1 - v : v)), 2));
      wear(shoeUv, new T.MeshPhysicalMaterial({ map: picture(T, model, 'shoes'), color: colour('#ffffff').lerp(colour(kit.main), 0.12), roughness: 0.45 }));
    }
    if (look.headband) {
      const band = new T.Mesh(F.headband(T, model, [skinPos, scalp.pos], bandY, at.Head[2] + 0.012), new T.MeshPhysicalMaterial({ color: kit.trim, roughness: 0.85, sheen: 0.5, side: T.DoubleSide }));
      band.position.set(-at.Head[0], -at.Head[1], -at.Head[2]);
      band.castShadow = band.receiveShadow = true;
      byName.Head.add(band);
      made.push(band.geometry, band.material);
    }

    // ---- stand at his real height, with a head that does not grow as fast as the rest
    let top = -9;
    for (let i = 1; i < scalp.pos.length; i += 3) top = Math.max(top, scalp.pos[i]);
    const shoes = place('Shoes');
    let floor = 9;
    for (let i = 1; i < shoes.length; i += 3) floor = Math.min(floor, shoes[i]);
    const scale = look.heightCm / 100 / (top - floor);
    root.scale.setScalar(scale);
    root.position.y = -floor * scale;
    byName.Head.scale.setScalar(Math.pow(200 / look.heightCm, 0.35));

    const figure = { root, bones: byName, at, scale, look, dispose() { made.forEach(x => F.kept.has(x) || x.dispose()); skeleton.dispose(); root.removeFromParent(); } };
    F.stand(figure);
    return figure;
  }

  /** Least squares: the weights that make rows * weights come closest to the targets. */
  function fit(rows, targets) {
    const n = rows[0].length;
    const m = Array.from({ length: n }, (_, i) => Float64Array.from({ length: n + 1 }, (_, j) => (i === j ? 1e-6 : 0)));
    rows.forEach((row, k) => {
      for (let i = 0; i < n; i++) {
        for (let j = 0; j < n; j++) m[i][j] += row[i] * row[j];
        m[i][n] += row[i] * targets[k];
      }
    });
    for (let i = 0; i < n; i++) {
      for (let r = 0; r < n; r++) {
        if (r === i) continue;
        const f = m[r][i] / m[i][i];
        for (let j = i; j <= n; j++) m[r][j] -= f * m[i][j];
      }
    }
    return m.map((row, i) => row[n] / row[i]);
  }

  /** A loop round the brow that hugs whatever head it is on. It sits lower at the back, by the same slope as the hair under it. */
  function headband(T, model, points, middleY, middleZ) {
    const AROUND = 72;
    const HALF = 0.0185;
    const wave = (a, y) => {
      const h = (y - middleY) * 20;
      const row = [1, Math.cos(a), Math.cos(2 * a), Math.cos(3 * a), Math.cos(4 * a), Math.sin(a), Math.sin(2 * a)];
      return [...row, h, h * Math.cos(a), h * Math.cos(2 * a), h * h];
    };
    const rows = [];
    const reach = [];
    points.forEach(list => {
      for (let i = 0; i < list.length; i += 3) {
        const [x, z] = [list[i], list[i + 2] - middleZ];
        const y = list[i + 1] + tilt(z);
        if (Math.abs(y - middleY) > 0.028 || Math.hypot(x, z) < 0.055 || Math.hypot(x, z) > 0.13) continue;
        rows.push(wave(Math.atan2(x, z), y));
        reach.push(Math.hypot(x, z));
      }
    });
    const weights = fit(rows, reach);
    const pos = [];
    const tris = [];
    // Across the towelling: tucked in at the rims, full in the middle.
    const section = [[-1, 0.0005], [-0.94, 0.0036], [-0.5, 0.0056], [0, 0.0061], [0.5, 0.0056], [0.94, 0.0036], [1, 0.0005]];
    section.forEach(([up, out], r) => {
      for (let k = 0; k < AROUND; k++) {
        const a = (k / AROUND) * Math.PI * 2;
        const y = middleY + up * HALF;
        const far = wave(a, y).reduce((sum, v, i) => sum + v * weights[i], 0) + out;
        const z = Math.cos(a) * far;
        pos.push(Math.sin(a) * far, y - tilt(z), middleZ + z);
        if (r < section.length - 1) {
          const [i, j] = [r * AROUND + k, r * AROUND + ((k + 1) % AROUND)];
          tris.push(i, j, i + AROUND, j, j + AROUND, i + AROUND);
        }
      }
    });
    const g = new T.BufferGeometry();
    g.setAttribute('position', new T.Float32BufferAttribute(pos, 3));
    g.setIndex(tris);
    g.computeVertexNormals();
    return g;
  }

  /** Arms down, weight even, chest up. `time` in seconds adds breathing and small shifts. */
  function stand(figure, time = null) {
    const T = window.THREE;
    const { bones, at } = figure;
    const world = {};
    const turnOf = name => world[name] || new T.Quaternion();
    const aim = (name, child, to, parent) => {
      const from = new T.Vector3(at[child][0] - at[name][0], at[child][1] - at[name][1], at[child][2] - at[name][2]).normalize();
      const q = new T.Quaternion().setFromUnitVectors(from, new T.Vector3(...to).normalize());
      world[name] = q;
      bones[name].quaternion.copy(turnOf(parent).clone().invert().multiply(q));
    };
    const t = time || 0;
    const live = time == null ? 0 : 1;
    const breath = Math.sin(t * 1.5) * live;
    const sway = Math.sin(t * 0.55) * live;
    const turn = (name, x, y, z, parent) => {
      const q = new T.Quaternion().setFromEuler(new T.Euler(x, y, z));
      bones[name].quaternion.copy(q);
      world[name] = turnOf(parent).clone().multiply(q);
    };
    turn('Hips', 0, 0, sway * 0.008, null);
    turn('Spine', 0.01, 0, -sway * 0.01, 'Hips');
    turn('Chest', -0.03 + breath * 0.008, 0, 0, 'Spine');
    turn('Neck', 0.035, sway * 0.02, 0, 'Chest');
    turn('Head', -0.01 - breath * 0.006, sway * 0.045 + Math.sin(t * 0.31) * 0.05 * live, Math.sin(t * 0.42) * 0.012 * live, 'Neck');
    for (const [s, side] of [['L', 1], ['R', -1]]) {
      aim(`Clavicle${s}`, `Arm${s}`, [side * 0.985, -0.1 + breath * 0.012, -0.1], 'Chest');
      aim(`Arm${s}`, `Forearm${s}`, [side * 0.2, -1, -0.05 + breath * 0.01], `Clavicle${s}`);
      aim(`Forearm${s}`, `Hand${s}`, [side * 0.1, -1, 0.26], `Arm${s}`);
      aim(`Hand${s}`, `Fingers${s}`, [side * 0.02, -1, 0.2], `Forearm${s}`);
      aim(`Thigh${s}`, `Shin${s}`, [side * 0.09, -1, 0.02], 'Hips');
      aim(`Shin${s}`, `Foot${s}`, [side * 0.05, -1, -0.05], `Thigh${s}`);
      world[`Foot${s}`] = new T.Quaternion();
      bones[`Foot${s}`].quaternion.copy(world[`Shin${s}`].clone().invert());
    }
    figure.root.updateMatrixWorld(true);
  }

  Object.assign(GM.figure, { create, kitFor, stand, headband });
})(window.GM = window.GM || {});
