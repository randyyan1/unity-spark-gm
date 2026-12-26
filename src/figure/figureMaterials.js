(function (GM) {
  'use strict';

  GM.figure = GM.figure || {};

  // Skin, hair, cloth and eyes. Each starts from three.js's own physical material and changes only what it needs.

  // Random values in a small block that repeats every 64 steps. Reading them is far quicker than working them out in
  // the shader, both to draw and for Windows to prepare.
  const GRID = 64;
  const NOISE = `
    uniform mediump sampler3D uNoise;
    uniform float uPixel; // metres across one pixel
    // Strands finer than a pixel turn into speckle, so none are drawn finer than that. What is lost turns even.
    vec3 seen(vec3 strands) { return min(strands, vec3(0.8 / uPixel)); }
    float even(float value, float strands) { return mix(0.5, value, clamp(2.4 / (strands * uPixel), 0.45, 1.0)); }
    float noise3(vec3 p) {
      vec3 i = floor(p), f = fract(p);
      return textureLod(uNoise, (i + f * f * (3.0 - 2.0 * f) + 0.5) / ${GRID}.0, 0.0).r;
    }`;

  let noise = null;

  function noiseBlock(T) {
    if (noise) return noise;
    const values = new Uint8Array(GRID ** 3);
    for (let i = 0, seed = 7; i < values.length; i++) {
      seed = Math.imul(seed ^ (seed >>> 15), 0x2c1b3c6d) + i | 0;
      values[i] = (seed ^ (seed >>> 13)) >>> 11;
    }
    const block = new T.Data3DTexture(values, GRID, GRID, GRID);
    Object.assign(block, { format: T.RedFormat, minFilter: T.LinearFilter, magFilter: T.LinearFilter, wrapS: T.RepeatWrapping, wrapT: T.RepeatWrapping, wrapR: T.RepeatWrapping, unpackAlignment: 1, needsUpdate: true });
    noise = { value: block };
    return noise;
  }

  // Bends the shading normal by the slope of a height, measured between neighbouring pixels.
  const BUMP = `
    vec3 bumped(vec3 n, vec3 at, float h, float k) {
      vec3 sx = dFdx(at), sy = dFdy(at);
      vec3 r1 = cross(sy, n), r2 = cross(n, sx);
      float det = dot(sx, r1);
      vec3 g = sign(det) * (dFdx(h) * r1 + dFdy(h) * r2);
      return normalize(abs(det) * n - k * g);
    }`;

  /** Light seeps through skin, so the edge of a shadow turns red instead of going straight to black. */
  const SOFT_SKIN = T => T.ShaderChunk.lights_physical_pars_fragment.replace(
    'reflectedLight.directDiffuse += irradiance * diffuseBRDF * ( 1.0 - F );',
    `float rawNL = dot(geometryNormal, directLight.direction);
     vec3 wrap = vec3(0.16, 0.085, 0.06);
     vec3 seep = clamp((rawNL + wrap) / ((1.0 + wrap) * (1.0 + wrap)), 0.0, 1.0);
     reflectedLight.directDiffuse += seep * directLight.color * diffuseBRDF * (1.0 - F);`
  );

  function patch(material, key, uniforms, { vertexHead = '', vertexMain = '', vertexEnd = '', head = '', map = '', rough = '', normal = '', lights = '', soft = false }) {
    material.userData.uniforms = uniforms;
    material.customProgramCacheKey = () => key;
    material.onBeforeCompile = shader => {
      Object.assign(shader.uniforms, uniforms, { uNoise: noiseBlock(window.THREE), uPixel: GM.figure.pixel });
      shader.vertexShader = shader.vertexShader
        .replace('#include <common>', `#include <common>\n${vertexHead}`)
        .replace('#include <begin_vertex>', `#include <begin_vertex>\n${vertexMain}`)
        .replace('#include <project_vertex>', `#include <project_vertex>\n${vertexEnd}`);
      shader.fragmentShader = shader.fragmentShader
        .replace('#include <common>', `#include <common>\n${NOISE}\n${head}`)
        .replace('#include <normal_pars_fragment>', `#include <normal_pars_fragment>\n${BUMP}`)
        .replace('#include <map_fragment>', map)
        .replace('#include <roughnessmap_fragment>', `#include <roughnessmap_fragment>\n${rough}`)
        .replace('#include <normal_fragment_maps>', `#include <normal_fragment_maps>\n${normal}`)
        .replace('#include <lights_physical_fragment>', `#include <lights_physical_fragment>\n${lights}`);
      if (soft) shader.fragmentShader = shader.fragmentShader.replace('#include <lights_physical_pars_fragment>', SOFT_SKIN(window.THREE));
    };
    return material;
  }

  const SKIN_VARYINGS = `
    varying vec2 vSheet; varying vec3 vRest; varying vec4 vGrow; varying vec4 vBeard; varying float vCloth;`;
  const HAIRLINE = `
    uniform float uHairline;
    // Metres inside the hairline. A receding one moves back at the temples first, then the crown thins.
    float hairInside(vec4 grow, vec3 rest) {
      float ragged = (noise3(rest * 210.0) - 0.5) * 0.004;
      return grow.x - uHairline * 0.062 * grow.y + ragged;
    }
    float crownLeft(vec4 grow) { return 1.0 - smoothstep(0.25, 0.9, uHairline) * grow.z; }`;

  function skin(T, u) {
    // Two shines, as on real skin: a broad soft one from the surface, and a small sharp one from the oil on it. One
    // broad shine alone is what made the players look like clay or wax. A faint sheen catches the light at the edges.
    const m = new T.MeshPhysicalMaterial({ roughness: 0.55, specularIntensity: 0.42, clearcoat: 0.16, clearcoatRoughness: 0.34, sheen: 0.22, sheenRoughness: 0.85, sheenColor: new T.Color('#ffd9c4') });
    return patch(m, 'player-skin', u, {
      soft: true,
      vertexHead: `attribute vec4 aGrow; attribute vec4 aBeard; attribute float aCloth; attribute vec3 aRest; ${SKIN_VARYINGS}`,
      vertexMain: 'vSheet = uv; vRest = aRest; vGrow = aGrow; vBeard = aBeard; vCloth = aCloth;',
      head: `${SKIN_VARYINGS}
        uniform sampler2D uHead0, uHead1, uHead2, uBody0, uBody1;
        uniform vec3 uTone, uHairTone; uniform float uLines, uOld, uStubble, uBeardShade, uGrey, uContrast, uYouth;
        ${HAIRLINE}
        vec3 sheetAt(vec2 at) {
          vec2 px = vec2(at.x, 1.0 - at.y) * 2048.0;
          vec2 h = (px - vec2(1296.0, 352.0)) / vec2(752.0, 1408.0);
          vec3 headTone = mix(mix(texture2D(uHead0, h).rgb, texture2D(uHead1, h).rgb, min(1.0, uLines * 2.0)), texture2D(uHead2, h).rgb, max(0.0, uLines * 2.0 - 1.0));
          // Folds and shadows under the eyes deepen with the years.
          headTone = 0.4 * pow(max(headTone / 0.4, vec3(0.001)), vec3(1.0 + 0.5 * uLines));
          vec3 bodyTone = mix(texture2D(uBody0, vec2(at.x, 1.0 - at.y)).rgb, texture2D(uBody1, vec2(at.x, 1.0 - at.y)).rgb, uLines * 0.6);
          vec2 inside = step(vec2(0.0), h) * step(h, vec2(1.0));
          return mix(bodyTone, headTone, inside.x * inside.y);
        }
        float skinHeight, underHair;`,
      map: `
        vec3 sheet = sheetAt(vSheet) / 0.4;
        skinHeight = dot(sheet, vec3(0.3, 0.5, 0.2));
        sheet = pow(max(sheet, vec3(0.001)), vec3(uContrast));
        // Blood under the skin: a little warmer in the cheeks, nose, ears and lips of the young.
        diffuseColor.rgb = uTone * sheet;
        // Skin is never one even colour: blotches a few centimetres across, a little redder or browner, and a touch less
        // orange overall than the paint on the sheets.
        float blotch = noise3(vRest * 26.0) * 0.6 + noise3(vRest * 61.0) * 0.4;
        diffuseColor.rgb *= mix(vec3(0.95, 0.985, 1.0), vec3(1.045, 0.975, 0.955), blotch) * (0.955 + 0.09 * noise3(vRest * 9.0 + 4.0));
        diffuseColor.rgb = mix(vec3(dot(diffuseColor.rgb, vec3(0.3, 0.59, 0.11))), diffuseColor.rgb, 0.9);
        float inHair = hairInside(vGrow, vRest);
        float follicle = even(noise3(vRest * seen(vec3(1500.0))), 1500.0);
        float cover = smoothstep(-0.005, 0.008, inHair - (follicle - 0.5) * 0.004) * crownLeft(vGrow) * uStubble * mix(0.5, 1.0, smoothstep(0.0, 0.4, vGrow.w)) * (0.72 + 0.4 * follicle);
        diffuseColor.rgb = mix(diffuseColor.rgb, mix(uHairTone, vec3(0.42), uGrey * step(follicle, 0.5)), clamp(cover, 0.0, 0.94));
        underHair = clamp(cover * 1.3, 0.0, 1.0);
        float jaw = smoothstep(-0.007, mix(0.026, 0.009, smoothstep(0.55, 0.7, uBeardShade)), vBeard.x + (follicle - 0.5) * 0.005) * uBeardShade;
        diffuseColor.rgb = mix(diffuseColor.rgb, diffuseColor.rgb * mix(0.45, 0.22, uBeardShade) + uHairTone * mix(0.3, 0.7, uBeardShade), clamp(jaw * (0.5 + 0.6 * follicle), 0.0, 0.9));
        float hollow = mix(1.0, max(vBeard.w, 0.55), 0.85);
        diffuseColor.rgb *= mix(vec3(1.0), vec3(hollow, hollow * hollow, hollow * hollow) , 0.45);
        diffuseColor.rgb *= 1.0 - 0.55 * smoothstep(-0.012, 0.004, vCloth);`,
      rough: `
        // Oilier and drier patches, so the shine breaks up instead of covering him like a glaze.
        roughnessFactor = clamp(0.6 - 0.12 * (skinHeight - 1.0) + 0.08 * uLines - 0.05 * vBeard.w + (noise3(vRest * 34.0 + 9.0) - 0.5) * 0.16, 0.4, 0.88);
        // Scalp under hair or between braids is matte; a bright shine there showed as white stripes between plaits.
        roughnessFactor = mix(roughnessFactor, 0.92, underHair);`,
      lights: `
        material.specularColor *= 1.0 - 0.8 * underHair;
        material.specularColorBlended *= 1.0 - 0.8 * underHair;
        material.specularF90 = 1.0 - 0.75 * underHair;
        material.clearcoat *= 1.0 - underHair;`,
      normal: `
        // Creases and hollows (the armpit, under the collarbone, round the nose and lips) catch less light. With no
        // shadow in them the body reads as one smooth lump of clay, so they are darkened by how sharply they curve in.
        vec3 flatN = normalize(vNormal), at3 = -vViewPosition;
        vec3 ax = dFdx(at3), ay = dFdy(at3);
        float bendX = dot(dFdx(flatN), ax) / max(dot(ax, ax), 1e-12), bendY = dot(dFdy(flatN), ay) / max(dot(ay, ay), 1e-12);
        float hollowed = smoothstep(4.0, 45.0, -(bendX + bendY) * 0.5);
        diffuseColor.rgb *= 1.0 - 0.28 * hollowed;
        float pores = noise3(vRest * 1900.0) * 0.6 + noise3(vRest * 900.0) * 0.4;
        normal = bumped(normal, -vViewPosition, skinHeight * mix(0.0003, 0.001, uLines) + pores * 0.00012, 1.0);`
    });
  }

  /** Thin hair lets the picture's own background through only where there is no skin behind it. */
  function thin(m) {
    const [CUSTOM, ADD, MAX, ZERO, ONE] = [5, 100, 104, 200, 201]; // three.js constants
    return Object.assign(m, { alphaToCoverage: true, blending: CUSTOM, blendEquation: ADD, blendSrc: ONE, blendDst: ZERO, blendEquationAlpha: MAX, blendSrcAlpha: ONE, blendDstAlpha: ONE });
  }

  /** Short hair and beards: the same patch of skin drawn many times, each layer a little further out and a little thinner. */
  function fur(T, u) {
    const m = new T.MeshPhysicalMaterial({ roughness: 0.8, specularIntensity: 0.22, side: T.DoubleSide });
    thin(m);
    return patch(m, 'player-fur', u, {
      vertexHead: `attribute vec4 aGrow; attribute vec4 aBeard; attribute vec3 aRest; attribute float aLayer;
        uniform float uTop, uSide, uFlat, uCeiling, uIsBeard, uComb, uBandY, uBandZ; uniform vec3 uBeardLen;
        varying vec3 vRest; varying vec4 vGrow; varying vec4 vBeard; varying float vLayer; varying float vLen; varying vec3 vOut;`,
      vertexMain: `
        vRest = aRest; vGrow = aGrow; vBeard = aBeard; vLayer = aLayer;
        float top = smoothstep(0.25, 0.85, aGrow.w);
        float len = mix(uSide * mix(0.3, 1.0, smoothstep(0.0, 0.1, aGrow.w)), uTop, top * (1.0 - uFlat));
        vec3 lean = mix(vec3(0.0, abs(uComb) * 0.35, uComb), vec3(0.0, -0.55, 0.12), uIsBeard);
        vOut = normalize(normal + lean * aLayer);
        // A flat top grows straight up and is cut to one height instead of one length.
        vOut = normalize(mix(vOut, vec3(normal.x * 0.12, 1.0, normal.z * 0.12), uFlat * smoothstep(0.1, 0.45, aGrow.w)));
        len = mix(len, clamp((uCeiling - position.y) / vOut.y, uSide, uTop * 1.6), uFlat * smoothstep(0.4, 0.95, aGrow.w));
        // Three lengths of beard, each tapering to nothing at its own edge.
        float beardLen = max(max(uBeardLen.x * smoothstep(-0.004, 0.026, aBeard.x), uBeardLen.y * smoothstep(-0.003, 0.016, aBeard.y)), uBeardLen.z * smoothstep(-0.003, 0.009, aBeard.z));
        len = mix(len * (0.25 + 0.75 * smoothstep(0.0, 0.026, aGrow.x)) * smoothstep(-0.005, 0.004, aGrow.x), beardLen, uIsBeard);
        // A headband presses the hair flat.
        float under = (position.y + max(0.0, 0.05 - (position.z - uBandZ)) * 0.13 - uBandY) / 0.026;
        len *= 1.0 - 0.9 * exp(-under * under);
        vLen = len;
        transformed += vOut * len * aLayer;`,
      head: `varying vec3 vRest; varying vec4 vGrow; varying vec4 vBeard; varying float vLayer; varying float vLen; varying vec3 vOut;
        uniform vec3 uHairTone; uniform float uGrey, uIsBeard, uCurl, uDense, uComb; uniform vec3 uBeardLen;
        ${HAIRLINE}
        float clump;`,
      map: `
        float zone = uIsBeard > 0.5
          ? max(max(vBeard.x * step(0.0001, uBeardLen.x), vBeard.y * step(0.0001, uBeardLen.y)), vBeard.z * step(0.0001, uBeardLen.z)) + (noise3(vRest * 260.0) - 0.5) * 0.005
          : hairInside(vGrow, vRest);
        float edge = clamp((zone + 0.003) / mix(0.013, 0.017, uIsBeard), 0.0, 1.0);
        // Combed hair is drawn out into strands along the comb, and a beard grows downwards.
        vec3 grain = mix(mix(vec3(2300.0), vec3(1900.0, 460.0, 260.0), min(1.0, abs(uComb))), vec3(2100.0, 520.0, 1300.0), uIsBeard * (1.0 - uCurl));
        float fine = even(noise3((vRest - vOut * vLen * vLayer * abs(uComb)) * seen(grain) + vOut * vLayer * 1.5), 1900.0);
        float curl = noise3((vRest + vOut * vLen * vLayer * 0.8) * 230.0) * 0.62 + noise3((vRest + vOut * vLen * vLayer) * seen(vec3(560.0))) * 0.38;
        clump = mix(fine, curl, uCurl);
        float density = edge * uDense * (uIsBeard > 0.5 ? 1.0 : crownLeft(vGrow) * mix(0.55, 1.0, smoothstep(0.0, 0.3, vGrow.w)));
        float need = mix(0.1, mix(0.8, 0.72, uCurl), pow(vLayer, mix(1.25, 0.9, uCurl)));
        // Seen from further away the strands melt together.
        float soft = clamp(uPixel * 900.0, 0.0, 1.0);
        float cover = smoothstep(-0.05 - 0.14 * soft, 0.09 + 0.14 * soft, clump - need) * smoothstep(-0.12 - 0.28 * soft, 0.12 + 0.28 * soft, density * 1.15 - clamp((fine - 0.2) / 0.6, 0.0, 1.0));
        if (vLen < 0.0004 || cover < 0.04) discard;
        diffuseColor.a = cover;
        float salt = noise3(vRest * 1700.0 + vOut * vLayer * vLen * 500.0);
        float silver = smoothstep(-0.18, 0.18, uGrey * 1.15 - salt) * smoothstep(0.0, 0.12, uGrey);
        vec3 strand = uHairTone * (0.6 + 0.6 * fine) * (0.82 + 0.36 * noise3(vRest * vec3(260.0, 90.0, 90.0)));
        strand = mix(strand, vec3(0.36, 0.35, 0.34) * (0.7 + 0.5 * fine), silver * 0.85);
        diffuseColor.rgb = strand * mix(0.4, 1.15, pow(vLayer, 0.8)) * mix(1.0, 0.7 + 0.6 * clump, uCurl);`,
      // Hair is lit as the shape of the head: the back of a layer must not catch the light from behind.
      normal: `normal = normalize(vNormal);`
    });
  }

  /** Hair, brows and lashes drawn as cards with see-through edges. */
  function cards(T, u, cut = 0.32) {
    u = { uThick: { value: 0 }, uFull: { value: 1 }, ...u };
    const m = new T.MeshPhysicalMaterial({ roughness: 0.58, specularIntensity: 0.28, side: T.DoubleSide });
    thin(m);
    return patch(m, `player-cards-${cut}`, u, {
      vertexHead: 'varying vec2 vSheet; varying vec3 vRest; uniform float uKeep;',
      vertexMain: 'vSheet = uv; vRest = position;',
      // Hair wins from the skin just under it, whatever the shape of the head.
      vertexEnd: 'if (uKeep > 0.0) { vec4 nearer = projectionMatrix * (mvPosition + vec4(0.0, 0.0, 0.007, 0.0)); gl_Position.z = nearer.z / nearer.w * gl_Position.w; }',
      head: 'varying vec2 vSheet; varying vec3 vRest; uniform sampler2D uCard; uniform vec3 uHairTone; uniform float uGrey, uKeep, uThick, uFull; float cardLight;',
      map: `
        vec4 card = texture2D(uCard, vec2(vSheet.x, 1.0 - vSheet.y));
        if (uThick > 0.0) card.a = max(card.a, max(texture2D(uCard, vec2(vSheet.x, 1.0 - vSheet.y - uThick)).a, texture2D(uCard, vec2(vSheet.x + uThick * 0.4, 1.0 - vSheet.y + uThick * 0.8)).a)) * 0.95;
        if (card.a < ${cut.toFixed(2)}) discard;
        diffuseColor.a = smoothstep(${(cut * 0.5).toFixed(2)}, 0.8, card.a) * uFull * (uKeep > 0.0 ? 1.0 : 0.55 + 0.75 * noise3(vRest * vec3(1500.0, 700.0, 700.0)));
        cardLight = dot(card.rgb, vec3(0.35, 0.45, 0.2));
        vec3 strand = uHairTone * mix(1.0, 0.45 + cardLight * uKeep, step(0.01, uKeep));
        float silver = step(noise3(vRest * vec3(1500.0, 300.0, 300.0)), uGrey * 0.9);
        diffuseColor.rgb = mix(strand, vec3(0.5) * (0.6 + cardLight), silver);`,
      normal: 'if (uKeep > 0.0) normal = normalize(vNormal);'
    });
  }

  function cloth(T, u) {
    const m = new T.MeshPhysicalMaterial({ roughness: 0.72, sheen: 0.3, sheenRoughness: 0.55, side: T.DoubleSide });
    return patch(m, 'player-cloth', u, {
      vertexHead: 'attribute float aEdge; attribute float aWaist; attribute float aSeam; varying float vEdge; varying float vWaist; varying float vSeam; varying vec2 vSheet; varying vec3 vRest;',
      vertexMain: 'vEdge = aEdge; vWaist = aWaist; vSeam = aSeam; vSheet = uv; vRest = position;',
      head: `varying float vEdge; varying float vWaist; varying float vSeam; varying vec2 vSheet; varying vec3 vRest;
        uniform sampler2D uPrint; uniform vec3 uMain, uTrim, uSecond; uniform float uHasPrint, uBand;`,
      map: `
        vec3 base = uMain;
        // A stripe down each side, then the printed name and number, then two bands of piping at every edge.
        float off = vSeam, ps = min(fwidth(vSeam), 0.004);
        base = mix(uTrim, base, smoothstep(0.024 - ps, 0.024 + ps, off));
        base = mix(uTrim, base, smoothstep(0.002 - ps, 0.002 + ps, abs(off - 0.031)));
        vec4 print = texture2D(uPrint, vec2(vSheet.x, 1.0 - vSheet.y));
        base = mix(base, print.rgb, print.a * uHasPrint);
        float px = fwidth(vEdge);
        base = mix(uTrim, base, smoothstep(uBand - px, uBand + px, vEdge));
        base = mix(uSecond, base, 1.0 - smoothstep(uBand * 0.36 - px, uBand * 0.36 + px, vEdge) * (1.0 - smoothstep(uBand * 0.7 - px, uBand * 0.7 + px, vEdge)));
        // The elastic of the shorts.
        float elastic = (1.0 - uHasPrint) * (1.0 - smoothstep(0.040, 0.0415, vWaist));
        base = mix(base, uTrim, elastic);
        vec2 knit = fract(vec2(vRest.x + vRest.z, vRest.y) * 420.0) - 0.5;
        diffuseColor.rgb = base * (0.93 + 0.09 * smoothstep(0.12, 0.3, length(knit))) * (1.0 - 0.25 * elastic * smoothstep(0.55, 1.0, sin(vWaist * 1400.0)));
        if (!gl_FrontFacing) diffuseColor.rgb *= 0.35;`,
      normal: `
        // Cloth hangs, so its small creases run up and down and are long and thin, not round lumps. The big folds are
        // already in the shape from the cloth simulation, so these only need to be faint.
        float creases = noise3(vRest * vec3(70.0, 9.0, 70.0) + 3.0) * 0.6 + noise3(vRest * vec3(150.0, 22.0, 150.0)) * 0.4;
        normal = bumped(normal, -vViewPosition, creases * 0.0016 + smoothstep(0.0, uBand, vEdge) * -0.0007 - smoothstep(0.0405, 0.0425, vWaist) * 0.0012 * (1.0 - uHasPrint), 1.0);`
    });
  }

  function shoe(T, u) {
    const m = new T.MeshPhysicalMaterial({ roughness: 0.55, specularIntensity: 0.6 });
    return patch(m, 'player-shoe', u, {
      vertexHead: 'varying vec2 vSheet;',
      vertexMain: 'vSheet = uv;',
      head: 'varying vec2 vSheet; uniform sampler2D uSheet; uniform vec3 uBase, uAccent, uSole; float panel;',
      map: `
        vec3 sheet = texture2D(uSheet, vSheet).rgb;
        panel = sheet.r;
        diffuseColor.rgb = mix(mix(uBase, uAccent, sheet.g), uSole, sheet.b) * sheet.r * sheet.r;`,
      normal: 'normal = bumped(normal, -vViewPosition, panel * 0.0022, 1.0);'
    });
  }

  /**
   * Braids and locs. Hair shines in its own colour, not white, and a plait is twisted strands, not a smooth tube: the
   * grooves between strands run round it at a slant and catch the light one by one.
   */
  function plait(T, tone) {
    const m = new T.MeshPhysicalMaterial({ color: tone, roughness: 0.5, specularIntensity: 0.32, specularColor: tone.clone().multiplyScalar(2.2).addScalar(0.18), sheen: 0.35, sheenRoughness: 0.5, sheenColor: tone.clone().multiplyScalar(1.6).addScalar(0.06), side: T.DoubleSide });
    return patch(m, 'player-plait', {}, {
      vertexHead: 'varying vec2 vSheet; varying vec3 vRest;',
      vertexMain: 'vSheet = uv; vRest = position;',
      head: 'varying vec2 vSheet; varying vec3 vRest; float strand;',
      map: `
        #include <map_fragment>
        // uv.x goes round the plait, uv.y along it in units of about 17 mm.
        float twist = fract(vSheet.y * 0.29 + vSheet.x * 2.0);
        strand = smoothstep(0.0, 0.18, twist) * smoothstep(1.0, 0.7, twist);
        float fibre = even(noise3(vRest * vec3(2600.0, 900.0, 2600.0)), 2600.0);
        diffuseColor.rgb *= (0.62 + 0.38 * strand) * (0.85 + 0.3 * fibre);`,
      rough: 'roughnessFactor = mix(0.72, 0.46, strand);',
      normal: 'normal = bumped(normal, -vViewPosition, strand * 0.0007 + fibre * 0.00012, 1.0);'
    });
  }

  /** A coach's clothes. The picture holds light and shade in red, the tie or zip in green, and the shirt or collar strip in blue. */
  function tailored(T, u, bumps) {
    const m = new T.MeshPhysicalMaterial({ roughness: 0.82, sheen: 0.35, sheenRoughness: 0.6, specularIntensity: 0.5, side: T.DoubleSide });
    if (bumps) {
      m.normalMap = bumps;
      m.normalScale.set(0.8, -0.8);
    }
    return patch(m, `coach-cloth${bumps ? '-bumps' : ''}`, u, {
      vertexHead: 'attribute vec3 aRest; attribute float aRegion; varying vec2 vSheet; varying vec3 vRest; varying float vRegion;',
      vertexMain: 'vSheet = uv; vRest = aRest; vRegion = aRegion;',
      head: `varying vec2 vSheet; varying vec3 vRest; varying float vRegion;
        uniform sampler2D uSheet, uBadge; uniform vec3 uMain, uLower, uShirt, uTie; uniform float uBadgeOn, uWool, uOpen; float silk;`,
      map: `
        vec3 sheet = texture2D(uSheet, vSheet).rgb;
        sheet.gb = smoothstep(vec2(0.1), vec2(0.62), sheet.gb); // the picture's own noise must not dye plain cloth
        // Worn patches in the photographed cloth would show up as pale bands.
        sheet.r = mix(min(sheet.r, 0.53), sheet.r, max(1.0 - uWool, min(1.0, 2.0 * max(sheet.g, sheet.b))));
        // With no tie, the shirt buttons up where the tie would be.
        float bare = sheet.g * uOpen;
        float placket = 1.0 - 0.22 * (1.0 - smoothstep(0.0006, 0.0018, abs(vRest.x - 0.013)));
        vec2 button = vec2(vRest.x, mod(vRest.y - 0.02, 0.085) - 0.0425);
        placket *= 1.0 - 0.3 * (1.0 - smoothstep(0.0042, 0.0055, length(button))) * smoothstep(0.0018, 0.0034, length(button));
        sheet = mix(sheet, vec3(0.5 * placket, 0.0, 1.0), step(0.5, bare));
        vec3 base = mix(uMain, uLower, step(0.5, vRegion));
        base = mix(base, uShirt, sheet.b);
        base = mix(base, uTie, sheet.g);
        silk = sheet.g;
        // The badge sits on his left chest.
        vec2 spot = (vRest.xy - vec2(0.055, 0.905)) / vec2(0.07, 0.035);
        vec4 sewn = texture2D(uBadge, vec2(spot.x, 1.0 - spot.y));
        vec2 inside = step(vec2(0.0), spot) * step(spot, vec2(1.0));
        base = mix(base, sewn.rgb, sewn.a * inside.x * inside.y * uBadgeOn * step(0.0, vRest.z));
        // A little life in the weave, so dark cloth does not look like plastic.
        float weave = noise3(vRest * vec3(900.0, 260.0, 900.0)) * 0.5 + noise3(vRest * vec3(260.0, 900.0, 260.0)) * 0.5;
        diffuseColor.rgb = base * pow(max(sheet.r * 2.0, 0.02), 1.5) * (1.0 + (weave - 0.5) * 0.22 * uWool * (1.0 - max(sheet.g, sheet.b)));
        if (!gl_FrontFacing) diffuseColor.rgb *= 0.4;`,
      rough: 'roughnessFactor = mix(roughnessFactor, 0.5, silk);',
      normal: `
        float folds = noise3(vRest * vec3(26.0, 11.0, 26.0) + 5.0) * 0.7 + noise3(vRest * vec3(60.0, 26.0, 60.0)) * 0.3;
        normal = bumped(normal, -vViewPosition, folds * 0.0022, 1.0);`
    });
  }

  function leather(T, u) {
    const m = new T.MeshPhysicalMaterial({ roughness: 0.34, specularIntensity: 0.8, clearcoat: 0.25, clearcoatRoughness: 0.3, side: T.DoubleSide });
    return patch(m, 'coach-leather', u, {
      vertexHead: 'varying vec2 vSheet;',
      vertexMain: 'vSheet = uv;',
      head: 'varying vec2 vSheet; uniform sampler2D uSheet; uniform vec3 uMain;',
      map: 'diffuseColor.rgb = uMain * pow(texture2D(uSheet, vSheet).r * 2.0, 1.5);'
    });
  }

  /** Whites are not white: they sit in the shade of the lid, and darken into the corners. */
  function eye(T, u) {
    const m = new T.MeshPhysicalMaterial({ roughness: 0.4, clearcoat: 1, clearcoatRoughness: 0.05 });
    return patch(m, 'player-eye', u, {
      vertexHead: 'varying vec2 vSheet; varying vec3 vRest;',
      vertexMain: 'vSheet = uv; vRest = position;',
      head: 'varying vec2 vSheet; varying vec3 vRest; uniform sampler2D uEye; uniform vec3 uMid;',
      map: `
        vec3 ball = texture2D(uEye, vSheet).rgb;
        vec3 off = vec3(abs(vRest.x) - uMid.x, vRest.yz - uMid.yz);
        float white = smoothstep(0.0055, 0.0075, length(off.xy));
        float lid = mix(1.0, 0.36, smoothstep(-0.001, 0.0062, off.y)) * mix(1.0, 0.72, smoothstep(-0.003, -0.0065, off.y));
        float corner = mix(1.0, 0.5, smoothstep(0.007, 0.0135, abs(off.x)));
        diffuseColor.rgb = mix(mix(ball, vec3(dot(ball, vec3(0.33, 0.5, 0.17))), 0.3) * 0.75, pow(ball, vec3(1.0, 1.04, 1.08)) * 0.66, white) * lid * corner;`
    });
  }

  Object.assign(GM.figure, { materials: { skin, fur, cards, cloth, tailored, leather, shoe, eye, plait } });
})(window.GM = window.GM || {});
