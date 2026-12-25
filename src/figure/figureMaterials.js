(function (GM) {
  'use strict';

  GM.figure = GM.figure || {};

  // Skin, hair, cloth and eyes. Each starts from three.js's own physical material and changes only what it needs.

  // Random values in a small block that repeats every 64 steps. Reading them is far quicker than working them out in
  // the shader, both to draw and for Windows to prepare.
  const GRID = 64;
  const NOISE = `
    uniform mediump sampler3D uNoise;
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
     vec3 wrap = vec3(0.30, 0.13, 0.07);
     vec3 seep = clamp((rawNL + wrap) / ((1.0 + wrap) * (1.0 + wrap)), 0.0, 1.0);
     reflectedLight.directDiffuse += seep * directLight.color * diffuseBRDF * (1.0 - F);`
  );

  function patch(material, key, uniforms, { vertexHead = '', vertexMain = '', head = '', map = '', rough = '', normal = '', soft = false }) {
    material.userData.uniforms = uniforms;
    material.customProgramCacheKey = () => key;
    material.onBeforeCompile = shader => {
      Object.assign(shader.uniforms, uniforms, { uNoise: noiseBlock(window.THREE) });
      shader.vertexShader = shader.vertexShader
        .replace('#include <common>', `#include <common>\n${vertexHead}`)
        .replace('#include <begin_vertex>', `#include <begin_vertex>\n${vertexMain}`);
      shader.fragmentShader = shader.fragmentShader
        .replace('#include <common>', `#include <common>\n${NOISE}\n${head}`)
        .replace('#include <normal_pars_fragment>', `#include <normal_pars_fragment>\n${BUMP}`)
        .replace('#include <map_fragment>', map)
        .replace('#include <roughnessmap_fragment>', `#include <roughnessmap_fragment>\n${rough}`)
        .replace('#include <normal_fragment_maps>', `#include <normal_fragment_maps>\n${normal}`);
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
      float ragged = (noise3(rest * 900.0) - 0.5) * 0.004;
      return grow.x - uHairline * 0.062 * grow.y + ragged;
    }
    float crownLeft(vec4 grow) { return 1.0 - smoothstep(0.25, 0.9, uHairline) * grow.z; }`;

  function skin(T, u) {
    const m = new T.MeshPhysicalMaterial({ roughness: 0.55, specularIntensity: 0.6 });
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
        float skinHeight;`,
      map: `
        vec3 sheet = sheetAt(vSheet) / 0.4;
        skinHeight = dot(sheet, vec3(0.3, 0.5, 0.2));
        sheet = pow(max(sheet, vec3(0.001)), vec3(uContrast));
        // Blood under the skin: a little warmer in the cheeks, nose, ears and lips of the young.
        diffuseColor.rgb = uTone * sheet;
        float inHair = hairInside(vGrow, vRest);
        float follicle = noise3(vRest * 1500.0);
        float cover = smoothstep(-0.003, 0.004, inHair) * crownLeft(vGrow) * uStubble * mix(0.45, 1.0, vGrow.w) * (0.62 + 0.5 * follicle);
        diffuseColor.rgb = mix(diffuseColor.rgb, mix(uHairTone, vec3(0.42), uGrey * step(follicle, 0.5)), clamp(cover, 0.0, 0.94));
        float jaw = smoothstep(-0.004, 0.018, vBeard.x + (follicle - 0.5) * 0.008) * uBeardShade;
        diffuseColor.rgb = mix(diffuseColor.rgb, diffuseColor.rgb * 0.45 + uHairTone * 0.3, clamp(jaw * (0.35 + 0.65 * follicle), 0.0, 0.85));
        float hollow = mix(1.0, max(vBeard.w, 0.55), 0.85);
        diffuseColor.rgb *= mix(vec3(1.0), vec3(hollow, hollow * hollow, hollow * hollow) , 0.45);
        diffuseColor.rgb *= 1.0 - 0.55 * smoothstep(-0.012, 0.004, vCloth);`,
      rough: `
        roughnessFactor = clamp(0.6 - 0.12 * (skinHeight - 1.0) + 0.08 * uLines - 0.05 * vBeard.w, 0.42, 0.85);`,
      normal: `
        float pores = noise3(vRest * 1900.0) * 0.6 + noise3(vRest * 900.0) * 0.4;
        normal = bumped(normal, -vViewPosition, skinHeight * mix(0.0005, 0.0011, uLines) + pores * 0.00012, 1.0);`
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
        float len = mix(uSide, uTop, top * (1.0 - uFlat));
        vec3 lean = mix(vec3(0.0, abs(uComb) * 0.35, uComb), vec3(0.0, -0.55, 0.12), uIsBeard);
        vOut = normalize(normal + lean * aLayer);
        // A flat top grows straight up and is cut to one height instead of one length.
        vOut = normalize(mix(vOut, vec3(normal.x * 0.12, 1.0, normal.z * 0.12), uFlat * smoothstep(0.1, 0.45, aGrow.w)));
        len = mix(len, clamp((uCeiling - position.y) / vOut.y, uSide, uTop * 1.6), uFlat * smoothstep(0.4, 0.95, aGrow.w));
        // Three lengths of beard, each tapering to nothing at its own edge.
        float beardLen = max(max(uBeardLen.x * smoothstep(-0.003, 0.02, aBeard.x), uBeardLen.y * smoothstep(-0.002, 0.012, aBeard.y)), uBeardLen.z * smoothstep(-0.002, 0.008, aBeard.z));
        len = mix(len * smoothstep(-0.004, 0.012, aGrow.x), beardLen, uIsBeard);
        // A headband presses the hair flat.
        float under = (position.y + max(0.0, 0.05 - (position.z - uBandZ)) * 0.13 - uBandY) / 0.026;
        len *= 1.0 - 0.9 * exp(-under * under);
        vLen = len;
        transformed += vOut * len * aLayer;`,
      head: `varying vec3 vRest; varying vec4 vGrow; varying vec4 vBeard; varying float vLayer; varying float vLen; varying vec3 vOut;
        uniform vec3 uHairTone; uniform float uGrey, uIsBeard, uCurl, uRows, uDense, uComb; uniform vec3 uBeardLen;
        ${HAIRLINE}
        float clump;`,
      map: `
        float zone = uIsBeard > 0.5
          ? max(max(vBeard.x * step(0.0001, uBeardLen.x), vBeard.y * step(0.0001, uBeardLen.y)), vBeard.z * step(0.0001, uBeardLen.z)) + (noise3(vRest * 500.0) - 0.5) * 0.005
          : hairInside(vGrow, vRest);
        float edge = smoothstep(-0.002, mix(0.007, 0.016, uIsBeard), zone);
        // Combed hair is drawn out into strands along the comb.
        vec3 grain = mix(vec3(1500.0), vec3(1500.0, 420.0, 240.0), min(1.0, abs(uComb)));
        float fine = noise3((vRest - vOut * vLen * vLayer * abs(uComb)) * grain + vOut * vLayer * 1.5);
        float curl = noise3((vRest + vOut * vLen * vLayer * 0.8) * 230.0) * 0.62 + noise3((vRest + vOut * vLen * vLayer) * 560.0) * 0.38;
        clump = mix(fine, curl, uCurl);
        float density = edge * uDense * (uIsBeard > 0.5 ? 1.0 : crownLeft(vGrow) * mix(0.55, 1.0, smoothstep(0.0, 0.3, vGrow.w)));
        float row = 1.0;
        if (uRows > 0.0) {
          // Cornrows: ridges from the forehead to the nape, with skin showing in the partings.
          float across = atan(vRest.x, max(0.001, vRest.y - 1.232)) * uRows;
          float ridge = abs(fract(across) - 0.5) * 2.0;
          float plait = 0.5 + 0.5 * sin((vRest.z - vRest.y * 0.4) * 1000.0 + (fract(across) > 0.5 ? 3.14 : 0.0));
          row = smoothstep(0.98, 0.55, ridge) * (0.74 + 0.26 * plait);
          density *= step(ridge, 0.86);
        }
        float need = mix(0.1, mix(0.8, 0.72, uCurl), pow(vLayer, mix(1.25, 0.9, uCurl)));
        float cover = smoothstep(-0.05, 0.09, clump * row - need) * smoothstep(-0.12, 0.2, density - 0.06 - fine * 0.62);
        if (vLen < 0.0004 || cover < 0.04) discard;
        diffuseColor.a = cover;
        float salt = noise3(vRest * 1700.0 + vOut * vLayer * vLen * 500.0);
        float silver = smoothstep(-0.18, 0.18, uGrey * 1.15 - salt) * smoothstep(0.0, 0.12, uGrey);
        vec3 strand = uHairTone * (0.75 + 0.6 * fine);
        strand = mix(strand, vec3(0.36, 0.35, 0.34) * (0.7 + 0.5 * fine), silver * 0.85);
        diffuseColor.rgb = strand * mix(0.4, 1.15, pow(vLayer, 0.8)) * mix(1.0, row, 0.5) * mix(1.0, 0.7 + 0.6 * clump, uCurl);`,
      // Hair is lit as the shape of the head: the back of a layer must not catch the light from behind.
      normal: `normal = normalize(vNormal);`
    });
  }

  /** Hair, brows and lashes drawn as cards with see-through edges. */
  function cards(T, u, cut = 0.32) {
    u = { uThick: { value: 0 }, ...u };
    const m = new T.MeshPhysicalMaterial({ roughness: 0.5, specularIntensity: 0.6, side: T.DoubleSide });
    thin(m);
    return patch(m, `player-cards-${cut}`, u, {
      vertexHead: 'varying vec2 vSheet; varying vec3 vRest;',
      vertexMain: 'vSheet = uv; vRest = position;',
      head: 'varying vec2 vSheet; varying vec3 vRest; uniform sampler2D uCard; uniform vec3 uHairTone; uniform float uGrey, uKeep, uThick; float cardLight;',
      map: `
        vec4 card = texture2D(uCard, vec2(vSheet.x, 1.0 - vSheet.y));
        if (uThick > 0.0) card.a = max(card.a, max(texture2D(uCard, vec2(vSheet.x, 1.0 - vSheet.y - uThick)).a, texture2D(uCard, vec2(vSheet.x + uThick * 0.4, 1.0 - vSheet.y + uThick * 0.8)).a)) * 0.95;
        if (card.a < ${cut.toFixed(2)}) discard;
        diffuseColor.a = smoothstep(${(cut * 0.5).toFixed(2)}, 0.8, card.a);
        cardLight = dot(card.rgb, vec3(0.35, 0.45, 0.2));
        vec3 strand = uHairTone * mix(1.0, 0.45 + cardLight * uKeep, step(0.01, uKeep));
        float silver = step(noise3(vRest * vec3(1500.0, 300.0, 300.0)), uGrey * 0.9);
        diffuseColor.rgb = mix(strand, vec3(0.5) * (0.6 + cardLight), silver);`
    });
  }

  function cloth(T, u) {
    const m = new T.MeshPhysicalMaterial({ roughness: 0.74, sheen: 0.35, sheenRoughness: 0.6, side: T.DoubleSide });
    return patch(m, 'player-cloth', u, {
      vertexHead: 'attribute float aEdge; attribute float aWaist; varying float vEdge; varying float vWaist; varying vec2 vSheet; varying vec3 vRest;',
      vertexMain: 'vEdge = aEdge; vWaist = aWaist; vSheet = uv; vRest = position;',
      head: `varying float vEdge; varying float vWaist; varying vec2 vSheet; varying vec3 vRest;
        uniform sampler2D uPrint; uniform vec3 uMain, uTrim, uSecond; uniform float uHasPrint, uBand;`,
      map: `
        if (min(vEdge, vWaist) < 0.0) discard;
        vec3 base = uMain;
        // Side panels, then the printed name and number, then two bands of piping at every edge.
        float side = smoothstep(0.118, 0.121, abs(vRest.x) + 0.02 * sin(vRest.y * 9.0));
        base = mix(base, uTrim, side * (1.0 - uHasPrint) * step(abs(vRest.z - 0.01), 0.05));
        vec4 print = texture2D(uPrint, vec2(vSheet.x, 1.0 - vSheet.y));
        base = mix(base, print.rgb, print.a * uHasPrint);
        float px = fwidth(vEdge);
        base = mix(uTrim, base, smoothstep(uBand - px, uBand + px, vEdge));
        base = mix(uSecond, base, 1.0 - smoothstep(uBand * 0.36 - px, uBand * 0.36 + px, vEdge) * (1.0 - smoothstep(uBand * 0.7 - px, uBand * 0.7 + px, vEdge)));
        base = mix(uTrim, base, max(uHasPrint, smoothstep(0.033, 0.035, vWaist)));
        vec2 knit = fract(vec2(vRest.x + vRest.z, vRest.y) * 420.0) - 0.5;
        diffuseColor.rgb = base * (0.93 + 0.09 * smoothstep(0.12, 0.3, length(knit)));
        if (!gl_FrontFacing) diffuseColor.rgb *= 0.35;`,
      normal: `
        float folds = noise3(vRest * vec3(16.0, 5.5, 16.0) + 3.0) * 0.7 + noise3(vRest * vec3(34.0, 12.0, 34.0)) * 0.3;
        normal = bumped(normal, -vViewPosition, folds * 0.013 + smoothstep(0.0, uBand, vEdge) * -0.0006, 1.0);`
    });
  }

  function eye(T, texture) {
    return new T.MeshPhysicalMaterial({ map: texture, color: '#dcd6d0', roughness: 0.42, clearcoat: 1, clearcoatRoughness: 0.04 });
  }

  Object.assign(GM.figure, { materials: { skin, fur, cards, cloth, eye } });
})(window.GM = window.GM || {});
