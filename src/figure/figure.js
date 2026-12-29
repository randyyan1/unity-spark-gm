(function (GM) {
  'use strict';

  GM.figure = GM.figure || {};

  // Dresses the shaped body in skin, hair and a uniform, and stands it up on a skeleton.

  // Lengths in metres. top and side are hair on the crown and round the ears; curl is how clumped it grows.
  const CUTS = {
    bald: { stubble: 0.12 },
    buzz: { stubble: 0.8, top: 0.0042, side: 0.003, curl: 0.1, layers: 6 },
    fade: { stubble: 0.85, top: 0.013, side: 0.0016, curl: 0.55, layers: 10, faded: true },
    hightop: { stubble: 0.85, top: 0.05, side: 0.0025, curl: 0.75, layers: 22, flat: 1, faded: true },
    afro: { stubble: 0.9, top: 0.062, side: 0.044, curl: 0.95, layers: 22 },
    curls: { stubble: 0.9, top: 0.016, side: 0.0035, curl: 1, layers: 12, faded: true, dense: 0.95, locks: true },
    crop: { stubble: 0.75, top: 0.007, side: 0.005, curl: 0.2, layers: 8, comb: 0.9, locks: true },
    braids: { stubble: 0.85, rows: true },
    dreads: { stubble: 0.8, top: 0.012, side: 0.01, curl: 0.8, layers: 8, locs: true },
    quiff: { stubble: 0.75, top: 0.008, side: 0.004, curl: 0.12, layers: 8, comb: -0.9, faded: true, locks: true },
    slick: { stubble: 0.75, top: 0.005, side: 0.004, curl: 0.1, layers: 6, comb: -0.9, locks: true },
    swept: { stubble: 0.75, top: 0.006, side: 0.004, curl: 0.1, layers: 6, comb: -0.5, locks: true }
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
      if (!name.startsWith('shoes') && name !== 'relief' && name !== 'head_relief') t.colorSpace = T.SRGBColorSpace; // those hold amounts, not colours
      t.anisotropy = 4;
      t.needsUpdate = true;
      textures.set(name, t);
    }
    return textures.get(name);
  }

  let smudged = null;

  /** Darkness that fades out from the middle. */
  function smudge(T) {
    if (smudged) return smudged;
    const canvas = document.createElement('canvas');
    canvas.width = canvas.height = 128;
    const g = canvas.getContext('2d');
    const fade = g.createRadialGradient(64, 64, 8, 64, 64, 64);
    [[0, 0.75], [0.45, 0.5], [0.75, 0.16], [1, 0]].forEach(([at, a]) => fade.addColorStop(at, `rgba(0,0,0,${a})`));
    g.fillStyle = fade;
    g.fillRect(0, 0, 128, 128);
    smudged = new T.CanvasTexture(canvas);
    return smudged;
  }

  const prints = new Map();

  /** The club's short name and the player's number, front on the left half and back on the right. */
  /** The club's logo, as it is sewn on the shorts. */
  function patchFor(T, kit) {
    const key = `patch:${kit.club}:${kit.main}:${kit.second}`;
    if (prints.has(key)) return prints.get(key);
    const canvas = document.createElement('canvas');
    canvas.width = canvas.height = 256;
    const team = kit.club && GM.core.getTeam(kit.club);
    if (team && team.name) {
      const nick = GM.core.nickname(team);
      GM.figure.drawLogo(canvas.getContext('2d'), { id: kit.club, nick, city: team.name.replace(nick, '').trim() }, 256, { primary: kit.main, secondary: kit.second, ink: '#ffffff' });
    }
    const t = new T.CanvasTexture(canvas);
    t.colorSpace = T.SRGBColorSpace;
    t.anisotropy = 8;
    prints.set(key, t);
    return t;
  }

  const COLLARS = ['double', 'solid', 'thin'], SIDES = ['panel', 'solid', 'twin', 'none'];

  function printFor(T, kit) {
    const key = JSON.stringify(kit);
    if (prints.has(key)) return prints.get(key);
    const canvas = document.createElement('canvas');
    canvas.width = 1396; // 30 cm either side of the middle, front and back
    canvas.height = 720;
    const g = canvas.getContext('2d');
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    // Practice pinnies use clean 1-color stencil lettering instead of game uniforms.
    const { sewn, cutOf, numbersOf } = GM.figure.uniform;
    if (kit.practice) {
      const col = { ink: kit.ink };
      sewn(g, kit.short || 'TEAM', 349, 250, 62, 290, 'block', {}, col);
      sewn(g, kit.number, 349, 392, 160, 270, 'block', {}, col);
      sewn(g, 'PRACTICE', 1047, 178, 44, 300, 'block', {}, col);
      sewn(g, kit.number, 1047, 346, 224, 340, 'block', {}, col);
    } else {
      const cut = cutOf(kit.club), digits = numbersOf(kit.club), colours = { ink: kit.ink, rim: kit.outline };
      if (kit.club) sewn(g, cut.word, 349, 250, cut.font === 'script' ? 96 : 74, 318, cut.font, cut, colours);
      sewn(g, kit.number, 349, 392, 150, 270, digits, {}, colours);
      if (kit.name) sewn(g, kit.name, 1047, 172, 50, 340, 'block', {}, { ink: kit.ink });
      sewn(g, kit.number, 1047, 346, 236, 350, digits, {}, colours);
    }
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

  /** Upper, accent and sole. Most wear white or black with a touch of the club's colour, some go all in. */
  function shoesFor(look, kit) {
    if (look.shoeOverride) {
      if (look.shoeOverride === 'white') return ['#ececea', kit.main, '#f1f0ec'];
      if (look.shoeOverride === 'black') return ['#17181b', '#2c2f36', '#1c1d20'];
      if (look.shoeOverride === 'team') return [kit.main, light(kit.trim) > 0.2 ? kit.trim : '#e9e9ea', '#f1f0ec'];
      if (look.shoeOverride === 'gold') return ['#c4a24d', '#191a1d', '#f1f0ec'];
    }
    const taste = GM.core.hash01(`${idOf(look)}:shoes`);
    const loud = light(kit.main) > 0.12 ? kit.main : kit.trim;
    if (taste < 0.42) return ['#e9e9ea', loud, '#f1f0ec'];
    if (taste < 0.66) return ['#17181b', loud, '#f1f0ec'];
    if (taste < 0.88) return [kit.main, light(kit.trim) > 0.2 ? kit.trim : '#e9e9ea', '#f1f0ec'];
    return ['#17181b', '#3a3c42', '#1c1d20'];
  }

  const idOf = look => look.key.split('|')[0];
  const light = hex => [1, 3, 5].reduce((s, i, k) => s + parseInt(hex.slice(i, i + 2), 16) * [0.3, 0.59, 0.11][k], 0) / 255;

  function kitFor(p, look) {
    if (p.isCoach) return GM.core.coachKit(p.look, p.teamId);
    const [primary, secondary] = (p.teamId && GM.data.TEAM_COLORS[p.teamId]) || ['#3b3f49', '#c9ced8'];
    const team = p.teamId ? GM.core.getTeam(p.teamId) : null;
    if (p.practiceKit) {
      const darkPinny = p.practiceKit !== 'white';
      return {
        practice: true,
        main: darkPinny ? '#22262e' : '#e6e8ec',
        trim: darkPinny ? primary : '#22262e',
        ink: darkPinny ? '#f2f3f5' : '#181b21',
        outline: null,
        club: team ? team.id : '',
        short: team ? team.short : 'BM',
        collar: 'solid',
        side: 'none',
        name: '',
        second: secondary,
        number: String(look.number)
      };
    }
    const far = Math.abs(light(primary) - light(secondary)) > 0.28;
    const ink = far ? secondary : light(primary) > 0.55 ? '#14161c' : '#ffffff';
    // Letters get a rim in the club's third shade, and none where there is no third shade to show.
    const white = '#f4f4f2';
    const outline = light(ink) < 0.7 && light(primary) < 0.55 && Math.abs(light(ink) - 0.95) > 0.2 ? white : null;
    const club = team ? team.id : '', { collar, side } = GM.figure.uniform.cutOf(club);
    const name = (p.name || '').trim().split(/\s+/).slice(1).join(' ').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toUpperCase();
    return { main: primary, trim: far ? secondary : ink, ink, outline, club, collar, side, name, second: secondary, number: String(look.number) };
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
      g.setAttribute('aWaist', new T.BufferAttribute(part.extra.waist, 1));
      g.setAttribute('aSeam', new T.BufferAttribute(part.extra.seam, 1));
      g.setAttribute('aShade', new T.BufferAttribute(part.extra.shade, 1));
    }
    return g;
  }

  /** How far out the head and neck reach in every direction from the middle of the head, as a function of a point's place. */
  function reachOf(points, middle) {
    const [AROUND, UP] = [40, 20];
    const grid = new Float32Array(AROUND * (UP + 1));
    const cell = (x, y, z) => [(Math.atan2(x, z) / (Math.PI * 2) + 1) * AROUND, (Math.acos(y) / Math.PI) * UP];
    for (let i = 0; i < points.length; i += 3) {
      const d = [0, 1, 2].map(k => points[i + k] - middle[k]);
      const far = Math.hypot(...d);
      if (far > 0.2 || d[1] < -0.17) continue;
      const [a, u] = cell(d[0] / far, d[1] / far, d[2] / far);
      for (const [da, du] of [[0, 0], [1, 0], [0, 1], [1, 1]]) {
        const at = Math.min(UP, Math.floor(u) + du) * AROUND + ((Math.floor(a) + da) % AROUND);
        grid[at] = Math.max(grid[at], far);
      }
    }
    return (x, y, z) => {
      const [a, u] = cell(x, y, z);
      const [i, j] = [Math.floor(a), Math.min(UP - 1, Math.floor(u))];
      const [s, t] = [a - i, u - j];
      const g = (q, r) => grid[(j + r) * AROUND + ((i + q) % AROUND)];
      return (g(0, 0) * (1 - s) + g(1, 0) * s) * (1 - t) + (g(0, 1) * (1 - s) + g(1, 1) * s) * t;
    };
  }

  /** Locs: tapered strands that lie back over the head from points spread over the scalp, then hang. */
  function locs(T, model, scalpPos, skinPos, look, head) {
    const part = model.parts.Scalp;
    const chance = k => GM.core.hash01(`${look.number}:${look.skin}:${k}`);
    const middle = [head[0], head[1] + 0.05, head[2] + 0.005];
    const reach = reachOf(skinPos, middle);
    const roots = [];
    for (let i = 0; i < part.n; i++) {
      if (part.extra.hair[i] - look.hairline * 0.062 * part.extra.recede[i] < 0.004) continue;
      const p = [scalpPos[i * 3], scalpPos[i * 3 + 1], scalpPos[i * 3 + 2]];
      const out = p.map((v, k) => v - middle[k]);
      const far = Math.hypot(...out);
      if (far < 0.8 * reach(...out.map(v => v / far))) continue; // the inside of the mouth
      if (roots.every(r => Math.hypot(r[0] - p[0], r[1] - p[1], r[2] - p[2]) > 0.0145)) roots.push(p);
    }
    const [SIDES, STEPS] = [7, 16];
    const [pos, nrm, uv, tris, ways] = [[], [], [], [], []];
    const length = 0.125 + chance('loc') * 0.085;
    const parting = 0.012 * (chance('parting') - 0.5);
    roots.forEach((root, n) => {
      const start = pos.length / 3;
      const own = k => chance(`${n}${k}`) - 0.5;
      const high = Math.max(0, (root[1] - middle[1]) / 0.12); // those from the crown lie over the ones below
      const side = root[0] > parting ? 1 : -1;
      const long = length * (1 + own('l') * 0.3) * (1 + high * 0.35);
      const lie = 0.003 + high * 0.011 + (own('h') + 0.5) * 0.004;
      const thick = 0.0047 + (own('w') + 0.5) * 0.0013;
      let at = root;
      let dir = null;
      for (let s = 0; s <= STEPS; s++) {
        const t = s / STEPS;
        const d3 = at.map((v, k) => v - middle[k]);
        // Away from the face first: outwards and back until he is past the temple, then straight down.
        const front = Math.max(0, Math.min(1, (d3[2] + 0.015) / 0.05));
        const top = Math.max(0, Math.min(1, d3[1] / 0.09));
        const want = [side * (0.25 * top + 0.55 * top * front) + own('x') * 0.25, -0.35 - 0.65 * (1 - front * top), -1.25 * front - 0.35 * top + own('z') * 0.25];
        const size = Math.hypot(...want);
        dir = dir ? dir.map((v, k) => v * 0.55 + (want[k] / size) * 0.45) : want.map(v => v / size);
        const len = Math.hypot(...dir);
        const next = at.map((v, k) => v + (dir[k] / len) * (long / STEPS));
        // Slide over the head, the ears and the neck instead of through them.
        const out = next.map((v, k) => v - middle[k]);
        const far = Math.hypot(...out);
        const clear = reach(...out.map(v => v / far)) + lie * Math.min(1, 0.3 + t * 3);
        if (far < clear) for (let k = 0; k < 3; k++) next[k] = middle[k] + (out[k] / far) * clear;
        const d = next.map((v, k) => v - at[k]);
        const dl = Math.hypot(...d) || 1;
        for (let k = 0; k < 3; k++) d[k] /= dl;
        dir = d;
        const a = Math.abs(d[1]) > 0.9 ? [1, 0, 0] : [0, 1, 0];
        let u = [d[1] * a[2] - d[2] * a[1], d[2] * a[0] - d[0] * a[2], d[0] * a[1] - d[1] * a[0]];
        const ul = Math.hypot(...u);
        u = u.map(v => v / ul);
        const v = [d[1] * u[2] - d[2] * u[1], d[2] * u[0] - d[0] * u[2], d[0] * u[1] - d[1] * u[0]];
        const width = thick * (1 - 0.3 * t) * (0.93 + 0.14 * Math.sin(s * 2.4 + n)) * (s === STEPS ? 0.4 : 1);
        for (let k = 0; k < SIDES; k++) {
          const w = (k / SIDES) * Math.PI * 2;
          const q = [0, 1, 2].map(i => u[i] * Math.cos(w) + v[i] * Math.sin(w));
          pos.push(at[0] + q[0] * width, at[1] + q[1] * width, at[2] + q[2] * width);
          nrm.push(...q);
          ways.push(...d);
          uv.push(k / SIDES, t * long * 60);
          if (s < STEPS) {
            const [a0, a1] = [start + s * SIDES + k, start + s * SIDES + ((k + 1) % SIDES)];
            tris.push(a0, a0 + SIDES, a1, a1, a0 + SIDES, a1 + SIDES);
          }
        }
        at = next;
      }
    });
    const g = new T.BufferGeometry();
    g.setAttribute('position', new T.Float32BufferAttribute(pos, 3));
    g.setAttribute('normal', new T.Float32BufferAttribute(nrm, 3));
    g.setAttribute('uv', new T.Float32BufferAttribute(uv, 2));
    g.setAttribute('aWay', new T.Float32BufferAttribute(ways, 3));
    g.setIndex(tris);
    return g;
  }

  /** Cornrows: thin plaits that follow the head from the hairline to the nape and end in short tails. */
  function cornrows(T, model, scalpPos, skinPos, look, head) {
    const part = model.parts.Scalp;
    const [cy, cz] = [head[1] + 0.055, head[2] + 0.004];
    const ways = [];
    for (let i = 0; i < part.n; i++) {
      const d = [scalpPos[i * 3], scalpPos[i * 3 + 1] - cy, scalpPos[i * 3 + 2] - cz];
      const far = Math.hypot(...d);
      ways.push([d[0] / far, d[1] / far, d[2] / far, far, part.extra.hair[i] - look.hairline * 0.062 * part.extra.recede[i]]);
    }
    // How far the scalp is in one direction, and how deep inside the hair, from the points closest to it.
    const sound = (x, y, z) => {
      let far = 0, hair = 0, sum = 0;
      for (const w of ways) {
        const near = w[0] * x + w[1] * y + w[2] * z;
        if (near < 0.994) continue;
        const k = 1 / (1.00005 - near) ** 2;
        far += w[3] * k;
        hair += w[4] * k;
        sum += k;
      }
      return sum ? [far / sum, hair / sum] : null;
    };
    const SIDES = 8, ROWS = 19, PLAIT = 0.0115;
    const [pos, uv, tris, lines] = [[], [], [], []];
    const chance = k => GM.core.hash01(`${look.number}:${look.skin}:${k}`);
    for (let r = 0; r < ROWS; r++) {
      const lean = ((r + 0.5) / ROWS - 0.5) * 2 * 1.72;
      const path = [];
      for (let a = 0.35; a < 3.0; a += 0.045) {
        const [c, s] = [Math.cos(a), Math.sin(a)];
        const dir = [s * Math.sin(lean), s * Math.cos(lean), c];
        const at = sound(...dir);
        if (!at || at[1] < 0.0015) {
          if (path.length > 3) break;
          path.length = 0;
          continue;
        }
        path.push({ p: [dir[0] * at[0], cy + dir[1] * at[0], cz + dir[2] * at[0]], n: dir, deep: at[1] });
      }
      if (path.length < 16) continue; // too short to plait, by the ears
      const lying = path.length;
      const tail = 0.03 + chance(`tail${r}`) * 0.03;
      const last = path[lying - 1];
      for (let k = 1; k <= 6; k++) path.push({ p: [last.p[0] * (1 + k * 0.012), last.p[1] - (tail * k) / 6, last.p[2] - 0.004 * Math.sin(k / 3)], n: last.n, deep: 0.01 });
      // Even steps along the plait, close enough to show its knots.
      const run = [0];
      for (let i = 1; i < path.length; i++) run.push(run[i - 1] + Math.hypot(...path[i].p.map((v, k) => v - path[i - 1].p[k])));
      const steps = Math.round(run[run.length - 1] / (PLAIT / 5));
      const first = pos.length / 3;
      for (let j = 0, i = 0; j <= steps; j++) {
        const want = (j / steps) * run[run.length - 1];
        while (i < path.length - 2 && run[i + 1] < want) i++;
        const t = Math.min(1, (want - run[i]) / Math.max(1e-6, run[i + 1] - run[i]));
        const between = key => path[i][key].map((v, k) => v + (path[i + 1][key][k] - v) * t);
        const [p, n] = [between('p'), between('n')];
        const along = new T.Vector3(...path[i + 1].p.map((v, k) => v - path[i].p[k])).normalize();
        const across = new T.Vector3(...n).cross(along).normalize();
        const up = along.clone().cross(across).normalize();
        if (up.dot(new T.Vector3(...n)) < 0) up.negate();
        const end = Math.min(1, j / 5, (steps - j) / 6 + 0.25);
        for (let k = 0; k < SIDES; k++) {
          const w = (k / SIDES) * Math.PI * 2;
          // Two strands crossing over: each side swells in turn.
          const swell = 1 + 0.2 * Math.sin((want / PLAIT) * Math.PI * 2 + (Math.cos(w) > 0 ? 0 : Math.PI)) * Math.abs(Math.cos(w)) + 0.07 * Math.cos((want / PLAIT) * Math.PI * 4);
          const [x, y] = [Math.cos(w) * 0.0064 * swell * end, (Math.sin(w) * 0.0046 + 0.0022) * swell * end];
          for (let q = 0; q < 3; q++) pos.push(p[q] + across.getComponent(q) * x + up.getComponent(q) * y);
          uv.push(k / SIDES, want * 60);
          lines.push(along.x, along.y, along.z);
          if (j < steps) {
            const [a, b] = [first + j * SIDES + k, first + j * SIDES + ((k + 1) % SIDES)];
            tris.push(a, b, a + SIDES, b, b + SIDES, a + SIDES);
          }
        }
      }
    }
    const g = new T.BufferGeometry();
    g.setAttribute('position', new T.Float32BufferAttribute(pos, 3));
    g.setAttribute('uv', new T.Float32BufferAttribute(uv, 2));
    g.setAttribute('aWay', new T.Float32BufferAttribute(lines, 3));
    g.setIndex(tris);
    g.computeVertexNormals();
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
    const grey = hairTone.value.r * 0.3 + hairTone.value.g * 0.5 + hairTone.value.b * 0.2;
    hairTone.value.lerp(new T.Color(grey, grey, grey), 0.22).multiplyScalar(0.85);
    const dark = look.tight ? 'dark' : 'light';
    const shared = { uHairTone: hairTone, uHairline: { value: look.hairline } };

    // ---- skin
    const skinPart = model.parts.Skin;
    const skinPos = place('Skin');
    const skinNormal = F.normalsOf(skinPos, skinPart.tris, skinPart.weld);
    const gear = look.gear || {};
    const gearTint = colour(F.gear.tint(gear.tint, kit.trim));
    const pieces = kit.outfit ? F.gear.worn({}) : F.gear.worn(look);
    const skinMaterial = M.skin(T, {
      uFuzz: { value: look.fuzz || 0 },
      uWorn: { value: pieces.map(v => new T.Vector4(...v)) },
      uGearTint: { value: gearTint },
      uLegTint: { value: colour(F.gear.tint(gear.legTint, gear.legL === 'sock' ? kit.main : kit.trim)) },
      ...shared,
      uHead0: { value: picture(T, model, `head_${dark}_young`) },
      uHead1: { value: picture(T, model, `head_${dark}_mid`) },
      uHead2: { value: picture(T, model, `head_${dark}_old`) },
      uBody0: { value: picture(T, model, `body_${dark}_young`) },
      uBody1: { value: picture(T, model, `body_${dark}_old`) },
      uRelief: { value: picture(T, model, 'relief') },
      uHeadRelief: { value: picture(T, model, 'head_relief') },
      uCut: { value: look.cut || 1 },
      uTone: { value: colour(look.skin).multiplyScalar(look.tight ? 1 : 0.8) },
      uLines: { value: look.lines },
      uStubble: { value: cut.stubble || 0 },
      uBeardShade: { value: facial.shade * look.beard.amount },
      uGrey: { value: look.grey },
      uContrast: { value: look.tight ? 0.85 : 1.3 }
    });
    const round = F.rounded(model.skin, skinPos, skinNormal);
    // An open shirt stands away from the neck by itself.
    const tuck = kit.outfit && kit.outfit.type !== 'shirt' ? F.tuck(model, body, kit.outfit.type, at.Neck) : null;
    const skinned = (part, pos, normal) => {
      if (tuck) tuck(pos = pos.slice());
      const g = geometryFor(T, model, part, pos, normal);
      if (part === model.skin) g.setAttribute('aLimb', new T.BufferAttribute(F.gear.limbsOf(model), 2));
      if (kit.outfit && part === model.skin) g.setIndex(new T.BufferAttribute(F.bareSkin(model, kit.outfit.type), 1));
      else g.setDrawRange(0, part.shown * 3);
      return wear(g, skinMaterial);
    };
    const skinMesh = skinned(model.skin, round.pos, round.normal);
    skinMesh.name = 'BodySkin';
    const patchOf = name => {
      const pos = place(name);
      return { pos, normal: F.skinNormals(model, model.parts[name], skinPart, skinNormal) };
    };
    const scalp = patchOf('Scalp');
    skinned(model.parts.Scalp, scalp.pos, scalp.normal);
    const chin = patchOf('Chin');
    skinned(model.parts.Chin, chin.pos, chin.normal);

    // ---- hair and beard
    const bandY = at.Head[1] + EYE_LINE + 0.068;
    const crownY = scalp.pos.reduce((m, v, i) => (i % 3 === 1 && v > m ? v : m), -9);
    const furry = (name, p, layers, extra) => wear(geometryFor(T, model, model.parts[name], p.pos, p.normal, Math.min(MAX_LAYERS, layers)), M.fur(T, {
      ...shared,
      uTop: { value: cut.top || 0 }, uSide: { value: cut.side || 0 }, uFlat: { value: cut.flat || 0 }, uCeiling: { value: crownY + 0.03 },
      uCurl: { value: cut.curl || 0 }, uDense: { value: cut.dense || 1 }, uComb: { value: cut.comb || 0 },
      uBandY: { value: look.headband ? bandY : -9 }, uBandZ: { value: at.Head[2] + 0.012 }, uIsBeard: { value: 0 }, uBeardLen: { value: new T.Vector3() }, uGrey: { value: look.grey }, ...extra
    }), false);
    if (cut.layers) furry('Scalp', scalp, cut.layers, {});
    const beardLen = facial.len.map(v => v * look.beard.amount);
    if (Math.max(...beardLen) > 0.001) {
      furry('Chin', chin, facial.len[0] > 0.01 ? 16 : 8, {
        uIsBeard: ONE, uBeardLen: { value: new T.Vector3(...beardLen) }, uGrey: { value: look.beardGrey }, uCurl: { value: look.tight ? 0.75 : 0.25 }
      });
    }
    if (cut.locks) {
      const middle = [at.Head[0], at.Head[1] + 0.05, at.Head[2] + 0.005];
      const part = model.parts.Scalp;
      const grows = part.extra.hair.map((v, i) => Math.min(v - look.hairline * 0.062 * part.extra.recede[i], (0.42 - Math.max(0, look.hairline - 0.35) * part.extra.crown[i]) * 0.05));
      const mesh = new T.Mesh(F.locksOf(T, look.hairstyle, part, scalp, grows, reachOf(skinPos, middle), middle, Math.floor(GM.core.hash01(`${idOf(look)}:locks`) * 1e9), look.headband ? bandY : null),
        M.locks(T, { uHairTone: hairTone, uGrey: { value: look.grey }, uCurl: { value: cut.curl > 0.5 ? 1 : 0 } }));
      mesh.position.set(-at.Head[0], -at.Head[1], -at.Head[2]);
      mesh.castShadow = mesh.receiveShadow = true;
      mesh.frustumCulled = false;
      byName.Head.add(mesh);
      made.push(mesh.geometry, mesh.material);
    }
    if (cut.locs || cut.rows) {
      const plaitTone = colour(look.hair).lerp(colour('#77716b'), look.grey * 0.7);
      const mesh = new T.Mesh((cut.locs ? locs : cornrows)(T, model, scalp.pos, skinPos, look, at.Head), M.plait(T, plaitTone));
      mesh.position.set(-at.Head[0], -at.Head[1], -at.Head[2]);
      mesh.castShadow = mesh.receiveShadow = true;
      mesh.frustumCulled = false;
      byName.Head.add(mesh);
      made.push(mesh.geometry, mesh.material);
    }
    const browTone = { value: colour(look.hair).multiplyScalar(0.7) };
    browTone.value.lerp(colour('#2b2019'), 0.45); // brows are darker and duller than fair hair, or they turn green
    wear(simple(`Brows${look.brows + 1}`), M.cards(T, { uHairTone: browTone, uCard: { value: picture(T, model, `brows${look.brows + 1}`) }, uGrey: { value: look.grey * 0.6 }, uKeep: { value: 0 }, uThick: { value: [0.02, 0.011, 0.011, 0.011, 0.024, 0.011][look.brows] }, uFull: { value: 0.88 } }, 0.2), false);
    wear(simple('Lashes'), M.cards(T, { uHairTone: { value: colour('#120d0b') }, uCard: { value: picture(T, model, 'lashes') }, uGrey: { value: 0 }, uKeep: { value: 0 }, uFull: { value: 0.6 } }, 0.3), false);

    // ---- eyes
    const eyes = simple('Eyes');
    if (!model.eyeUv) model.eyeUv = model.parts.Eyes.uv.map((v, i) => (i % 2 ? 1 - v : v));
    eyes.setAttribute('uv', new T.BufferAttribute(model.eyeUv, 2));
    const ball = eyes.attributes.position.array;
    const mid = [0, 0, 0];
    for (let i = 0; i < ball.length; i += 3) for (let k = 0; k < 3; k++) mid[k] += (k ? ball[i + k] : Math.abs(ball[i])) / (ball.length / 3);
    wear(eyes, M.eye(T, { uEye: { value: picture(T, model, `eye_${{ lightbrown: 'brownlight' }[look.iris] || look.iris}`) }, uMid: { value: new T.Vector3(...mid) } }), false);

    // ---- uniform, or a coach's clothes
    let floor = kit.outfit ? F.dressCoach(T, model, body, look, kit, full, wear) : null;
    const dye = { uMain: { value: colour(kit.main) }, uTrim: { value: colour(kit.trim) }, uSecond: { value: colour(kit.main) }, uPrint: { value: printFor(T, kit) }, uPatch: { value: patchFor(T, kit) }, uCut: { value: new T.Vector2(COLLARS.indexOf(kit.collar), SIDES.indexOf(kit.side)) } };
    if (!kit.outfit) wear(simple('Jersey'), M.cloth(T, { ...dye, uHasPrint: ONE, uBand: { value: 0.013 } }));
    if (full && !kit.outfit) wear(simple('Shorts'), M.cloth(T, { ...dye, uHasPrint: { value: 0 }, uBand: { value: 0.014 } }));
    if (full && floor == null) {
      const casual = !!(kit.outfit && kit.outfit.casualShoes);
      const chosen = kit.outfit && !casual ? null : look.shoe;
      const named = c => ({ white: '#ececea', black: '#17181b', gum: '#b07f4c', team: kit.main, second: kit.second }[c] || c || '#ececea');
      const [base, accent, sole] = (chosen ? chosen.colours.map(named) : kit.outfit ? ['#17181b', '#2b2d33', '#17181b'] : shoesFor(look, kit)).map(colour);
      const pair = simple('Shoes');
      if (kit.outfit) pair.setIndex(new T.BufferAttribute(F.underTrousers(model, model.parts.Shoes), 1));
      wear(pair, M.shoe(T, { uSheet: { value: picture(T, model, chosen ? `shoes_${chosen.look}` : 'shoes') }, uSock: { value: colour(named(chosen && chosen.sock)) }, uCollar: { value: { high: 0.963, mid: 0.953 }[chosen && chosen.cut] || 0 }, uBase: { value: base }, uAccent: { value: accent }, uSole: { value: sole } }));
    }
    if (look.glasses) {
      // How wide his head is beside the eyes, leaving out the ears, which stand off it.
      const widthAt = z => {
        let wide = 0;
        for (let i = 0; i < skinPos.length; i += 3) {
          const x = Math.abs(skinPos[i]);
          if (x > wide && x < 0.092 && Math.abs(skinPos[i + 1] - mid[1] - 0.012) < 0.012 && Math.abs(skinPos[i + 2] - z) < 0.013) wide = x;
        }
        return wide;
      };
      const frame = new T.MeshPhysicalMaterial({ color: look.glasses === 'round' ? '#6d5a36' : '#15161a', metalness: look.glasses === 'round' ? 0.9 : 0, roughness: 0.32, clearcoat: 0.6 });
      F.glasses(T, look.glasses, [mid[0], mid[1], ball.reduce((m, v, i) => (i % 3 === 2 && v > m ? v : m), -9)], widthAt).forEach(g => {
        const mesh = new T.Mesh(g, frame);
        mesh.position.set(-at.Head[0], -at.Head[1], -at.Head[2]);
        mesh.castShadow = mesh.receiveShadow = true;
        mesh.frustumCulled = false;
        byName.Head.add(mesh);
        made.push(g);
      });
      made.push(frame);
    }
    if (look.headband) {
      const kind = BANDS[gear.band] ? gear.band : 'terry';
      const cloth = M.towel(T, gearTint);
      const loop = F.headband(T, model, [skinPos, scalp.pos], bandY + BANDS[kind].higher, at.Head[2] + 0.012, BANDS[kind]);
      const ends = kind === 'tied' ? F.gear.knot(T, loop.back) : [];
      [loop.geometry, ...ends].forEach(g => {
        const mesh = new T.Mesh(g, cloth);
        mesh.position.set(-at.Head[0], -at.Head[1], -at.Head[2]);
        mesh.castShadow = mesh.receiveShadow = true;
        byName.Head.add(mesh);
        made.push(g);
      });
      made.push(cloth);
    }
    if (!kit.outfit && (gear.wristL === 'band' || gear.wristR === 'band')) {
      const cloth = M.towel(T, gearTint);
      ['L', 'R'].filter(s => gear[`wrist${s}`] === 'band').forEach(s => {
        const mesh = new T.Mesh(F.gear.cuff(T, model, skinPos, at, s), cloth);
        mesh.castShadow = mesh.receiveShadow = true;
        byName[`Forearm${s}`].add(mesh);
        made.push(mesh.geometry);
      });
      made.push(cloth);
    }

    // ---- stand at a visually perceptible height, with a head that stays natural as height grows
    let top = -9;
    for (let i = 1; i < scalp.pos.length; i += 3) top = Math.max(top, scalp.pos[i]);
    if (floor == null) floor = place('Shoes').reduce((m, v, i) => (i % 3 === 1 && v < m ? v : m), 9);
    const visCm = visualHeightCm(look.heightCm);
    const scale = visCm / 100 / (top - floor);
    root.scale.setScalar(scale);
    root.position.y = -floor * scale;
    byName.Head.scale.setScalar(Math.pow(200 / visCm, 0.52));

    // A soft shadow where each shoe meets the floor.
    const shade = full ? ['L', 'R'].map(() => {
      const spot = new T.Mesh(new T.PlaneGeometry(0.3, 0.56), new T.MeshBasicMaterial({ map: smudge(T), transparent: true, depthWrite: false, toneMapped: false }));
      root.add(spot);
      made.push(spot.geometry, spot.material);
      return spot;
    }) : [];

    const figure = { root, bones: byName, at, scale, visualHeightCm: visCm, look, shade, floor, skinMesh, coated: Boolean(kit.outfit), dispose() { made.forEach(x => F.kept.has(x) || x.dispose()); skeleton.dispose(); root.removeFromParent(); } };
    F.stand(figure);
    if (full && F.shapeHand) {
      ['L', 'R'].forEach(s => { if (figure.bones[`Hand${s}`] && figure.bones[`Fingers${s}`]) F.shapeHand(figure, s, 'rest'); });
    }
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

  // Half the height, how thick, how much steeper it drops to the back, and how much higher it sits.
  const BANDS = { terry: { half: 0.0225, thick: 0.0046, drop: 0, higher: 0 }, slim: { half: 0.0095, thick: 0.0024, drop: 0, higher: 0.007 }, tied: { half: 0.02, thick: 0.0028, drop: 0.09, higher: 0 } };

  /** A loop round the brow that hugs whatever head it is on. It sits lower at the back, by the same slope as the hair under it. */
  function headband(T, model, points, middleY, middleZ, { half: HALF, thick, drop }) {
    const AROUND = 72;
    const tilt = z => Math.max(0, 0.05 - z) * (0.13 + drop);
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
    const section = [[-1.02, -0.2], [-0.96, 0.6], [-0.7, 0.96], [0, 1], [0.7, 0.96], [0.96, 0.6], [1.02, -0.2]].map(([up, out]) => [up, 0.001 + out * thick]);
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
    const behind = (3 * AROUND + AROUND / 2) * 3;
    return { geometry: g, back: pos.slice(behind, behind + 3) };
  }

  /** At ease: weight on one leg, the other knee loose, arms hanging. Every man stands his own way. `time` in seconds adds breathing, and more `slack` makes him lean on that one leg more. */
  function stand(figure, time = null, slack = 1) {
    const T = window.THREE;
    const { bones, at, look } = figure;
    const own = trait => GM.core.hash01(`${idOf(look)}:${trait}`) * 2 - 1;
    const lead = own('leg') > 0 ? 1 : -1; // the side that carries him
    const loose = (0.75 + own('ease') * 0.25) * slack;
    const t = time || 0;
    const live = time == null ? 0 : 1;
    const breathPhase = t * 1.42 + own('pace') * 0.8;
    const breath = (Math.sin(breathPhase) + 0.22 * Math.sin(2 * breathPhase - 0.55) - 0.12) * live;
    const sway = (Math.sin(t * 0.53 + own('sway')) * 0.72 + Math.sin(t * 0.31 + 1.3) * 0.28) * live;

    const world = {};
    const spot = {};
    const turnOf = name => world[name] || new T.Quaternion();
    const vec = p => new T.Vector3(...p);
    const span = (a, b) => vec(at[b]).sub(vec(at[a]));
    const put = (name, q, parent) => {
      world[name] = q;
      bones[name].quaternion.copy(turnOf(parent).clone().invert().multiply(q));
      if (parent) spot[name] = span(parent, name).applyQuaternion(turnOf(parent)).add(spot[parent]);
    };
    const bend = (name, x, y, z, parent) => put(name, turnOf(parent).clone().multiply(new T.Quaternion().setFromEuler(new T.Euler(x, y, z))), parent);
    const aim = (name, child, to, parent, twist = 0) => {
      const way = vec(to).normalize();
      const q = new T.Quaternion().setFromUnitVectors(span(name, child).normalize(), way);
      put(name, twist ? new T.Quaternion().setFromAxisAngle(way, twist).multiply(q) : q, parent);
    };

    spot.Hips = vec(at.Hips).add(new T.Vector3(lead * (0.022 + sway * 0.0045) * loose, -0.003 * loose, sway * 0.002));
    bones.Hips.position.copy(spot.Hips);
    bend('Hips', 0, -lead * 0.04 * loose + sway * 0.008, lead * (0.035 + sway * 0.0055) * loose, null);
    bend('Spine', 0.005 - breath * 0.0035, lead * 0.025 - sway * 0.006, -lead * 0.032 * loose - sway * 0.004, 'Hips');
    bend('Chest', -0.018 + breath * 0.011, lead * 0.04, -lead * 0.024 * loose, 'Spine');
    bend('Neck', 0.035 - breath * 0.003, sway * 0.022, lead * 0.01, 'Chest');
    bend('Head', -0.015 + own('chin') * 0.03 - breath * 0.006, own('look') * 0.05 + sway * 0.042 + Math.sin(t * 0.29 + own('drift')) * 0.045 * live, own('tilt') * 0.03 + Math.sin(t * 0.42 + own('roll')) * 0.012 * live, 'Neck');
    for (const [s, side] of [['L', 1], ['R', -1]]) {
      const swing = own(`arm${s}`);
      const coat = figure.coated ? 0.055 : 0.025;
      aim(`Clavicle${s}`, `Arm${s}`, [side * 0.98, -0.24 + breath * 0.018 - side * lead * 0.025, -0.06 - breath * 0.004], 'Chest');
      aim(`Arm${s}`, `Forearm${s}`, [side * (0.14 + coat + swing * 0.018 + breath * 0.010), -1, -0.03 + swing * 0.02 + sway * 0.012], `Clavicle${s}`, side * 0.08);
      aim(`Forearm${s}`, `Hand${s}`, [side * (0.04 + coat * 0.35), -1, 0.11 + swing * 0.035 + breath * 0.020], `Arm${s}`, side * 0.14);
      aim(`Hand${s}`, `Fingers${s}`, [side * -0.04, -1, 0.06 + swing * 0.025], `Forearm${s}`, side * 0.12);
      bones[`Fingers${s}`].quaternion.identity();

      // Stand tall on the weight-bearing leg with only a slight relaxed knee break on the off leg.
      const held = side === lead;
      const hip = span('Hips', `Thigh${s}`).applyQuaternion(world.Hips).add(spot.Hips);
      const foot = new T.Vector3(side * (held ? 0.095 : 0.145), at[`Foot${s}`][1], at.Hips[2] + (held ? 0.0 : 0.032 * loose));
      const [thigh, shin] = [span(`Thigh${s}`, `Shin${s}`).length(), span(`Shin${s}`, `Foot${s}`).length()];
      const line = foot.clone().sub(hip);
      const far = Math.min(line.length(), (thigh + shin) * 0.9998);
      line.normalize();
      const along = (far * far + thigh * thigh - shin * shin) / (2 * far);
      const out = new T.Vector3(side * (held ? 0.04 : 0.16), 0, 1).projectOnPlane(line).normalize();
      const knee = hip.clone().addScaledVector(line, along).addScaledVector(out, Math.sqrt(Math.max(0, thigh * thigh - along * along)));
      aim(`Thigh${s}`, `Shin${s}`, knee.clone().sub(hip).toArray(), 'Hips', side * (held ? 0.03 : 0.12));
      aim(`Shin${s}`, `Foot${s}`, foot.clone().sub(knee).toArray(), `Thigh${s}`, side * (held ? 0.04 : 0.16));
      const yaw = side * (held ? 0.08 : 0.28);
      put(`Foot${s}`, new T.Quaternion().setFromAxisAngle(new T.Vector3(0, 1, 0), yaw), `Shin${s}`);
      const spotted = figure.shade[side > 0 ? 0 : 1];
      if (spotted) {
        spotted.rotation.set(-Math.PI / 2, 0, yaw);
        spotted.position.set(foot.x + Math.sin(yaw) * 0.08, figure.floor + 0.002, foot.z + Math.cos(yaw) * 0.08);
      }
    }
    figure.root.updateMatrixWorld(true);
  }

  /** Amplifies stature spread around 200 cm so guard-vs-center height differences read clearly while remaining natural. */
  function visualHeightCm(heightCm) {
    return Math.max(166, Math.min(242, 200 + ((heightCm || 200) - 200) * 1.38));
  }

  /** Off-court pregame/tunnel/interview clothes for a player using the shared wardrobe mesh. */
  function pregameKit(p, teamId) {
    const tid = teamId || (p && p.teamId);
    const [primary, secondary] = (tid && GM.data.TEAM_COLORS[tid]) || ['#2b3142', '#c9ced8'];
    const seed = (GM.data.TEAM_SEED || []).find(t => t.id === tid);
    const owned = (GM.core && GM.core.ownClothes ? GM.core.ownClothes(p, tid) : null) || {
      clothes: { type: 'suit', main: '#1e222a', trousers: '#1e222a', shirt: '#eceef2', tie: 'none', shoes: '#121214', casualShoes: false }
    };
    const c = owned.clothes;
    const isAth = ['zip', 'polo', 'crew', 'track'].includes(c.type);
    const trim = Math.abs(light(primary) - light(secondary)) > 0.28 ? secondary : light(primary) > 0.55 ? '#14161c' : '#ffffff';
    const outfit = {
      type: c.type,
      main: c.main,
      shirt: c.shirt,
      tie: c.tie === 'none' ? c.shirt : c.tie,
      trousers: c.trousers || c.main,
      shoes: c.shoes || '#121214',
      casualShoes: !!c.casualShoes,
      open: c.tie === 'none' && c.type === 'suit'
    };
    if (isAth && c.type === 'track') outfit.shirt = c.shirt || secondary;
    return { outfit, main: primary, trim: isAth ? trim : primary, second: secondary, short: seed ? seed.short : '' };
  }

  Object.assign(GM.figure, { create, kitFor, pregameKit, stand, headband, visualHeightCm });
})(window.GM = window.GM || {});
