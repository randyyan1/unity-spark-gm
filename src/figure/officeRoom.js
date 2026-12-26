(function (GM) {
  'use strict';

  GM.figure = GM.figure || {};

  /**
   * The general manager's office: the desk, the chairs and the walls round them. Distances are in metres.
   * The manager sits at z = -0.72 with the window behind, the guests at z = 1.02 with the club's logo behind them.
   */

  const DESK = { high: 0.75, wide: 2.0, deep: 0.86 };
  const WALLS = { back: -3.1, front: 3.2, side: 3.0, high: 3.0 };

  const T3 = () => window.THREE;

  function painted(width, height, draw) {
    const pad = Object.assign(document.createElement('canvas'), { width, height });
    draw(pad.getContext('2d'), width, height);
    const print = new (T3().CanvasTexture)(pad);
    print.colorSpace = T3().SRGBColorSpace;
    print.anisotropy = 8;
    return print;
  }

  /** The same numbers every time, so the city outside stays the same city. */
  function dice(seed) {
    let s = seed;
    return () => { s = (s * 16807) % 2147483647; return s / 2147483647; };
  }

  function wood(dark, light, seed, across = false) {
    return painted(1024, 512, (g, w, h) => {
      const roll = dice(seed);
      g.fillStyle = dark;
      g.fillRect(0, 0, w, h);
      g.strokeStyle = light;
      for (let i = 0; i < 260; i++) {
        const y = roll() * h, bow = (roll() - 0.5) * 26;
        g.globalAlpha = 0.03 + roll() * 0.1;
        g.lineWidth = 0.6 + roll() * 2.4;
        g.beginPath();
        g.moveTo(0, y);
        g.bezierCurveTo(w * 0.3, y + bow, w * 0.6, y - bow, w, y + bow * 0.4);
        g.stroke();
      }
      g.globalAlpha = 1;
      if (across) return;
      g.fillStyle = 'rgba(0,0,0,0.45)';
      for (let x = 0; x < w; x += w / 4) g.fillRect(x, 0, 3, h);
    });
  }

  /** The city at dusk, from high up. */
  function skyline() {
    return painted(2048, 1024, (g, w, h) => {
      const roll = dice(77);
      const sky = g.createLinearGradient(0, 0, 0, h);
      [[0, '#1d2b45'], [0.4, '#4a5c7c'], [0.62, '#b28a78'], [0.74, '#d9a777'], [1, '#5a5560']].forEach(([at, tint]) => sky.addColorStop(at, tint));
      g.fillStyle = sky;
      g.fillRect(0, 0, w, h);
      [['#6d6c7d', 0.36, 60, 0.2], ['#444a5e', 0.5, 80, 0.45], ['#232a3a', 0.62, 110, 0.8]].forEach(([tint, tall, wide, lit]) => {
        for (let x = -20; x < w;) {
          const bw = wide * (0.5 + roll() * 0.9), bh = h * tall * (0.35 + roll() * 0.75);
          g.fillStyle = tint;
          g.fillRect(x, h - bh, bw, bh);
          for (let wy = h - bh + 12; wy < h; wy += 13) {
            for (let wx = x + 7; wx < x + bw - 8; wx += 11) {
              if (roll() > lit * 0.5) continue;
              g.fillStyle = roll() > 0.3 ? `rgba(255,214,150,${lit * (0.4 + roll() * 0.6)})` : `rgba(210,226,255,${lit * 0.6})`;
              g.fillRect(wx, wy, 5, 7);
            }
          }
          x += bw + roll() * 14;
        }
      });
    });
  }

  /** A block with soft edges, centred on its middle. A picture on it lies flat over its largest side. */
  function slab(w, h, d, soft, material) {
    const T = T3();
    const half = [w / 2, h / 2, d / 2];
    const r = Math.min(soft, ...half.map(v => v * 0.98));
    const steps = 8;
    const geometry = new T.BoxGeometry(2, 2, 2, steps, steps, steps);
    const { position, normal, uv } = geometry.attributes;
    // The outer three rows of points on every side make the rounding.
    const spread = [1, 0.8, 0.45, 0, 0];
    const place = (v, size) => {
      const row = Math.round((1 - Math.abs(v)) * (steps / 2));
      return Math.sign(v) * (row > 3 ? 0 : size - r + spread[row] * r);
    };
    for (let i = 0; i < position.count; i++) {
      const at = [position.getX(i), position.getY(i), position.getZ(i)].map((v, n) => place(v, half[n]));
      const core = at.map((v, n) => Math.max(r - half[n], Math.min(half[n] - r, v)));
      const out = at.map((v, n) => v - core[n]);
      const long = Math.hypot(...out) || 1;
      const way = out.map(v => v / long);
      position.setXYZ(i, ...core.map((v, n) => v + way[n] * r));
      normal.setXYZ(i, ...way);
      uv.setXY(i, position.getX(i) / w + 0.5, (h < d ? position.getZ(i) / d : position.getY(i) / h) + 0.5);
    }
    const m = new T.Mesh(geometry, material);
    m.castShadow = m.receiveShadow = true;
    return m;
  }

  const stuff = (color, roughness = 0.6, more = {}) => new (T3().MeshStandardMaterial)({ color, roughness, ...more });

  const put = (group, mesh, x, y, z) => { mesh.position.set(x, y, z); group.add(mesh); return mesh; };

  function tube(top, bottom, high, material, sides = 28) {
    const m = new (T3().Mesh)(new (T3().CylinderGeometry)(top, bottom, high, sides), material);
    m.castShadow = m.receiveShadow = true;
    return m;
  }

  /** An armchair. It faces +z, and its seat is at 0.46. */
  function armchair() {
    const g = new (T3().Group)();
    const hide = stuff('#523828', 0.6);
    const dark = stuff('#1c1714', 0.5);
    put(g, slab(0.58, 0.17, 0.6, 0.05, hide), 0, 0.385, 0.02);
    put(g, slab(0.62, 0.56, 0.15, 0.055, hide), 0, 0.7, -0.3).rotation.x = -0.12;
    [-1, 1].forEach(s => {
      put(g, slab(0.1, 0.36, 0.64, 0.04, hide), s * 0.345, 0.47, 0);
      [-0.24, 0.26].forEach(z => put(g, tube(0.018, 0.012, 0.3, dark, 14), s * 0.31, 0.15, z));
    });
    return g;
  }

  /** The manager's high chair. */
  function highChair() {
    const g = new (T3().Group)();
    const hide = stuff('#1d1e22', 0.58);
    const steel = stuff('#8d9096', 0.3, { metalness: 0.8 });
    put(g, slab(0.54, 0.12, 0.54, 0.05, hide), 0, 0.42, 0);
    put(g, slab(0.54, 0.82, 0.11, 0.05, hide), 0, 0.93, -0.3).rotation.x = -0.1;
    [-1, 1].forEach(s => put(g, slab(0.06, 0.04, 0.34, 0.018, hide), s * 0.3, 0.66, -0.06));
    put(g, tube(0.03, 0.03, 0.34, steel, 16), 0, 0.2, 0);
    put(g, tube(0.26, 0.3, 0.04, steel), 0, 0.04, 0);
    return g;
  }

  /** The desk and everything on it. `paper` is the contract, which moves to whoever signs it. */
  function desk() {
    const T = T3();
    const g = new T.Group();
    const top = stuff('#ffffff', 0.62, { map: wood('#4a2f1e', '#9a6a43', 5, true) });
    top.map.wrapS = top.map.wrapT = T.RepeatWrapping;
    const side = stuff('#33211a', 0.5);
    put(g, slab(DESK.wide, 0.05, DESK.deep, 0.012, top), 0, DESK.high - 0.025, 0);
    [-1, 1].forEach(s => put(g, slab(0.44, 0.68, DESK.deep - 0.14, 0.012, side), s * (DESK.wide / 2 - 0.28), 0.36, 0));
    put(g, slab(DESK.wide - 0.7, 0.42, 0.03, 0.01, side), 0, 0.48, 0.2);

    const paper = new T.Group();
    const page = painted(420, 594, (c, w, h) => {
      c.fillStyle = '#f3f1ea';
      c.fillRect(0, 0, w, h);
      c.fillStyle = '#33353a';
      c.fillRect(130, 46, 160, 13);
      c.fillStyle = '#8b8d92';
      for (let y = 92; y < 470; y += 17) if (y % 5) c.fillRect(46, y, y % 3 ? 328 : 240, 5);
      c.fillStyle = '#33353a';
      c.fillRect(46, 530, 140, 2);
      c.fillRect(234, 530, 140, 2);
    });
    const sheet = new T.Mesh(new T.PlaneGeometry(0.21, 0.297), stuff('#ffffff', 0.9, { map: page }));
    sheet.rotation.x = -Math.PI / 2;
    sheet.receiveShadow = true;
    const folder = slab(0.25, 0.008, 0.33, 0.003, stuff('#22262e', 0.7));
    folder.position.y = -0.006;
    paper.add(folder, sheet);
    put(g, paper, 0.02, DESK.high + 0.011, 0.02).rotation.y = Math.PI;

    const steel = stuff('#9a9da3', 0.32, { metalness: 0.75 });
    put(g, slab(0.33, 0.016, 0.23, 0.006, steel), 0.6, DESK.high + 0.009, -0.14).rotation.y = 0.12;
    const mug = stuff('#e2e0da', 0.4);
    put(g, tube(0.038, 0.034, 0.09, mug), 0.32, DESK.high + 0.045, -0.24);
    const glass = new T.MeshPhysicalMaterial({ color: '#dff1ff', roughness: 0.08, transparent: true, opacity: 0.4 });
    [-0.72, 0.8].forEach(x => put(g, tube(0.032, 0.028, 0.11, glass), x, DESK.high + 0.055, 0.28));

    const lamp = new T.Group();
    const brass = stuff('#8c7340', 0.32, { metalness: 0.8 });
    put(lamp, tube(0.07, 0.075, 0.02, brass), 0, 0.01, 0);
    put(lamp, tube(0.008, 0.008, 0.36, brass, 12), 0, 0.19, 0);
    put(lamp, tube(0.075, 0.125, 0.15, new T.MeshBasicMaterial({ color: '#ffdca6' })), 0, 0.42, 0);
    put(g, lamp, -0.82, DESK.high, -0.24);
    return { group: g, paper };
  }

  /** Books in a row, no two alike. */
  function books(group, from, to, y, z, seed) {
    const roll = dice(seed);
    const tints = ['#5a2f2a', '#24364c', '#6b5a3c', '#2d4438', '#8d8878', '#3a3238', '#46505c'];
    for (let x = from; x < to;) {
      const thick = 0.022 + roll() * 0.03, high = 0.2 + roll() * 0.09;
      put(group, slab(thick, high, 0.17, 0.003, stuff(tints[Math.floor(roll() * tints.length)], 0.8)), x + thick / 2, y + high / 2, z);
      x += thick + 0.002;
      if (roll() > 0.86) x += 0.12;
    }
  }

  function ball() {
    const T = T3();
    const g = new T.Group();
    const m = new T.Mesh(new T.SphereGeometry(0.119, 36, 24), stuff('#a8552b', 0.72));
    const seam = stuff('#1c1512', 0.8);
    g.add(m);
    [[0, 0, 0], [Math.PI / 2, 0, 0], [0, Math.PI / 2, 0]].forEach(turn => {
      const line = new T.Mesh(new T.TorusGeometry(0.1185, 0.0022, 8, 64), seam);
      line.rotation.set(...turn);
      g.add(line);
    });
    g.rotation.set(0.4, 0.5, 0.2);
    return g;
  }

  function trophy() {
    const g = new (T3().Group)();
    const gold = stuff('#b8903f', 0.24, { metalness: 0.9 });
    put(g, tube(0.07, 0.08, 0.06, stuff('#16130f', 0.4)), 0, 0.03, 0);
    put(g, tube(0.055, 0.022, 0.2, gold), 0, 0.16, 0);
    const top = new (T3().Mesh)(new (T3().SphereGeometry)(0.065, 28, 18), gold);
    put(g, top, 0, 0.31, 0);
    return g;
  }

  /** Shelves that face +z, `wide` across, with their back at z = 0. */
  function shelves(wide, seed) {
    const g = new (T3().Group)();
    const board = stuff('#38251b', 0.55);
    put(g, slab(wide, 2.4, 0.02, 0.004, stuff('#241812', 0.7)), 0, 1.2, 0.01);
    [-1, 1].forEach(s => put(g, slab(0.04, 2.4, 0.32, 0.006, board), s * wide / 2, 1.2, 0.16));
    [0.08, 0.56, 1.02, 1.48, 1.94, 2.38].forEach((y, i) => {
      put(g, slab(wide, 0.035, 0.32, 0.006, board), 0, y, 0.16);
      if (i > 0 && i < 5) books(g, -wide / 2 + 0.05 + (i % 2) * wide * 0.4, wide / 2 - (i % 2 ? 0.06 : wide * 0.45), y + 0.018, 0.17, seed + i * 13);
    });
    put(g, ball(), wide * 0.27, 1.02 + 0.137, 0.17);
    put(g, trophy(), -wide * 0.3, 1.48 + 0.018, 0.17);
    put(g, trophy(), wide * 0.22, 1.94 + 0.018, 0.17).scale.setScalar(0.85);
    return g;
  }

  /** The walls and what is on them. This is drawn once per camera and put out of focus. `club` is { id, city, nick, primary, secondary, ink }. */
  function room(club) {
    const T = T3();
    const g = new T.Group();
    const plaster = stuff('#4a4c50', 0.95);
    const panel = wood('#4b3222', '#8a5f3f', 11);
    panel.wrapS = panel.wrapT = T.RepeatWrapping;
    panel.repeat.set(2, 1);
    const wall = (w, h, material, x, y, z, turn) => {
      const m = new T.Mesh(new T.PlaneGeometry(w, h), material);
      m.rotation.y = turn;
      m.receiveShadow = true;
      return put(g, m, x, y, z);
    };
    const [wide, deep] = [WALLS.side * 2, WALLS.front - WALLS.back];
    const midZ = (WALLS.front + WALLS.back) / 2;
    const floor = wall(wide, deep, stuff('#3a3d43', 0.95), 0, 0, midZ, 0);
    floor.rotation.set(-Math.PI / 2, 0, 0);

    // Behind the manager: the window over the city, between two dark curtains.
    wall(wide, WALLS.high, new T.MeshBasicMaterial({ map: skyline(), color: '#b9b9b9' }), 0, WALLS.high / 2, WALLS.back - 0.35, 0);
    const frame = stuff('#17181b', 0.5);
    for (let x = -2.4; x <= 2.4; x += 1.2) put(g, slab(0.055, WALLS.high, 0.08, 0.01, frame), x, WALLS.high / 2, WALLS.back);
    put(g, slab(wide, 0.09, 0.14, 0.01, frame), 0, 0.42, WALLS.back);
    put(g, slab(wide, 0.42, 0.1, 0.01, stuff('#303237', 0.8)), 0, 0.2, WALLS.back);
    [-1, 1].forEach(s => {
      for (let i = 0; i < 6; i++) put(g, tube(0.055, 0.06, WALLS.high, stuff('#2c2e33', 0.95), 14), s * (2.35 + i * 0.1), WALLS.high / 2, WALLS.back + 0.14 + (i % 2) * 0.03);
    });

    // Behind the guests: panelled wood, the club's logo and two framed pictures.
    wall(wide, WALLS.high, stuff('#ffffff', 0.62, { map: panel }), 0, WALLS.high / 2, WALLS.front, Math.PI);
    const mark = painted(1024, 1024, (c, w) => GM.figure.drawLogo(c, club, w, club));
    const plate = new T.Mesh(new T.CircleGeometry(0.44, 64), stuff('#ffffff', 0.6, { map: mark }));
    plate.rotation.y = Math.PI;
    put(g, plate, 0, 1.72, WALLS.front - 0.05);
    const rim = tube(0.47, 0.47, 0.03, stuff('#15161a', 0.5), 64);
    rim.rotation.x = Math.PI / 2;
    put(g, rim, 0, 1.72, WALLS.front - 0.02);
    [-1.5, 1.5].forEach((x, i) => {
      put(g, slab(0.72, 0.94, 0.03, 0.006, stuff('#121316', 0.4)), x, 1.65, WALLS.front - 0.03);
      const shirt = painted(512, 680, (c, w, h) => {
        c.fillStyle = '#cfccc4';
        c.fillRect(0, 0, w, h);
        c.fillStyle = club.primary;
        c.beginPath();
        [[150, 110], [200, 110], [256, 190], [312, 110], [362, 110], [372, 240], [410, 300], [404, 590], [108, 590], [102, 300], [140, 240]].forEach(([a, b], n) => (n ? c.lineTo(a, b) : c.moveTo(a, b)));
        c.fill();
        c.fillStyle = club.ink;
        c.textAlign = 'center';
        c.font = "700 190px 'Barlow Condensed', sans-serif";
        c.fillText(['1', '33'][i], 256, 460);
      });
      wall(0.62, 0.84, stuff('#ffffff', 0.7, { map: shirt }), x, 1.65, WALLS.front - 0.05, Math.PI);
    });

    // The two long walls have the shelves.
    [-1, 1].forEach(s => {
      wall(deep, WALLS.high, plaster, s * WALLS.side, WALLS.high / 2, midZ, -s * Math.PI / 2);
      const rack = shelves(2.6, 31 + s * 7);
      rack.rotation.y = -s * Math.PI / 2;
      put(g, rack, s * (WALLS.side - 0.02), 0, 0.15);
    });
    return g;
  }

  Object.assign(GM.figure, { office: { DESK, armchair, highChair, desk, room, slab, stuff } });
})(window.GM = window.GM || {});
