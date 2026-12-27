(function (GM) {
  'use strict';

  GM.figure = GM.figure || {};

  /**
   * The press room: a table on a low stage with the sponsors' board behind it, the chairs of the reporters before it and
   * the television cameras at the back. Distances are in metres. The table's people face +z, the reporters face -z.
   */

  const STAGE = -0.22; // the floor of the room, seen from the top of the stage
  const WALLS = { back: -2.0, rear: 6.6, side: 3.9, high: 2.95 };

  const T3 = () => window.THREE;
  const stuff = (...a) => GM.figure.office.stuff(...a);
  const slab = (...a) => GM.figure.office.slab(...a);
  const put = (group, mesh, x, y, z) => { mesh.position.set(x, y, z); group.add(mesh); return mesh; };

  function painted(width, height, draw) {
    const pad = Object.assign(document.createElement('canvas'), { width, height });
    draw(pad.getContext('2d'), width, height);
    const print = new (T3().CanvasTexture)(pad);
    print.colorSpace = T3().SRGBColorSpace;
    print.anisotropy = 8;
    return print;
  }

  /** The table with its cloth, microphones and water. `seats` are the places at it, from left to right. */
  function table(colour, trim, seats) {
    const T = T3();
    const g = new T.Group();
    put(g, slab(2.6, 0.035, 0.66, 0.008, stuff('#15161a', 0.35)), 0, 0.745, 0.6);
    const cloth = stuff(colour, 0.85);
    cloth.color.lerp(new T.Color('#1a1c1f'), 0.6);
    put(g, slab(2.6, 0.74, 0.02, 0.004, cloth), 0, 0.36, 0.92);
    [-1, 1].forEach(s => put(g, slab(0.02, 0.74, 0.62, 0.004, cloth), s * 1.29, 0.36, 0.61));
    put(g, slab(2.6, 0.03, 0.022, 0.004, stuff(trim, 0.7)), 0, 0.69, 0.922);
    const black = stuff('#0f1012', 0.5, { metalness: 0.4 });
    const foam = stuff('#101114', 0.95);
    seats.forEach(x => [-0.055, 0.03, 0.115].forEach((dx, i) => {
      const curve = new T.CatmullRomCurve3([[dx * 2.6, 0.76, 0.66], [dx * 2.2, 0.86, 0.6], [dx * 1.3, 0.95, 0.47], [dx, 0.985, 0.4]].map(p => new T.Vector3(p[0] + x, p[1], p[2])));
      const stem = new T.Mesh(new T.TubeGeometry(curve, 14, 0.0045, 8), black);
      const head = new T.Mesh(new T.CapsuleGeometry(0.016, 0.035, 6, 14), foam);
      head.position.set(dx + x, 0.99, 0.385);
      head.rotation.x = -1.1;
      [stem, head].forEach(m => { m.castShadow = true; g.add(m); });
      put(g, slab(0.07, 0.03, 0.05, 0.008, stuff([trim, '#c9402f', '#2f6fd0'][i], 0.5)), dx * 2.6 + x, 0.772, 0.67);
    }));
    const water = new T.Mesh(new T.CylinderGeometry(0.03, 0.026, 0.11, 18), new T.MeshPhysicalMaterial({ color: '#dff1ff', roughness: 0.1, transparent: true, opacity: 0.55 }));
    put(g, water, (seats[seats.length - 1] || 0) + 0.29, 0.818, 0.5);
    return g;
  }

  /** A name card that stands on the table. */
  function nameCard(text, x) {
    const T = T3();
    const print = painted(768, 160, (pen, w, h) => {
      pen.fillStyle = '#e4e5e7';
      pen.fillRect(0, 0, w, h);
      pen.fillStyle = '#17191c';
      pen.textAlign = 'center';
      pen.textBaseline = 'middle';
      let size = 92;
      do { pen.font = `600 ${size}px 'Source Sans 3', sans-serif`; size -= 4; } while (pen.measureText(text).width > 700 && size > 40);
      pen.fillText(text, w / 2, 86);
    });
    const card = new T.Mesh(new T.PlaneGeometry(0.43, 0.09), new T.MeshBasicMaterial({ map: print, color: '#c4c4c4' }));
    card.position.set(x, 0.81, 0.9);
    card.rotation.x = -0.12;
    return card;
  }

  /** A stacking chair, facing +z. */
  function chair(cloth, steel) {
    const g = new (T3().Group)();
    put(g, slab(0.46, 0.06, 0.44, 0.025, cloth), 0, 0.44, 0.02);
    put(g, slab(0.44, 0.4, 0.035, 0.016, cloth), 0, 0.72, -0.24).rotation.x = -0.12;
    const leg = new (T3().CylinderGeometry)(0.011, 0.011, 1, 10);
    [[-0.21, 0.22, 0.43], [0.21, 0.22, 0.43], [-0.21, -0.22, 0.84], [0.21, -0.22, 0.84]].forEach(([x, z, high]) => {
      const m = new (T3().Mesh)(leg, steel);
      m.scale.y = high;
      m.castShadow = true;
      put(g, m, x, high / 2, z);
    });
    return g;
  }

  /** A television camera on its legs, looking towards the table. */
  function filmCamera(black, steel) {
    const T = T3();
    const g = new T.Group();
    for (let i = 0; i < 3; i++) {
      const a = (i / 3) * Math.PI * 2 + 0.5;
      const leg = new T.Mesh(new T.CylinderGeometry(0.014, 0.012, 1.44, 8), steel);
      leg.position.set(Math.sin(a) * 0.23, 0.67, Math.cos(a) * 0.23);
      leg.rotation.set(-Math.cos(a) * 0.34, 0, Math.sin(a) * 0.34);
      g.add(leg);
    }
    put(g, slab(0.14, 0.2, 0.4, 0.02, black), 0, 1.42, 0);
    put(g, slab(0.17, 0.15, 0.12, 0.02, black), 0, 1.43, -0.27);
    put(g, slab(0.05, 0.05, 0.22, 0.012, black), 0, 1.54, 0);
    const lens = new T.Mesh(new T.CylinderGeometry(0.05, 0.05, 0.02, 24), stuff('#2a3550', 0.15, { metalness: 0.4 }));
    lens.rotation.x = Math.PI / 2;
    put(g, lens, 0, 1.43, -0.335);
    const tally = new T.Mesh(new T.SphereGeometry(0.012, 10, 8), new T.MeshBasicMaterial({ color: '#d8403f' }));
    put(g, tally, 0, 1.57, -0.1);
    return g;
  }

  /** The walls, the stage and everything nobody touches. Its own light is painted on, so it stays the same as the camera turns. */
  function room(club, seats) {
    const T = T3();
    const g = new T.Group();
    const flat = (map, color = '#ffffff') => new T.MeshBasicMaterial({ map, color });
    const wall = (w, h, material, x, y, z, turn = 0) => {
      const m = new T.Mesh(new T.PlaneGeometry(w, h), material);
      m.rotation.y = turn;
      return put(g, m, x, y, z);
    };
    const deep = WALLS.rear - WALLS.back;
    const mid = (WALLS.rear + WALLS.back) / 2;
    const tall = WALLS.high - STAGE;
    const at = STAGE + tall / 2;

    // The board: the network and the club in turn, a little soft, as it is behind whoever sits there.
    const board = painted(2048, 1320, (c, w, h) => {
      c.fillStyle = club.primary;
      c.fillRect(0, 0, w, h);
      c.fillStyle = 'rgba(20,22,25,0.72)';
      c.fillRect(0, 0, w, h);
      c.filter = 'blur(2px)';
      c.textAlign = 'center';
      c.textBaseline = 'middle';
      for (let y = 0; y < 7; y++) {
        for (let x = 0; x < 8; x++) {
          const mine = (x + y) % 2;
          c.fillStyle = mine ? 'rgba(255,255,255,0.62)' : 'rgba(255,255,255,0.4)';
          c.font = mine ? "700 74px 'Source Sans 3', sans-serif" : "600 38px 'Source Sans 3', sans-serif";
          c.fillText(mine ? club.short : GM.data.INTERVIEWS.NETWORK, (x + 0.5) * (w / 8), (y + 0.5) * (h / 7));
        }
      }
      c.filter = 'none';
      const glow = c.createRadialGradient(w / 2, h * 0.45, h * 0.2, w / 2, h * 0.45, w * 0.62);
      glow.addColorStop(0, 'rgba(0,0,0,0)');
      glow.addColorStop(1, 'rgba(0,0,0,0.5)');
      c.fillStyle = glow;
      c.fillRect(0, 0, w, h);
    });
    wall(4.0, 2.58, flat(board), 0, 1.34, -1.55);
    put(g, slab(4.08, 2.66, 0.05, 0.01, stuff('#111214', 0.6)), 0, 1.34, -1.585);

    // Walls with light falling down them, and a rail in the club's colour.
    const plaster = painted(512, 512, (c, w, h) => {
      const down = c.createLinearGradient(0, 0, 0, h);
      [[0, '#a3a6aa'], [0.35, '#85888d'], [0.62, '#6f7277'], [0.63, club.primary], [0.645, club.primary], [0.65, '#4b4e53'], [1, '#393b3f']].forEach(([y, tint]) => down.addColorStop(y, tint));
      c.fillStyle = down;
      c.fillRect(0, 0, w, h);
      c.fillStyle = 'rgba(0,0,0,0.28)';
      c.fillRect(0, h * 0.63, w, h * 0.015);
    });
    wall(WALLS.side * 2, tall, flat(plaster, '#8d8d8d'), 0, at, WALLS.back);
    wall(WALLS.side * 2, tall, flat(plaster), 0, at, WALLS.rear, Math.PI);
    [-1, 1].forEach(s => wall(deep, tall, flat(plaster, '#d2d2d2'), s * WALLS.side, at, mid, -s * Math.PI / 2));

    // At the back: the door, and a screen with the club's name.
    wall(0.98, 2.1, flat(null, '#17191c'), -2.5, STAGE + 1.05, WALLS.rear - 0.02, Math.PI);
    wall(0.86, 1.98, flat(null, '#54585e'), -2.5, STAGE + 1.02, WALLS.rear - 0.03, Math.PI);
    const screen = painted(1024, 576, (c, w, h) => {
      c.fillStyle = club.primary;
      c.fillRect(0, 0, w, h);
      c.fillStyle = 'rgba(16,18,21,0.45)';
      c.fillRect(0, 0, w, h);
      c.fillStyle = 'rgba(255,255,255,0.85)';
      c.textAlign = 'center';
      c.textBaseline = 'middle';
      c.filter = 'blur(1.5px)';
      c.font = "700 120px 'Source Sans 3', sans-serif";
      c.fillText(club.nick, w / 2, h / 2, w * 0.86);
    });
    wall(1.9, 1.1, flat(null, '#0c0d0f'), 1.2, 1.72, WALLS.rear - 0.02, Math.PI);
    wall(1.82, 1.02, flat(screen, '#b5b5b5'), 1.2, 1.72, WALLS.rear - 0.03, Math.PI);

    const level = (w, d, material, x, y, z, up = 1) => {
      const m = new T.Mesh(new T.PlaneGeometry(w, d), material);
      m.rotation.x = -up * Math.PI / 2;
      return put(g, m, x, y, z);
    };
    level(WALLS.side * 2, deep, flat(null, '#4a4d52'), 0, STAGE, mid);
    level(WALLS.side * 2, deep, flat(null, '#17181b'), 0, WALLS.high, mid, -1);
    [0.6, 2.6, 4.6].forEach(z => [-1.7, 1.7].forEach(x => level(1.2, 0.34, flat(null, '#d9dce0'), x, WALLS.high - 0.01, z, -1)));
    const stage = put(g, slab(4.6, -STAGE, 3.0, 0.02, stuff('#2c2e33', 0.9)), 0, STAGE / 2, -0.35);
    stage.castShadow = false;
    put(g, slab(4.62, 0.025, 0.02, 0.004, stuff(club.primary, 0.6)), 0, -0.03, 1.155);

    const cloth = stuff('#2d3036', 0.85);
    const steel = stuff('#7d8188', 0.35, { metalness: 0.8 });
    const black = stuff('#17181b', 0.55);
    // Your own row, and an empty one behind it.
    [...seats, ...[-1.25, -0.62, 0.02, 0.66, 1.3].map(x => [x, 3.45, Math.PI])].forEach(([x, z, turn]) => { put(g, chair(cloth, steel), x, STAGE, z).rotation.y = turn; });
    [[-1.55, 4.75, 0.3], [0.1, 5.0, 0], [1.75, 4.7, -0.32]].forEach(([x, z, turn]) => { put(g, filmCamera(black, steel), x, STAGE, z).rotation.y = -turn; });
    return g;
  }

  /** The chair behind the table. */
  function seat() {
    return chair(stuff('#1d1e22', 0.6), stuff('#8d9096', 0.3, { metalness: 0.8 }));
  }

  GM.figure.pressRoom = { STAGE, table, nameCard, room, seat };
})(window.GM = window.GM || {});
