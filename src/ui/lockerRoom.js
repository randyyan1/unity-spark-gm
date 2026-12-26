(function (GM) {
  'use strict';

  // The locker room behind the loading screen, the main menu and the pages behind it.
  // A ring of wooden stalls, one per player, each with his shirt on a hanger, his name lit above it,
  // a padded seat with a folded towel and his shoes under it. The club's logo is in the carpet,
  // a ring light hangs over it, and a screen over the middle stall says what is next.
  // While the game loads, the camera walks in from the door and the lights come up. On the menu it drifts.
  // It lives in #locker, under #front. Without 3D it is simply not there, and the old gradient shows.

  const R = 5.4; // radius of the ring of stalls
  const STALLS = 13;
  const ARC = 2.55; // radians the stalls cover
  const CEILING = 3.9;

  // How sharp the room is drawn, in pixels for each point of the window. A graphics chip that cannot keep up steps down.
  const SHARP = [1.25, 1, 0.8, 0.65];
  // Milliseconds between frames. The room is only a backdrop, so it never runs at the screen's full pace.
  const WALK = 33;
  const DRIFT = 45;
  const SLOW = 68; // a drift this slow means the chip cannot keep up
  const REST = 15000; // without a key, a click or a mouse move for this long, the room stands still
  const SAMPLE = 40; // frames before judging

  let room = null;

  const el = () => document.getElementById('locker');

  function ensureHost() {
    let host = el();
    if (!host) {
      host = document.createElement('div');
      host.id = 'locker';
      host.setAttribute('aria-hidden', 'true');
      document.body.appendChild(host);
    }
    return host;
  }

  // ---- painted textures ------------------------------------------------------

  const canvas = (w, h) => {
    const c = document.createElement('canvas');
    c.width = w;
    c.height = h;
    return [c, c.getContext('2d')];
  };

  function seeded(seed) {
    let s = seed >>> 0 || 1;
    return () => ((s = (s * 1664525 + 1013904223) >>> 0) / 4294967296);
  }

  function hash(text) {
    let h = 2166136261;
    for (const ch of String(text)) h = Math.imul(h ^ ch.charCodeAt(0), 16777619);
    return h >>> 0;
  }

  function texture(c, { repeat = null, srgb = true } = {}) {
    const T = window.THREE;
    const t = new T.CanvasTexture(c);
    if (srgb) t.colorSpace = T.SRGBColorSpace;
    t.anisotropy = 4;
    if (repeat) {
      t.wrapS = t.wrapT = T.RepeatWrapping;
      t.repeat.set(repeat[0], repeat[1]);
    }
    return t;
  }

  /** Dark walnut with a vertical grain. */
  function wood(tone = '#3b2618') {
    const [c, g] = canvas(256, 512);
    const rnd = seeded(7);
    g.fillStyle = tone;
    g.fillRect(0, 0, 256, 512);
    for (let i = 0; i < 160; i++) {
      const x = rnd() * 256;
      g.strokeStyle = `rgba(${rnd() > 0.5 ? '255,220,180' : '0,0,0'},${0.03 + rnd() * 0.07})`;
      g.lineWidth = 0.6 + rnd() * 2.6;
      g.beginPath();
      g.moveTo(x, 0);
      for (let y = 0; y <= 512; y += 32) g.lineTo(x + Math.sin(y / (40 + rnd() * 50) + i) * 3, y);
      g.stroke();
    }
    return texture(c, { repeat: [1, 1] });
  }

  /** Charcoal carpet with the club's crest in the middle. */
  function carpet(team, colours) {
    const [c, g] = canvas(1024, 1024);
    const rnd = seeded(hash(team.id));
    void rnd;
    // A thin ring of the club colour round the crest.
    g.strokeStyle = colours.accent;
    g.globalAlpha = 0.7;
    g.lineWidth = 10;
    g.beginPath();
    g.arc(512, 512, 500, 0, Math.PI * 2);
    g.stroke();
    g.globalAlpha = 1;
    // The crest.
    const cx = 512;
    const cy = 512;
    g.fillStyle = colours.secondary;
    g.beginPath();
    g.arc(cx, cy, 440, 0, Math.PI * 2);
    g.fill();
    g.fillStyle = colours.primary;
    g.beginPath();
    g.arc(cx, cy, 404, 0, Math.PI * 2);
    g.fill();
    g.strokeStyle = colours.secondary;
    g.lineWidth = 5;
    g.beginPath();
    g.arc(cx, cy, 318, 0, Math.PI * 2);
    g.stroke();
    // The city round the top of the ring, the nickname across the middle.
    const city = (team.city || '').toUpperCase();
    g.fillStyle = '#ffffff';
    g.font = '600 60px "Barlow Condensed", "Barlow", sans-serif';
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    const letters = [...city];
    const spread = Math.min(Math.PI * 0.9, letters.length * 0.12);
    letters.forEach((ch, i) => {
      const a = -Math.PI / 2 - spread / 2 + (spread * (i + 0.5)) / letters.length;
      g.save();
      g.translate(cx + Math.cos(a) * 360, cy + Math.sin(a) * 360);
      g.rotate(a + Math.PI / 2);
      g.fillText(ch, 0, 0);
      g.restore();
    });
    const nick = (GM.core.nickname ? GM.core.nickname(team) : team.name.split(' ').pop()).toUpperCase();
    g.font = `italic 800 ${nick.length > 8 ? 140 : 180}px "Barlow Condensed", "Barlow", sans-serif`;
    g.fillText(nick, cx, cy + 6);
    g.font = '700 56px "Barlow Condensed", "Barlow", sans-serif';
    g.fillStyle = colours.secondary;
    g.fillText(team.short || team.id, cx, cy + 210);
    return texture(c);
  }

  /** Short dark carpet. */
  function fibre() {
    const [c, g] = canvas(512, 512);
    const rnd = seeded(11);
    g.fillStyle = '#17181c';
    g.fillRect(0, 0, 512, 512);
    for (let i = 0; i < 16000; i++) {
      g.fillStyle = `rgba(255,255,255,${rnd() * 0.04})`;
      g.fillRect(rnd() * 512, rnd() * 512, 1.5, 1.5);
    }
    return texture(c, { repeat: [10, 10] });
  }

  /** A shirt seen from the back: the club colour, the trim, the name over the number. */
  function shirt(name, number, colours) {
    const [c, g] = canvas(384, 480);
    const w = 384;
    const path = () => {
      g.beginPath();
      g.moveTo(112, 18); // left strap
      g.quadraticCurveTo(192, 52, 272, 18); // the back of the neck sits high
      g.lineTo(300, 22);
      g.quadraticCurveTo(306, 120, 352, 150); // right arm hole
      g.lineTo(346, 466);
      g.quadraticCurveTo(192, 480, 38, 466);
      g.lineTo(32, 150);
      g.quadraticCurveTo(78, 120, 84, 22);
      g.closePath();
    };
    g.fillStyle = colours.primary;
    path();
    g.fill();
    // Trim round the neck and arms.
    g.save();
    path();
    g.clip();
    g.strokeStyle = colours.secondary;
    g.lineWidth = 22;
    path();
    g.stroke();
    // Soft folds so it reads as cloth.
    const fold = g.createLinearGradient(0, 0, w, 0);
    fold.addColorStop(0, 'rgba(0,0,0,0.35)');
    fold.addColorStop(0.22, 'rgba(255,255,255,0.06)');
    fold.addColorStop(0.5, 'rgba(0,0,0,0)');
    fold.addColorStop(0.78, 'rgba(255,255,255,0.05)');
    fold.addColorStop(1, 'rgba(0,0,0,0.38)');
    g.fillStyle = fold;
    g.fillRect(0, 0, w, 480);
    g.restore();
    g.fillStyle = colours.ink === '#0d0d10' ? '#15151a' : '#ffffff';
    g.strokeStyle = colours.secondary;
    g.textAlign = 'center';
    g.textBaseline = 'alphabetic';
    if (name) {
      const label = name.toUpperCase();
      g.font = `700 ${label.length > 9 ? 34 : 42}px "Barlow Condensed", "Barlow", sans-serif`;
      g.fillText(label, 192, 132);
    }
    g.font = 'italic 800 196px "Barlow Condensed", "Barlow", sans-serif';
    g.lineWidth = 7;
    g.strokeText(String(number), 192, 330);
    g.fillText(String(number), 192, 330);
    return texture(c);
  }

  /** The lit plate over each stall. */
  function plate(name, number, colours) {
    const [c, g] = canvas(512, 128);
    g.fillStyle = '#0f1013';
    g.fillRect(0, 0, 512, 128);
    g.fillStyle = colours.accent;
    g.fillRect(0, 118, 512, 10);
    g.fillStyle = '#f5f3ef';
    g.textBaseline = 'middle';
    g.textAlign = 'left';
    g.font = 'italic 800 68px "Barlow Condensed", "Barlow", sans-serif';
    g.fillText(String(number), 26, 62);
    g.font = '600 44px "Barlow Condensed", "Barlow", sans-serif';
    g.fillText((name || 'Open stall').toUpperCase(), 136, 64);
    return texture(c);
  }

  /** The screen over the middle stall. */
  function screen(lines, colours) {
    const [c, g] = canvas(1024, 576);
    const sky = g.createLinearGradient(0, 0, 1024, 576);
    sky.addColorStop(0, colours.primary);
    sky.addColorStop(1, colours.deep);
    g.fillStyle = sky;
    g.fillRect(0, 0, 1024, 576);
    g.fillStyle = 'rgba(255,255,255,0.07)';
    for (let x = -576; x < 1024; x += 64) {
      g.beginPath();
      g.moveTo(x, 576);
      g.lineTo(x + 576, 0);
      g.lineTo(x + 606, 0);
      g.lineTo(x + 30, 576);
      g.fill();
    }
    g.fillStyle = '#ffffff';
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    g.font = '600 46px "Barlow Condensed", "Barlow", sans-serif';
    g.fillText(lines[0].toUpperCase(), 512, 170);
    g.font = 'italic 800 112px "Barlow Condensed", "Barlow", sans-serif';
    g.fillText(lines[1].toUpperCase(), 512, 290, 940);
    if (lines[2]) {
      g.font = '600 40px "Barlow Condensed", "Barlow", sans-serif';
      g.fillStyle = 'rgba(255,255,255,0.82)';
      g.fillText(lines[2], 512, 400, 940);
    }
    return texture(c);
  }

  function ball() {
    const [c, g] = canvas(256, 128);
    g.fillStyle = '#d4691f';
    g.fillRect(0, 0, 256, 128);
    g.strokeStyle = '#1b0e07';
    g.lineWidth = 4;
    [64, 128, 192].forEach(x => {
      g.beginPath();
      g.moveTo(x, 0);
      g.lineTo(x, 128);
      g.stroke();
    });
    g.beginPath();
    g.moveTo(0, 64);
    g.lineTo(256, 64);
    g.stroke();
    return texture(c);
  }

  // ---- who is in the room -----------------------------------------------------

  /** The players whose shirts hang in the stalls, or numbers alone before there is a career. */
  function lineup(teamId) {
    const career = GM.core.currentCareer && GM.core.currentCareer();
    let players = [];
    if (career && career.teamId === teamId && GM.core.getTeamPlayers) {
      try {
        players = GM.core.getTeamPlayers(teamId, 'NBA')
          .slice()
          .sort((a, b) => (b.ovr || b.overall || 0) - (a.ovr || a.overall || 0))
          .slice(0, STALLS);
      } catch {
        players = [];
      }
    }
    const used = new Set();
    const numberFor = (seed) => {
      let n = hash(seed) % 56;
      while (used.has(n)) n = (n + 7) % 56;
      used.add(n);
      return n;
    };
    const team = teamFor(teamId);
    const blank = GM.core.nickname ? GM.core.nickname(team) : team.name.split(' ').pop();
    const out = [];
    for (let i = 0; i < STALLS; i++) {
      const p = players[i];
      if (p) {
        const surname = String(p.lastName || p.name || '').trim().split(/\s+/).pop();
        const number = Number.isFinite(p.number) ? p.number : Number.isFinite(p.jersey) ? p.jersey : numberFor(p.id || p.name);
        used.add(number);
        out.push({ name: surname, number });
      } else {
        out.push({ name: '', plate: blank, number: numberFor(`${teamId}-${i}`) });
      }
    }
    // The best player gets the middle stall, the rest fan out from him.
    const order = [];
    out.forEach((s, i) => { order[i % 2 ? Math.floor(STALLS / 2) + Math.ceil(i / 2) : Math.floor(STALLS / 2) - i / 2] = s; });
    return order.filter(Boolean);
  }

  function teamFor(teamId) {
    const seed = GM.data.TEAM_SEED.find(t => t.id === teamId);
    if (GM.core.currentCareer && GM.core.currentCareer() && GM.core.getTeam) {
      try {
        const t = GM.core.getTeam(teamId);
        if (t && t.id === teamId) return t;
      } catch { /* no career loaded */ }
    }
    return seed || GM.data.TEAM_SEED[0];
  }

  function screenLines(team) {
    const career = GM.core.currentCareer && GM.core.currentCareer();
    if (career && career.teamId === team.id && GM.sim.nextUserMatch) {
      try {
        const state = GM.core.getState();
        const next = GM.sim.nextUserMatch(state);
        if (next) {
          const home = next.homeId === state.userTeamId;
          const other = GM.core.getTeam(home ? next.awayId : next.homeId);
          return ['Next up', `${home ? 'vs' : 'at'} ${GM.core.nickname ? GM.core.nickname(other) : other.name}`, `${career.record}, ${career.season} season`];
        }
        return ['This season', career.record, `${career.season} season`];
      } catch { /* fall through to the welcome */ }
    }
    return ['Welcome to', team.name, 'Unity Spark GM'];
  }

  // ---- building the room ------------------------------------------------------

  function build(teamId) {
    const T = window.THREE;
    const colours = GM.ui.clubColors(teamId);
    const team = teamFor(teamId);
    const scene = new T.Scene();
    scene.background = new T.Color('#07080a');
    scene.fog = new T.Fog('#07080a', 9, 18);
    const owned = []; // geometries, materials and textures to free
    const keep = x => (owned.push(x), x);
    const std = (opts) => keep(new T.MeshStandardMaterial(opts));
    const box = (w, h, d) => keep(new T.BoxGeometry(w, h, d));

    // Floor and ceiling. The carpet is plain; the crest is a disc of its own just in front of the stalls.
    const floor = new T.Mesh(keep(new T.CircleGeometry(9, 72)), std({ map: keep(fibre()), roughness: 0.97 }));
    floor.rotation.x = -Math.PI / 2;
    scene.add(floor);
    const crest = new T.Mesh(keep(new T.CircleGeometry(2.5, 72)), std({ map: keep(carpet(team, colours)), roughness: 0.95, transparent: true }));
    crest.rotation.x = -Math.PI / 2;
    crest.position.set(0, 0.004, -1.1);
    scene.add(crest);
    const ceil = new T.Mesh(keep(new T.CircleGeometry(9, 48)), std({ color: '#121317', roughness: 0.9 }));
    ceil.rotation.x = Math.PI / 2;
    ceil.position.y = CEILING;
    scene.add(ceil);

    // The ring light over the crest, with the club colour glowing inside it.
    const ring = new T.Mesh(keep(new T.TorusGeometry(2.3, 0.07, 12, 96)), keep(new T.MeshBasicMaterial({ color: '#fff7ea' })));
    ring.rotation.x = Math.PI / 2;
    ring.position.set(0, CEILING - 0.12, 0);
    scene.add(ring);
    const halo = new T.Mesh(keep(new T.CircleGeometry(2.22, 64)), keep(new T.MeshBasicMaterial({ color: new T.Color(colours.primary).multiplyScalar(0.55) })));
    halo.rotation.x = Math.PI / 2;
    halo.position.set(0, CEILING - 0.02, 0);
    scene.add(halo);

    // The wall all round: wood panels, a band of club colour with a light strip on top of the stalls.
    const wallTex = keep(wood('#2a1b12'));
    wallTex.repeat.set(26, 1);
    const wall = new T.Mesh(keep(new T.CylinderGeometry(R + 0.45, R + 0.45, CEILING, 96, 1, true)), std({ map: wallTex, roughness: 0.8, side: T.BackSide }));
    wall.position.y = CEILING / 2;
    scene.add(wall);
    const band = new T.Mesh(keep(new T.CylinderGeometry(R + 0.4, R + 0.4, 0.9, 96, 1, true, Math.PI - ARC / 2 - 0.08, ARC + 0.16)), std({ color: colours.deep, roughness: 0.55, side: T.BackSide }));
    band.position.y = 3.05;
    scene.add(band);
    const strip = new T.Mesh(keep(new T.CylinderGeometry(R + 0.38, R + 0.38, 0.035, 96, 1, true, Math.PI - ARC / 2 - 0.08, ARC + 0.16)), keep(new T.MeshBasicMaterial({ color: colours.accent, side: T.BackSide })));
    strip.position.y = 2.62;
    scene.add(strip);

    // The stalls.
    const lacquer = std({ color: colours.deep, roughness: 0.42, metalness: 0.05 });
    const stallWood = keep(wood('#4a2f1d'));
    const back = std({ map: stallWood, roughness: 0.72 });
    const sideWood = std({ map: stallWood, roughness: 0.6, color: '#b8a593' });
    const leather = std({ color: new T.Color(colours.primary).lerp(new T.Color('#111114'), 0.25), roughness: 0.48 });
    const towel = std({ color: '#f2f0ea', roughness: 1 });
    const towelStripe = std({ color: colours.primary, roughness: 1 });
    const shoe = std({ color: '#f4f4f2', roughness: 0.55 });
    const sole = std({ color: colours.secondary, roughness: 0.7 });
    const glow = keep(new T.MeshBasicMaterial({ color: '#ffe9c9' }));
    const metal = std({ color: '#b9bcc4', metalness: 0.9, roughness: 0.3 });
    const geo = {
      back: box(1.14, 2.6, 0.04),
      side: box(0.05, 2.6, 0.62),
      shelf: box(1.14, 0.04, 0.62),
      seat: box(1.02, 0.11, 0.52),
      seatBase: box(1.02, 0.36, 0.5),
      towel: box(0.42, 0.07, 0.3),
      towelBand: box(0.43, 0.072, 0.05),
      shoe: keep(new T.CapsuleGeometry(0.055, 0.2, 4, 10)),
      sole: box(0.125, 0.03, 0.31),
      strip: box(1.0, 0.025, 0.025),
      plate: keep(new T.PlaneGeometry(1.0, 0.25)),
      rail: keep(new T.CylinderGeometry(0.012, 0.012, 1.0, 8)),
      hanger: keep(new T.TorusGeometry(0.2, 0.01, 6, 24, Math.PI))
    };
    // A shirt is a sheet bent a little, as cloth hangs.
    const cloth = keep(new T.PlaneGeometry(0.66, 0.82, 12, 12));
    const pos = cloth.attributes.position;
    for (let i = 0; i < pos.count; i++) {
      const x = pos.getX(i);
      const y = pos.getY(i);
      pos.setZ(i, Math.cos((x / 0.33) * 1.25) * 0.05 + Math.sin(y * 9 + x * 4) * 0.008);
    }
    cloth.computeVertexNormals();

    const people = lineup(teamId);
    const stalls = [];
    people.forEach((p, i) => {
      const a = -ARC / 2 + (ARC * (i + 0.5)) / people.length;
      const g = new T.Group();
      g.position.set(Math.sin(a) * R, 0, -Math.cos(a) * R);
      g.rotation.y = -a;
      const add = (geom, mat, x, y, z) => {
        const m = new T.Mesh(geom, mat);
        m.position.set(x, y, z);
        g.add(m);
        return m;
      };
      add(geo.back, back, 0, 1.3, -0.3);
      add(geo.side, sideWood, -0.57, 1.3, 0);
      add(geo.side, sideWood, 0.57, 1.3, 0);
      add(geo.shelf, lacquer, 0, 2.02, 0);
      add(geo.shelf, lacquer, 0, 2.58, 0);
      add(geo.strip, glow, 0, 1.99, 0.27);
      const plateTex = keep(plate(p.name || p.plate, p.number, colours));
      add(geo.plate, keep(new T.MeshBasicMaterial({ map: plateTex })), 0, 2.3, 0.315);
      const rail = add(geo.rail, metal, 0, 1.9, -0.12);
      rail.rotation.z = Math.PI / 2;
      add(geo.hanger, metal, 0, 1.73, -0.12).rotation.z = 0;
      const shirtTex = keep(shirt(p.name, p.number, colours));
      const s = add(cloth, keep(new T.MeshStandardMaterial({ map: shirtTex, transparent: true, alphaTest: 0.4, side: T.DoubleSide, roughness: 0.85 })), 0, 1.36, -0.12);
      s.rotation.y = (seeded(hash(p.number))() - 0.5) * 0.16;
      add(geo.seatBase, lacquer, 0, 0.18, 0.04);
      add(geo.seat, leather, 0, 0.42, 0.05);
      // A folded towel on the seat, in some stalls a little crooked.
      const t = add(geo.towel, towel, 0.24, 0.51, 0.06);
      t.rotation.y = (i % 3) * 0.12;
      const tb = add(geo.towelBand, towelStripe, 0.24, 0.51, 0.06);
      tb.rotation.y = t.rotation.y;
      // Shoes under the seat, toes out.
      [-0.1, 0.1].forEach(dx => {
        add(geo.shoe, shoe, dx - 0.18, 0.06, 0.42).rotation.x = Math.PI / 2;
        add(geo.sole, sole, dx - 0.18, 0.015, 0.42);
      });
      scene.add(g);
      stalls.push(g);
    });

    // The screen over the middle stall.
    const shown = keep(screen(screenLines(team), colours));
    const tv = new T.Mesh(keep(new T.PlaneGeometry(1.9, 1.07)), keep(new T.MeshBasicMaterial({ map: shown })));
    tv.position.set(0, 3.18, -R + 0.2);
    scene.add(tv);
    const bezel = new T.Mesh(box(1.98, 1.14, 0.05), std({ color: '#050506', roughness: 0.4 }));
    bezel.position.set(0, 3.18, -R + 0.17);
    scene.add(bezel);

    // A ball resting on the crest.
    const ballTex = keep(ball());
    const b = new T.Mesh(keep(new T.SphereGeometry(0.12, 32, 16)), std({ map: ballTex, roughness: 0.75 }));
    b.position.set(1.75, 0.12, -1.9);
    b.rotation.set(0.4, 0.9, 0.2);
    scene.add(b);

    // Light: warm downlights over the stalls, the ring over the crest, a cool fill from the door.
    const amb = new T.HemisphereLight('#ffe7cf', '#2a1d14', 0.75);
    scene.add(amb);
    const top = new T.SpotLight('#fff3e0', 70, 14, 0.95, 0.7, 1.4);
    top.position.set(0, CEILING - 0.1, 0);
    top.target.position.set(0, 0, -0.6);
    scene.add(top, top.target);
    const wash = [];
    [-0.9, -0.55, -0.18, 0.18, 0.55, 0.9].forEach(f => {
      const a = f * ARC * 0.5;
      const l = new T.SpotLight('#ffdcb0', 42, 10, 0.62, 0.85, 1.3);
      l.position.set(Math.sin(a) * (R - 2.2), CEILING - 0.2, -Math.cos(a) * (R - 2.2));
      l.target.position.set(Math.sin(a) * R, 1.2, -Math.cos(a) * R);
      scene.add(l, l.target);
      wash.push(l);
    });
    const door = new T.DirectionalLight('#c8d8ff', 0.9);
    door.position.set(0, 2.5, 6);
    scene.add(door);
    const lights = [amb, top, door, ...wash].map(l => [l, l.intensity]);

    return { scene, owned, lights, stalls };
  }

  // ---- the camera -------------------------------------------------------------

  const ease = t => (t < 0 ? 0 : t > 1 ? 1 : t * t * (3 - 2 * t));
  // From just inside the door, low and to the left, to where the coach stands on the menu.
  const DOOR = { pos: [-1.4, 1.25, 4.7], look: [0.8, 1.05, -5] };
  const MENU = { pos: [0.45, 1.6, 2.3], look: [-0.7, 1.3, -5] };

  function pose(r, now) {
    const T = window.THREE;
    const cam = r.camera;
    // Loading follows the bar, and keeps creeping so it never stands still.
    const walk = r.phase === 'load' ? ease(Math.min(1, r.shown * 0.85 + Math.min(1, (now - r.began) / 9000) * 0.15)) : ease(r.shown);
    const mix = (a, b) => a.map((v, i) => v + (b[i] - v) * walk);
    const p = mix(DOOR.pos, MENU.pos);
    const l = mix(DOOR.look, MENU.look);
    // On the menu the camera breathes a little from side to side.
    const t = r.clock;
    const sway = r.calm ? 0 : walk;
    cam.position.set(p[0] + Math.sin(t * 0.13) * 0.25 * sway, p[1] + Math.sin(t * 0.21) * 0.03 * sway, p[2]);
    r.target.set(l[0] + Math.sin(t * 0.09) * 0.4 * sway, l[1], l[2]);
    cam.lookAt(r.target);
    // The lights come up as the room loads.
    const up = r.phase === 'load' ? 0.12 + 0.88 * ease(Math.min(1, r.shown * 1.6 + (now - r.began) / 6000)) : 1;
    r.lights.forEach(([light, full]) => { light.intensity = full * up; });
    r.renderer.toneMappingExposure = 0.45 + 0.5 * up;
    void T;
  }

  let touched = 0; // when the user last did something

  /** Whether anyone is looking: the window is in front, and it was used a moment ago. */
  const watched = now => document.hasFocus() && !document.hidden && now - touched < REST;

  /** Counts how long the menu's frames take, and draws the room less sharp when they come too slowly. At the last step it stops drifting. */
  function judge(r, now) {
    const gap = now - (r.lastFrame || now);
    r.lastFrame = now;
    // Loading holds up the page by itself, and so does a window that was hidden.
    if (r.still || r.phase !== 'menu' || gap <= 0 || gap > 400) return;
    r.gaps.push(gap);
    if (r.gaps.length < SAMPLE) return;
    const middle = [...r.gaps].sort((a, b) => a - b)[SAMPLE / 2];
    r.gaps = [];
    if (middle < SLOW) return;
    if (r.sharp + 1 < SHARP.length) {
      r.sharp += 1;
      setSharp(r);
    } else r.calm = true;
  }

  const setSharp = r => r.renderer.setPixelRatio(r.still ? 0.75 : Math.min(window.devicePixelRatio || 1, SHARP[r.sharp]));

  function frame(now) {
    const r = room;
    if (!r) return;
    r.raf = 0;
    judge(r, now);
    const dt = Math.min(0.5, (now - (r.tick || now)) / 1000);
    r.tick = now;
    r.clock += dt; // stands still while the room does, so the camera never jumps
    r.shown += (r.progress - r.shown) * Math.min(1, dt * 2.2);
    pose(r, now);
    r.renderer.render(r.scene, r.camera);
    // A computer with no graphics card draws every frame on the processor, so it gets a still picture.
    const walking = Math.abs(r.progress - r.shown) > 0.002;
    const moving = walking || (r.phase === 'load' ? now - r.began < 6000 : r.phase === 'menu' && !r.calm && watched(now));
    // Behind a page it is blurred, and blurring a moving picture is heavy, so there it stands still.
    if (!moving && (r.still || r.phase !== 'load')) return;
    // Without a graphics card, a few pictures a second are enough and leave the processor for the game.
    const pause = r.still ? 250 : (walking || r.phase === 'load' ? WALK : DRIFT) - 12;
    r.timer = true;
    r.raf = setTimeout(() => {
      r.timer = false;
      r.raf = requestAnimationFrame(frame);
    }, pause);
  }

  function wake() {
    if (room && !room.raf) {
      room.timer = false;
      room.lastFrame = 0;
      room.tick = 0;
      room.raf = requestAnimationFrame(frame);
    }
  }

  /** Someone is at the computer again, so a resting room goes on drifting. */
  function touch() {
    touched = performance.now();
    if (room && room.phase === 'menu' && !room.calm && !room.still) wake();
  }

  const SIGNS = ['pointermove', 'pointerdown', 'keydown', 'wheel', 'focus'];

  function resize() {
    const r = room;
    if (!r) return;
    const w = window.innerWidth;
    const h = window.innerHeight;
    r.renderer.setSize(w, h, false);
    r.camera.aspect = w / h;
    r.camera.updateProjectionMatrix();
    wake();
  }

  function free(r) {
    if (r.timer) clearTimeout(r.raf);
    else cancelAnimationFrame(r.raf);
    r.raf = 0;
    r.built.owned.forEach(x => x.dispose && x.dispose());
  }

  // ---- what the menu calls ----------------------------------------------------

  /** Puts the room up in a club's colours, or changes club. `phase` is 'load', 'menu' or 'page'. Returns false without 3D. */
  function open(teamId, phase = 'menu') {
    const T = window.THREE;
    if (!T || !teamId) return false;
    const host = ensureHost();
    try {
      if (!room) {
        const renderer = new T.WebGLRenderer({ antialias: true, powerPreference: 'low-power' });
        renderer.outputColorSpace = T.SRGBColorSpace;
        renderer.toneMapping = T.ACESFilmicToneMapping;
        const camera = new T.PerspectiveCamera(52, window.innerWidth / window.innerHeight, 0.05, 30);
        host.innerHTML = '';
        host.appendChild(renderer.domElement);
        const about = renderer.getContext().getExtension('WEBGL_debug_renderer_info');
        const card = about ? renderer.getContext().getParameter(about.UNMASKED_RENDERER_WEBGL) : '';
        const still = /swiftshader|llvmpipe|basic render|software/i.test(card);
        room = { renderer, camera, target: new T.Vector3(), teamId: null, phase, progress: phase === 'load' ? 0 : 1, shown: 0, began: performance.now(), clock: 0, raf: 0, still, sharp: 0, gaps: [], calm: matchMedia('(prefers-reduced-motion: reduce)').matches };
        setSharp(room);
        window.addEventListener('resize', resize);
        SIGNS.forEach(sign => window.addEventListener(sign, touch, { passive: true }));
        touched = performance.now();
        resize();
      }
      if (room.teamId !== teamId) {
        if (room.built) free(room);
        room.built = build(teamId);
        room.scene = room.built.scene;
        room.lights = room.built.lights;
        room.teamId = teamId;
      }
      if (phase !== room.phase) {
        touched = performance.now();
        room.gaps = [];
        room.phase = phase;
        if (phase === 'load') {
          room.progress = 0;
          room.shown = 0;
          room.began = performance.now();
        } else room.progress = 1;
      }
      // The names on the shirts need the game's fonts. If they were not in yet, paint the room again once they are.
      if (!room.fonts) {
        room.fonts = 'waiting';
        const faces = ['italic 800 40px "Barlow Condensed"', '700 40px "Barlow Condensed"', '600 40px "Barlow Condensed"'];
        const loaded = faces.every(f => document.fonts.check(f));
        if (loaded) room.fonts = 'in';
        else Promise.all(faces.map(f => document.fonts.load(f))).then(() => { if (room) { room.fonts = 'in'; refresh(); } }).catch(() => null);
      }
      host.dataset.phase = phase;
      document.body.classList.add('has-locker');
      wake();
      return true;
    } catch (err) {
      console.warn('Locker room failed:', err);
      close();
      return false;
    }
  }

  /** Moves the walk-in along with the loading bar, from 0 to 1. */
  function progress(p) {
    if (!room) return;
    room.progress = Math.max(room.progress, Math.min(1, p));
    wake();
  }

  /** Frees the room once the career is up. */
  function close() {
    document.body.classList.remove('has-locker');
    if (!room) return;
    free(room);
    window.removeEventListener('resize', resize);
    SIGNS.forEach(sign => window.removeEventListener(sign, touch));
    room.renderer.dispose();
    const host = el();
    if (host) host.innerHTML = '';
    room = null;
  }

  /** Builds the room again, for example after the players change. */
  function refresh() {
    if (!room) return;
    const id = room.teamId;
    room.teamId = null;
    open(id, room.phase);
  }

  GM.locker = { open, progress, close, refresh, isOpen: () => !!room, sharpness: () => (room ? { step: room.sharp, still: room.still, calm: room.calm, drawing: !!room.raf, frames: room.renderer.info.render.frame } : null) };
})(window.GM = window.GM || {});
