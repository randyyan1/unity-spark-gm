(function (GM) {
  'use strict';

  GM.figure = GM.figure || {};

  // One small photo studio for the whole app. Every portrait and the turning model in the profile are shot here,
  // so the game only ever holds one extra graphics context.

  let studio = null;
  GM.figure.pixel = { value: 0.001 };
  // One material for every graphics program in use. While these exist, the next player's are ready at once.
  const kept = new Set();

  function open() {
    if (studio) return studio;
    const T = window.THREE;
    const renderer = new T.WebGLRenderer({ antialias: true, alpha: true, powerPreference: 'low-power' });
    renderer.setPixelRatio(1);
    renderer.debug.checkShaderErrors = !!GM.figure.checkShaders; // asking holds up the page until the program is built
    renderer.setClearColor(0x000000, 0);
    renderer.toneMapping = T.NeutralToneMapping;
    renderer.toneMappingExposure = 1.16;
    renderer.shadowMap.enabled = true;
    renderer.shadowMap.type = T.PCFShadowMap;
    const scene = new T.Scene();
    const camera = new T.PerspectiveCamera(20, 1, 0.1, 30);

    // Soft boxes for the skin and eyes to reflect.
    const room = new T.Scene();
    const panel = (w, h, x, y, z, power, tint = '#ffffff') => {
      const m = new T.Mesh(new T.PlaneGeometry(w, h), new T.MeshBasicMaterial({ color: new T.Color(tint).multiplyScalar(power), side: T.DoubleSide }));
      m.position.set(x, y, z);
      m.lookAt(0, 0, 0);
      room.add(m);
    };
    room.background = new T.Color('#23262d');
    panel(4, 5, -4.5, 3.5, 5, 9, '#fff3e2');
    panel(3, 5, 6, 1.5, 2.5, 3.5, '#dfe9ff');
    panel(8, 3, 0, 7, -1, 4);
    panel(10, 10, 0, -6, 0, 0.18, '#b98a58');
    const pmrem = new T.PMREMGenerator(renderer);
    scene.environment = pmrem.fromScene(room, 0.03).texture;
    scene.environmentIntensity = 0.31;
    pmrem.dispose();

    const lamp = (tint, power, x, y, z) => {
      const l = new T.DirectionalLight(tint, power);
      l.position.set(x, y, z);
      scene.add(l, l.target);
      return l;
    };
    const key = lamp('#fff1e0', 3.15, -2.3, 2.2, 1.9);
    key.castShadow = true;
    key.shadow.mapSize.set(1024, 1024);
    key.shadow.radius = 3.5;
    key.shadow.bias = -0.0006;
    key.shadow.normalBias = 0.016;
    const fill = lamp('#cfdcff', 0.34, 2.2, 0.5, 2);
    const rimA = lamp('#ffffff', 1.7, 2.4, 1.6, -2.2);
    const rimB = lamp('#ffffff', 1.1, -2.6, 1.2, -2);
    const lamps = [[key, [-2.3, 2.2, 1.9]], [fill, [2.2, 0.5, 2]], [rimA, [2.4, 1.6, -2.2]], [rimB, [-2.6, 1.2, -2]]];
    const about = renderer.getContext().getExtension('WEBGL_debug_renderer_info');
    const card = about ? renderer.getContext().getParameter(about.UNMASKED_RENDERER_WEBGL) : '';
    // With no graphics card the processor does the drawing, about fifty times slower. Everyone then holds still in smaller pictures.
    GM.figure.noCard = /swiftshader|llvmpipe|basic render|software/i.test(card);
    studio = { renderer, scene, camera, key, lamps };
    return studio;
  }

  /** Whether this computer can draw in 3D at all. Asked once, before the models load. */
  function canDraw() {
    try {
      return !!open();
    } catch (err) {
      return false;
    }
  }

  /** Resolves once this figure can be drawn without holding up the page. The first one can take a while, above all on Windows. */
  async function ready(figure) {
    const { renderer, scene, camera } = open();
    await renderer.compileAsync(figure.root, camera, scene);
    const known = new Set([...kept].map(m => renderer.properties.get(m).currentProgram));
    figure.root.traverse(({ material }) => {
      const program = material && renderer.properties.get(material).currentProgram;
      if (!program || known.has(program)) return;
      known.add(program);
      kept.add(material);
    });
  }

  /**
   * Draws one frame. `shot` is { centre: [x, y, z], tall, turn } in metres: what to look at, how much height fits
   * in the picture, and how far the camera has walked round him. `front` and `behind` are how far before and past that spot things still show.
   * A camera that moves through a room gives its place as `eye`, and then `tall` is how much shows at the distance of `centre`.
   * `light` is how far the lights walk round, and `glow` turns what skin and metal reflect.
   */
  function shoot(figure, width, height, { centre, tall, turn = 0, lift = 0, front = 1.5, behind = 2, light = turn * 0.6, glow = 0, eye = null, fov = 20 }) {
    const { renderer, scene, camera, key, lamps } = open();
    const canvas = renderer.domElement;
    // The canvas only ever grows, because resizing it for every picture is slow. The picture is its bottom left corner.
    if (canvas.width < width || canvas.height < height) renderer.setSize(Math.max(canvas.width, width), Math.max(canvas.height, height), false);
    renderer.setViewport(0, 0, width, height);
    renderer.setScissor(0, 0, width + 8, height + 8); // wipes a little past the picture, or the last one shows along the edges when this one is scaled
    renderer.setScissorTest(true);
    camera.aspect = width / height;
    GM.figure.pixel.value = tall / height;
    camera.fov = fov;
    const away = tall / 2 / Math.tan((camera.fov * Math.PI) / 360);
    camera.near = eye ? 0.12 : Math.max(0.1, away - front);
    camera.far = away + behind;
    camera.updateProjectionMatrix();
    if (eye) camera.position.set(...eye);
    else camera.position.set(centre[0] + Math.sin(turn) * away, centre[1] + lift, centre[2] + Math.cos(turn) * away);
    camera.lookAt(...centre);
    // The lights walk round with the camera, as they would in a photo session.
    lamps.forEach(([l, [x, y, z]]) => {
      const [c, s] = [Math.cos(light), Math.sin(light)];
      l.position.set(centre[0] + x * c + z * s, centre[1] + y, centre[2] - x * s + z * c);
      l.target.position.set(...centre);
    });
    scene.environmentRotation.y = glow;
    const half = tall * 0.62;
    Object.assign(key.shadow.camera, { left: -half, right: half, top: half, bottom: -half, near: 0.5, far: 7 });
    key.shadow.camera.updateProjectionMatrix();
    scene.add(figure.root);
    renderer.render(scene, camera);
    scene.remove(figure.root); // the next man has the studio to himself
    // A laptop waking up can lose its graphics, and this picture is empty then. The next one gets a new studio.
    const lost = renderer.getContext().isContextLost();
    if (lost) {
      renderer.dispose();
      kept.clear();
      studio = null;
    }
    return { canvas, top: canvas.height - height, lost };
  }

  /** Gives back the memory of the big canvas while nothing is being drawn. */
  function rest() {
    if (studio && !GM.figure.live.size) studio.renderer.setSize(16, 16, false);
  }

  /** The two framings used in the app: head and shoulders, and head to toe (fixed world scale so heights compare directly). */
  function framing(figure, kind) {
    const T = window.THREE;
    const head = new T.Vector3().setFromMatrixPosition(figure.bones.Head.matrixWorld);
    if (kind === 'full') return { centre: [0, 1.18, 0], tall: 2.52 };
    // Keep a consistent camera scale so tall players don't get zoomed out, and shift vertical framing
    // subtly by visual height so side-by-side Head-to-Head stars show their real stature difference.
    const [left, right] = ['ArmL', 'ArmR'].map(n => new T.Vector3().setFromMatrixPosition(figure.bones[n].matrixWorld));
    const visCm = figure.visualHeightCm || (GM.figure.visualHeightCm ? GM.figure.visualHeightCm(figure.look.heightCm) : figure.look.heightCm || 200);
    const dh = (visCm - 200) / 100;
    const shoulderSpan = Math.max(0.54, left.x - right.x + 0.17);
    const tall = Math.max(0.62, 0.65 * 0.65 + shoulderSpan * 0.35);
    const heightShift = Math.max(-0.085, Math.min(0.115, -dh * 0.34));
    return { centre: [(head.x + (left.x + right.x) / 2) / 2, head.y + 0.232 - tall / 2 + heightShift, head.z], tall };
  }

  Object.assign(GM.figure, { canDraw, ready, shoot, framing, rest, kept });
})(window.GM = window.GM || {});
