'use strict';

const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');

const ROOT = path.join(__dirname, '..');

function makeAttr(array, itemSize, normalized = false) {
  const scale = normalized && array instanceof Uint8Array ? 255 : 1;
  return {
    array,
    itemSize,
    normalized,
    count: array.length / itemSize,
    needsUpdate: false,
    getX: i => array[i * itemSize] / scale,
    getY: i => array[i * itemSize + 1] / scale,
    getZ: i => array[i * itemSize + 2] / scale,
    setXYZ(i, x, y, z) {
      array[i * itemSize] = x;
      array[i * itemSize + 1] = y;
      array[i * itemSize + 2] = z;
    },
    getComponent: (i, k) => array[i * itemSize + k] / scale
  };
}

function makeBone(name) {
  return {
    name,
    quaternion: {
      x: 0, y: 0, z: 0, w: 1,
      identity() { this.x = 0; this.y = 0; this.z = 0; this.w = 1; return this; }
    },
    rotX: 0,
    rotZ: 0,
    updates: 0,
    rotateX(a) { this.rotX += a; },
    rotateZ(a) { this.rotZ += a; },
    updateMatrixWorld() { this.updates++; }
  };
}

function makeSkinnedMesh(name, part, pos, normal, bones, indexArray) {
  return {
    name,
    isSkinnedMesh: true,
    skeleton: { bones },
    geometry: {
      attributes: {
        position: makeAttr(Float32Array.from(pos), 3),
        normal: makeAttr(Float32Array.from(normal), 3),
        skinIndex: makeAttr(part.bones, 4),
        skinWeight: makeAttr(part.weights, 4, true)
      },
      index: makeAttr(indexArray || part.tris, 1)
    }
  };
}

async function loadRealAssets() {
  const GM = { figure: { canDraw: () => true, uniform: { lettering: async () => {} } } };
  const window = { GM, THREE: {} };
  const fetchMock = async url => {
    const file = path.join(ROOT, url);
    if (url.endsWith('.bin')) {
      const buf = fs.readFileSync(file);
      const ab = buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength);
      return { ok: true, status: 200, arrayBuffer: async () => ab };
    }
    return { ok: true, status: 200, blob: async () => ({}) };
  };
  const loadScript = rel => {
    const code = fs.readFileSync(path.join(ROOT, rel), 'utf8');
    new Function('window', 'fetch', 'createImageBitmap', 'requestAnimationFrame', 'setTimeout', code)(
      window, fetchMock, async () => ({}), f => setTimeout(f, 0), setTimeout
    );
  };
  loadScript('src/figure/figureData.js');
  loadScript('src/figure/wardrobe.js');
  loadScript('src/figure/hands.js');

  const model = await GM.figure.load();
  assert.ok(model, 'players.bin failed to load');
  const hasWardrobe = await GM.figure.openWardrobe(model);
  assert.strictEqual(hasWardrobe, true, 'wardrobe.bin failed to load');
  return { GM, model };
}

function buildFigure(GM, model, { key, outfit = null, includeSkinMeshProp = true }) {
  const look = {
    key,
    build: { plain: outfit ? 1 : 0 },
    ancestry: {},
    face: {},
    aged: {},
    mood: {},
    old: 0,
    child: 0
  };
  const body = GM.figure.bodyFor(model, look);
  const joints = GM.figure.jointsOf(model, body);
  const bones = model.bones.map(b => makeBone(b.name));
  const byName = {};
  const at = {};
  model.bones.forEach((b, i) => {
    byName[b.name] = bones[i];
    at[b.name] = joints[i];
  });

  const skinPart = model.parts.Skin;
  const skinPos = GM.figure.place(skinPart, body);
  const skinNormal = GM.figure.normalsOf(skinPos, skinPart.tris, skinPart.weld);
  const round = GM.figure.rounded(model.skin, skinPos, skinNormal);
  const skinIndex = outfit ? GM.figure.bareSkin(model, outfit) : model.skin.tris;
  const skinMesh = makeSkinnedMesh('BodySkin', model.skin, round.pos, round.normal, bones, skinIndex);

  const children = [];
  const garments = [];
  if (outfit) {
    const garmentNames = outfit === 'suit' ? ['Jacket', 'Trousers'] : ['ZipTop', 'Trousers'];
    garmentNames.forEach(name => {
      const part = model.wardrobe.parts[name];
      assert.ok(part, `missing wardrobe part ${name}`);
      const gMesh = makeSkinnedMesh(name, part, part.rest, new Float32Array(part.n * 3), bones, part.tris);
      garments.push(gMesh);
      children.push(gMesh); // intentionally put high-poly garment BEFORE BodySkin to exercise findSkinMesh()
    });
  }
  children.push(skinMesh);

  const figure = {
    root: { traverse(fn) { children.forEach(fn); } },
    bones: byName,
    at,
    look,
    ...(includeSkinMeshProp ? { skinMesh } : {})
  };
  return { figure, skinMesh, garments };
}

