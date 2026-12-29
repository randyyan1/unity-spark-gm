(function (GM) {
  'use strict';

  GM.figure = GM.figure || {};

  /**
   * Live-camera 3D pregame arrival cutscene replacing black loading screens.
   * Renders a twilight arena plaza with an animated luxury team bus, red carpet,
   * barricades, cheering fans, camera flashes, and the club's own players (the 3D
   * models of figure.js) in their own clothes, stepping off the bus and signing.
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
      startPos: [8.1, 2.2, -1.5],
      endPos: [6.4, 1.8, 1.5],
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

  /** The player as the rest of the game knows him, with his own face and clothes. */
  function realPlayer(id) {
    try { return GM.core.findPlayerById(id) || null; } catch (_) { return null; }
  }

  async function dressed(p, teamId, change = {}) {
    const F = GM.figure;
    const model = await F.load();
    if (!model || !(await F.openWardrobe(model))) return null;
    const kit = F.pregameKit(p, teamId);
    const look = GM.core.appearanceOf(p, Math.floor(p.age));
    const figure = F.create(model, look, { ...kit, outfit: { ...kit.outfit, ...change } }, { full: true });
    await F.ready(figure);
    return figure;
  }

  const STEP = 0.4; // how far a leg swings each way, in radians
  const CYCLE = 1.62; // metres covered in two steps, so that the planted foot stays where it is

  /** Walks him along. `gone` is how many metres he has come, `amount` how much of a stride he takes. */
  function walk(figure, place, gone, amount, t) {
    const T = window.THREE;
    const { bones, at, scale } = figure;
    const { turnWorld } = GM.figure.posing;
    GM.figure.stand(figure, t, 0);
    const phase = (gone / CYCLE) * Math.PI * 2;
    place.updateMatrixWorld(true);
    const across = new T.Vector3(1, 0, 0).applyQuaternion(place.quaternion);
    const turn = angle => new T.Quaternion().setFromAxisAngle(across, angle);
    [['L', 0], ['R', Math.PI]].forEach(([s, off]) => {
      const swing = Math.sin(phase + off) * STEP * amount;
      const lift = (0.08 + Math.max(0, Math.cos(phase + off + 0.35)) * 0.95) * amount;
      turnWorld(bones[`Thigh${s}`], turn(-swing - lift * 0.3));
      turnWorld(bones[`Shin${s}`], turn(lift));
      turnWorld(bones[`Foot${s}`], turn((swing - lift * 0.7) * 0.6));
    });
    [['L', 0], ['R', Math.PI]].forEach(([s, off]) => {
      turnWorld(bones[`Arm${s}`], turn(Math.sin(phase + off) * 0.38 * amount));
      turnWorld(bones[`Forearm${s}`], turn(-0.3 * amount));
    });
    // The lower foot stands on the ground.
    const ankle = s => bones[`Foot${s}`].getWorldPosition(new T.Vector3()).y - at[`Foot${s}`][1] * scale + figure.floor * scale;
    const low = Math.min(ankle('L'), ankle('R')) - place.position.y;
    figure.root.position.y -= low;
    // Contact shadows only fit feet that stand still.
    figure.shade.forEach(m => { m.visible = !amount; });
    place.updateMatrixWorld(true);
  }

  /** Signs what a fan holds out, one hand under it and the pen moving over it. */
  function sign(figure, place, card, t) {
    const T = window.THREE;
    const { reach } = GM.figure.posing;
    const high = figure.visualHeightCm / 200;
    const spot = (x, y, z) => new T.Vector3(x, y * high, z).applyQuaternion(place.quaternion).add(place.position);
    const way = (x, y, z) => new T.Vector3(x, y, z).applyQuaternion(place.quaternion);
    figure.bones.Neck.rotateX(0.2);
    figure.bones.Head.rotateX(0.2);
    place.updateMatrixWorld(true);
    reach(figure, 'L', spot(0.14, 1.1, 0.36), way(0.6, -1, -0.2));
    reach(figure, 'R', spot(-0.1 + Math.sin(t * 9) * 0.025, 1.2 + Math.cos(t * 7) * 0.012, 0.36), way(-0.7, -0.9, -0.2));
    card.position.set(0.02, 1.14 * high, 0.46);
  }

  // Fans who are not players: made up, but with the same bodies and wardrobe.
  const FANS = [['a', 24, 178, 'crew'], ['b', 31, 184, 'zip', '#8a8f98'], ['c', 19, 172, 'crew', '#d8d5cc'], ['d', 42, 181, 'track'], ['e', 27, 190, 'crew'], ['f', 36, 176, 'polo', '#b8483a']];
  const SHOT = { wide: 300, high: 600, tall: 2.6 };

  /** Pictures of one fan from the front and from behind, arms up. The crowd is made of these, so it costs almost nothing to draw. */
  async function fanPictures(T, [id, age, heightCm, type, main], teamId, club) {
    const F = GM.figure;
    const figure = await dressed({ id: `fan_${id}`, name: 'Fan', age, heightCm, pos: 'SG', buckets: { physical: 62 }, teamId }, teamId, { type, main: main || club, trousers: '#2f3d55', casualShoes: true });
    if (!figure) return null;
    figure.root.updateMatrixWorld(true);
    const own = GM.core.hash01(`fan_${id}`) * 0.4;
    const lift = (bone, x, z) => F.posing.turnWorld(figure.bones[bone], new T.Quaternion().setFromEuler(new T.Euler(x, 0, z)));
    lift('ArmR', -2.45 - own, 0.12);
    lift('ForearmR', -0.25, 0);
    lift('ArmL', -1.5 - own, -0.1);
    lift('ForearmL', -0.75, 0);
    figure.shade.forEach(m => { m.visible = false; });
    const sides = [0, Math.PI].map(turn => {
      const { canvas, top } = F.shoot(figure, SHOT.wide, SHOT.high, { centre: [0, SHOT.tall / 2, 0], tall: SHOT.tall, turn });
      return makeCanvasTex(T, SHOT.wide, SHOT.high, g => g.drawImage(canvas, 0, top, SHOT.wide, SHOT.high, 0, 0, SHOT.wide, SHOT.high));
    });
    figure.dispose();
    return sides;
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
    renderer.toneMappingExposure = 1.4;

    const scene = new T.Scene();
    scene.background = new T.Color('#0c1424');
    scene.fog = new T.FogExp2('#0c1424', 0.022);

    const camera = new T.PerspectiveCamera(46, 16 / 9, 0.1, 120);
    const disposables = [];
    const trackTex = t => { disposables.push(t); return t; };

    // Twilight arena lighting (warm plaza pools + crisp rim backlight + ambient fill).
    scene.add(new T.HemisphereLight('#94b8e8', '#3a3f4c', 2.1));
    // Something for skin, cloth and eyes to reflect.
    const pmrem = new T.PMREMGenerator(renderer);
    const glow = new T.Scene();
    glow.background = new T.Color('#2c3446');
    const box = new T.Mesh(new T.PlaneGeometry(6, 6), new T.MeshBasicMaterial({ color: new T.Color('#fff0d8').multiplyScalar(6), side: T.DoubleSide }));
    box.position.set(5, 6, 6);
    box.lookAt(0, 0, 0);
    glow.add(box);
    const around = pmrem.fromScene(glow, 0.04);
    scene.environment = around.texture;
    scene.environmentIntensity = 0.45;
    disposables.push(around, pmrem, box.geometry, box.material);
    const keyLight = new T.DirectionalLight('#ffecd2', 2.2);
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
      const cone = new T.Mesh(new T.ConeGeometry(1.1, 4.4, 12, 1, true), new T.MeshBasicMaterial({ color: '#fef3c7', transparent: true, opacity: 0.05, side: T.DoubleSide }));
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

    // Fans along both barricades. Each is a picture that turns to the camera, and shows a back to one standing behind them.
    const fans = Array.from({ length: 20 }, (_, i) => {
      const side = i < 12 ? -1 : 1;
      const row = i < 12 ? i : i - 12;
      const material = new T.MeshBasicMaterial({ transparent: true, alphaTest: 0.35, side: T.DoubleSide, color: '#c3c9d6' });
      const mesh = new T.Mesh(new T.PlaneGeometry(SHOT.tall / 2, SHOT.tall), material);
      mesh.position.set(-3.4 + row * (side < 0 ? 1.0 : 1.38) + Math.sin(i * 3.7) * 0.16, 0, side * (2.38 + (i % 2) * 0.36));
      mesh.visible = false;
      scene.add(mesh);
      return { mesh, side, seed: i * 1.13, look: i % FANS.length, faces: null };
    });
    const flashes = [[-1.8, 2.5], [2.8, 2.4], [5.5, -2.5]].map(([x, z], idx) => {
      const flash = new T.PointLight('#ffffff', 0, 12);
      flash.position.set(x, 1.8, z);
      scene.add(flash);
      return { flash, nextFlash: 0.6 + idx * 1.1, decay: 0 };
    });

    // The players come in one by one as their models are ready. Until then the bus and the carpet are the picture.
    const actors = [];
    let gone = false;
    const cardGeo = new T.BoxGeometry(0.2, 0.012, 0.26);
    const cardMat = new T.MeshLambertMaterial({ color: '#f1efe8' });
    const sockGeo = new T.CylinderGeometry(0.043, 0.04, 0.2, 14);
    const sockMat = new T.MeshLambertMaterial({ color: '#1a1c21' });
    disposables.push(cardGeo, cardMat, sockGeo, sockMat);
    const people = async () => {
      for (const pl of plan.players) {
        const p = realPlayer(pl.id);
        const figure = p && await dressed(p, plan.teamId || p.teamId);
        if (gone) return figure && figure.dispose();
        if (figure) {
          const place = new T.Group();
          const card = new T.Mesh(cardGeo, cardMat);
          card.rotation.x = 0.35;
          place.add(figure.root, card);
          // Trousers ride up on a long stride, and there is no ankle modelled under them.
          ['L', 'R'].forEach(side => {
            const sock = new T.Mesh(sockGeo, sockMat);
            sock.position.y = 0.05;
            figure.bones[`Foot${side}`].add(sock);
          });
          if (GM.figure.shapeHand) {
            GM.figure.shapeHand(figure, 'R', 'sign');
            GM.figure.shapeHand(figure, 'L', 'rest');
          }
          place.visible = false;
          scene.add(place);
          actors.push({ plan: pl, figure, place, card, stands: figure.root.position.y });
        }
      }
      for (let k = 0; k < FANS.length; k++) {
        const faces = await fanPictures(T, FANS[k], plan.teamId, plan.primary);
        if (faces) faces.forEach(trackTex);
        if (gone) return faces && faces.forEach(x => x.dispose());
        if (faces) fans.filter(f => f.look === k).forEach(f => { f.faces = faces; f.mesh.visible = true; });
        await new Promise(next => setTimeout(next, 0));
      }
      return undefined;
    };
    people().catch(err => console.warn('Arrival players failed:', err));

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
      if (GM.figure.pixel) GM.figure.pixel.value = 5 / Math.max(1, canvas.height);
      // Gentle pneumatic bus door open/close & engine idle rock.
      bus.position.y = Math.sin(t * 7.2) * 0.008;
      doorPivot.rotation.y = -1.05 - Math.sin(t * 0.6) * 0.25;

      // Update players across bus_exit -> walk -> autograph -> tunnel_enter.
      actors.forEach(({ plan: pl, figure, place, card, stands }) => {
        const { phase, u, visible } = phaseSample(pl, t);
        place.visible = visible;
        if (!visible) return;
        const line = { bus_exit: [[-5.3, 1.9], [-4.2, 0.05]], walk: [[-4.2, 0.05], [pl.signSpotX, -0.97]], autograph: [[pl.signSpotX, -0.97], [pl.signSpotX, -0.97]], tunnel_enter: [[pl.signSpotX, -0.97], [9.6, 0]] }[phase];
        const [[ax, az], [bx, bz]] = line;
        const far = Math.hypot(bx - ax, bz - az);
        const signing = phase === 'autograph';
        // He turns to the fans, and away again, instead of snapping round.
        const ahead = Math.atan2(bx - ax, bz - az);
        const to = (a, b, k) => a + (b - a) * k * k * (3 - 2 * k);
        const turned = signing ? to(Math.PI / 2, Math.PI, Math.min(1, u * 8)) - to(0, Math.PI / 2, Math.max(0, u * 8 - 7)) : ahead;
        // Down the steps of the bus first.
        const ground = 0.15 + (phase === 'bus_exit' ? Math.max(0, 0.33 - u * 0.6) : 0);
        place.position.set(ax + (bx - ax) * u, ground, az + (bz - az) * u);
        place.rotation.y = turned;
        figure.root.position.y = stands;
        const settled = signing && u > 0.1 && u < 0.9;
        walk(figure, place, far * u, signing ? 0 : Math.min(1, u * 12 + 0.3), t);
        card.visible = settled;
        if (settled) sign(figure, place, card, t);
      });

      // The crowd bounces, each to their own beat.
      const eye = cameraAt(plan.cameras, t);
      fans.forEach(({ mesh, side, seed, faces }) => {
        if (!faces) return;
        const eyeZ = eye.cam.startPos[2] + (eye.cam.endPos[2] - eye.cam.startPos[2]) * eye.u;
        const eyeX = eye.cam.startPos[0] + (eye.cam.endPos[0] - eye.cam.startPos[0]) * eye.u;
        const behind = (eyeZ - mesh.position.z) * side > 0;
        const face = faces[behind ? 1 : 0];
        if (mesh.material.map !== face) {
          mesh.material.map = face;
          mesh.material.needsUpdate = true;
        }
        mesh.position.y = 0.12 + SHOT.tall / 2 + Math.abs(Math.sin(t * 3.1 + seed)) * 0.05;
        mesh.rotation.y = Math.atan2(eyeX - mesh.position.x, eyeZ - mesh.position.z);
        // Nobody stands right in front of the lens.
        mesh.visible = Math.hypot(eyeX - mesh.position.x, eyeZ - mesh.position.z) > 1.5;
      });

      flashes.forEach((ph, idx) => {
        if (t >= ph.nextFlash) {
          ph.decay = 1;
          ph.nextFlash = t + 1.4 + ((idx * 1.7 + t) % 2.1);
        } else if (ph.decay > 0) {
          ph.decay = Math.max(0, ph.decay - 0.14);
        }
        ph.flash.intensity = ph.decay * ph.decay * 6.5;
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
      gone = true;
      // The models clean up after themselves: they share materials with the rest of the game.
      actors.forEach(({ figure, place }) => { figure.dispose(); place.removeFromParent(); });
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
