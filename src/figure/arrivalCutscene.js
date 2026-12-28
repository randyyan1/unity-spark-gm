(function (GM) {
  'use strict';

  GM.figure = GM.figure || {};

  /**
   * Live-camera 3D pregame arrival cutscene replacing black loading screens.
   * Renders a twilight arena plaza with an animated luxury team bus, red carpet,
   * barricades, cheering fans, flashing photographers, and articulated players in
   * off-court pregame outfits stepping off the bus and signing autographs.
   *
   * 100% CSP-safe: all geometry and CanvasTextures are generated procedurally.
   * Includes a smooth animated 2D canvas fallback when WebGL is unavailable,
   * plus a safe headless no-op path for Node/JSDOM tests.
   */

  const FALLBACK_PLAYERS = [
    { id: 'arr_1', name: 'Marcus Cole', heightCm: 190 },
    { id: 'arr_2', name: 'Devon Brooks', heightCm: 198 },
    { id: 'arr_3', name: 'Jalen Pierce', heightCm: 203 },
    { id: 'arr_4', name: 'Andre Morales', heightCm: 208 },
    { id: 'arr_5', name: 'Caleb Foster', heightCm: 214 },
    { id: 'arr_6', name: 'Trey Dawson', heightCm: 195 }
  ];

  const CAMERAS = [
    {
      id: 'bus_door_track',
      label: 'CAM 1 • BUS DOOR',
      durationSec: 5.2,
      startPos: [-5.8, 2.05, 8.6],
      endPos: [-1.4, 1.95, 6.4],
      startLook: [-6.8, 1.55, 0.8],
      endLook: [-2.4, 1.45, 0.4],
      sway: { x: 0.14, y: 0.08, z: 0.10, freq: 1.35 }
    },
    {
      id: 'autograph_closeup',
      label: 'CAM 2 • AUTOGRAPH LINE',
      durationSec: 5.0,
      startPos: [0.4, 1.55, 3.65],
      endPos: [3.2, 1.62, 3.25],
      startLook: [0.9, 1.28, -1.6],
      endLook: [3.5, 1.26, -1.7],
      sway: { x: 0.09, y: 0.06, z: 0.07, freq: 1.8 }
    },
    {
      id: 'plaza_crane_dolly',
      label: 'CAM 3 • ARENA PLAZA',
      durationSec: 5.4,
      startPos: [-9.2, 5.4, 12.2],
      endPos: [4.8, 3.9, 10.6],
      startLook: [-0.8, 1.8, -0.5],
      endLook: [2.2, 2.0, -1.8],
      sway: { x: 0.16, y: 0.11, z: 0.12, freq: 0.95 }
    },
    {
      id: 'tunnel_reverse_lens',
      label: 'CAM 4 • TUNNEL ENTRANCE',
      durationSec: 5.0,
      startPos: [10.4, 2.25, -0.8],
      endPos: [7.8, 1.95, 2.9],
      startLook: [-2.5, 1.6, 0.2],
      endLook: [0.6, 1.5, -0.2],
      sway: { x: 0.12, y: 0.07, z: 0.09, freq: 1.55 }
    }
  ];

  const SKIN_TONES = ['#d8a987', '#b9835e', '#8d593a', '#643d28', '#e3bfa0', '#9f6a46'];
  const HAIR_TONES = ['#151518', '#2c1f16', '#4a3525', '#1d1c22', '#261a14'];
  const FAN_JACKETS = ['#2563eb', '#dc2626', '#16a34a', '#d97706', '#6d28d9', '#334155', '#e5e7eb', '#0f766e'];
  const CYCLE_SEC = 21.6; // full arrival loop per player wave

  function colorPairFor(teamId, opts = {}) {
    if (opts.primary && opts.secondary) return [opts.primary, opts.secondary];
    const table = (GM.data && GM.data.TEAM_COLORS) || {};
    if (teamId && table[teamId]) return table[teamId];
    return ['#1f5fae', '#f1f5f9'];
  }

  function resolveTeamName(teamId, opts = {}) {
    if (opts.teamName) return String(opts.teamName);
    try {
      if (GM.core && GM.core.getTeam && teamId) {
        const t = GM.core.getTeam(teamId);
        if (t && t.name) return t.name;
      }
      if (GM.core && GM.core.getUserTeam) {
        const t = GM.core.getUserTeam();
        if (t && t.name) return t.name;
      }
    } catch (_) { /* ignore before state load */ }
    return 'GAMEDAY';
  }

  function resolvePlayers(teamId, opts = {}) {
    let list = Array.isArray(opts.players) && opts.players.length ? opts.players : null;
    if (!list) {
      try {
        if (GM.core && GM.core.getTeamPlayers && teamId) {
          list = GM.core.getTeamPlayers(teamId, 'NBA').slice().sort((a, b) => (b.overall || 0) - (a.overall || 0)).slice(0, 6);
        }
      } catch (_) { /* state may not exist on cold boot */ }
    }
    if (!list || !list.length) list = FALLBACK_PLAYERS;
    return list.slice(0, 6).map((p, idx) => ({
      id: p.id || `arr_${idx + 1}`,
      name: p.name || `Player ${idx + 1}`,
      heightCm: p.heightCm || (192 + idx * 4),
      teamId: p.teamId || teamId || null,
      skin: SKIN_TONES[idx % SKIN_TONES.length],
      hair: HAIR_TONES[idx % HAIR_TONES.length]
    }));
  }

  function pregameOutfitFor(p, teamId, idx) {
    try {
      if (GM.figure && GM.figure.pregameKit) {
        const kit = GM.figure.pregameKit(p, teamId || p.teamId);
        if (kit && kit.outfit) return kit.outfit;
      }
      if (GM.core && GM.core.ownClothes) {
        const owned = GM.core.ownClothes(p, teamId || p.teamId);
        if (owned && owned.clothes) return owned.clothes;
      }
    } catch (_) { /* fall back below */ }
    const types = ['suit', 'zip', 'crew', 'track', 'polo', 'shirt'];
    const type = types[idx % types.length];
    return {
      type,
      main: type === 'suit' ? '#1f2634' : type === 'track' ? '#1e3a5f' : '#2a2f3a',
      shirt: '#e8ecf2',
      trousers: type === 'suit' ? '#1f2634' : '#1b1d23',
      tie: '#c9ced8',
      casualShoes: ['zip', 'crew', 'track', 'polo'].includes(type)
    };
  }

  /**
   * Pure deterministic plan for the arrival cutscene.
   * Safe to call in Node/headless environments without WebGL or DOM.
   */
  function buildPlan(opts = {}) {
    const teamId = opts.teamId || null;
    const teamName = resolveTeamName(teamId, opts);
    const [primary, secondary] = colorPairFor(teamId, opts);
    const rawPlayers = resolvePlayers(teamId, opts);
    const vHeight = GM.figure && GM.figure.visualHeightCm
      ? GM.figure.visualHeightCm
      : cm => Math.max(166, Math.min(242, 200 + ((cm || 200) - 200) * 1.38));

    const players = rawPlayers.map((p, idx) => {
      const outfit = pregameOutfitFor(p, teamId, idx);
      const stagger = idx * 3.1;
      const signSpotX = -0.8 + (idx % 3) * 2.15 + Math.floor(idx / 3) * 0.45;
      return {
        id: p.id,
        name: p.name,
        heightCm: p.heightCm,
        visualHeight: Number((vHeight(p.heightCm) / 100).toFixed(3)),
        skin: p.skin,
        hair: p.hair,
        outfit,
        signSpotX,
        phases: [
          { name: 'bus_exit', start: stagger, end: stagger + 2.4 },
          { name: 'walk', start: stagger + 2.4, end: stagger + 6.2 },
          { name: 'autograph', start: stagger + 6.2, end: stagger + 10.6 },
          { name: 'tunnel_enter', start: stagger + 10.6, end: stagger + 16.0 }
        ],
        cycleSec: CYCLE_SEC
      };
    });

    const cameras = CAMERAS.map(c => ({
      ...c,
      startPos: [...c.startPos],
      endPos: [...c.endPos],
      startLook: [...c.startLook],
      endLook: [...c.endLook],
      sway: { ...c.sway }
    }));

    return { teamId, teamName, primary, secondary, cameras, players };
  }

  function phaseSample(planPlayer, globalTime) {
    const t = ((globalTime - planPlayer.phases[0].start) % planPlayer.cycleSec + planPlayer.cycleSec) % planPlayer.cycleSec;
    const base = planPlayer.phases[0].start;
    const local = base + t;
    for (let i = 0; i < planPlayer.phases.length; i++) {
      const ph = planPlayer.phases[i];
      if (local >= ph.start && local <= ph.end) {
        const u = Math.max(0, Math.min(1, (local - ph.start) / Math.max(0.01, ph.end - ph.start)));
        return { phase: ph.name, u, visible: true };
      }
    }
    return { phase: 'inside', u: 1, visible: false };
  }

  function cameraAt(cameras, globalTime) {
    const total = cameras.reduce((s, c) => s + c.durationSec, 0);
    let t = ((globalTime % total) + total) % total;
    for (let i = 0; i < cameras.length; i++) {
      const cam = cameras[i];
      if (t <= cam.durationSec || i === cameras.length - 1) {
        const u = Math.max(0, Math.min(1, t / cam.durationSec));
        const ease = u * u * (3 - 2 * u);
        return { cam, index: i, u: ease };
      }
      t -= cam.durationSec;
    }
    return { cam: cameras[0], index: 0, u: 0 };
  }

  function makeCanvasTex(T, w, h, drawFn) {
    const c = document.createElement('canvas');
    c.width = w;
    c.height = h;
    const ctx = c.getContext('2d');
    drawFn(ctx, w, h);
    const tex = new T.CanvasTexture(c);
    if (T.SRGBColorSpace) tex.colorSpace = T.SRGBColorSpace;
    tex.needsUpdate = true;
    return tex;
  }

  function buildArticulatedPerson(T, p, outfit, isPlayer = true) {
    const root = new T.Group();
    const hScale = isPlayer ? Math.max(0.84, Math.min(1.22, (p.visualHeight || 2.0) / 1.98)) : (0.86 + Math.random() * 0.14);
    const skinMat = new T.MeshLambertMaterial({ color: p.skin || '#b9835e' });
    const hairMat = new T.MeshLambertMaterial({ color: p.hair || '#18181b' });
    const topMat = new T.MeshLambertMaterial({ color: outfit.main || '#1f2634' });
    const shirtMat = new T.MeshLambertMaterial({ color: outfit.shirt || '#eceef2' });
    const pantMat = new T.MeshLambertMaterial({ color: outfit.trousers || '#1b1d23' });
    const shoeMat = new T.MeshLambertMaterial({ color: outfit.casualShoes ? '#f4f4f2' : '#141518' });

    const hips = new T.Group();
    hips.position.y = 0.94;
    root.add(hips);

    const torso = new T.Group();
    hips.add(torso);
    const chest = new T.Mesh(new T.BoxGeometry(0.42, 0.56, 0.24), topMat);
    chest.position.y = 0.28;
    torso.add(chest);
    const collar = new T.Mesh(new T.BoxGeometry(0.18, 0.16, 0.25), shirtMat);
    collar.position.set(0, 0.48, 0.01);
    torso.add(collar);

    const head = new T.Group();
    head.position.set(0, 0.62, 0);
    torso.add(head);
    const skull = new T.Mesh(new T.SphereGeometry(0.135, 12, 10), skinMat);
    skull.position.y = 0.12;
    skull.scale.set(0.92, 1.08, 0.96);
    head.add(skull);
    const hairCap = new T.Mesh(new T.SphereGeometry(0.138, 12, 8, 0, Math.PI * 2, 0, Math.PI * 0.56), hairMat);
    hairCap.position.set(0, 0.145, -0.01);
    hairCap.scale.set(0.94, 1.02, 0.98);
    head.add(hairCap);

    const makeArm = side => {
      const shoulder = new T.Group();
      shoulder.position.set(side * 0.26, 0.52, 0);
      torso.add(shoulder);
      const upper = new T.Mesh(new T.CylinderGeometry(0.06, 0.052, 0.30, 8), topMat);
      upper.position.y = -0.15;
      shoulder.add(upper);

      const elbow = new T.Group();
      elbow.position.y = -0.30;
      shoulder.add(elbow);
      const fore = new T.Mesh(new T.CylinderGeometry(0.05, 0.042, 0.27, 8), topMat);
      fore.position.y = -0.135;
      elbow.add(fore);

      const hand = new T.Group();
      hand.position.y = -0.27;
      elbow.add(hand);
      const palm = new T.Mesh(new T.BoxGeometry(0.075, 0.075, 0.032), skinMat);
      palm.position.y = -0.032;
      hand.add(palm);

      const fingers = new T.Group();
      fingers.position.y = -0.068;
      hand.add(fingers);
      const fGeo = new T.BoxGeometry(0.013, 0.052, 0.015);
      [0.88, 1.0, 0.94, 0.78].forEach((len, fi) => {
        const fx = side * (-0.026 + fi * 0.0175);
        const f = new T.Mesh(fGeo, skinMat);
        f.position.set(fx, -0.025 * len, 0);
        f.scale.y = len;
        fingers.add(f);
      });
      const thumb = new T.Group();
      thumb.position.set(side * 0.04, -0.032, 0.012);
      const thMesh = new T.Mesh(new T.BoxGeometry(0.018, 0.046, 0.018), skinMat);
      thMesh.position.y = -0.02;
      thumb.add(thMesh);
      hand.add(thumb);

      if (isPlayer && side === 1) {
        // Fine-tip Sharpie marker in signing hand.
        const pen = new T.Mesh(new T.CylinderGeometry(0.008, 0.006, 0.14, 6), new T.MeshLambertMaterial({ color: '#111827' }));
        pen.rotation.x = Math.PI * 0.42;
        pen.position.set(0.01, -0.06, 0.05);
        hand.add(pen);
        const tip = new T.Mesh(new T.CylinderGeometry(0.004, 0.002, 0.025, 6), new T.MeshLambertMaterial({ color: '#e5e7eb' }));
        tip.rotation.x = Math.PI * 0.42;
        tip.position.set(0.01, -0.075, 0.12);
        hand.add(tip);
      }

      return { shoulder, elbow, hand, fingers, thumb, side };
    };

    const makeLeg = side => {
      const hip = new T.Group();
      hip.position.set(side * 0.11, -0.02, 0);
      hips.add(hip);
      const thigh = new T.Mesh(new T.CylinderGeometry(0.078, 0.064, 0.44, 8), pantMat);
      thigh.position.y = -0.22;
      hip.add(thigh);
      const knee = new T.Group();
      knee.position.y = -0.44;
      hip.add(knee);
      const shin = new T.Mesh(new T.CylinderGeometry(0.06, 0.048, 0.42, 8), pantMat);
      shin.position.y = -0.21;
      knee.add(shin);
      const shoe = new T.Mesh(new T.BoxGeometry(0.11, 0.075, 0.25), shoeMat);
      shoe.position.set(0, -0.44, 0.05);
      knee.add(shoe);
      return { hip, knee };
    };

    const armL = makeArm(-1);
    const armR = makeArm(1);
    const legL = makeLeg(-1);
    const legR = makeLeg(1);
    root.scale.setScalar(hScale);
    return { root, hips, torso, head, armL, armR, legL, legR };
  }

  function mountThreeScene(canvas, plan, state) {
    const T = window.THREE;
    if (!T || !canvas) return null;
    let renderer;
    try {
      renderer = new T.WebGLRenderer({ canvas, antialias: true, alpha: false, powerPreference: 'high-performance' });
    } catch (_) {
      return null;
    }
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 1.5));
    renderer.toneMapping = T.ACESFilmicToneMapping || T.LinearToneMapping;
    renderer.toneMappingExposure = 1.15;

    const scene = new T.Scene();
    scene.background = new T.Color('#0c1424');
    scene.fog = new T.FogExp2('#0c1424', 0.022);

    const camera = new T.PerspectiveCamera(46, 16 / 9, 0.1, 120);
    const disposables = [];
    const trackTex = t => { disposables.push(t); return t; };

    // Twilight arena lighting (warm plaza pools + crisp rim backlight + ambient fill).
    scene.add(new T.HemisphereLight('#94b8e8', '#1f232c', 0.85));
    const keyLight = new T.DirectionalLight('#ffecd2', 1.35);
    keyLight.position.set(10, 14, 12);
    scene.add(keyLight);
    const rimLight = new T.DirectionalLight(plan.primary, 1.1);
    rimLight.position.set(-10, 7, -8);
    scene.add(rimLight);
    const tunnelGlow = new T.PointLight('#ffe9c2', 3.2, 22);
    tunnelGlow.position.set(9.8, 3.6, 0);
    scene.add(tunnelGlow);

    // Night sky gradient dome.
    const skyTex = trackTex(makeCanvasTex(T, 256, 256, (ctx, w, h) => {
      const g = ctx.createLinearGradient(0, 0, 0, h);
      g.addColorStop(0, '#070c18');
      g.addColorStop(0.55, '#13203b');
      g.addColorStop(1, '#26334d');
      ctx.fillStyle = g;
      ctx.fillRect(0, 0, w, h);
    }));
    scene.add(new T.Mesh(new T.SphereGeometry(58, 20, 12), new T.MeshBasicMaterial({ map: skyTex, side: T.BackSide })));

    // Plaza asphalt & red carpet.
    const plaza = new T.Mesh(new T.PlaneGeometry(56, 42), new T.MeshLambertMaterial({ color: '#1b2029' }));
    plaza.rotation.x = -Math.PI / 2;
    scene.add(plaza);
    const sidewalk = new T.Mesh(new T.BoxGeometry(28, 0.12, 8.2), new T.MeshLambertMaterial({ color: '#2b313e' }));
    sidewalk.position.set(2.2, 0.06, -0.4);
    scene.add(sidewalk);
    const carpet = new T.Mesh(new T.BoxGeometry(19.5, 0.03, 2.35), new T.MeshLambertMaterial({ color: '#7f1d1d' }));
    carpet.position.set(0.8, 0.135, 0.0);
    scene.add(carpet);
    const carpetTrim = new T.Mesh(new T.BoxGeometry(19.6, 0.025, 2.55), new T.MeshLambertMaterial({ color: '#d4af37' }));
    carpetTrim.position.set(0.8, 0.126, 0.0);
    scene.add(carpetTrim);

    // Arena entrance facade & illuminated marquee archway.
    const wallMat = new T.MeshLambertMaterial({ color: '#222836' });
    const facade = new T.Mesh(new T.BoxGeometry(6, 9.5, 24), wallMat);
    facade.position.set(12.2, 4.75, 0);
    scene.add(facade);
    const tunnelDark = new T.Mesh(new T.BoxGeometry(1.4, 4.2, 4.2), new T.MeshBasicMaterial({ color: '#111622' }));
    tunnelDark.position.set(9.1, 2.1, 0);
    scene.add(tunnelDark);
    const archColor = new T.MeshLambertMaterial({ color: plan.primary });
    const archL = new T.Mesh(new T.BoxGeometry(1.3, 4.8, 0.7), archColor);
    archL.position.set(8.9, 2.4, -2.35);
    scene.add(archL);
    const archR = archL.clone();
    archR.position.z = 2.35;
    scene.add(archR);
    const archTop = new T.Mesh(new T.BoxGeometry(1.4, 1.35, 5.6), archColor);
    archTop.position.set(8.9, 5.05, 0);
    scene.add(archTop);

    const marqueeTex = trackTex(makeCanvasTex(T, 1024, 192, (ctx, w, h) => {
      ctx.fillStyle = '#0d1526';
      ctx.fillRect(0, 0, w, h);
      ctx.fillStyle = plan.primary;
      ctx.fillRect(0, 0, w, 18);
      ctx.fillRect(0, h - 18, w, 18);
      ctx.fillStyle = '#ffffff';
      ctx.font = '800 58px sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(`${plan.teamName.toUpperCase()}  •  GAMEDAY ARRIVALS`, w / 2, h / 2);
    }));
    const marquee = new T.Mesh(new T.PlaneGeometry(8.6, 1.35), new T.MeshBasicMaterial({ map: marqueeTex }));
    marquee.position.set(8.18, 5.05, 0);
    marquee.rotation.y = -Math.PI / 2;
    scene.add(marquee);

    // Crowd stanchions / barricades.
    const railMat = new T.MeshLambertMaterial({ color: '#9ca3af' });
    [-1.75, 1.75].forEach(z => {
      const rail = new T.Mesh(new T.BoxGeometry(12.2, 0.08, 0.08), railMat);
      rail.position.set(2.0, 1.04, z);
      scene.add(rail);
      for (let x = -4; x <= 8; x += 2) {
        const post = new T.Mesh(new T.CylinderGeometry(0.045, 0.06, 1.05, 8), railMat);
        post.position.set(x, 0.52, z);
        scene.add(post);
      }
    });

    // Warm street/plaza light poles.
    [-4.5, 4.5].forEach(x => {
      [-3.9, 3.9].forEach(z => {
        const pole = new T.Mesh(new T.CylinderGeometry(0.07, 0.09, 5.8, 8), new T.MeshLambertMaterial({ color: '#374151' }));
        pole.position.set(x, 2.9, z);
        scene.add(pole);
        const bulb = new T.Mesh(new T.SphereGeometry(0.22, 10, 8), new T.MeshBasicMaterial({ color: '#fff3d6' }));
        bulb.position.set(x, 5.85, z);
        scene.add(bulb);
      });
    });

    // Luxury 3D team charter bus in club livery.
    const bus = new T.Group();
    bus.position.set(-7.2, 0.0, 0.15);
    scene.add(bus);
    const busBody = new T.Mesh(new T.BoxGeometry(3.1, 2.9, 10.6), new T.MeshLambertMaterial({ color: '#141923' }));
    busBody.position.set(0, 2.05, 0);
    bus.add(busBody);
    const busStripe = new T.Mesh(new T.BoxGeometry(3.14, 0.55, 10.4), new T.MeshLambertMaterial({ color: plan.primary }));
    busStripe.position.set(0, 1.45, 0);
    bus.add(busStripe);
    const busAccent = new T.Mesh(new T.BoxGeometry(3.16, 0.14, 10.4), new T.MeshLambertMaterial({ color: plan.secondary }));
    busAccent.position.set(0, 1.78, 0);
    bus.add(busAccent);
    const winMat = new T.MeshBasicMaterial({ color: '#0f172a' });
    const busWin = new T.Mesh(new T.BoxGeometry(3.15, 0.92, 9.2), winMat);
    busWin.position.set(0, 2.65, -0.2);
    bus.add(busWin);
    const signTex = trackTex(makeCanvasTex(T, 512, 96, (ctx, w, h) => {
      ctx.fillStyle = '#07090e';
      ctx.fillRect(0, 0, w, h);
      ctx.fillStyle = '#fbbf24';
      ctx.font = '700 44px monospace';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText('TEAM CHARTER • GAMEDAY', w / 2, h / 2);
    }));
    const destSign = new T.Mesh(new T.PlaneGeometry(2.1, 0.34), new T.MeshBasicMaterial({ map: signTex }));
    destSign.position.set(1.56, 3.25, 2.2);
    destSign.rotation.y = Math.PI / 2;
    bus.add(destSign);
    const wheelGeo = new T.CylinderGeometry(0.55, 0.55, 0.32, 16);
    const wheelMat = new T.MeshLambertMaterial({ color: '#111216' });
    [[-1.45, 3.4], [1.45, 3.4], [-1.45, -3.2], [1.45, -3.2]].forEach(([wx, wz]) => {
      const wheel = new T.Mesh(wheelGeo, wheelMat);
      wheel.rotation.z = Math.PI / 2;
      wheel.position.set(wx, 0.55, wz);
      bus.add(wheel);
    });
    // Headlights & cones.
    [-1.0, 1.0].forEach(hx => {
      const lamp = new T.Mesh(new T.SphereGeometry(0.16, 8, 8), new T.MeshBasicMaterial({ color: '#fff8dc' }));
      lamp.position.set(hx, 1.05, 5.32);
      bus.add(lamp);
      const cone = new T.Mesh(new T.ConeGeometry(1.1, 4.4, 12, 1, true), new T.MeshBasicMaterial({ color: '#fef3c7', transparent: true, opacity: 0.14, side: T.DoubleSide }));
      cone.rotation.x = Math.PI / 2;
      cone.position.set(hx, 0.9, 7.5);
      bus.add(cone);
    });
    // Pneumatic folding door & boarding stairs on carpet-facing (+X) side.
    const doorPivot = new T.Group();
    doorPivot.position.set(1.56, 0.5, 1.45);
    const doorLeaf = new T.Mesh(new T.BoxGeometry(0.08, 2.05, 0.92), new T.MeshLambertMaterial({ color: '#27303f' }));
    doorLeaf.position.set(0, 1.02, 0.45);
    doorPivot.add(doorLeaf);
    bus.add(doorPivot);
    const stairs = new T.Mesh(new T.BoxGeometry(0.9, 0.45, 1.15), new T.MeshLambertMaterial({ color: '#475569' }));
    stairs.position.set(1.9, 0.25, 1.88);
    bus.add(stairs);

    // 20 cheering fans along both barricades with jerseys, cards, or basketballs.
    const fans = [];
    for (let i = 0; i < 20; i++) {
      const side = i < 12 ? -1 : 1;
      const rowIdx = i < 12 ? i : i - 12;
      const x = -3.4 + rowIdx * (side < 0 ? 1.0 : 1.38) + (Math.sin(i * 3.7) * 0.16);
      const z = side * (2.38 + (i % 2) * 0.36);
      const fanOutfit = { main: FAN_JACKETS[i % FAN_JACKETS.length], shirt: '#f8fafc', trousers: '#1e293b', casualShoes: true };
      const person = buildArticulatedPerson(T, { skin: SKIN_TONES[i % SKIN_TONES.length], hair: HAIR_TONES[i % HAIR_TONES.length] }, fanOutfit, false);
      person.root.position.set(x, 0.12, z);
      person.root.rotation.y = side < 0 ? 0 : Math.PI;
      // Add autograph prop (jersey/card/basketball) in outstretched fan hand.
      if (i % 3 === 0) {
        const card = new T.Mesh(new T.BoxGeometry(0.24, 0.30, 0.015), new T.MeshBasicMaterial({ color: i % 2 ? '#fef08a' : '#f8fafc' }));
        card.position.set(0, -0.09, 0.12);
        person.armR.hand.add(card);
      } else if (i % 3 === 1) {
        const miniJersey = new T.Mesh(new T.BoxGeometry(0.26, 0.30, 0.03), new T.MeshLambertMaterial({ color: plan.primary }));
        miniJersey.position.set(0, -0.1, 0.12);
        person.armL.hand.add(miniJersey);
      } else {
        const ball = new T.Mesh(new T.SphereGeometry(0.11, 10, 8), new T.MeshLambertMaterial({ color: '#d97706' }));
        ball.position.set(0, -0.09, 0.1);
        person.armR.hand.add(ball);
      }
      scene.add(person.root);
      fans.push({ person, seed: i * 1.13, side });
    }

    // 3 photographers with flash burst PointLights.
    const photographers = [
      { x: -1.8, z: 2.95, rot: Math.PI },
      { x: 2.8, z: 2.75, rot: Math.PI + 0.2 },
      { x: 5.5, z: -2.95, rot: -0.25 }
    ].map((ph, idx) => {
      const fig = buildArticulatedPerson(T, { skin: SKIN_TONES[(idx + 2) % SKIN_TONES.length], hair: HAIR_TONES[idx % HAIR_TONES.length] }, { main: '#1e2024', shirt: '#334155', trousers: '#111216', casualShoes: true }, false);
      fig.root.position.set(ph.x, 0.12, ph.z);
      fig.root.rotation.y = ph.rot;
      const camBody = new T.Mesh(new T.BoxGeometry(0.20, 0.13, 0.12), new T.MeshLambertMaterial({ color: '#0f172a' }));
      camBody.position.set(0, -0.05, 0.12);
      fig.armR.hand.add(camBody);
      fig.armR.shoulder.rotation.x = -1.25;
      fig.armR.elbow.rotation.x = -1.1;
      const flash = new T.PointLight('#ffffff', 0, 12);
      flash.position.set(ph.x, 1.8, ph.z + (ph.z > 0 ? -0.5 : 0.5));
      scene.add(fig.root, flash);
      return { fig, flash, nextFlash: 0.6 + idx * 1.1, decay: 0 };
    });

    // 5-6 articulated players in pregame tunnel clothes stepping off bus & signing autographs.
    const actors = plan.players.map(pl => {
      const rig = buildArticulatedPerson(T, pl, pl.outfit, true);
      scene.add(rig.root);
      return { plan: pl, rig };
    });

    const resize = () => {
      const w = canvas.clientWidth || (canvas.parentElement && canvas.parentElement.clientWidth) || 960;
      const h = canvas.clientHeight || (canvas.parentElement && canvas.parentElement.clientHeight) || 540;
      camera.aspect = w / Math.max(1, h);
      camera.updateProjectionMatrix();
      renderer.setSize(w, h, false);
    };
    resize();
    window.addEventListener('resize', resize);

    let lastCamIdx = -1;
    const render = t => {
      // Gentle pneumatic bus door open/close & engine idle rock.
      bus.position.y = Math.sin(t * 7.2) * 0.008;
      doorPivot.rotation.y = -1.05 - Math.sin(t * 0.6) * 0.25;

      // Update players across bus_exit -> walk -> autograph -> tunnel_enter.
      actors.forEach(({ plan: pl, rig }, idx) => {
        const { phase, u, visible } = phaseSample(pl, t);
        rig.root.visible = visible;
        if (!visible) return;
        let x = -5.2;
        let z = 1.9;
        let y = 0.14;
        let yaw = Math.PI / 2;
        const stride = Math.sin(t * 6.4 + idx * 1.3);
        let walkAmt = 0;

        if (phase === 'bus_exit') {
          x = -5.3 + u * 1.1;
          z = 1.9 - u * 1.85;
          y = 0.56 - u * 0.42;
          yaw = Math.PI - u * (Math.PI / 2);
          walkAmt = 0.55;
        } else if (phase === 'walk') {
          x = -4.2 + u * (pl.signSpotX + 4.2);
          z = 0.05 - u * 1.02;
          yaw = Math.PI / 2 + 0.22;
          walkAmt = 1.0;
        } else if (phase === 'autograph') {
          x = pl.signSpotX;
          z = -0.97 - Math.sin(u * Math.PI) * 0.24;
          yaw = Math.PI; // face fans behind north barricade
          walkAmt = 0.0;
        } else {
          x = pl.signSpotX + u * (9.6 - pl.signSpotX);
          z = -0.97 + u * 0.97;
          yaw = Math.PI / 2 - 0.1;
          walkAmt = 0.95;
        }

        rig.root.position.set(x, y + Math.abs(stride) * walkAmt * 0.04, z);
        rig.root.rotation.y = yaw;
        rig.torso.rotation.x = phase === 'autograph' ? 0.24 : walkAmt * 0.07;
        rig.head.rotation.x = phase === 'autograph' ? 0.18 + Math.sin(t * 3.1 + idx) * 0.08 : 0;
        rig.head.rotation.y = phase === 'autograph' ? Math.sin(t * 1.8 + idx) * 0.22 : Math.sin(t * 0.9 + idx) * 0.15;

        rig.legL.hip.rotation.x = stride * 0.52 * walkAmt;
        rig.legR.hip.rotation.x = -stride * 0.52 * walkAmt;
        rig.legL.knee.rotation.x = Math.max(0, -stride) * 0.5 * walkAmt;
        rig.legR.knee.rotation.x = Math.max(0, stride) * 0.5 * walkAmt;

        if (phase === 'autograph') {
          // Animated Sharpie autograph signing wrist, elbow, and articulated fingers + friendly wave.
          const scribbleX = Math.sin(t * 13.5 + idx) * 0.16;
          const scribbleY = Math.cos(t * 10.2 + idx) * 0.11;
          rig.armR.shoulder.rotation.set(-1.18 + scribbleY, 0.08, -0.14 + scribbleX * 0.5);
          rig.armR.elbow.rotation.set(-0.72 + scribbleY * 0.4, 0, 0);
          rig.armR.hand.rotation.set(scribbleY * 0.8, 0, scribbleX * 1.2);
          rig.armR.fingers.rotation.x = -0.78 - Math.sin(t * 8.0) * 0.12;
          rig.armR.thumb.rotation.z = 0.52;

          rig.armL.shoulder.rotation.set(-0.55 + Math.sin(t * 2.5) * 0.15, 0, 0.22);
          rig.armL.elbow.rotation.x = -0.55;
          rig.armL.fingers.rotation.x = -0.18 + Math.sin(t * 5.2 + idx) * 0.18;
          rig.armL.thumb.rotation.z = -0.35;
        } else {
          // Natural arm swing + moving fingers.
          rig.armL.shoulder.rotation.set(-stride * 0.42 * walkAmt, 0, 0.08);
          rig.armR.shoulder.rotation.set(stride * 0.42 * walkAmt, 0, -0.08);
          rig.armL.elbow.rotation.x = -0.22 - walkAmt * 0.22;
          rig.armR.elbow.rotation.x = -0.22 - walkAmt * 0.22;
          rig.armR.hand.rotation.set(0, 0, 0);
          const fWave = Math.sin(t * 2.9 + idx * 1.4) * 0.16;
          rig.armL.fingers.rotation.x = -(0.28 + fWave);
          rig.armR.fingers.rotation.x = -(0.28 - fWave);
          rig.armL.thumb.rotation.z = -0.28;
          rig.armR.thumb.rotation.z = 0.28;
        }
      });

      // Cheering fans & waving hands.
      fans.forEach(({ person, seed }) => {
        const bounce = Math.abs(Math.sin(t * 3.1 + seed)) * 0.06;
        person.root.position.y = 0.12 + bounce;
        person.armR.shoulder.rotation.x = -2.0 + Math.sin(t * 4.5 + seed) * 0.35;
        person.armL.shoulder.rotation.x = -1.6 + Math.cos(t * 3.9 + seed) * 0.3;
        person.armR.fingers.rotation.x = -0.12 + Math.sin(t * 6.0 + seed) * 0.18;
        person.armL.fingers.rotation.x = -0.12 + Math.cos(t * 5.6 + seed) * 0.18;
      });

      // Periodic camera flash bursts.
      photographers.forEach((ph, idx) => {
        if (t >= ph.nextFlash) {
          ph.flash.intensity = 6.5;
          ph.decay = 1.0;
          ph.nextFlash = t + 1.4 + ((idx * 1.7 + t) % 2.1);
        } else if (ph.decay > 0) {
          ph.decay = Math.max(0, ph.decay - 0.14);
          ph.flash.intensity = ph.decay * ph.decay * 6.5;
        }
      });

      // Handheld broadcast camera cycle (never static!).
      const { cam, index, u } = cameraAt(plan.cameras, t);
      const sx = Math.sin(t * cam.sway.freq) * cam.sway.x;
      const sy = Math.cos(t * cam.sway.freq * 1.31) * cam.sway.y;
      const sz = Math.sin(t * cam.sway.freq * 0.87) * cam.sway.z;
      camera.position.set(
        cam.startPos[0] + (cam.endPos[0] - cam.startPos[0]) * u + sx,
        cam.startPos[1] + (cam.endPos[1] - cam.startPos[1]) * u + sy,
        cam.startPos[2] + (cam.endPos[2] - cam.startPos[2]) * u + sz
      );
      camera.lookAt(
        cam.startLook[0] + (cam.endLook[0] - cam.startLook[0]) * u + sx * 0.35,
        cam.startLook[1] + (cam.endLook[1] - cam.startLook[1]) * u + sy * 0.35,
        cam.startLook[2] + (cam.endLook[2] - cam.startLook[2]) * u
      );
      if (index !== lastCamIdx) {
        lastCamIdx = index;
        if (state.camLabel) state.camLabel.textContent = cam.label;
      }

      renderer.render(scene, camera);
    };

    const dispose = () => {
      window.removeEventListener('resize', resize);
      disposables.forEach(d => d && d.dispose && d.dispose());
      scene.traverse(obj => {
        if (obj.geometry && obj.geometry.dispose) obj.geometry.dispose();
        if (obj.material) {
          if (Array.isArray(obj.material)) obj.material.forEach(m => m && m.dispose && m.dispose());
          else if (obj.material.dispose) obj.material.dispose();
        }
      });
      renderer.dispose();
    };

    return { render, dispose };
  }

  /** Animated 2D Canvas live camera fallback when WebGL is unavailable. */
  function mount2DFallback(canvas, plan, state) {
    let ctx;
    try { ctx = canvas.getContext('2d'); } catch (_) { return null; }
    if (!ctx) return null;

    const resize = () => {
      const w = canvas.clientWidth || (canvas.parentElement && canvas.parentElement.clientWidth) || 960;
      const h = canvas.clientHeight || (canvas.parentElement && canvas.parentElement.clientHeight) || 540;
      canvas.width = w;
      canvas.height = h;
    };
    resize();
    window.addEventListener('resize', resize);

    const render = t => {
      const w = canvas.width;
      const h = canvas.height;
      const { cam, u } = cameraAt(plan.cameras, t);
      if (state.camLabel) state.camLabel.textContent = cam.label;
      const panX = Math.sin(t * 0.45) * w * 0.04 + (u - 0.5) * w * 0.06;

      // Twilight gradient sky.
      const sky = ctx.createLinearGradient(0, 0, 0, h);
      sky.addColorStop(0, '#091124');
      sky.addColorStop(0.58, '#172540');
      sky.addColorStop(1, '#10151f');
      ctx.fillStyle = sky;
      ctx.fillRect(0, 0, w, h);

      // Moving plaza floor & red carpet.
      ctx.fillStyle = '#1b2029';
      ctx.fillRect(0, h * 0.62, w, h * 0.38);
      ctx.fillStyle = '#7f1d1d';
      ctx.fillRect(w * 0.25 + panX * 0.6, h * 0.72, w * 0.62, h * 0.14);

      // Team bus silhouette with glowing headlights.
      const bx = w * 0.06 + panX * 0.4;
      const by = h * 0.42;
      ctx.fillStyle = '#111827';
      ctx.fillRect(bx, by, w * 0.28, h * 0.30);
      ctx.fillStyle = plan.primary;
      ctx.fillRect(bx, by + h * 0.19, w * 0.28, h * 0.05);
      ctx.fillStyle = '#fef3c7';
      ctx.beginPath();
      ctx.arc(bx + w * 0.28, by + h * 0.24, 10, 0, Math.PI * 2);
      ctx.fill();

      // Arena marquee.
      ctx.fillStyle = plan.primary;
      ctx.fillRect(w * 0.68 + panX * 0.3, h * 0.22, w * 0.28, h * 0.12);
      ctx.fillStyle = '#ffffff';
      ctx.font = `800 ${Math.max(14, Math.round(w * 0.022))}px sans-serif`;
      ctx.textAlign = 'center';
      ctx.fillText(`${plan.teamName.toUpperCase()} ARRIVALS`, w * 0.82 + panX * 0.3, h * 0.295);

      // Cheering crowd silhouettes.
      for (let i = 0; i < 16; i++) {
        const fx = w * 0.34 + i * w * 0.032 + panX * 0.5;
        const fy = h * 0.60 - Math.abs(Math.sin(t * 3 + i)) * 8;
        ctx.fillStyle = FAN_JACKETS[i % FAN_JACKETS.length];
        ctx.fillRect(fx, fy, 12, 34);
        ctx.fillStyle = SKIN_TONES[i % SKIN_TONES.length];
        ctx.beginPath();
        ctx.arc(fx + 6, fy - 7, 7, 0, Math.PI * 2);
        ctx.fill();
      }

      // Moving players in pregame clothes signing autographs.
      plan.players.forEach((pl, idx) => {
        const s = phaseSample(pl, t);
        if (!s.visible) return;
        const px = w * (0.31 + ((t * 0.045 + idx * 0.14) % 0.48)) + panX * 0.7;
        const py = h * 0.63 + Math.sin(t * 6 + idx) * 2;
        ctx.fillStyle = pl.outfit.main || '#1f2937';
        ctx.fillRect(px - 8, py - 24, 16, 40);
        ctx.fillStyle = pl.skin;
        ctx.beginPath();
        ctx.arc(px, py - 32, 8, 0, Math.PI * 2);
        ctx.fill();
      });

      // Occasional camera flash pulse.
      if (Math.sin(t * 5.3) > 0.94) {
        ctx.fillStyle = 'rgba(255,255,255,0.22)';
        ctx.fillRect(0, 0, w, h);
      }
    };

    return { render, dispose: () => window.removeEventListener('resize', resize) };
  }

  /**
   * Mounts the live moving arrival cutscene inside `container`.
   * Returns `{ setProgress(pct, text), dispose(), plan }`.
   */
  function mount(container, opts = {}) {
    const plan = buildPlan(opts);
    let disposed = false;
    let rafId = 0;

    if (!container || typeof document === 'undefined') {
      return {
        plan,
        setProgress() {},
        dispose() { disposed = true; }
      };
    }

    const wrap = document.createElement('div');
    wrap.className = `arrival-cutscene${opts.minimalOverlay ? ' minimal' : ''}`;
    wrap.style.setProperty('--arr-primary', plan.primary);
    wrap.style.setProperty('--arr-secondary', plan.secondary);

    let canvas = document.createElement('canvas');
    canvas.className = 'arrival-canvas';
    wrap.appendChild(canvas);

    let camLabel = null;
    let progressFill = null;
    let progressText = null;

    if (!opts.minimalOverlay) {
      const hud = document.createElement('div');
      hud.className = 'arrival-hud';
      hud.innerHTML = `
        <div class="arrival-top">
          <div class="arrival-live"><i class="arrival-dot"></i><b>LIVE</b><span>PREGAME ARRIVALS</span></div>
          <div class="arrival-cam">CAM 1 • BUS DOOR</div>
        </div>
        <div class="arrival-bottom">
          <div class="arrival-chyron">
            <small>${GM.core && GM.core.escapeHtml ? GM.core.escapeHtml(plan.teamName) : plan.teamName}</small>
            <b>Players arriving at the arena &amp; signing for fans</b>
          </div>
          <div class="arrival-progress">
            <span class="arrival-progress-text">Opening arena… 4%</span>
            <div class="arrival-progress-track"><i style="transform:scaleX(0.04)"></i></div>
          </div>
        </div>`;
      wrap.appendChild(hud);
      camLabel = hud.querySelector('.arrival-cam');
      progressFill = hud.querySelector('.arrival-progress-track i');
      progressText = hud.querySelector('.arrival-progress-text');
    }

    container.appendChild(wrap);
    const uiState = { camLabel };

    // Only decoration, so nothing that goes wrong in here may hold up the match behind it.
    let backend = null;
    try {
      backend = mountThreeScene(canvas, plan, uiState);
      if (backend) backend.render(0);
    } catch (err) {
      console.warn('Arrival scene failed:', err);
      backend = null;
      // A canvas that has been used for 3D cannot be drawn on in 2D.
      const fresh = canvas.cloneNode(false);
      canvas.replaceWith(fresh);
      canvas = fresh;
    }
    if (!backend) backend = mount2DFallback(canvas, plan, uiState);
    const startMs = typeof performance !== 'undefined' ? performance.now() : Date.now();
    const tick = now => {
      if (disposed) return;
      const t = Math.max(0, ((now != null ? now : Date.now()) - startMs) / 1000);
      if (backend) backend.render(t);
      if (typeof requestAnimationFrame === 'function') rafId = requestAnimationFrame(tick);
    };
    if (backend) {
      backend.render(0);
      if (typeof requestAnimationFrame === 'function') rafId = requestAnimationFrame(tick);
    }

    return {
      plan,
      setProgress(pct, text) {
        const clamped = Math.max(0, Math.min(100, Number(pct) || 0));
        if (progressFill) progressFill.style.transform = `scaleX(${(clamped / 100).toFixed(3)})`;
        if (progressText) progressText.textContent = text ? `${text} ${Math.round(clamped)}%` : `Opening arena… ${Math.round(clamped)}%`;
      },
      dispose() {
        if (disposed) return;
        disposed = true;
        if (rafId && typeof cancelAnimationFrame === 'function') cancelAnimationFrame(rafId);
        if (backend && backend.dispose) backend.dispose();
        wrap.remove();
      }
    };
  }

  GM.figure.arrivalCutscene = { mount, buildPlan, phaseSample, cameraAt };
})(window.GM = window.GM || {});