function maxHandDisplacement(mesh, before, bones, side) {
  const handBone = bones[`Hand${side}`];
  const fingerBone = bones[`Fingers${side}`];
  const own = mesh.skeleton.bones
    .map((b, i) => (b === handBone || b === fingerBone ? i : -1))
    .filter(i => i >= 0);
  const { position, normal, skinIndex, skinWeight } = mesh.geometry.attributes;
  let maxDist = 0;
  for (let i = 0; i < position.count; i++) {
    let w = 0;
    for (let k = 0; k < 4; k++) if (own.includes(skinIndex.getComponent(i, k))) w += skinWeight.getComponent(i, k);
    if (w < 0.6) continue;
    const x = position.getX(i), y = position.getY(i), z = position.getZ(i);
    const nx = normal.getX(i), ny = normal.getY(i), nz = normal.getZ(i);
    assert.ok(Number.isFinite(x) && Number.isFinite(y) && Number.isFinite(z), `non-finite position at vertex ${i}`);
    assert.ok(Number.isFinite(nx) && Number.isFinite(ny) && Number.isFinite(nz), `non-finite normal at vertex ${i}`);
    const d = Math.hypot(x - before[i * 3], y - before[i * 3 + 1], z - before[i * 3 + 2]);
    if (d > maxDist) maxDist = d;
  }
  return maxDist;
}

test('fingers and thumbs animate live after rest shaping for suited coach, zip coach, and player', async () => {
  const { GM, model } = await loadRealAssets();
  const cases = [
    { label: 'coach suit (skinMesh fallback)', key: 'coach-suit-fallback', outfit: 'suit', includeSkinMeshProp: false },
    { label: 'coach suit (explicit skinMesh)', key: 'coach-suit', outfit: 'suit', includeSkinMeshProp: true },
    { label: 'coach zip (skinMesh fallback)', key: 'coach-zip-fallback', outfit: 'zip', includeSkinMeshProp: false },
    { label: 'player kitless', key: 'player-1', outfit: null, includeSkinMeshProp: true }
  ];

  for (const c of cases) {
    const { figure, skinMesh, garments } = buildFigure(GM, model, c);
    if (c.outfit) {
      const jacket = garments[0];
      assert.ok(
        jacket.geometry.attributes.position.count >= skinMesh.geometry.attributes.position.count || garments.some(g => g.geometry.attributes.position.count > 0),
        'garment should be loaded alongside skin mesh'
      );
    }
    const garmentBefore = garments.map(g => Float32Array.from(g.geometry.attributes.position.array));

    assert.ok(GM.figure.shapeHand(figure, 'L', 'rest'), `${c.label}: shapeHand L failed`);
    assert.ok(GM.figure.shapeHand(figure, 'R', 'rest'), `${c.label}: shapeHand R failed`);

    GM.figure.animateHands(figure, 0, 'idle');
    const atIdle = Float32Array.from(skinMesh.geometry.attributes.position.array);

    GM.figure.animateHands(figure, 1.1, 'talk');
    for (const side of ['L', 'R']) {
      const moved = maxHandDisplacement(skinMesh, atIdle, figure.bones, side);
      assert.ok(moved > 0.011, `${c.label} ${side} hand moved only ${moved.toFixed(4)}m (expected > 0.011m)`);
    }

    garments.forEach((g, idx) => {
      assert.deepStrictEqual(
        g.geometry.attributes.position.array,
        garmentBefore[idx],
        `${c.label}: garment ${g.name} should never be mutated by hands.js`
      );
    });
  }
});
