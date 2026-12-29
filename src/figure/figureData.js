(function (GM) {
  'use strict';

  GM.figure = GM.figure || {};

  // Reads the files made by scripts/player-models/build_players.py and shapes the shared body into one player.

  const FOLDER = 'data/players/';
  const TEXTURES = [
    'head_dark_young', 'head_dark_mid', 'head_dark_old', 'head_light_young', 'head_light_mid', 'head_light_old',
    'body_dark_young', 'body_dark_old', 'body_light_young', 'body_light_old', 'relief', 'head_relief',
    'eye_brown', 'eye_brownlight', 'eye_blue', 'eye_green', 'eye_grey',
    'brows1', 'brows2', 'brows3', 'brows4', 'brows5', 'brows6', 'lashes', 'shoes', 'shoes_0', 'shoes_1', 'shoes_2', 'shoes_3', 'shoes_4', 'shoes_5', 'hair_short01', 'hair_short04'
  ];

  function parse(buffer) {
    const size = new DataView(buffer).getUint32(8, true);
    const head = JSON.parse(new TextDecoder().decode(new Uint8Array(buffer, 12, size)));
    const start = 12 + size;
    const read = (Kind, [at, n]) => new Kind(buffer, start + at, n);
    const shapes = {};
    Object.entries(head.shapes).forEach(([name, s]) => { shapes[name] = { step: s.step, at: read(Uint16Array, s.at), by: read(Int16Array, s.by) }; });
    const parts = {};
    head.parts.forEach(p => {
      parts[p.name] = {
        name: p.name,
        n: p.n,
        uv: read(Float32Array, p.uv),
        tris: read(Uint16Array, p.tris),
        shown: p.shown, // the scalp and chin have finer skin of their own, so the coarse skin under them is not drawn
        bones: read(Uint8Array, p.bones),
        weights: read(Uint8Array, p.weights),
        point: p.point ? read(Uint16Array, p.point) : null,
        ref: p.ref ? read(Uint16Array, p.ref) : null,
        mix: p.mix ? read(Float32Array, p.mix) : null,
        off: p.off ? read(Float32Array, p.off) : null,
        extra: Object.fromEntries(Object.entries(p.extra).map(([k, v]) => [k, read(Float32Array, v)]))
      };
    });
    const model = { verts: head.verts, rest: read(Float32Array, head.rest), bones: head.bones, shapes, parts };
    Object.values(parts).forEach(part => { part.weld = weld(place(part, model.rest)); });
    const skin = parts.Skin;
    const skinRest = place(skin, model.rest);
    model.skin = finer(skin);
    model.skin.rest = rounded(model.skin, skinRest, normalsOf(skinRest, skin.tris, skin.weld)).pos;
    return model;
  }

  /** Points that sit in the same place share a normal, so texture seams stay smooth. */
  function weld(pos) {
    const seen = new Map();
    const out = new Uint32Array(pos.length / 3);
    for (let i = 0; i < out.length; i++) {
      const key = `${Math.round(pos[i * 3] * 2e5)},${Math.round(pos[i * 3 + 1] * 2e5)},${Math.round(pos[i * 3 + 2] * 2e5)}`;
      if (!seen.has(key)) seen.set(key, i);
      out[i] = seen.get(key);
    }
    return out;
  }

  /** The body's points for one look: the rest body plus every shape at its strength. */
  function bodyFor(model, look) {
    const out = Float32Array.from(model.rest);
    const add = (name, k) => {
      const s = model.shapes[name];
      if (!s || Math.abs(k) < 0.004) return;
      const f = s.step * k;
      for (let i = 0, j = 0; i < s.at.length; i++, j += 3) {
        const v = s.at[i] * 3;
        out[v] += s.by[j] * f;
        out[v + 1] += s.by[j + 1] * f;
        out[v + 2] += s.by[j + 2] * f;
      }
    };
    Object.entries(look.build).forEach(([k, w]) => add(`build:${k}`, w));
    Object.entries(look.ancestry).forEach(([k, w]) => {
      add(`ancestry:${k}`, w);
      add(`old:${k}`, w * look.old);
      add(`child:${k}`, w * look.child);
    });
    [look.frame || {}, look.face, look.aged, look.mood].forEach(genes => Object.entries(genes).forEach(([g, v]) => add(g + (v < 0 ? '-' : '+'), Math.abs(v))));
    roundCrown(model, out);
    return out;
  }

  // The eye line, the crown and the chin of the rest body, in metres.
  const EYES = 1.239, CROWN = 1.366, CHIN = 1.11;

  /** Several shapes together can leave a skull tall and narrow at the top, like an egg. No real one is, so it is filled out again. */
  function roundCrown(model, body) {
    const { rest } = model;
    if (!model.skull) {
      model.skull = [];
      for (let i = 0; i < rest.length; i += 3) if (rest[i + 1] > EYES && Math.abs(rest[i]) < 0.12) model.skull.push(i);
      const near = at => model.skull.reduce((best, i) => (Math.abs(rest[i + 1] - at) + Math.abs(rest[i]) < Math.abs(rest[best + 1] - at) + Math.abs(rest[best]) ? i : best));
      model.crownAt = near(CROWN);
      let low = 0;
      for (let i = 0; i < rest.length; i += 3) if (Math.abs(rest[i]) < 0.004 && rest[i + 2] > 0.12 && Math.abs(rest[i + 1] - CHIN) < Math.abs(rest[low + 1] - CHIN)) low = i;
      model.chinAt = low;
      model.eyeAt = near(EYES + 0.001);
    }
    const eye = body[model.eyeAt + 1];
    const rise = (body[model.crownAt + 1] - eye) / (CROWN - EYES);
    const squash = Math.min(1, (1.04 * (eye - body[model.chinAt + 1])) / (EYES - CHIN) / rise);
    // How wide he is in slices from the eyes up, against the same slices of the rest body.
    const SLICES = 12;
    const wide = [new Float32Array(SLICES + 1), new Float32Array(SLICES + 1)];
    model.skull.forEach(i => {
      const k = Math.min(SLICES, Math.round(((rest[i + 1] - EYES) / (CROWN - EYES)) * SLICES));
      [rest, body].forEach((b, n) => { wide[n][k] = Math.max(wide[n][k], Math.abs(b[i])); });
    });
    const base = wide[1][3] / (wide[0][3] || 1);
    const fill = wide[0].map((w, k) => (k < 3 || !wide[1][k] ? 1 : Math.min(1.3, Math.max(1, (w * base) / wide[1][k]))));
    model.skull.forEach(i => {
      const t = Math.max(0, Math.min(SLICES - 0.001, ((rest[i + 1] - EYES) / (CROWN - EYES)) * SLICES));
      const k = Math.floor(t);
      body[i] *= fill[k] + (fill[k + 1] - fill[k]) * (t - k);
      const ease = Math.min(1, t / 3);
      body[i + 1] = eye + (body[i + 1] - eye) * (1 + (squash - 1) * ease);
    });
  }

  function place(part, body) {
    const out = new Float32Array(part.n * 3);
    if (part.point) {
      for (let i = 0, o = 0; i < part.n; i++, o += 3) {
        const v = part.point[i] * 3;
        out[o] = body[v];
        out[o + 1] = body[v + 1];
        out[o + 2] = body[v + 2];
      }
      return out;
    }
    const { ref, mix, off } = part;
    for (let i = 0, o = 0; i < part.n; i++, o += 3) {
      let [x, y, z] = [off[o], off[o + 1], off[o + 2]];
      for (let k = i * 4; k < i * 4 + 4; k++) {
        const w = mix[k];
        if (!w) continue;
        const v = ref[k] * 3;
        x += body[v] * w;
        y += body[v + 1] * w;
        z += body[v + 2] * w;
      }
      out[o] = x;
      out[o + 1] = y;
      out[o + 2] = z;
    }
    return out;
  }

  function normalsOf(pos, tris, same) {
    const sum = new Float32Array(pos.length);
    for (let i = 0; i < tris.length; i += 3) {
      const [a, b, c] = [tris[i] * 3, tris[i + 1] * 3, tris[i + 2] * 3];
      const ux = pos[b] - pos[a], uy = pos[b + 1] - pos[a + 1], uz = pos[b + 2] - pos[a + 2];
      const vx = pos[c] - pos[a], vy = pos[c + 1] - pos[a + 1], vz = pos[c + 2] - pos[a + 2];
      const nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx;
      for (const v of [tris[i], tris[i + 1], tris[i + 2]]) {
        const w = same[v] * 3;
        sum[w] += nx;
        sum[w + 1] += ny;
        sum[w + 2] += nz;
      }
    }
    const out = new Float32Array(pos.length);
    for (let i = 0; i < same.length; i++) {
      const w = same[i] * 3;
      const len = Math.hypot(sum[w], sum[w + 1], sum[w + 2]) || 1;
      out[i * 3] = sum[w] / len;
      out[i * 3 + 1] = sum[w + 1] / len;
      out[i * 3 + 2] = sum[w + 2] / len;
    }
    return out;
  }

  /** Normals for a refined patch of skin, taken from the skin itself so the join cannot be seen. */
  function skinNormals(model, part, skinPart, skinNormal) {
    if (!model.skinAt) {
      model.skinAt = new Int32Array(model.verts).fill(-1);
      skinPart.point.forEach((v, i) => { model.skinAt[v] = i; });
    }
    const out = new Float32Array(part.n * 3);
    for (let i = 0; i < part.n; i++) {
      let x = 0, y = 0, z = 0;
      for (let k = i * 4; k < i * 4 + 4; k++) {
        const s = model.skinAt[part.ref[k]] * 3;
        if (!part.mix[k] || s < 0) continue;
        x += skinNormal[s] * part.mix[k];
        y += skinNormal[s + 1] * part.mix[k];
        z += skinNormal[s + 2] * part.mix[k];
      }
      const len = Math.hypot(x, y, z) || 1;
      out[i * 3] = x / len;
      out[i * 3 + 1] = y / len;
      out[i * 3 + 2] = z / len;
    }
    return out;
  }

  /** The same part with a new point on every edge, so arms and shoulders look round instead of cut from flat pieces. */
  function finer(part) {
    const edges = new Map();
    const ends = [];
    const mid = (a, b) => {
      const key = a < b ? a * 65536 + b : b * 65536 + a;
      if (!edges.has(key)) {
        edges.set(key, part.n + ends.length / 2);
        ends.push(a, b);
      }
      return edges.get(key);
    };
    const tris = new Uint32Array(part.tris.length * 4);
    for (let i = 0; i < part.tris.length; i += 3) {
      const [a, b, c] = [part.tris[i], part.tris[i + 1], part.tris[i + 2]];
      const [ab, bc, ca] = [mid(a, b), mid(b, c), mid(c, a)];
      tris.set([a, ab, ca, ab, b, bc, ca, bc, c, ab, bc, ca], i * 4);
    }
    const n = part.n + ends.length / 2;
    const grow = (list, size) => {
      const out = new Float32Array(n * size);
      out.set(list);
      for (let e = 0, i = part.n; i < n; e += 2, i++) for (let k = 0; k < size; k++) out[i * size + k] = (list[ends[e] * size + k] + list[ends[e + 1] * size + k]) / 2;
      return out;
    };
    const bones = new Uint8Array(n * 4);
    const weights = new Uint8Array(n * 4);
    bones.set(part.bones);
    weights.set(part.weights);
    for (let e = 0, i = part.n; i < n; e += 2, i++) {
      const sum = new Map();
      for (const v of [ends[e], ends[e + 1]]) for (let k = v * 4; k < v * 4 + 4; k++) if (part.weights[k]) sum.set(part.bones[k], (sum.get(part.bones[k]) || 0) + part.weights[k] / 2);
      const best = [...sum].sort((x, y) => y[1] - x[1]).slice(0, 4);
      const total = best.reduce((t, x) => t + x[1], 0);
      let left = 255;
      best.forEach(([bone, w], k) => {
        const share = k === best.length - 1 ? left : Math.min(left, Math.round((w / total) * 255));
        left -= share;
        bones[i * 4 + k] = bone;
        weights[i * 4 + k] = share;
      });
    }
    return { name: part.name, n, shown: part.shown * 4, uv: grow(part.uv, 2), tris, bones, weights, ends: Uint16Array.from(ends), extra: Object.fromEntries(Object.entries(part.extra).map(([k, v]) => [k, grow(v, 1)])) };
  }

  /** Points and normals for a part made by finer(). A new point leans out by how far its edge bends. */
  function rounded(fine, pos, normal) {
    const outPos = new Float32Array(fine.n * 3);
    const outNormal = new Float32Array(fine.n * 3);
    outPos.set(pos);
    outNormal.set(normal);
    for (let e = 0, i = pos.length; i < outPos.length; e += 2, i += 3) {
      const [a, b] = [fine.ends[e] * 3, fine.ends[e + 1] * 3];
      const half = [0, 1, 2].map(k => (pos[b + k] - pos[a + k]) / 2);
      const upA = half[0] * normal[a] + half[1] * normal[a + 1] + half[2] * normal[a + 2];
      const upB = half[0] * normal[b] + half[1] * normal[b + 1] + half[2] * normal[b + 2];
      let len = 0;
      for (let k = 0; k < 3; k++) {
        outPos[i + k] = pos[a + k] + half[k] + (upB * normal[b + k] - upA * normal[a + k]) / 4;
        outNormal[i + k] = normal[a + k] + normal[b + k];
        len += outNormal[i + k] * outNormal[i + k];
      }
      len = Math.sqrt(len) || 1;
      for (let k = 0; k < 3; k++) outNormal[i + k] /= len;
    }
    return { pos: outPos, normal: outNormal };
  }

  function jointsOf(model, body) {
    return model.bones.map(b => {
      const at = [0, 0, 0];
      b.at.forEach(v => { for (let k = 0; k < 3; k++) at[k] += body[v * 3 + k] / b.at.length; });
      return at;
    });
  }

  let loading = null;

  const TRIES = 3;

  /** Loads the body and its pictures once. Resolves to null when this machine cannot draw in 3D, which it is asked more than once. */
  function load() {
    if (loading) return loading;
    const get = path => fetch(FOLDER + path).then(r => { if (!r.ok && r.status) throw new Error(`${path}: ${r.status}`); return r; });
    const read = async () => {
      if (!window.THREE || !GM.figure.canDraw()) throw new Error('no 3D graphics');
      const [bytes] = await Promise.all([get('players.bin').then(r => r.arrayBuffer()), GM.figure.uniform.lettering()]);
      const model = parse(bytes);
      model.images = {};
      await Promise.all(TEXTURES.map(async name => {
        const blob = await (await get(`textures/${name}.webp`)).blob();
        model.images[name] = await createImageBitmap(blob, { premultiplyAlpha: 'none', colorSpaceConversion: 'none' });
      }));
      return model;
    };
    loading = (async () => {
      await new Promise(next => requestAnimationFrame(() => setTimeout(next, 0))); // the page first
      for (let n = 1; ; n++) {
        try {
          return await read();
        } catch (err) {
          console.warn('3D players unavailable:', err);
          if (n >= TRIES) return null;
          await new Promise(next => setTimeout(next, 1000 * n));
        }
      }
    })();
    return loading;
  }

  Object.assign(GM.figure, { load, bodyFor, place, weld, finer, normalsOf, skinNormals, rounded, jointsOf });
})(window.GM = window.GM || {});
