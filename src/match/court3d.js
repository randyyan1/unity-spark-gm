(function (GM) {
  'use strict';

  GM.match = GM.match || {};

  const CAMERAS = ['broadcast', 'coach', 'baseline', 'tactical', 'free'];
  const CAMERA_LABELS = { broadcast: 'Broadcast', coach: 'Coach', baseline: 'Baseline', tactical: 'Tactical', free: 'Free' };
  const SKIN = ['#8d5a3b', '#6b4027', '#c58c62', '#e0ac83', '#4f2f1e', '#a86f48'];
  const HAIR = ['#14100e', '#2a1a12', '#3f2a1c', '#0d0b0a'];

  const hash = text => [...String(text)].reduce((h, c) => (h * 33 + c.charCodeAt(0)) >>> 0, 5381);
  const lerp = (a, b, t) => a + (b - a) * t;
  const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));

  function canvasTexture(T, w, h, draw) {
    const c = document.createElement('canvas');
    c.width = w;
    c.height = h;
    draw(c.getContext('2d'), w, h);
    const tex = new T.CanvasTexture(c);
    tex.colorSpace = T.SRGBColorSpace;
    tex.anisotropy = 4;
    return tex;
  }

  /** Draws playback frames as a 3D arena. Returns null when the machine has no WebGL, so callers can use 2D. */
  function createCourt3D({ canvas, match, colors, onPick }) {
    const T = window.THREE;
    if (!T) return null;
    let renderer;
    try {
      renderer = new T.WebGLRenderer({ canvas, antialias: true, powerPreference: 'default' });
    } catch (err) {
      console.warn('3D court unavailable:', err);
      return null;
    }
    renderer.shadowMap.enabled = true;
    renderer.shadowMap.type = T.PCFShadowMap;
    let pixelRatio = Math.min(1.25, window.devicePixelRatio || 1);
    renderer.setPixelRatio(pixelRatio);

    const scene = new T.Scene();
    scene.background = new T.Color('#05070d');
    scene.fog = new T.Fog('#05070d', 110, 230);
    const camera = new T.PerspectiveCamera(38, 16 / 9, 0.5, 400);
    const geo = {};
    const shared = (key, make) => geo[key] || (geo[key] = make());
    const [homeColors, awayColors] = colors;

    const add = (parent, geometry, material, x = 0, y = 0, z = 0, cast = false) => {
      const mesh = new T.Mesh(geometry, material);
      mesh.position.set(x, y, z);
      mesh.castShadow = cast;
      parent.add(mesh);
      return mesh;
    };

    // ---- arena -------------------------------------------------------------

    scene.add(new T.HemisphereLight('#dfe9ff', '#5b4632', 1.15));
    const key = new T.DirectionalLight('#fff6e6', 2.1);
    key.position.set(18, 70, 34);
    key.castShadow = true;
    key.shadow.mapSize.set(2048, 2048);
    Object.assign(key.shadow.camera, { left: -58, right: 58, top: 40, bottom: -40, near: 10, far: 130 });
    key.shadow.bias = -0.0006;
    scene.add(key);
    const fill = new T.DirectionalLight('#b9d2ff', 0.7);
    fill.position.set(-30, 50, -40);
    scene.add(fill);

    const homeShort = match.sides[0].short;
    const floorTexture = canvasTexture(T, 2048, 1184, (g, w, h) => {
      const S = 20;
      const cx = w / 2;
      const cy = h / 2;
      const X = x => cx + x * S;
      const Z = z => cy + z * S;
      g.fillStyle = homeColors[0];
      g.fillRect(0, 0, w, h);
      g.save();
      g.beginPath();
      g.rect(X(-47), Z(-25), 94 * S, 50 * S);
      g.clip();
      g.fillStyle = '#b98a58';
      g.fillRect(0, 0, w, h);
      for (let row = 0; row < 63; row++) {
        for (let col = -1; col < 17; col++) {
          const shade = hash(`${row}:${col}`) % 14;
          g.fillStyle = `rgb(${205 + shade}, ${156 + shade}, ${101 + shade * 0.7})`;
          g.fillRect(col * 128 + (row % 2) * 64, Z(-25) + row * 16, 127, 15.4);
        }
      }
      g.restore();
      [1, -1].forEach(s => {
        g.fillStyle = homeColors[0];
        g.globalAlpha = 0.88;
        g.fillRect(Math.min(X(47 * s), X(28 * s)), Z(-8), 19 * S, 16 * S);
        g.globalAlpha = 1;
      });
      g.strokeStyle = '#ffffff';
      g.lineWidth = 4;
      g.strokeRect(X(-47), Z(-25), 94 * S, 50 * S);
      g.beginPath();
      g.moveTo(X(0), Z(-25));
      g.lineTo(X(0), Z(25));
      g.stroke();
      g.fillStyle = homeColors[0];
      g.beginPath();
      g.arc(X(0), Z(0), 6 * S, 0, Math.PI * 2);
      g.fill();
      g.stroke();
      g.fillStyle = '#ffffff';
      g.font = '800 96px Lexend, Arial, sans-serif';
      g.textAlign = 'center';
      g.textBaseline = 'middle';
      g.fillText(homeShort, X(0), Z(0) + 4);
      [1, -1].forEach(s => {
        const a = Math.asin(22 / 23.75);
        const facing = s > 0 ? Math.PI : 0;
        g.strokeRect(Math.min(X(47 * s), X(28 * s)), Z(-8), 19 * S, 16 * S);
        g.beginPath();
        g.arc(X(28 * s), Z(0), 6 * S, 0, Math.PI * 2);
        g.stroke();
        g.beginPath();
        g.moveTo(X(47 * s), Z(-22));
        g.lineTo(X((41.75 - Math.cos(a) * 23.75) * s), Z(-22));
        g.moveTo(X(47 * s), Z(22));
        g.lineTo(X((41.75 - Math.cos(a) * 23.75) * s), Z(22));
        g.stroke();
        g.beginPath();
        g.arc(X(41.75 * s), Z(0), 23.75 * S, facing - a, facing + a);
        g.stroke();
        g.beginPath();
        g.arc(X(41.75 * s), Z(0), 4 * S, facing - Math.PI / 2, facing + Math.PI / 2);
        g.stroke();
      });
      g.font = '700 44px Lexend, Arial, sans-serif';
      g.fillStyle = 'rgba(255,255,255,0.9)';
      g.fillText(match.sides[0].name.toUpperCase(), X(-24), Z(27.3));
      g.fillText(match.sides[0].name.toUpperCase(), X(24), Z(27.3));
    });
    const floor = add(scene, new T.PlaneGeometry(102.4, 59.2), new T.MeshStandardMaterial({ map: floorTexture, roughness: 0.42, metalness: 0.04 }), 0, 0, 0);
    floor.rotation.x = -Math.PI / 2;
    floor.receiveShadow = true;
    const ground = add(scene, new T.PlaneGeometry(320, 240), new T.MeshLambertMaterial({ color: '#0b0f18' }), 0, -0.08, 0);
    ground.rotation.x = -Math.PI / 2;

    const steel = new T.MeshStandardMaterial({ color: '#39424f', roughness: 0.5, metalness: 0.5 });
    const orange = new T.MeshStandardMaterial({ color: '#f2541b', roughness: 0.45 });
    const nets = [];
    [1, -1].forEach(s => {
      const hoop = new T.Group();
      add(hoop, new T.BoxGeometry(0.16, 3.5, 6), new T.MeshStandardMaterial({ color: '#dbeafe', transparent: true, opacity: 0.32, roughness: 0.1 }), 43.05 * s, 11.2, 0);
      const frame = new T.MeshBasicMaterial({ color: '#ffffff' });
      [[0, 9.45, 6, 0.14], [0, 12.95, 6, 0.14]].forEach(([, y, len, th]) => add(hoop, new T.BoxGeometry(0.2, th, len), frame, 43 * s, y, 0));
      [-3, 3].forEach(z => add(hoop, new T.BoxGeometry(0.2, 3.5, 0.14), frame, 43 * s, 11.2, z));
      add(hoop, new T.BoxGeometry(0.21, 0.1, 2), orange, 42.95 * s, 11.5, 0);
      add(hoop, new T.BoxGeometry(0.21, 0.1, 2), orange, 42.95 * s, 10.1, 0);
      const ring = add(hoop, new T.TorusGeometry(0.75, 0.065, 8, 28), orange, 41.75 * s, 10, 0, true);
      ring.rotation.x = Math.PI / 2;
      add(hoop, new T.BoxGeometry(0.7, 0.12, 0.4), orange, 42.7 * s, 9.98, 0);
      const arm = add(hoop, new T.BoxGeometry(6.4, 0.5, 0.5), steel, 46.2 * s, 10.6, 0, true);
      arm.rotation.z = -0.24 * s;
      add(hoop, new T.BoxGeometry(1.1, 9.6, 1.1), steel, 49.2 * s, 4.8, 0, true);
      add(hoop, new T.BoxGeometry(4.4, 1.6, 3.4), new T.MeshStandardMaterial({ color: homeColors[0], roughness: 0.7 }), 50.4 * s, 0.8, 0, true);

      const points = [];
      const rings = [[0, 0.75], [0.5, 0.6], [1, 0.47], [1.5, 0.42]];
      for (let r = 0; r < 3; r++) {
        for (let i = 0; i < 12; i++) {
          const a0 = ((i + r * 0.5) / 12) * Math.PI * 2;
          [0.5, -0.5].forEach(d => {
            const a1 = ((i + r * 0.5 + d) / 12) * Math.PI * 2;
            points.push(Math.cos(a0) * rings[r][1], -rings[r][0], Math.sin(a0) * rings[r][1]);
            points.push(Math.cos(a1) * rings[r + 1][1], -rings[r + 1][0], Math.sin(a1) * rings[r + 1][1]);
          });
        }
      }
      const g = new T.BufferGeometry();
      g.setAttribute('position', new T.Float32BufferAttribute(points, 3));
      const net = new T.LineSegments(g, new T.LineBasicMaterial({ color: '#f8fafc', transparent: true, opacity: 0.85 }));
      net.position.set(41.75 * s, 9.98, 0);
      hoop.add(net);
      nets.push(net);
      scene.add(hoop);
    });

    // Stands: stepped rows on all four sides, with one instanced mesh for every fan.
    const seats = [];
    const riser = new T.MeshLambertMaterial({ color: '#141b2a' });
    for (let row = 0; row < 13; row++) {
      const y = 0.6 + row * 1.55;
      const zFar = 36 + row * 2.7;
      const xFar = 57 + row * 2.7;
      [-1, 1].forEach(s => {
        add(scene, new T.BoxGeometry(xFar * 2, 0.4, 2.7), riser, 0, y - 0.2, zFar * s);
        add(scene, new T.BoxGeometry(2.7, 0.4, zFar * 2), riser, xFar * s, y - 0.2, 0);
        for (let x = -xFar + 3; x < xFar - 2; x += 2.1) if (Math.random() < 0.9 && Math.abs(Math.abs(x) - 24) > 1.6) seats.push([x + Math.random() * 0.4, y, zFar * s]);
        for (let z = -zFar + 3; z < zFar - 2; z += 2.1) if (Math.random() < 0.9 && Math.abs(Math.abs(z) - 16) > 1.6) seats.push([xFar * s, y, z]);
      });
    }
    const crowd = new T.InstancedMesh(new T.CapsuleGeometry(0.62, 1.15, 2, 6), new T.MeshLambertMaterial(), seats.length);
    const heads = new T.InstancedMesh(new T.SphereGeometry(0.42, 6, 5), new T.MeshLambertMaterial(), seats.length);
    const dummy = new T.Object3D();
    const crowdPhase = seats.map(() => Math.random() * 6.28);
    const shirts = [homeColors[0], homeColors[0], homeColors[1], '#e5e7eb', '#1f2937', '#475569', '#7f1d1d', '#334155'];
    seats.forEach((s, i) => {
      crowd.setColorAt(i, new T.Color(shirts[Math.floor(Math.random() * shirts.length)]).multiplyScalar(0.6));
      heads.setColorAt(i, new T.Color(SKIN[i % SKIN.length]).multiplyScalar(0.65));
    });
    function poseCrowd(time, energy) {
      seats.forEach(([x, y, z], i) => {
        const hop = energy > 0.02 ? Math.max(0, Math.sin(time * 9 + crowdPhase[i])) * energy * (0.5 + (i % 5) * 0.22) : 0;
        dummy.position.set(x, y + 1.1 + hop, z);
        dummy.updateMatrix();
        crowd.setMatrixAt(i, dummy.matrix);
        dummy.position.y += 1.5;
        dummy.updateMatrix();
        heads.setMatrixAt(i, dummy.matrix);
      });
      crowd.instanceMatrix.needsUpdate = true;
      heads.instanceMatrix.needsUpdate = true;
    }
    poseCrowd(0, 0);
    scene.add(crowd, heads);

    // Scorer's table and benches on the far sideline.
    const ledTexture = canvasTexture(T, 1024, 96, (g, w, h) => {
      g.fillStyle = '#050a14';
      g.fillRect(0, 0, w, h);
      g.font = '800 58px Lexend, Arial, sans-serif';
      g.textAlign = 'center';
      g.textBaseline = 'middle';
      g.fillStyle = '#34d399';
      g.fillText(`BASKETBALL MANAGER   •   ${homeShort} vs ${match.sides[1].short}`, w / 2, h / 2 + 3);
    });
    add(scene, new T.BoxGeometry(17, 2.6, 1.8), [steel, steel, steel, steel, new T.MeshBasicMaterial({ map: ledTexture }), steel], 0, 1.3, -28.6, true);
    const chair = new T.MeshLambertMaterial({ color: '#1b2536' });
    [-1, 1].forEach(s => {
      for (let i = 0; i < 9; i++) {
        add(scene, shared('seat', () => new T.BoxGeometry(2, 0.25, 1.8)), chair, s * (13 + i * 2.7), 1.5, -31.6);
        add(scene, shared('back', () => new T.BoxGeometry(2, 1.9, 0.2)), chair, s * (13 + i * 2.7), 2.5, -32.5);
      }
    });

    // Centre-hung scoreboard.
    let boardKey = '';
    const boardCanvas = document.createElement('canvas');
    boardCanvas.width = 512;
    boardCanvas.height = 256;
    const boardTexture = new T.CanvasTexture(boardCanvas);
    boardTexture.colorSpace = T.SRGBColorSpace;
    const boardFace = new T.MeshBasicMaterial({ map: boardTexture });
    add(scene, new T.BoxGeometry(20, 10, 20), [boardFace, boardFace, steel, steel, boardFace, boardFace], 0, 44, 0);
    function drawBoard(frame, clockText) {
      const text = `${frame.score[0]}|${frame.score[1]}|${clockText}|${frame.q}`;
      if (text === boardKey) return;
      boardKey = text;
      const g = boardCanvas.getContext('2d');
      g.fillStyle = '#04070d';
      g.fillRect(0, 0, 512, 256);
      g.textAlign = 'center';
      g.textBaseline = 'middle';
      g.font = '700 46px Lexend, Arial, sans-serif';
      g.fillStyle = '#e2e8f0';
      g.fillText(homeShort, 110, 50);
      g.fillText(match.sides[1].short, 402, 50);
      g.font = '800 92px Lexend, Arial, sans-serif';
      g.fillStyle = '#ffffff';
      g.fillText(frame.score[0], 110, 135);
      g.fillText(frame.score[1], 402, 135);
      g.font = '700 54px Lexend, Arial, sans-serif';
      g.fillStyle = '#fbbf24';
      g.fillText(`${GM.match.periodName(frame.q)}  ${clockText}`, 256, 218);
      boardTexture.needsUpdate = true;
    }

    // ---- people ------------------------------------------------------------

    function kitTexture(side, number) {
      const base = side === 0 ? '#f7f7f3' : awayColors[0];
      const trim = side === 0 ? homeColors[0] : awayColors[1];
      return canvasTexture(T, 512, 256, (g, w, h) => {
        g.fillStyle = base;
        g.fillRect(0, 0, w, h);
        g.fillStyle = trim;
        g.fillRect(0, 0, w, 14);
        g.fillRect(0, h - 12, w, 12);
        g.fillRect(w * 0.25 - 14, 0, 28, h);
        g.fillRect(w * 0.75 - 14, 0, 28, h);
        g.font = '800 128px Lexend, Arial, sans-serif';
        g.textAlign = 'center';
        g.textBaseline = 'middle';
        // The cylinder seam faces forward, so the chest number is split across both edges.
        g.fillText(number, w / 2, h * 0.55);
        g.fillText(number, 0, h * 0.55);
        g.fillText(number, w, h * 0.55);
      });
    }

    /** Jointed figure about one unit tall, scaled to the player's real height. */
    function buildFigure({ height, skin, hair, shirt, shorts, shoe, long = false, bald = false, headband = null }) {
      const root = new T.Group();
      const body = new T.Group();
      root.add(body);
      const skinMat = new T.MeshLambertMaterial({ color: skin });
      const shortMat = new T.MeshLambertMaterial({ color: shorts });
      const shoeMat = new T.MeshLambertMaterial({ color: shoe });
      const sleeve = long ? shirt : skinMat;
      const hips = new T.Group();
      hips.position.y = 0.5;
      body.add(hips);
      add(hips, shared('pelvis', () => new T.CylinderGeometry(0.083, 0.095, 0.1, 12)), shortMat, 0, 0, 0, true).scale.z = 0.78;
      const chest = new T.Group();
      chest.position.y = 0.04;
      hips.add(chest);
      add(chest, shared('torso', () => new T.CylinderGeometry(0.108, 0.08, 0.27, 16)), shirt, 0, 0.135, 0, true).scale.z = 0.68;
      add(chest, shared('shoulders', () => new T.SphereGeometry(0.108, 14, 8)), shirt, 0, 0.262, 0, true).scale.set(1.05, 0.36, 0.7);
      add(chest, shared('neck', () => new T.CylinderGeometry(0.028, 0.034, 0.07, 8)), skinMat, 0, 0.32, 0);
      const head = new T.Group();
      head.position.y = 0.4;
      chest.add(head);
      add(head, shared('head', () => new T.SphereGeometry(0.058, 16, 12)), skinMat, 0, 0, 0, true).scale.set(0.88, 1.15, 0.98);
      if (!bald) add(head, shared('hair', () => new T.SphereGeometry(0.06, 14, 8, 0, Math.PI * 2, 0, Math.PI * 0.47)), new T.MeshLambertMaterial({ color: hair }), 0, 0.013, -0.006).scale.set(0.93, 1.12, 1.02);
      if (headband) add(head, shared('band', () => new T.CylinderGeometry(0.056, 0.056, 0.016, 14)), new T.MeshLambertMaterial({ color: headband }), 0, 0.026, 0);

      const limb = (parent, x, y, z, upperGeo, upperMat, lowerGeo, lowerMat, upperLen) => {
        const joint = new T.Group();
        joint.position.set(x, y, z);
        parent.add(joint);
        add(joint, upperGeo, upperMat, 0, -upperLen / 2, 0, true);
        const mid = new T.Group();
        mid.position.y = -upperLen;
        joint.add(mid);
        add(mid, lowerGeo, lowerMat, 0, -0.085, 0, true);
        return { joint, mid };
      };
      const armTop = shared('armTop', () => new T.CapsuleGeometry(0.026, 0.12, 3, 8));
      const armLow = shared('armLow', () => new T.CapsuleGeometry(0.021, 0.12, 3, 8));
      const legTop = shared('legTop', () => new T.CapsuleGeometry(0.036, 0.17, 3, 8));
      const legLow = shared('legLow', () => new T.CapsuleGeometry(0.029, 0.17, 3, 8));
      const armL = limb(chest, 0.128, 0.255, 0, armTop, sleeve, armLow, sleeve, 0.165);
      const armR = limb(chest, -0.128, 0.255, 0, armTop, sleeve, armLow, sleeve, 0.165);
      const makeHand = isLeft => {
        const handGroup = new T.Group();
        handGroup.position.set(0, -0.175, 0);
        add(handGroup, shared('palm', () => new T.BoxGeometry(0.036, 0.036, 0.016)), skinMat, 0, -0.008, 0);
        const fingersJoint = new T.Group();
        fingersJoint.position.set(0, -0.024, 0);
        const fGeo = shared('finger', () => new T.BoxGeometry(0.0068, 0.026, 0.008));
        const fLens = [0.88, 1.0, 0.94, 0.76];
        for (let i = 0; i < 4; i++) {
          const fx = (isLeft ? -1 : 1) * (-0.0135 + i * 0.009);
          const f = add(fingersJoint, fGeo, skinMat, fx, -0.012 * fLens[i], 0);
          f.scale.y = fLens[i];
        }
        handGroup.add(fingersJoint);
        const thumbJoint = new T.Group();
        thumbJoint.position.set(isLeft ? -0.02 : 0.02, -0.01, 0.006);
        add(thumbJoint, shared('thumb', () => new T.BoxGeometry(0.009, 0.024, 0.009)), skinMat, 0, -0.01, 0.004);
        handGroup.add(thumbJoint);
        return { group: handGroup, fingers: fingersJoint, thumb: thumbJoint, side: isLeft ? -1 : 1 };
      };
      const handL = makeHand(true);
      const handR = makeHand(false);
      armL.mid.add(handL.group);
      armR.mid.add(handR.group);
      const legL = limb(hips, 0.05, -0.02, 0, legTop, long ? shortMat : skinMat, legLow, long ? shortMat : skinMat, 0.235);
      const legR = limb(hips, -0.05, -0.02, 0, legTop, long ? shortMat : skinMat, legLow, long ? shortMat : skinMat, 0.235);
      [legL, legR].forEach(l => {
        if (!long) add(l.joint, shared('short', () => new T.CylinderGeometry(0.052, 0.068, 0.19, 10)), shortMat, 0, -0.085, 0, true);
        add(l.mid, shared('shoe', () => new T.BoxGeometry(0.056, 0.038, 0.125)), shoeMat, 0, -0.222, 0.026, true);
      });
      root.scale.setScalar(height);
      head.scale.setScalar(Math.pow(6.56 / Math.max(4.5, height), 0.55));
      return { root, body, hips, chest, head, armL, armR, handL, handR, legL, legR, height };
    }

    const visualHeightFt = cm => clamp(200 + ((cm || 200) - 200) * 1.45, 166, 242) / 30.48;

    const figures = new Map();
    function figureFor(side, id) {
      let f = figures.get(id);
      if (!f) {
        const info = match.sides[side].players[id];
        const h = hash(id);
        const texture = kitTexture(side, info.number);
        f = buildFigure({
          height: visualHeightFt(info.heightCm),
          skin: SKIN[h % SKIN.length],
          hair: HAIR[(h >>> 3) % HAIR.length],
          bald: h % 7 === 0,
          headband: h % 5 === 0 ? (side === 0 ? homeColors[0] : awayColors[1]) : null,
          shirt: new T.MeshLambertMaterial({ map: texture }),
          shorts: side === 0 ? '#f1f1ec' : awayColors[0],
          shoe: h % 2 ? '#f8fafc' : side === 0 ? homeColors[0] : awayColors[1]
        });
        f.root.userData.playerId = id;
        f.texture = texture;
        scene.add(f.root);
        figures.set(id, f);
      }
      return f;
    }

    function setLimb(l, upper, out, bend) {
      l.joint.rotation.set(upper, 0, out);
      l.mid.rotation.x = bend;
    }

    /** Rotation about x: negative swings a limb forward. Knees bend positive, elbows bend negative. */
    function pose(f, p, time) {
      const run = clamp((p.speed || 0) / 16, 0, 1);
      const swing = Math.sin(p.stride) * (0.25 + run * 0.75) * Math.min(1, (p.speed || 0) / 2.5);
      const idle = Math.sin(time * 2 + (p.seed || 0)) * 0.03;
      f.root.position.set(p.x, p.y || 0, p.z);
      f.root.rotation.y = p.heading;
      let crouch = 0.02 + run * 0.02;
      let lean = run * 0.24;
      setLimb(f.legL, -swing, 0, Math.max(0.08, 0.15 + run * 0.9 * Math.max(0, Math.cos(p.stride))));
      setLimb(f.legR, swing, 0, Math.max(0.08, 0.15 + run * 0.9 * Math.max(0, -Math.cos(p.stride))));
      setLimb(f.armL, swing * 0.9 + idle, 0.12, -0.35 - run * 1.1);
      setLimb(f.armR, -swing * 0.9 - idle, -0.12, -0.35 - run * 1.1);

      if (p.stance) {
        crouch = 0.06;
        lean = 0.26;
        setLimb(f.legL, -0.62 - swing * 0.4, 0.24, 0.95);
        setLimb(f.legR, -0.62 + swing * 0.4, -0.24, 0.95);
        setLimb(f.armL, -0.65 + idle * 2, 1.05, -0.5);
        setLimb(f.armR, -0.65 - idle * 2, -1.05, -0.5);
      }
      if (p.hasBall && !p.action) {
        const b = p.ballY == null ? 0.5 : p.ballY;
        setLimb(f.armR, -0.75 - b * 0.5, -0.25, -0.5 - b * 0.5);
        if (!p.stance) lean = Math.max(lean, 0.16);
        crouch = Math.max(crouch, 0.035);
      }
      if (p.action) {
        const k = p.actionT || 0;
        if (p.action === 'shoot' || p.action === 'layup' || p.action === 'dunk') {
          const up = clamp(k * 2.4, 0, 1);
          crouch = (1 - up) * 0.06;
          lean = p.action === 'dunk' ? 0.12 : 0.02;
          setLimb(f.armR, lerp(-1.1, -2.95, up), -0.05, lerp(-1.7, k > 0.45 && p.action === 'shoot' ? -0.1 : -0.35, up));
          if (p.action === 'shoot') setLimb(f.armL, lerp(-1.1, -2.6, up), 0.12, lerp(-1.7, -0.6, up));
          else if (p.action === 'dunk') setLimb(f.armL, lerp(-1.1, -2.75, up), 0.05, -0.4);
          if (p.y > 0.4) {
            setLimb(f.legL, p.action === 'shoot' ? 0.05 : -1.15, 0, p.action === 'shoot' ? 0.25 : 1.5);
            setLimb(f.legR, 0.15, 0, 0.45);
          }
        } else if (p.action === 'pass') {
          const push = Math.sin(Math.PI * clamp(k, 0, 1));
          setLimb(f.armL, -1.45, 0.08, -1.3 + push * 1.2);
          setLimb(f.armR, -1.45, -0.08, -1.3 + push * 1.2);
        } else if (p.reach) {
          setLimb(f.armL, -2.9, 0.1, -0.12);
          setLimb(f.armR, -2.9, -0.1, -0.12);
          if (p.y > 0.3) {
            setLimb(f.legL, 0.1, 0, 0.5);
            setLimb(f.legR, 0.1, 0, 0.5);
          }
        } else if (p.action === 'reach') {
          setLimb(f.armR, -1.4, -0.1, -0.1);
        }
      }
      f.hips.position.y = 0.5 - crouch;
      f.chest.rotation.x = lean;
      f.head.rotation.x = -lean * 0.7;
      if (!p.action || p.action === 'pass') f.root.position.y += Math.abs(Math.sin(p.stride)) * run * 0.14;
      if (f.handL && f.handR) {
        const wave = Math.sin(time * 2.8 + (p.seed || 0)) * 0.14;
        const dWave = p.ballY == null ? 0 : (0.5 - p.ballY) * 0.55;
        let lCurl = 0.35 + run * 0.35 + wave;
        let rCurl = 0.35 + run * 0.35 - wave;
        let lThumb = 0.25;
        let rThumb = 0.25;
        if (p.stance) { lCurl = rCurl = 0.12 + wave * 0.5; lThumb = rThumb = 0.65; }
        if (p.hasBall && !p.action) { rCurl = clamp(0.18 + dWave, 0.05, 0.55); rThumb = 0.72; lCurl = 0.22 + wave * 0.5; }
        if (p.action === 'shoot' || p.action === 'layup') {
          const k = p.actionT || 0;
          rCurl = k > 0.45 ? 0.65 : 0.18;
          lCurl = 0.12;
          rThumb = 0.68;
        } else if (p.action === 'dunk') {
          rCurl = lCurl = 0.95;
          rThumb = lThumb = 0.35;
        } else if (p.action === 'pass') {
          lCurl = rCurl = 0.14;
          lThumb = rThumb = 0.7;
        } else if (p.reach || p.action === 'reach') {
          lCurl = rCurl = 0.08;
          lThumb = rThumb = 0.65;
        }
        f.handL.fingers.rotation.x = -lCurl;
        f.handR.fingers.rotation.x = -rCurl;
        f.handL.thumb.rotation.z = -lThumb;
        f.handR.thumb.rotation.z = rThumb;
      }
    }

    function seat(f, x, time, seed) {
      f.root.position.set(x, 0, -31.3);
      f.root.rotation.y = 0;
      f.hips.position.y = 1.95 / f.height;
      f.chest.rotation.x = 0.22 + Math.sin(time * 0.8 + seed) * 0.05;
      f.head.rotation.x = -0.1;
      setLimb(f.legL, -1.5, 0.1, 1.5);
      setLimb(f.legR, -1.5, -0.1, 1.5);
      setLimb(f.armL, -0.7, 0.05, -0.7);
      setLimb(f.armR, -0.7, -0.05, -0.7);
      if (f.handL && f.handR) {
        const w = Math.sin(time * 1.4 + seed) * 0.15;
        f.handL.fingers.rotation.x = -(0.3 + w);
        f.handR.fingers.rotation.x = -(0.3 - w);
        f.handL.thumb.rotation.z = -0.25;
        f.handR.thumb.rotation.z = 0.25;
      }
    }

    const coaches = [0, 1].map(i => {
      const suit = new T.MeshLambertMaterial({ color: i === match.userSide ? '#1f2a44' : '#2b2b30' });
      const f = buildFigure({ height: 6.1, skin: SKIN[(hash(match.sides[i].id) >>> 2) % SKIN.length], hair: '#3a3a3e', shirt: suit, shorts: '#151a26', shoe: '#0a0a0a', long: true });
      f.x = (i === 0 ? -1 : 1) * 21;
      scene.add(f.root);
      return f;
    });
    let gesture = 0;
    function poseCoach(f, i, frame, time) {
      const want = clamp(frame.ball.x * 0.35 + (i === 0 ? -20 : 20), i === 0 ? -32 : 11, i === 0 ? -11 : 32);
      const speed = clamp((want - f.x) * 1.2, -4, 4);
      f.x += speed * (1 / 60);
      const signal = i === match.userSide && gesture > 0;
      pose(f, { x: f.x, z: -26.7, y: 0, heading: Math.atan2(frame.ball.x - f.x, frame.ball.z + 26.7), speed: Math.abs(speed), stride: f.x * 1.6, seed: i * 3 }, time);
      if (signal) {
        setLimb(f.armR, -2.7 + Math.sin(time * 9) * 0.3, -0.25, -0.3);
        setLimb(f.armL, -1.3, 0.3, -0.9);
      } else if (Math.abs(speed) < 0.6) {
        setLimb(f.armL, -0.62, -0.12, -1.75);
        setLimb(f.armR, -0.62, 0.12, -1.75);
      }
    }

    const ballTexture = canvasTexture(T, 256, 128, (g, w, h) => {
      g.fillStyle = '#d9681d';
      g.fillRect(0, 0, w, h);
      g.strokeStyle = '#2a1206';
      g.lineWidth = 4;
      [0.25, 0.5, 0.75, 1].forEach(x => {
        g.beginPath();
        g.moveTo(w * x, 0);
        g.lineTo(w * x, h);
        g.stroke();
      });
      g.beginPath();
      g.moveTo(0, h / 2);
      g.lineTo(w, h / 2);
      g.stroke();
    });
    const ball = add(scene, new T.SphereGeometry(0.43, 20, 14), new T.MeshStandardMaterial({ map: ballTexture, roughness: 0.75 }), 0, 4, 0, true);

    const ringFor = color => {
      const m = add(scene, shared('ring', () => new T.RingGeometry(1.35, 1.65, 32)), new T.MeshBasicMaterial({ color, transparent: true, opacity: 0.9, side: T.DoubleSide }), 0, 0.04, 0);
      m.rotation.x = -Math.PI / 2;
      m.visible = false;
      return m;
    };
    const holderRing = ringFor('#ffffff');
    const pickRing = ringFor('#facc15');

    // Name tag that follows the ball handler.
    const tagCanvas = document.createElement('canvas');
    tagCanvas.width = 256;
    tagCanvas.height = 56;
    const tagTexture = new T.CanvasTexture(tagCanvas);
    tagTexture.colorSpace = T.SRGBColorSpace;
    const tag = new T.Sprite(new T.SpriteMaterial({ map: tagTexture, transparent: true, depthTest: false }));
    tag.scale.set(7, 1.53, 1);
    scene.add(tag);
    let tagId = null;
    function drawTag(p) {
      if (tagId === p.id) return;
      tagId = p.id;
      const info = match.sides[p.side].players[p.id];
      const g = tagCanvas.getContext('2d');
      g.clearRect(0, 0, 256, 56);
      g.font = '700 30px Inter, Arial, sans-serif';
      const text = `${info.number} ${info.last}`;
      const w = Math.min(250, g.measureText(text).width + 26);
      g.fillStyle = 'rgba(5,8,16,0.78)';
      g.fillRect(128 - w / 2, 6, w, 44);
      g.fillStyle = p.side === 0 ? homeColors[0] : awayColors[1];
      g.fillRect(128 - w / 2, 46, w, 5);
      g.fillStyle = '#ffffff';
      g.textAlign = 'center';
      g.textBaseline = 'middle';
      g.fillText(text, 128, 28);
      tagTexture.needsUpdate = true;
    }

    // ---- camera ------------------------------------------------------------

    let mode = 'broadcast';
    let snap = true;
    const eye = new T.Vector3();
    const look = new T.Vector3();
    const orbit = { yaw: 0.35, pitch: 0.45, dist: 62 };
    const wantEye = new T.Vector3();
    const wantLook = new T.Vector3();

    function moveCamera(frame, dt) {
      const bx = clamp(frame.ball.x, -44, 44);
      const bz = clamp(frame.ball.z, -24, 24);
      let fov = 34;
      if (mode === 'broadcast') {
        wantEye.set(bx * 0.4, 33, 80);
        wantLook.set(bx * 0.72, 2, bz * 0.2);
      } else if (mode === 'coach') {
        const s = match.userSide === 1 ? 1 : -1;
        wantEye.set(coaches[Math.max(0, match.userSide)].x + s * 4.5, 8.4, -34.2);
        wantLook.set(bx * 0.75, 4, bz * 0.5 + 3);
        fov = 52;
      } else if (mode === 'baseline') {
        wantEye.set(frame.dir * -22 + bx * 0.35, 13, bz * 0.3);
        wantLook.set(frame.dir * 40, 5.5, bz * 0.35);
        fov = 48;
      } else if (mode === 'tactical') {
        wantEye.set(bx * 0.18, 82, 30);
        wantLook.set(bx * 0.18, 0, 2);
      } else {
        wantLook.set(bx * 0.5, 3, bz * 0.4);
        wantEye.set(
          wantLook.x + Math.sin(orbit.yaw) * Math.cos(orbit.pitch) * orbit.dist,
          wantLook.y + Math.sin(orbit.pitch) * orbit.dist,
          wantLook.z + Math.cos(orbit.yaw) * Math.cos(orbit.pitch) * orbit.dist
        );
        fov = 40;
      }
      const k = snap ? 1 : 1 - Math.exp(-dt * (mode === 'free' ? 9 : 2.6));
      snap = false;
      eye.lerp(wantEye, k);
      look.lerp(wantLook, k);
      camera.position.copy(eye);
      camera.lookAt(look);
      if (camera.fov !== fov) {
        camera.fov = fov;
        camera.updateProjectionMatrix();
      }
    }

    // ---- input and frame loop ------------------------------------------------

    const ray = new T.Raycaster();
    const pointer = new T.Vector2();
    let drag = null;
    const onDown = e => { drag = { x: e.clientX, y: e.clientY, moved: false }; };
    const onMove = e => {
      if (!drag) return;
      const dx = e.clientX - drag.x;
      const dy = e.clientY - drag.y;
      if (Math.abs(dx) + Math.abs(dy) > 4) drag.moved = true;
      if (mode !== 'free' || !drag.moved) return;
      orbit.yaw -= dx * 0.006;
      orbit.pitch = clamp(orbit.pitch + dy * 0.005, 0.08, 1.45);
      drag.x = e.clientX;
      drag.y = e.clientY;
    };
    const onUp = e => {
      const wasClick = drag && !drag.moved && e.target === canvas;
      drag = null;
      if (!wasClick || !onPick) return;
      const box = canvas.getBoundingClientRect();
      pointer.set(((e.clientX - box.left) / box.width) * 2 - 1, -((e.clientY - box.top) / box.height) * 2 + 1);
      ray.setFromCamera(pointer, camera);
      const hit = ray.intersectObjects([...figures.values()].map(f => f.root), true)[0];
      let node = hit && hit.object;
      while (node && !node.userData.playerId) node = node.parent;
      if (node) onPick(node.userData.playerId);
    };
    const onWheel = e => {
      if (mode !== 'free') return;
      e.preventDefault();
      orbit.dist = clamp(orbit.dist * (1 + e.deltaY * 0.001), 14, 95);
    };
    canvas.addEventListener('pointerdown', onDown);
    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
    canvas.addEventListener('wheel', onWheel, { passive: false });

    let time = 0;
    let cheer = 0;
    let crowdStill = true;
    let slow = 0;

    function render(frame, { dt = 1 / 60, selected = null, clockText = '' } = {}) {
      time += dt;
      frame.cues.forEach(c => {
        if (c.type === 'score' && c.side === 0) cheer = Math.max(cheer, c.big ? 1 : 0.45);
        if (c.type === 'block' || c.type === 'steal') cheer = Math.max(cheer, frame.offence === 1 ? 0.7 : 0.1);
        if (c.type === 'score') {
          nets[frame.dir > 0 ? 0 : 1].userData.swish = 0.5;
        }
      });
      cheer = Math.max(0, cheer - dt * 0.4);
      gesture = Math.max(0, gesture - dt);
      if (cheer > 0.02 || !crowdStill) {
        poseCrowd(time, cheer);
        crowdStill = cheer <= 0.02;
      }
      nets.forEach(net => {
        const s = net.userData.swish || 0;
        net.scale.set(1 - s * 0.35, 1 + s * 0.5, 1 - s * 0.35);
        net.userData.swish = Math.max(0, s - dt * 1.4);
      });

      const seen = new Set();
      let holder = null;
      frame.players.forEach(p => {
        const f = figureFor(p.side, p.id);
        seen.add(p.id);
        f.root.visible = true;
        if (p.hasBall) {
          holder = p;
          p.ballY = clamp(frame.ball.y / (p.height * 0.46), 0, 1);
        }
        pose(f, p, time);
      });
      match.sides.forEach((side, i) => {
        let n = 0;
        Object.keys(side.players).forEach(id => {
          if (seen.has(id)) return;
          const f = figureFor(i, id);
          f.root.visible = n < 9;
          seat(f, (i === 0 ? -1 : 1) * (13 + n * 2.7), time, n);
          n += 1;
        });
      });
      coaches.forEach((f, i) => poseCoach(f, i, frame, time));

      ball.position.set(frame.ball.x, frame.ball.y, frame.ball.z);
      ball.rotation.x = frame.ball.spin;
      holderRing.visible = !!holder;
      tag.visible = !!holder && mode !== 'coach';
      if (holder) {
        holderRing.position.set(holder.x, 0.05, holder.z);
        holderRing.material.color.set(holder.side === 0 ? homeColors[0] : awayColors[1]);
        drawTag(holder);
        tag.position.set(holder.x, holder.y + holder.height + 1.6, holder.z);
      }
      const picked = frame.players.find(p => p.id === selected);
      pickRing.visible = !!picked;
      if (picked) pickRing.position.set(picked.x, 0.06, picked.z);

      drawBoard(frame, clockText);
      moveCamera(frame, dt);
      renderer.render(scene, camera);

      // Drop resolution on machines that cannot hold about 30 frames a second.
      slow = dt > 0.036 ? slow + 1 : Math.max(0, slow - 2);
      if (slow > 90 && pixelRatio > 1) {
        pixelRatio = Math.max(1, pixelRatio - 0.5);
        renderer.setPixelRatio(pixelRatio);
        slow = 0;
      }
    }

    function resize() {
      const w = canvas.clientWidth || 1;
      const h = canvas.clientHeight || 1;
      renderer.setSize(w, h, false);
      camera.aspect = w / h;
      camera.updateProjectionMatrix();
    }

    function dispose() {
      canvas.removeEventListener('pointerdown', onDown);
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
      canvas.removeEventListener('wheel', onWheel);
      scene.traverse(o => {
        if (o.geometry) o.geometry.dispose();
        (Array.isArray(o.material) ? o.material : [o.material]).filter(Boolean).forEach(mat => {
          if (mat.map) mat.map.dispose();
          mat.dispose();
        });
      });
      renderer.dispose();
      renderer.forceContextLoss();
    }

    return {
      kind: '3d',
      render,
      resize,
      setCamera(next) {
        if (!CAMERAS.includes(next)) return;
        mode = next;
        snap = true;
      },
      cut() { snap = true; },
      signal() { gesture = 1.6; },
      dispose
    };
  }

  Object.assign(GM.match, { createCourt3D, CAMERAS, CAMERA_LABELS });
})(window.GM = window.GM || {});
