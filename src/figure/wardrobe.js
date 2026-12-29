(function (GM) {
  'use strict';

  GM.figure = GM.figure || {};

  // The coach's clothes: a suit, a shirt with slacks, and a zip-neck top in the club's colours. They are cut by
  // scripts/player-models/build_wardrobe.py on the body every player shares, and follow that body when it is shaped.

  const FOLDER = 'data/players/';
  const TEXTURES = ['wear_suit', 'wear_shirt', 'wear_shirt_normal', 'wear_zip', 'wear_shoes'];
  const NEAR = 6; // how many points of the body each point of cloth follows

  // What each outfit is made of, by the names in wardrobe.bin.
  const OUTFITS = {
    suit: { top: ['Jacket', 'wear_suit'], legs: ['Trousers', 'wear_suit'], style: 0 },
    shirt: { top: ['Shirt', 'wear_shirt'], style: 0 },
    zip: { top: ['ZipTop', 'wear_zip'], legs: ['Trousers', 'wear_suit', 0.44], style: 1 }, // the waistband would poke out over the hem
    polo: { top: ['Shirt', 'wear_shirt'], legs: ['Trousers', 'wear_suit', 0.44], style: 2 },
    crew: { top: ['ZipTop', 'wear_zip'], legs: ['Trousers', 'wear_suit', 0.44], style: 3 },
    track: { top: ['ZipTop', 'wear_zip'], legs: ['Trousers', 'wear_suit', 0.44], style: 4 }
  };
  const CUFF = -0.715; // where trousers end, so that socks and tongues stay inside them

  let opening = null;

  /** Reads the clothes once and hangs them on the model. Resolves to false when they cannot be read. */
  function openWardrobe(model) {
    if (opening) return opening;
    opening = (async () => {
      const get = async path => {
        const r = await fetch(FOLDER + path);
        if (!r.ok && r.status) throw new Error(`${path}: ${r.status}`);
        return r;
      };
      const [buffer] = await Promise.all([
        get('wardrobe.bin').then(r => r.arrayBuffer()),
        ...TEXTURES.map(async name => {
          const blob = await (await get(`textures/${name}.webp`)).blob();
          model.images[name] = await createImageBitmap(blob, { premultiplyAlpha: 'none', colorSpaceConversion: 'none' });
        })
      ]);
      const size = new DataView(buffer).getUint32(8, true);
      const head = JSON.parse(new TextDecoder().decode(new Uint8Array(buffer, 12, size)));
      const read = (Kind, [at, n]) => new Kind(buffer.slice(12 + size + at, 12 + size + at + n * Kind.BYTES_PER_ELEMENT));
      model.plain = GM.figure.bodyFor(model, PLAIN);
      const wardrobe = { parts: {}, bare: {}, near: nearest(model) };
      head.parts.forEach(p => {
        const rest = read(Float32Array, p.pos);
        const uv = read(Float32Array, p.uv);
        for (let i = 1; i < uv.length; i += 2) uv[i] = 1 - uv[i];
        const part = { name: p.name, n: p.n, rest, uv, tris: read(Uint16Array, p.tris), bones: read(Uint8Array, p.bones), weights: read(Uint8Array, p.weights), region: Float32Array.from(read(Uint8Array, p.region)) };
        wardrobe.parts[p.name] = ['Trousers', 'Jacket', 'ZipTop', 'Shirt'].includes(p.name) ? denser(part) : part;
      });
      model.wardrobe = wardrobe;
      return true;
    })().catch(err => {
      console.warn('Coach clothes unavailable:', err);
      return false;
    });
    return opening;
  }

  // The clothes were cut for a man without an athlete's muscles; scripts/player-models/build_wardrobe.py.
  const PLAIN = { build: { plain: 1 }, ancestry: {}, face: {}, aged: {}, mood: {}, old: 0, child: 0 };

  /** Finds the few closest points of the skin for every point of cloth, and how much to listen to each. */
  function nearest(model) {
    const CELL = 0.035;
    const rest = model.plain;
    const crown = jointOf(model, 'Head')[1];
    const SPAN = 128; // cells along each side: 4.5 metres, far more than a man takes up
    const cells = new Array(SPAN ** 3);
    const code = (a, b, c) => (a * SPAN + b) * SPAN + c;
    const at = v => Math.max(12, Math.min(SPAN - 13, Math.floor(v / CELL) + SPAN / 2));
    new Set(model.parts.Skin.point).forEach(v => {
      if (rest[v * 3 + 1] > crown) return;
      const key = code(at(rest[v * 3]), at(rest[v * 3 + 1]), at(rest[v * 3 + 2]));
      (cells[key] || (cells[key] = [])).push(v);
    });
    return cloth => {
      const n = cloth.length / 3;
      const ref = new Uint16Array(n * NEAR);
      const mix = new Float32Array(n * NEAR);
      const far = new Float64Array(NEAR);
      const who = new Uint16Array(NEAR);
      for (let i = 0; i < n; i++) {
        const [x, y, z] = [cloth[i * 3], cloth[i * 3 + 1], cloth[i * 3 + 2]];
        const [a, b, c] = [at(x), at(y), at(z)];
        far.fill(9);
        // Shell by shell, until nothing further out can be closer than what is already found.
        for (let r = 0; r < 12 && (far[NEAR - 1] === 9 || ((r - 1) * CELL) ** 2 < far[NEAR - 1]); r++) {
          // Only the outside of the cube: between its two faces a row has just its first and last cell.
          for (let p = -r; p <= r; p++) for (let q = -r; q <= r; q++) for (let s = -r, jump = r && Math.abs(p) < r && Math.abs(q) < r ? 2 * r : 1; s <= r; s += jump) {
            const inside = cells[code(a + p, b + q, c + s)];
            if (!inside) continue;
            for (const v of inside) {
              const d = (rest[v * 3] - x) ** 2 + (rest[v * 3 + 1] - y) ** 2 + (rest[v * 3 + 2] - z) ** 2;
              if (d >= far[NEAR - 1]) continue;
              let k = NEAR - 1;
              for (; k && far[k - 1] > d; k--) { far[k] = far[k - 1]; who[k] = who[k - 1]; }
              far[k] = d;
              who[k] = v;
            }
          }
        }
        let all = 0;
        for (let k = 0; k < NEAR; k++) all += 1 / (far[k] + 1e-4);
        for (let k = 0; k < NEAR; k++) { ref[i * NEAR + k] = who[k]; mix[i * NEAR + k] = 1 / (far[k] + 1e-4) / all; }
      }
      return { ref, mix };
    };
  }

  /** A garment on one man's body: every point moves as far as the skin under it did. */
  function hang(model, part, body) {
    const out = Float32Array.from(part.rest);
    for (let i = 0, k = 0; i < out.length; i += 3) {
      for (let j = 0; j < NEAR; j++, k++) {
        const v = part.ref[k] * 3;
        const w = part.mix[k];
        out[i] += (body[v] - model.plain[v]) * w;
        out[i + 1] += (body[v + 1] - model.plain[v + 1]) * w;
        out[i + 2] += (body[v + 2] - model.plain[v + 2]) * w;
      }
    }
    return out;
  }

  /** Four triangles for every one, so garments bend smoothly and hold crisp tailored edges. */
  function denser(part) {
    const fine = GM.figure.finer({ ...part, shown: part.tris.length / 3, extra: { region: part.region } });
    const rest = new Float32Array(fine.n * 3);
    rest.set(part.rest);
    for (let e = 0, i = part.n * 3; i < rest.length; e += 2) for (let k = 0; k < 3; k++, i++) rest[i] = (part.rest[fine.ends[e] * 3 + k] + part.rest[fine.ends[e + 1] * 3 + k]) / 2;
    return { name: part.name, n: fine.n, rest, uv: fine.uv, tris: Uint32Array.from(fine.tris), bones: fine.bones, weights: fine.weights, region: fine.extra.region };
  }

  // Where a trouser leg starts to hang free, and the heights its width is measured at. Metres on the body at rest.
  const LEG = { from: 0.05, free: -0.17, wide: -0.06, hem: -0.7, end: -0.74 };

  /**
   * Tailors the legs. The cloth was cut close, so it took the shape of the knee and calf and looked like bunched tights.
   * Real trousers fall straight from the thigh to the shoe, with a pressed crease and one soft break over the instep.
   */
  function press(part, pos) {
    const { rest, region } = part;
    const legs = [-1, 1].map(side => {
      const at = [LEG.wide, LEG.hem].map(y => {
        const r = [9, -9, 9, -9];
        for (let i = 0, v = 0; v < part.n; v++, i += 3) {
          if (!region[v] || rest[i] * side <= 0 || Math.abs(rest[i + 1] - y) > 0.035) continue;
          r[0] = Math.min(r[0], pos[i]); r[1] = Math.max(r[1], pos[i]);
          r[2] = Math.min(r[2], pos[i + 2]); r[3] = Math.max(r[3], pos[i + 2]);
        }
        return [(r[0] + r[1]) / 2, (r[2] + r[3]) / 2, (r[1] - r[0]) / 2, (r[3] - r[2]) / 2];
      });
      at[2] = [...at[1]];
      at[0][2] *= 0.94;
      at[1][2] = Math.max(at[1][2] * 1.06, at[0][2] * 0.76); // a hem as wide as the shoe asks for, never a tight ankle
      at[1][3] = Math.max(at[1][3], at[1][2] * 1.3);
      return at;
    });
    const mix = (a, b, t) => a + (b - a) * t;
    const step = (a, b, v) => { const t = Math.max(0, Math.min(1, (v - a) / (b - a))); return t * t * (3 - 2 * t); };
    for (let i = 0, v = 0; v < part.n; v++, i += 3) {
      const y = rest[i + 1];
      if (!region[v] || y > LEG.from) continue;
      const [high, low, cut] = legs[rest[i] > 0 ? 1 : 0];
      const down = (LEG.wide - y) / (LEG.wide - LEG.hem);
      let [cx, cz, hx, hz] = high.map((a, k) => mix(a, low[k], Math.min(1.06, down)));
      // The turned-up lining of the hem stays inside the leg.
      const inner = y < -0.62 && Math.hypot((pos[i] - cut[0]) / cut[2], (pos[i + 2] - cut[1]) / cut[3]) < 0.86;
      if (inner) { hx *= 0.93; hz *= 0.93; }
      const a = Math.atan2((pos[i] - cx) / hx, (pos[i + 2] - cz) / hz);
      const front = Math.exp(-((a / 0.3) ** 2)), back = Math.exp(-(((Math.PI - Math.abs(a)) / 0.3) ** 2));
      const instep = Math.max(0, Math.cos(a));
      const broken = 0.009 * instep * Math.exp(-(((y + 0.635) / 0.03) ** 2)) - 0.006 * instep * Math.exp(-(((y + 0.68) / 0.018) ** 2));
      const free = step(LEG.from, LEG.free, y);
      pos[i] = mix(pos[i], cx + Math.sin(a) * hx, free);
      pos[i + 2] = mix(pos[i + 2], cz + Math.cos(a) * hz + 0.007 * front - 0.005 * back + broken, free);
    }
    return pos;
  }

  /**
   * Tailors the torso silhouette on jackets, shirts and quarter-zips so cloth hangs smoothly across the chest,
   * ribs and waist instead of copying raw muscle hollows or ballooning over the hips.
   */
  function tailorTorso(part, pos, style) {
    const { rest, region } = part;
    const isSuit = part.name === 'Jacket';
    const isZip = part.name === 'ZipTop';
    const bins = [];
    for (let b = 0; b < 12; b++) bins.push([9, -9, 9, -9, 0]); // minX, maxX, minZ, maxZ, count
    const yLo = 0.06;
    const yHi = 0.66;
    const slice = y => Math.max(0, Math.min(11, Math.floor(((y - yLo) / (yHi - yLo)) * 12)));
    for (let i = 0, v = 0; v < part.n; v++, i += 3) {
      if (region[v] > 0.5) continue;
      const y = rest[i + 1];
      if (y < yLo || y > yHi || Math.abs(rest[i]) > 0.22) continue;
      const bin = bins[slice(y)];
      bin[0] = Math.min(bin[0], pos[i]); bin[1] = Math.max(bin[1], pos[i]);
      bin[2] = Math.min(bin[2], pos[i + 2]); bin[3] = Math.max(bin[3], pos[i + 2]);
      bin[4]++;
    }
    const valid = bins.map(b => (b[4] >= 12 ? [(b[0] + b[1]) / 2, (b[2] + b[3]) / 2, (b[1] - b[0]) / 2, (b[3] - b[2]) / 2] : null));
    // Measure chest (near slice 9) and hem (near slice 1) to suppress lumpy belly ballooning.
    const chest = valid[9] || valid[8] || valid[7];
    const mix = (a, b, t) => a + (b - a) * t;
    const smooth = (a, b, x) => { const t = Math.max(0, Math.min(1, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
    if (!chest) return pos;
    const waistFactor = isSuit ? 0.94 : isZip ? (style === 3 ? 0.97 : 0.96) : 0.96;
    const blendStrength = isSuit ? 0.5 : isZip ? 0.58 : 0.46;
    const hemClear = isSuit ? 0.006 : 0.01;
    for (let i = 0, v = 0; v < part.n; v++, i += 3) {
      if (region[v] > 0.5) continue;
      const x0 = rest[i];
      const y0 = rest[i + 1];
      if (y0 < yLo || y0 > yHi || Math.abs(x0) > 0.23) continue;
      const sideFade = 1 - smooth(0.16, 0.23, Math.abs(x0));
      const vertFade = smooth(yLo, yLo + 0.08, y0) * (1 - smooth(yHi - 0.1, yHi, y0));
      const b = valid[slice(y0)] || chest;
      const heightT = Math.max(0, Math.min(1, (y0 - yLo) / (yHi - yLo)));
      // Keep hem slightly proud of the hips so trousers never bleed through the bottom edge.
      const hemEase = (1 - smooth(yLo + 0.02, yLo + 0.18, y0)) * hemClear * sideFade;
      const targetRx = mix(chest[2] * waistFactor, chest[2], smooth(0.18, 0.78, heightT)) + hemEase;
      const targetRz = mix(chest[3] * (isZip ? 0.95 : 0.96), chest[3], smooth(0.18, 0.82, heightT)) + hemEase;
      const rx = Math.max(b[2], mix(b[2], targetRx, 0.58));
      const rz = Math.max(b[3], mix(b[3], targetRz, 0.62));
      const cx = b[0];
      const cz = mix(b[1], chest[1], 0.35);
      const a = Math.atan2((pos[i] - cx) / Math.max(0.05, rx), (pos[i + 2] - cz) / Math.max(0.05, rz));
      const w = blendStrength * sideFade * vertFade;
      pos[i] = mix(pos[i], cx + Math.sin(a) * rx, w) + Math.sin(a) * hemEase * 0.75;
      pos[i + 2] = mix(pos[i + 2], cz + Math.cos(a) * rz, w) + Math.cos(a) * hemEase * 0.75;
    }
    return pos;
  }

  /** Pulls the upper waist/hip band of trousers slightly inward when worn under an untucked top so it cannot poke through the hem. */
  function tuckWaist(part, pos, highest) {
    if (highest >= 9) return pos;
    const { rest } = part;
    const smooth = (a, b, x) => { const t = Math.max(0, Math.min(1, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
    let zSum = 0, zCount = 0;
    for (let i = 0, v = 0; v < part.n; v++, i += 3) {
      const y = rest[i + 1];
      if (y > 0.02 && y < 0.24) { zSum += pos[i + 2]; zCount++; }
    }
    const zMid = zCount ? zSum / zCount : 0;
    for (let i = 0, v = 0; v < part.n; v++, i += 3) {
      const y = rest[i + 1];
      if (y <= -0.02) continue;
      const band = smooth(-0.02, 0.12, y);
      const dx = pos[i];
      const dz = pos[i + 2] - zMid;
      const rad = Math.hypot(dx, dz);
      if (rad < 1e-4) continue;
      const pull = Math.min(rad * 0.2, 0.013 * band);
      pos[i] -= (dx / rad) * pull;
      pos[i + 2] -= (dz / rad) * pull;
    }
    return pos;
  }

  /** The triangles of the skin his clothes leave bare: the head, the neck above the collar, and the hands. */
  function bareSkin(model, type) {
    const { bare, parts } = model.wardrobe;
    if (bare[type]) return bare[type];
    const cloth = parts[OUTFITS[type].top[0]].rest;
    const middle = jointOf(model, 'Neck');
    // How high the collar stands in every direction round the neck.
    const AROUND = 24;
    const collar = new Float32Array(AROUND).fill(middle[1] - 0.1);
    const way = (x, z) => ((Math.atan2(x, z - middle[2]) / (Math.PI * 2) + 1) * AROUND) % AROUND;
    for (let i = 0; i < cloth.length; i += 3) {
      if (Math.hypot(cloth[i], cloth[i + 2] - middle[2]) > 0.13) continue;
      const a = Math.floor(way(cloth[i], cloth[i + 2]));
      collar[a] = Math.max(collar[a], cloth[i + 1]);
    }
    const skin = model.skin;
    const hands = new Set(['HandL', 'FingersL', 'HandR', 'FingersR'].map(n => model.bones.findIndex(b => b.name === n)));
    const shown = i => {
      let hand = 0;
      for (let k = i * 4; k < i * 4 + 4; k++) if (hands.has(skin.bones[k])) hand += skin.weights[k];
      if (hand > 60) return true;
      const [x, y, z] = [skin.rest[i * 3], skin.rest[i * 3 + 1], skin.rest[i * 3 + 2]];
      if (y > middle[1] + 0.05) return true;
      if (Math.hypot(x, z - middle[2]) > 0.16) return false;
      const a = way(x, z);
      const [p, q] = [collar[Math.floor(a)], collar[(Math.floor(a) + 1) % AROUND]];
      return y > Math.min(p, q) - (type === 'shirt' ? 0.07 : 0.022); // an open collar shows more of the neck
    };
    const keep = Uint8Array.from({ length: skin.n }, (_, i) => (shown(i) ? 1 : 0));
    const out = [];
    for (let i = 0; i < skin.shown * 3; i += 3) if (keep[skin.tris[i]] || keep[skin.tris[i + 1]] || keep[skin.tris[i + 2]]) out.push(skin.tris[i], skin.tris[i + 1], skin.tris[i + 2]);
    bare[type] = Uint32Array.from(out);
    return bare[type];
  }

  /** A garment, measured against the skin the first time someone wears it. */
  function ready(model, name) {
    const part = model.wardrobe.parts[name];
    if (!part.weld) Object.assign(part, model.wardrobe.near(part.rest), { weld: GM.figure.weld(part.rest) });
    return part;
  }

  /** Measures one outfit ahead of time, a garment at a time, so that the page can draw in between. */
  async function fitOutfit(model, type, pause) {
    const def = OUTFITS[type] || OUTFITS.suit;
    const { top, legs } = def;
    const isAth = ['zip', 'polo', 'crew', 'track'].includes(type);
    for (const name of [top[0], ...(legs ? [legs[0]] : []), ...(isAth ? [] : ['DressShoes'])]) {
      ready(model, name);
      await pause();
    }
  }

  /** Whatever of his neck is lower than the collar goes a little way in, so it cannot come through the cloth. As Tuck in Likeness.cs. */
  function tuck(model, body, type, neck) {
    const AROUND = 24;
    const mid = neck[2] + 0.03; // the joint itself lies close under the nape
    const cloth = hang(model, ready(model, (OUTFITS[type] || OUTFITS.suit).top[0]), body);
    const top = new Float32Array(AROUND).fill(neck[1] - 0.1);
    const way = (x, z) => ((Math.atan2(x, z - mid) / (Math.PI * 2) + 1) * AROUND) % AROUND;
    for (let i = 0; i < cloth.length; i += 3) {
      if (Math.hypot(cloth[i], cloth[i + 2] - mid) > 0.13) continue;
      const k = Math.floor(way(cloth[i], cloth[i + 2])) % AROUND;
      top[k] = Math.max(top[k], cloth[i + 1]);
    }
    // Some directions meet no point of the collar: they go by the ones beside them.
    const low = neck[1] - 0.09;
    for (let pass = 0; pass < 4; pass++) {
      const was = top.slice();
      top.forEach((v, k) => { if (v < low) top[k] = Math.max(was[(k + 1) % AROUND], was[(k + AROUND - 1) % AROUND]); });
    }
    return skin => {
      for (let i = 0; i < skin.length; i += 3) {
        const far = Math.hypot(skin[i], skin[i + 2] - mid);
        if (skin[i + 1] > neck[1] + 0.12 || far > 0.2) continue;
        const a = way(skin[i], skin[i + 2]), k = Math.floor(a) % AROUND, t = a - Math.floor(a);
        const deep = Math.max(0, Math.min(1, (top[k] + (top[(k + 1) % AROUND] - top[k]) * t - skin[i + 1] + 0.004) / 0.016));
        const under = deep * deep * (3 - 2 * deep) * Math.min(0.5, Math.max(0.16, 0.014 / far));
        skin[i] *= 1 - under;
        skin[i + 2] -= (skin[i + 2] - mid) * under;
      }
    };
  }

  /** The triangles of a part that lie below a height, measured on the body at rest. */
  function below(part, rest, highest) {
    if (highest === 9) return part.tris;
    part.cuts = part.cuts || {};
    if (!part.cuts[highest]) {
      const out = [];
      for (let i = 0; i < part.tris.length; i += 3) if ([0, 1, 2].every(k => rest[part.tris[i + k] * 3 + 1] < highest)) out.push(part.tris[i], part.tris[i + 1], part.tris[i + 2]);
      part.cuts[highest] = part.tris instanceof Uint32Array ? Uint32Array.from(out) : Uint16Array.from(out);
    }
    return part.cuts[highest];
  }

  /** The players' own shoes, cut off where trousers cover them. */
  const underTrousers = (model, part) => below(part, part.restAt || (part.restAt = GM.figure.place(part, model.rest)), CUFF);

  const jointOf = (model, name) => {
    const { at } = model.bones.find(b => b.name === name);
    return [0, 1, 2].map(k => at.reduce((s, v) => s + model.plain[v * 3 + k], 0) / at.length);
  };

  const badges = new Map();

  /** The club's short name, sewn on the chest of the zip-neck top. */
  function badgeFor(T, kit) {
    const key = `${kit.short}|${kit.trim}`;
    if (badges.has(key)) return badges.get(key);
    const canvas = document.createElement('canvas');
    canvas.width = 256;
    canvas.height = 128;
    const g = canvas.getContext('2d');
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    g.font = "800 104px 'Barlow Condensed', 'Arial Narrow', sans-serif";
    g.fillStyle = kit.trim;
    g.fillText(kit.short, 128, 70);
    const t = new T.CanvasTexture(canvas);
    t.flipY = false;
    t.colorSpace = T.SRGBColorSpace;
    t.anisotropy = 4;
    badges.set(key, t);
    return t;
  }

  const textures = new Map();

  function sheet(T, model, name) {
    if (!textures.has(name)) {
      const t = new T.Texture(model.images[name]); // amounts, not colours
      t.flipY = false;
      t.anisotropy = 8;
      t.needsUpdate = true;
      textures.set(name, t);
    }
    return textures.get(name);
  }

  /**
   * Dresses a coach. `wear(geometry, material)` puts a piece on his skeleton. Returns the lowest point of his shoes, or
   * null when the shoes are the players' own and the caller has to put them on.
   */
  function dressCoach(T, model, body, look, kit, full, wear) {
    const { outfit } = kit;
    const def = OUTFITS[outfit.type] || OUTFITS.suit;
    const { top, legs, style = 0 } = def;
    const isAth = ['zip', 'polo', 'crew', 'track'].includes(outfit.type);
    const tone = hex => ({ value: new T.Color(hex) });
    const put = (name, material, highest = 9) => {
      const part = ready(model, name);
      let pos = hang(model, part, body);
      if (name === 'Trousers' || name === 'Shirt') pos = press(part, pos);
      if (name === 'Trousers') pos = tuckWaist(part, pos, highest);
      if (name === 'Jacket' || name === 'ZipTop' || name === 'Shirt') pos = tailorTorso(part, pos, style);
      const g = new T.BufferGeometry();
      g.setAttribute('position', new T.BufferAttribute(pos, 3));
      g.setAttribute('normal', new T.BufferAttribute(GM.figure.normalsOf(pos, part.tris, part.weld), 3));
      g.setAttribute('uv', new T.BufferAttribute(part.uv, 2));
      g.setAttribute('aRest', new T.BufferAttribute(part.rest, 3));
      g.setAttribute('aRegion', new T.BufferAttribute(part.region, 1));
      g.setAttribute('skinIndex', new T.BufferAttribute(part.bones, 4));
      g.setAttribute('skinWeight', new T.BufferAttribute(part.weights, 4, true));
      g.setIndex(new T.BufferAttribute(below(part, part.rest, highest), 1));
      wear(g, material);
      return pos;
    };
    // Trousers lie behind whatever hangs over them, or they would come through at the hem.
    const behind = m => Object.assign(m, { polygonOffset: true, polygonOffsetFactor: 0, polygonOffsetUnits: 30000 });
    const cloth = ([name, picture, highest]) => put(name, (highest ? behind : m => m)(GM.figure.materials.tailored(T, {
      uSheet: { value: sheet(T, model, picture) },
      uMain: tone(outfit.main), uLower: tone(outfit.trousers), uShirt: tone(outfit.shirt), uTie: tone(outfit.tie),
      uBadge: { value: badgeFor(T, kit) }, uBadgeOn: { value: isAth ? 1 : 0 }, uWool: { value: name === 'Shirt' && !isAth ? 0 : 1 }, uOpen: { value: outfit.open ? 1 : 0 },
      uStyle: { value: name === 'Trousers' ? 0 : style }
    }, name === 'Shirt' && !isAth ? sheet(T, model, 'wear_shirt_normal') : null)), highest);
    cloth(top);
    if (!full) return null;
    if (legs) cloth(legs);
    if (isAth) return null;
    const shoes = put('DressShoes', GM.figure.materials.leather(T, { uSheet: { value: sheet(T, model, 'wear_shoes') }, uMain: tone(outfit.shoes) }), CUFF);
    let floor = 9;
    for (let i = 1; i < shoes.length; i += 3) floor = Math.min(floor, shoes[i]);
    return floor;
  }

  // Half widths, half heights and how square the rims are, in metres.
  const GLASSES = { round: [0.0235, 0.022, 2.3, 0.0013], square: [0.0265, 0.0175, 4.5, 0.0019] };

  /** Rims, a bridge and arms back to the ears, set in front of his own eyes. `widthAt(z)` is half the width of his head there. */
  function glasses(T, style, eyes, widthAt) {
    const [wide, high, square, thick] = GLASSES[style];
    const bow = (x) => -0.35 * x * x * 10; // rims follow the curve of the face
    const parts = [];
    const tube = (points, closed, r = thick) => {
      const curve = new T.CatmullRomCurve3(points, closed, 'centripetal');
      parts.push(new T.TubeGeometry(curve, closed ? 64 : 24, r, 8, closed));
    };
    const front = eyes[2] + 0.0135;
    [-1, 1].forEach(side => {
      const ring = [];
      for (let i = 0; i < 28; i++) {
        const a = (i / 28) * Math.PI * 2;
        const pow = v => Math.sign(v) * Math.pow(Math.abs(v), 2 / square);
        const x = side * (eyes[0] + 0.001) + pow(Math.cos(a)) * wide;
        ring.push(new T.Vector3(x, eyes[1] - 0.001 + pow(Math.sin(a)) * high, front + bow(x)));
      }
      tube(ring, true);
      const hinge = new T.Vector3(side * (eyes[0] + wide + 0.001), eyes[1] + high * 0.45, front + bow(eyes[0] + wide));
      const arm = (back, drop) => new T.Vector3(side * Math.max(widthAt(eyes[2] - back) + 0.0015, eyes[0] + wide - 0.002), eyes[1] + high * 0.45 - drop, eyes[2] - back);
      tube([hinge, arm(0.022, 0), arm(0.05, 0.002), arm(0.082, 0.005), arm(0.1, 0.016)], false, thick * 0.85);
    });
    const inner = eyes[0] - wide;
    tube([new T.Vector3(-inner, eyes[1] + 0.003, front), new T.Vector3(0, eyes[1] + 0.007, front + 0.0025), new T.Vector3(inner, eyes[1] + 0.003, front)], false);
    return parts;
  }

  Object.assign(GM.figure, { openWardrobe, fitOutfit, dressCoach, tuck, bareSkin, underTrousers, glasses });
})(window.GM = window.GM || {});
