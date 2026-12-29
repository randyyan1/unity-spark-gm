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

  /**
   * Hair is thousands of thin fibres, not a surface. Lit like skin or cloth it turns into clay, so the light is worked out
   * from which way the strands run (Kajiya and Kay): a sharp white shine across them, and further along a broad one in the
   * hair's own colour. `strandWay` is that direction, `strandShift` moves the shine from strand to strand.
   */
  const STRANDS = T => `${T.ShaderChunk.lights_physical_pars_fragment}
    vec3 strandWay = vec3(0.0, 1.0, 0.0); float strandShift = 0.0, strandGloss = 1.0;
    float acrossStrand(vec3 way, vec3 h, float power) {
      float along = dot(way, h);
      return smoothstep(-1.0, 0.0, along) * pow(max(0.0, 1.0 - along * along), power * 0.5);
    }
    void RE_Direct_Strands(const in IncidentLight directLight, const in vec3 geometryPosition, const in vec3 geometryNormal, const in vec3 geometryViewDir, const in vec3 geometryClearcoatNormal, const in PhysicalMaterial material, inout ReflectedLight reflectedLight) {
      vec3 l = directLight.direction, h = normalize(l + geometryViewDir);
      float side = clamp((dot(geometryNormal, l) + 0.3) / 1.3, 0.0, 1.0), run = dot(strandWay, l);
      float body = side * mix(1.0, sqrt(max(0.0, 1.0 - run * run)), 0.6);
      reflectedLight.directDiffuse += directLight.color * body * BRDF_Lambert(material.diffuseColor);
      float first = acrossStrand(normalize(strandWay + geometryNormal * (strandShift + 0.10)), h, 90.0), second = acrossStrand(normalize(strandWay + geometryNormal * (strandShift - 0.16)), h, 18.0);
      reflectedLight.directSpecular += directLight.color * side * strandGloss * (first * 0.028 + second * (material.diffuseColor * 0.55 + 0.004));
    }
    #undef RE_Direct
    #define RE_Direct RE_Direct_Strands`;

  function patch(material, key, uniforms, { vertexHead = '', vertexMain = '', vertexEnd = '', head = '', map = '', rough = '', normal = '', lights = '', soft = false, strands = false }) {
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
      if (strands) shader.fragmentShader = shader.fragmentShader.replace('#include <lights_physical_pars_fragment>', STRANDS(window.THREE));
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
      // The front line sits a little lower than the body it was measured on, and hair is trimmed round the ear in a clean arc.
      float front = 0.0025 * smoothstep(1.27, 1.30, rest.y) * smoothstep(0.06, 0.11, rest.z);
      float ear = abs(rest.x) > 0.055 ? (length((rest.yz - vec2(1.226, 0.05)) / vec2(0.039, 0.036)) - 1.0) * 0.036 : 1.0;
      return min(grow.x + front, ear) - uHairline * 0.062 * grow.y + ragged;
    }
    float crownLeft(vec4 grow) { return 1.0 - smoothstep(0.25, 0.9, uHairline) * grow.z; }`;

  function skin(T, u) {
    // Two shines, as on real skin: a broad soft one from the surface, and a small sharp one from the oil on it. One
    // broad shine alone is what made the players look like clay or wax. A faint sheen catches the light at the edges.
    const m = new T.MeshPhysicalMaterial({ roughness: 0.55, specularIntensity: 0.42, clearcoat: 0.1, clearcoatRoughness: 0.4, sheen: 0.22, sheenRoughness: 0.85, sheenColor: new T.Color('#ffd9c4') });
    return patch(m, 'player-skin', u, {
      soft: true,
      vertexHead: `attribute vec4 aGrow; attribute vec4 aBeard; attribute float aCloth; attribute vec3 aRest; attribute vec2 aLimb; uniform vec4 uWorn[4]; varying vec2 vLimb; ${SKIN_VARYINGS}`,
      vertexMain: `vSheet = uv; vRest = aRest; vGrow = aGrow; vBeard = aBeard; vCloth = aCloth; vLimb = aLimb;
        transformed -= normal * 0.014 * smoothstep(-0.002, 0.03, aCloth); // under the uniform he makes room for it
        // What he wears on this limb lifts the skin under it by its own thickness; a pad stands out over the elbow or the kneecap.
        vec4 piece = aLimb.x > 0.5 ? uWorn[int(aLimb.x - 0.5)] : vec4(0.0);
        if (piece.y > 0.0) {
          float hem = min(aLimb.y - piece.x, piece.y - aLimb.y);
          float over = (aLimb.x > 2.5 ? normal.z : -normal.z) * 0.5 + 0.5;
          transformed += normal * step(-0.02, hem) * (piece.z * clamp((hem + 0.02) / 0.04, 0.0, 1.0) + piece.w * 0.011 * smoothstep(0.45, 0.85, over) * (1.0 - smoothstep(0.45, 1.15, abs(aLimb.y - 1.0) / 0.17)));
        }`,
      head: `${SKIN_VARYINGS}
        uniform sampler2D uHead0, uHead1, uHead2, uBody0, uBody1, uRelief, uHeadRelief; uniform float uCut;
        uniform vec3 uTone, uHairTone; uniform float uLines, uOld, uStubble, uBeardShade, uGrey, uContrast, uYouth;
        uniform vec4 uWorn[4]; uniform vec3 uGearTint, uLegTint; varying vec2 vLimb; uniform float uFuzz; float worn, gathered;
        ${HAIRLINE}
        // Short hairs on the forearms and shins, lying down the limb, each with its own place, slant and length. Finer than a pixel
        // they become the faint shade they would leave. From the resting body, so they never crawl. Metres in, cover out.
        float sat(float v) { return clamp(v, 0.0, 1.0); }
        float hash3(vec3 p) { p = fract(p * 0.1031); p += dot(p, p.zyx + 31.32); return fract((p.x + p.y) * p.z); }
        float hairs(vec2 at, float px)
        {
            float cover = 0.0;
            for (int k = 0; k < 3; k++)
            {
                vec2 q = at / vec2(0.0120, 0.0032) + vec2(float(k) * 5.37, float(k) * 0.41);
                q.x += 0.5 * fract(floor(q.y) * 0.618);
                vec2 id = floor(q), f = fract(q);
                float a = hash3(vec3(id, float(k) + 0.5)), b = hash3(vec3(id.yx, float(k) + 7.5));
                float off = abs(f.y - 0.5 - (a - 0.5) * 0.5 - (f.x - 0.5) * (b - 0.35) * 0.9) * 0.0032;
                float thick = 0.00026 * smoothstep(0.0, 0.15, f.x) * smoothstep(1.0, 0.45 + 0.4 * b, f.x), soft = max(px, 0.00005);
                cover += step(0.2, a) * sat((thick + soft * 0.5 - off) / soft) * min(1.0, thick / soft + 0.25 * step(soft, 0.0004));
            }
            return min(cover, 1.0);
        }
        // How hairy this spot is: x along the limb, y round it, z how much grows there. Down is 1 at the elbow or knee, 2 at the wrist or ankle.
        vec3 hairAt(vec3 rest, float limb, float down)
        {
            bool leg = limb > 2.5;
            vec3 q = vec3(abs(rest.x), rest.yz) - (leg ? vec3(0.174, -0.191, 0.036) : vec3(0.476, 0.705, 0.03));
            vec3 way = leg ? vec3(0.119, -0.992, -0.045) : vec3(0.494, -0.482, 0.720);
            vec3 e1 = normalize(cross(way, vec3(0.0, 0.6, 0.8))), e2 = cross(way, e1);
            float grows = leg ? smoothstep(0.55, 1.2, down) : smoothstep(0.7, 1.1, down) * smoothstep(2.02, 1.85, down);
            return vec3(dot(q, way), atan(dot(q, e2), dot(q, e1)) * (leg ? 0.052 : 0.040), grows * (0.75 + 0.5 * noise3(rest * 31.0)));
        }
        // Where a spot lies on the skin sheet, in pixels. Both hands share one larger picture, in the room the head leaves free.
        bool onHand() { return vLimb.x > 0.98 && vLimb.x < 2.02 && vSheet.y < 0.2138; }
        float wristOf(float down) { return smoothstep(0.17, 0.03, abs(down - 2.01)); }
        vec2 skinSpot() {
          vec2 px = vec2(vSheet.x, 1.0 - vSheet.y) * 2048.0;
          if (!onHand()) return px;
          if (px.x < 1150.0) px.x = 2302.8 - px.x;
          return (px - vec2(1160.0, 1636.0)) * 1.68 + vec2(1351.0, 600.0);
        }
        // The sculpt's muscles, tendons, creases and nails: slopes along the sheet, turned into the way the surface faces.
        vec3 sculpted(vec3 n, vec3 at, float much) {
          vec2 px = skinSpot();
          vec2 h = (px - vec2(1296.0, 352.0)) / vec2(752.0, 1408.0);
          bool inHead = !onHand() && h.x > 0.0 && h.x < 1.0 && h.y > 0.0 && h.y < 1.0;
          vec3 s = (inHead ? texture2D(uHeadRelief, h).xyz : texture2D(uRelief, px / 2048.0).xyz) * 2.0 - 1.0;
          vec2 slope = s.xy / max(sqrt(max(0.0, 1.0 - dot(s.xy, s.xy))), 0.3) * much;
          vec2 a = vec2(dFdx(px.x), -dFdx(px.y)), b = vec2(dFdy(px.x), -dFdy(px.y));
          vec3 c1 = cross(dFdy(at), n), c2 = cross(n, dFdx(at));
          vec3 t = c1 * a.x + c2 * b.x, u = c1 * a.y + c2 * b.y;
          float k = inversesqrt(max(max(dot(t, t), dot(u, u)), 1e-20));
          return normalize(n + (t * slope.x + u * slope.y) * k * (gl_FrontFacing ? 1.0 : -1.0));
        }
        vec3 sheetAt(vec2 at) {
          vec2 px = skinSpot();
          vec2 h = (px - vec2(1296.0, 352.0)) / vec2(752.0, 1408.0);
          vec3 headTone = mix(mix(texture2D(uHead0, h).rgb, texture2D(uHead1, h).rgb, min(1.0, uLines * 2.0)), texture2D(uHead2, h).rgb, max(0.0, uLines * 2.0 - 1.0));
          // Folds and shadows under the eyes deepen with the years.
          headTone = 0.4 * pow(max(headTone / 0.4, vec3(0.001)), vec3(1.0 + 0.5 * uLines));
          vec3 bodyTone = mix(texture2D(uBody0, px / 2048.0).rgb, texture2D(uBody1, px / 2048.0).rgb, uLines * 0.6);
          if (onHand()) return bodyTone;
          vec2 inside = step(vec2(0.0), h) * step(h, vec2(1.0));
          return mix(bodyTone, headTone, inside.x * inside.y);
        }
        float skinHeight, underHair, lips;`,
      map: `
        vec3 sheet = sheetAt(vSheet) / 0.4;
        if (vLimb.x > 0.98 && vLimb.x < 2.02) {
          // Forearm and hand have pictures of their own. They meet in one plain tone round the wrist, or a line shows there.
          vec2 spot = vec2(1538.9, 331.7) / 2048.0;
          sheet = mix(sheet, mix(texture2D(uBody0, spot).rgb, texture2D(uBody1, spot).rgb, uLines * 0.6) / 0.4, wristOf(vLimb.y));
          // The palms in the pictures are nearly white.
          float bright = dot(sheet, vec3(0.3, 0.59, 0.11));
          sheet *= bright > 1.5 ? (1.5 + (bright - 1.5) * 0.35) / bright : 1.0;
        }
        skinHeight = dot(sheet, vec3(0.3, 0.5, 0.2));
        sheet = pow(max(sheet, vec3(0.001)), vec3(uContrast));
        // Blood under the skin: a little warmer in the cheeks, nose, ears and lips of the young.
        diffuseColor.rgb = uTone * sheet;
        // Skin is never one even colour: blotches a few centimetres across, a little redder or browner, and a touch less
        // orange overall than the paint on the sheets.
        float blotch = noise3(vRest * 26.0) * 0.6 + noise3(vRest * 61.0) * 0.4;
        diffuseColor.rgb *= mix(vec3(0.95, 0.985, 1.0), vec3(1.045, 0.975, 0.955), blotch) * (0.955 + 0.09 * noise3(vRest * 9.0 + 4.0));
        diffuseColor.rgb = mix(vec3(dot(diffuseColor.rgb, vec3(0.3, 0.59, 0.11))), diffuseColor.rgb, 0.9);
        // Every face has its own regions: blood in the cheeks, nose and ears, a yellower brow, darker lids, and lips.
        float pale = smoothstep(0.03, 0.3, dot(uTone, vec3(0.3, 0.59, 0.11)));
        vec3 f = vec3(abs(vRest.x), vRest.yz);
        float flush = exp(-dot((f - vec3(0.05, 1.194, 0.155)) / vec3(0.022, 0.018, 0.03), (f - vec3(0.05, 1.194, 0.155)) / vec3(0.022, 0.018, 0.03)))
          + exp(-dot((f - vec3(0.0, 1.19, 0.2)) / vec3(0.019, 0.013, 0.02), (f - vec3(0.0, 1.19, 0.2)) / vec3(0.019, 0.013, 0.02)))
          + 0.9 * smoothstep(0.08, 0.092, f.x) * smoothstep(1.15, 1.17, f.y) * smoothstep(1.27, 1.25, f.y);
        diffuseColor.rgb *= mix(vec3(1.0), mix(vec3(1.03, 0.86, 0.84), vec3(1.03, 0.86, 0.84), pale), min(1.0, flush) * (0.75 + 0.5 * blotch));
        float brow = smoothstep(1.25, 1.275, f.y) * smoothstep(0.07, 0.03, f.x) * smoothstep(0.1, 0.15, f.z);
        diffuseColor.rgb *= mix(vec3(1.0), vec3(1.05, 1.035, 0.97), brow);
        vec3 lidAt = (f - vec3(0.034, 1.237, 0.165)) / vec3(0.021, 0.014, 0.03);
        diffuseColor.rgb *= mix(vec3(1.0), mix(vec3(0.74, 0.70, 0.72), vec3(0.88, 0.78, 0.78), pale), exp(-dot(lidAt, lidAt)));
        lips = smoothstep(1.25, 0.7, length(vec2(f.x / 0.0265, (f.y - 1.1525 - 0.002 * cos(f.x * 180.0)) / 0.0115))) * step(0.15, f.z);
        diffuseColor.rgb = mix(diffuseColor.rgb, uTone * mix(vec3(0.62, 0.46, 0.46), vec3(0.80, 0.56, 0.55), pale) * mix(vec3(1.0), vec3(1.35, 1.2, 1.2), smoothstep(1.1545, 1.149, f.y)) * (0.8 + 0.2 * sheet), lips * 0.75);
        float inHair = hairInside(vGrow, vRest);
        float follicle = even(noise3(vRest * seen(vec3(1500.0))), 1500.0);
        float shaved = smoothstep(0.3, 0.12, uStubble);  // a shaved head has no line where the hair would start
        float cover = smoothstep(-0.005 - 0.03 * shaved, 0.008 + 0.05 * shaved, inHair - (follicle - 0.5) * 0.004) * crownLeft(vGrow) * uStubble * mix(0.5, 1.0, smoothstep(0.0, 0.4, vGrow.w)) * (0.72 + 0.4 * follicle);
        diffuseColor.rgb = mix(diffuseColor.rgb, mix(uHairTone, vec3(0.42), uGrey * smoothstep(0.8, 0.2, follicle)), clamp(cover, 0.0, 0.94));
        underHair = clamp(cover * 1.3, 0.0, 1.0);
        float jaw = smoothstep(-0.007, mix(0.026, 0.009, smoothstep(0.55, 0.7, uBeardShade)), vBeard.x + (follicle - 0.5) * 0.005) * uBeardShade;
        diffuseColor.rgb = mix(diffuseColor.rgb, diffuseColor.rgb * mix(0.45, 0.22, uBeardShade) + uHairTone * mix(0.3, 0.7, uBeardShade), clamp(jaw * (0.5 + 0.6 * follicle), 0.0, 0.9));
        float hollow = mix(1.0, max(vBeard.w, 0.55), 0.85);
        diffuseColor.rgb *= mix(vec3(1.0), vec3(hollow, hollow * hollow, hollow * hollow) , 0.45);
        diffuseColor.rgb *= 1.0 - 0.55 * smoothstep(-0.012, 0.004, vCloth);
        if (vLimb.x > 0.98 && uFuzz > 0.0 && !onHand()) {
          vec3 fuzz = hairAt(vRest, vLimb.x, vLimb.y);
          diffuseColor.rgb = mix(diffuseColor.rgb, diffuseColor.rgb * 0.25 + uHairTone * 0.35, hairs(fuzz.xy, length(fwidth(vRest))) * sat(fuzz.z) * uFuzz * 0.8);
        }
        // Tight knit: fine ribs, small creases gathered at the joint, a sewn hem at both ends, and foam cells on a pad.
        worn = 0.0; gathered = 0.0;
        vec4 piece = vLimb.x > 0.98 ? uWorn[int(vLimb.x - 0.5)] : vec4(0.0);
        if (piece.y > 0.0) {
          float hem = min(vLimb.y - piece.x, piece.y - vLimb.y), soften = max(fwidth(vLimb.y), 0.003), bent = vLimb.y - 1.0;
          worn = smoothstep(-soften, soften, hem);
          gathered = noise3(vec3(vLimb.y * 26.0, vRest.z * 26.0, floor(vLimb.x + 0.5) * 3.0)) * exp(-bent * bent * 9.0);
          float ribs = even(0.5 + 0.5 * sin((vRest.x - vRest.z) * 2600.0), 420.0);
          float line = smoothstep(0.012, 0.0, abs(hem - 0.075)) + piece.w * smoothstep(0.012, 0.003, abs(abs(bent) - 0.18));
          vec3 knit = (vLimb.x > 2.5 ? uLegTint : uGearTint) * (1.0 - 0.14 * ribs) * (1.0 - 0.3 * gathered) * (1.0 - 0.3 * line);
          vec2 cells = vec2(bent * 16.0, (vRest.x + vRest.z) * 60.0);
          cells.x += 0.5 * mod(floor(cells.y), 2.0);
          knit *= 1.0 - 0.25 * piece.w * smoothstep(0.19, 0.17, abs(bent)) * smoothstep(0.36, 0.5, length(fract(cells) - 0.5));
          diffuseColor.rgb = mix(diffuseColor.rgb, knit, worn);
        }`,
      rough: `
        // Oilier and drier patches, so the shine breaks up instead of covering him like a glaze.
        roughnessFactor = clamp(mix(0.72, 0.62, smoothstep(1.08, 1.13, vRest.y)) - 0.12 * (skinHeight - 1.0) + 0.08 * uLines - 0.05 * vBeard.w + (noise3(vRest * 34.0 + 9.0) - 0.5) * 0.2 + (noise3(vRest * 150.0) - 0.5) * 0.14, 0.42, 0.9);
        // Scalp under hair or between braids is matte; a bright shine there showed as white stripes between plaits.
        roughnessFactor = mix(roughnessFactor, 0.46, lips);
        roughnessFactor = mix(roughnessFactor, 0.92, max(underHair, worn));`,
      lights: `
        material.specularColor *= 1.0 - 0.8 * underHair;
        material.specularColorBlended *= 1.0 - 0.8 * underHair;
        material.specularF90 = 1.0 - 0.75 * underHair;
        material.clearcoat *= 1.0 - max(underHair, worn);
        #ifdef USE_SHEEN
        material.sheenColor *= 1.0 - 0.85 * worn;
        #endif
        material.specularColor *= 1.0 - 0.7 * worn;
        material.specularColorBlended *= 1.0 - 0.7 * worn;`,
      normal: `
        // Creases and hollows (the armpit, under the collarbone, round the nose and lips) catch less light. With no
        // shadow in them the body reads as one smooth lump of clay, so they are darkened by how sharply they curve in.
        vec3 flatN = normalize(vNormal), at3 = -vViewPosition;
        vec3 ax = dFdx(at3), ay = dFdy(at3);
        float bendX = dot(dFdx(flatN), ax) / max(dot(ax, ax), 1e-12), bendY = dot(dFdy(flatN), ay) / max(dot(ay, ay), 1e-12);
        float hollowed = smoothstep(4.0, 45.0, -(bendX + bendY) * 0.5);
        diffuseColor.rgb *= 1.0 - 0.28 * hollowed;
        float bodyMuch = uCut * (1.0 - worn), headMuch = (0.68 + 0.25 * uCut) * (1.0 - underHair);
        normal = sculpted(normal, -vViewPosition, mix(bodyMuch, headMuch, smoothstep(1.06, 1.13, vRest.y)));
        float pores = noise3(vRest * 1900.0) * 0.6 + noise3(vRest * 900.0) * 0.4;
        // Subtle knuckle creases, skin tension lines and tendon relief so hands do not look like smooth clay.
        float handDetail = onHand() ? (sin(vRest.y * 190.0) * 0.0005 + noise3(vRest * 280.0) * 0.0006) : 0.0;
        // Skin is grained at every size. The coarse grain is what breaks up a shine seen from across the room.
        float grain = noise3(vRest * 420.0) * 0.00016 + noise3(vRest * 190.0 + 2.0) * 0.00022 + noise3(vRest * vec3(330.0, 1100.0, 330.0)) * 0.00006 * lips;
        normal = bumped(normal, -vViewPosition, skinHeight * mix(0.0003, 0.0009, uLines) + pores * 0.00012 + grain + handDetail, 1.0 - worn);
        normal = bumped(normal, -vViewPosition, gathered * 0.003, worn);`
    });
  }

  /** Thin hair lets the picture's own background through only where there is no skin behind it. */
  function thin(m) {
    const [CUSTOM, ADD, MAX, ZERO, ONE] = [5, 100, 104, 200, 201]; // three.js constants
    return Object.assign(m, { alphaToCoverage: true, blending: CUSTOM, blendEquation: ADD, blendSrc: ONE, blendDst: ZERO, blendEquationAlpha: MAX, blendSrcAlpha: ONE, blendDstAlpha: ONE });
  }

  /** Short hair and beards: the same patch of skin drawn many times, each layer a little further out and a little thinner. */
  function fur(T, u) {
    const m = new T.MeshPhysicalMaterial({ roughness: 0.7, specularIntensity: 0.32, side: T.DoubleSide });
    thin(m);
    return patch(m, 'player-fur', u, {
      vertexHead: `attribute vec4 aGrow; attribute vec4 aBeard; attribute vec3 aRest; attribute float aLayer;
        uniform float uTop, uSide, uFlat, uCeiling, uIsBeard, uComb, uBandY, uBandZ; uniform vec3 uBeardLen;
        varying vec3 vRest; varying vec4 vGrow; varying vec4 vBeard; varying float vLayer; varying float vLen; varying vec3 vOut; varying vec3 vWay;`,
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
      vertexEnd: `
        vec3 way = vOut;
        #ifdef USE_SKINNING
        way = (skinMatrix * vec4(way, 0.0)).xyz;
        #endif
        vWay = (modelViewMatrix * vec4(way, 0.0)).xyz;`,
      strands: true,
      lights: `
        // Curls turn every way, straight hair stands or lies one way.
        vec3 stray = vec3(noise3(vRest * 310.0), noise3(vRest * 310.0 + 21.0), noise3(vRest * 310.0 + 43.0)) - 0.5;
        strandWay = normalize(normalize(vWay) + stray * mix(0.7, 3.2, uCurl));
        strandShift = (clump - 0.5) * 0.5;
        strandGloss = mix(0.8, 0.55, uCurl) * smoothstep(0.1, 0.9, vLayer);`,
      head: `varying vec3 vRest; varying vec4 vGrow; varying vec4 vBeard; varying float vLayer; varying float vLen; varying vec3 vOut; varying vec3 vWay;
        uniform vec3 uHairTone; uniform float uGrey, uIsBeard, uCurl, uDense, uComb; uniform vec3 uBeardLen;
        ${HAIRLINE}
        float clump, tuft;`,
      map: `
        float zone = uIsBeard > 0.5
          ? max(max(vBeard.x * step(0.0001, uBeardLen.x), vBeard.y * step(0.0001, uBeardLen.y)), vBeard.z * step(0.0001, uBeardLen.z)) + (noise3(vRest * 260.0) - 0.5) * 0.005
          : hairInside(vGrow, vRest);
        float edge = clamp((zone + 0.003) / mix(0.013, 0.03, uIsBeard), 0.0, 1.0);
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
        // Light gets into gaps between tufts, so even black hair is never one flat black.
        tuft = noise3(vRest * 150.0 + 7.0) * 0.55 + noise3(vRest * 330.0) * 0.45;
        strand += vec3(0.0148, 0.0140, 0.0136);
        diffuseColor.rgb = strand * mix(0.35, 1.25, pow(vLayer, 0.8)) * mix(1.0, 0.7 + 0.6 * clump, uCurl) * (0.45 + 1.1 * tuft);`,
      // Hair is lit as the shape of the head: the back of a layer must not catch the light from behind.
      normal: `normal = bumped(normalize(vNormal), -vViewPosition, tuft * mix(0.0016, 0.003, uCurl) * smoothstep(0.0015, 0.008, vLen) * smoothstep(0.0013, 0.0005, uPixel), 0.8);`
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
      vertexHead: 'attribute float aEdge; attribute float aWaist; attribute float aSeam; attribute float aShade; varying float vShade; varying float vEdge; varying float vWaist; varying float vSeam; varying vec2 vSheet; varying vec3 vRest;',
      vertexMain: 'vEdge = aEdge; vWaist = aWaist; vSeam = aSeam; vShade = aShade; vSheet = uv; vRest = position;',
      head: `varying float vEdge; varying float vShade; varying float vWaist; varying float vSeam; varying vec2 vSheet; varying vec3 vRest;
        uniform sampler2D uPrint, uPatch; uniform vec2 uCut; uniform vec3 uMain, uTrim, uSecond; uniform float uHasPrint, uBand; float raise, letter, trimmed;`,
      map: `
        vec3 base = uMain;
        // A stripe down each side, then the printed name and number, then two bands of piping at every edge.
        float off = vSeam, ps = min(fwidth(vSeam), 0.004);
        float panel = 1.0 - smoothstep(0.024 - ps, 0.024 + ps, off), line = 1.0 - smoothstep(0.002 - ps, 0.002 + ps, abs(off - 0.031));
        // A panel with a line at each edge, a plain panel, two thin stripes, or nothing.
        float stripe = uCut.y < 0.5 ? max(panel, line) : uCut.y < 1.5 ? panel : uCut.y < 2.5 ? max(line, 1.0 - smoothstep(0.004 - ps, 0.004 + ps, abs(off - 0.016))) : 0.0;
        base = mix(base, uTrim, stripe);
        // Sewn-on panels, letters and collars stand a little proud of the cloth, with a line of stitching along the edge.
        float sewnOn = step(uCut.y, 1.5);
        raise = 0.0006 * smoothstep(0.036, 0.034, off) * sewnOn;
        vec2 spot = vec2(vRest.x - 0.172, vEdge - 0.085) / 0.088;
        vec4 mark = texture2D(uPatch, clamp(spot + 0.5, 0.0, 1.0)) * (1.0 - uHasPrint) * step(0.0, vRest.z) * step(vRest.y, 0.15) * step(max(abs(spot.x), abs(spot.y)), 0.5);
        base = mix(base, mark.rgb / max(mark.a, 0.01), mark.a);
        vec4 print = texture2D(uPrint, vec2(vSheet.x, 1.0 - vSheet.y));
        letter = max(print.a * uHasPrint, mark.a);
        base = mix(base, print.rgb, print.a * uHasPrint);
        float px = fwidth(vEdge);
        // Two lines of piping, one broad band, or one thin line.
        float broad = uCut.x > 1.5 ? uBand * 0.4 : uBand;
        base = mix(uTrim, base, smoothstep(broad - px, broad + px, vEdge));
        if (uCut.x < 0.5) base = mix(uSecond, base, 1.0 - smoothstep(uBand * 0.36 - px, uBand * 0.36 + px, vEdge) * (1.0 - smoothstep(uBand * 0.7 - px, uBand * 0.7 + px, vEdge)));
        // The elastic of the shorts.
        float elastic = (1.0 - uHasPrint) * (1.0 - smoothstep(0.040, 0.0415, vWaist));
        base = mix(base, uTrim, elastic);
        trimmed = 1.0 - smoothstep(uBand - 0.0006, uBand + 0.0006, vEdge);
        // Game cloth is a mesh: rows of small holes, every other row shifted. Too fine to see from far off, where it only dulls the colour.
        vec2 weave = vec2(vRest.x + vRest.z * 0.6, vRest.y) / vec2(0.0034, 0.0029);
        weave.x += 0.5 * mod(floor(weave.y), 2.0);
        float plain = max(max(trimmed, letter), elastic);
        float hole = (1.0 - smoothstep(0.16, 0.34, length(fract(weave) - 0.5))) * (1.0 - plain);
        base *= 1.0 - mix(0.5 * hole, 0.1 * (1.0 - plain), smoothstep(0.0009, 0.0018, uPixel));
        // Collar and arm bands are ribbed, and sewn down.
        float ribs = sin(vEdge * 5200.0) * trimmed;
        base *= 1.0 + 0.07 * ribs * smoothstep(0.0009, 0.0004, uPixel);
        float sewn = smoothstep(0.0011, 0.0005, abs(vEdge - uBand - 0.0016)) + smoothstep(0.0011, 0.0005, abs(off - 0.0365)) * sewnOn;
        base *= 1.0 - 0.3 * min(1.0, sewn);
        raise += trimmed * 0.0012 + letter * 0.0009 - hole * 0.0003 * smoothstep(0.0012, 0.0006, uPixel) - 0.0005 * min(1.0, sewn);
        diffuseColor.rgb = base * (1.0 - 0.25 * elastic * smoothstep(0.55, 1.0, sin(vWaist * 1400.0)));
        if (!gl_FrontFacing) diffuseColor.rgb *= 0.35;`,
      normal: `
        // The folds are real: the cloth simulation made them, and measured how much light gets into each. All that is left
        // to add is the fine crumple of thin cloth, too small for the shape, and only where it hangs free.
        float free = smoothstep(0.004, 0.05, vEdge);
        float crumple = noise3(vRest * vec3(64.0, 15.0, 64.0) + 3.0) * 0.7 + noise3(vRest * vec3(140.0, 45.0, 140.0)) * 0.3;
        diffuseColor.rgb *= mix(0.4, 1.0, vShade);
        float drape = (noise3(vRest * vec3(24.0, 4.0, 24.0) + 9.0) - 0.5) * 0.0055 * smoothstep(0.06, 0.16, vWaist) * (1.0 - uHasPrint);
        normal = bumped(normal, -vViewPosition, drape + crumple * 0.0016 * free + raise - smoothstep(0.0405, 0.0425, vWaist) * 0.0012 * (1.0 - uHasPrint), 1.0);`
    });
  }

  /** The towelling of a headband: short loops that catch the light from the side. */
  function towel(T, colour) {
    const m = new T.MeshPhysicalMaterial({ color: colour, roughness: 0.95, specularIntensity: 0.2, sheen: 0.6, sheenRoughness: 0.7, sheenColor: colour.clone().multiplyScalar(0.5), side: T.DoubleSide });
    return patch(m, 'player-towel', {}, {
      vertexHead: 'varying vec3 vRest;',
      vertexMain: 'vRest = position;',
      head: 'varying vec3 vRest; float loops;',
      map: `
        #include <map_fragment>
        loops = even(noise3(vRest * seen(vec3(900.0))), 900.0) * 0.6 + noise3(vRest * vec3(260.0, 520.0, 260.0)) * 0.4;
        diffuseColor.rgb *= 0.62 + 0.6 * loops;`,
      normal: 'normal = bumped(normal, -vViewPosition, loops * 0.0011 * smoothstep(0.0013, 0.0005, uPixel) + noise3(vRest * 60.0) * 0.0016, 1.0);'
    });
  }

  function shoe(T, u) {
    // The shoe's lining lies close under its upper, so the upper is what throws the shadow.
    const m = new T.MeshPhysicalMaterial({ roughness: 0.55, specularIntensity: 0.6, shadowSide: T.FrontSide });
    return patch(m, 'player-shoe', u, {
      vertexHead: 'varying vec2 vSheet;',
      vertexMain: 'vSheet = uv;',
      head: 'varying vec2 vSheet; uniform sampler2D uSheet; uniform vec3 uBase, uAccent, uSole, uSock; uniform float uCollar; float panel;',
      map: `
        vec3 sheet = texture2D(uSheet, vSheet).rgb;
        panel = sheet.r;
        diffuseColor.rgb = mix(mix(uBase, uAccent, sheet.g), uSole, sheet.b) * sheet.r * sheet.r;
        // Laces and socks share the last strip of the picture: laces on the left, a sock that a high shoe's knit collar covers.
        if (vSheet.y > 0.915) {
          if (vSheet.x > 0.15 && vSheet.y < 0.9452) discard; // inside the shoe, where a wide foot would push it through the side
          if (vSheet.x > 0.15) panel = 0.9;
          vec3 lace = dot(abs(uAccent - uBase), vec3(1.0)) < 0.25 && dot(uAccent + uBase, vec3(0.5)) > 0.1 ? vec3(0.8) : uAccent; // all black shoes get black laces
          diffuseColor.rgb = vSheet.x < 0.15 ? lace * sheet.r : vSheet.y < uCollar ? uBase * 0.78 : uSock * 0.94;
        }`,
      normal: 'normal = bumped(normal, -vViewPosition, panel * 0.0022, 1.0);'
    });
  }

  /** A coach's clothes. The picture holds light and shade in red, the tie or zip in green, and the shirt or collar strip in blue. */
  function tailored(T, u, bumps) {
    const m = new T.MeshPhysicalMaterial({ roughness: 0.78, sheen: 0.42, sheenRoughness: 0.56, specularIntensity: 0.46, side: T.DoubleSide });
    if (bumps) {
      m.normalMap = bumps;
      m.normalScale.set(0.75, -0.75);
    }
    return patch(m, `coach-cloth${bumps ? '-bumps' : ''}`, { uStyle: { value: 0 }, ...u }, {
      vertexHead: 'attribute vec3 aRest; attribute float aRegion; varying vec2 vSheet; varying vec3 vRest; varying float vRegion;',
      vertexMain: 'vSheet = uv; vRest = aRest; vRegion = aRegion;',
      head: `varying vec2 vSheet; varying vec3 vRest; varying float vRegion;
        uniform sampler2D uSheet, uBadge; uniform vec3 uMain, uLower, uShirt, uTie; uniform float uBadgeOn, uWool, uOpen, uStyle; float silk, leg, metalZip;`,
      map: `
        vec3 sheet = texture2D(uSheet, vSheet).rgb;
        sheet.gb = smoothstep(vec2(0.1), vec2(0.62), sheet.gb); // the picture's own noise must not dye plain cloth
        // Worn patches in the photographed cloth would show up as pale bands.
        sheet.r = mix(min(sheet.r, 0.54), sheet.r, max(1.0 - uWool, min(1.0, 2.0 * max(sheet.g, sheet.b))));
        // The photographed knees and calves do not belong on a leg that hangs straight.
        leg = step(0.5, vRegion) * smoothstep(0.1, -0.05, vRest.y);
        sheet.r = mix(sheet.r, 0.5, max(leg, step(0.5, vRegion) * uWool * smoothstep(0.36, 0.3, vRest.y)));
        // With no tie, the shirt buttons up where the tie would be.
        float bare = sheet.g * uOpen;
        float placket = 1.0 - 0.22 * (1.0 - smoothstep(0.0006, 0.0018, abs(vRest.x - 0.013)));
        vec2 button = vec2(vRest.x, mod(vRest.y - 0.02, 0.085) - 0.0425);
        placket *= 1.0 - 0.3 * (1.0 - smoothstep(0.0042, 0.0055, length(button))) * smoothstep(0.0018, 0.0034, length(button));
        sheet = mix(sheet, vec3(0.5 * placket, 0.0, 1.0), step(0.5, bare));
        // Athletic knit variations: polo (2), crewneck (3), track jacket (4).
        metalZip = 0.0;
        vec3 base = mix(uMain, uLower, step(0.5, vRegion));
        if (uStyle > 2.5 && uStyle < 3.5 && vRegion < 0.5) {
          sheet.g = 0.0; // crewneck removes zip
        } else if (uStyle > 0.5 && uStyle < 1.5 && vRegion < 0.5) {
          metalZip = sheet.g;
        } else if (uStyle > 3.5 && vRegion < 0.5) {
          // Track jacket: clean center zip plus crisp twin shoulder stripes.
          float fullZip = (1.0 - smoothstep(0.004, 0.007, abs(vRest.x))) * step(0.02, vRest.z) * step(0.18, vRest.y);
          float stripe = step(0.58, vRest.y) * smoothstep(0.042, 0.036, abs(vRest.z - 0.015)) * (smoothstep(0.01, 0.006, abs(vRest.z - 0.025)) + smoothstep(0.01, 0.006, abs(vRest.z - 0.002)));
          base = mix(base, uShirt, clamp(stripe * 0.85, 0.0, 1.0));
          metalZip = max(sheet.g, fullZip);
          sheet.g = max(sheet.g, fullZip);
        }
        base = mix(base, uShirt, sheet.b * step(uStyle, 2.5));
        base = mix(base, metalZip > 0.5 ? mix(uTie, vec3(0.75, 0.77, 0.8), 0.32) : uTie, sheet.g);
        silk = sheet.g;
        // Ribbed hem/collar shading for athletic quarter-zips, crewnecks and track jackets.
        float ath = step(0.5, uStyle) * (1.0 - step(0.5, vRegion));
        float hemBand = ath * (1.0 - smoothstep(0.055, 0.07, vRest.y - 0.11));
        float rib = (0.5 + 0.5 * sin(vRest.x * 920.0)) * hemBand;
        // The badge sits on his left chest.
        vec2 spot = (vRest.xy - vec2(0.055, 0.905)) / vec2(0.07, 0.035);
        vec4 sewn = texture2D(uBadge, vec2(spot.x, 1.0 - spot.y));
        vec2 inside = step(vec2(0.0), spot) * step(spot, vec2(1.0));
        base = mix(base, sewn.rgb, sewn.a * inside.x * inside.y * uBadgeOn * step(0.0, vRest.z));
        // Diagonal twill suiting weave (suits) or tight athletic interlock knit (zips/track/polo).
        float twill = 0.5 + 0.5 * sin((vRest.x * 760.0 + vRest.y * 540.0));
        float weave = noise3(vRest * vec3(920.0, 280.0, 920.0)) * 0.45 + noise3(vRest * vec3(280.0, 920.0, 280.0)) * 0.35 + twill * 0.2;
        float shade = mix(0.26, 1.0, clamp(pow(max(sheet.r * 1.95, 0.04), 1.18), 0.0, 1.0));
        diffuseColor.rgb = base * shade * (1.0 + (weave - 0.5) * mix(0.18, 0.12, ath) * uWool * (1.0 - max(sheet.g, sheet.b))) * (1.0 - 0.1 * rib);
        if (!gl_FrontFacing) diffuseColor.rgb *= mix(0.45, 1.0, leg * step(vRest.y, -0.6));`,
      rough: 'roughnessFactor = mix(mix(roughnessFactor, 0.48, silk), 0.24, metalZip);',
      normal: `
        float folds = noise3(vRest * vec3(26.0, 11.0, 26.0) + 5.0) * 0.7 + noise3(vRest * vec3(60.0, 26.0, 60.0)) * 0.3;
        // On the legs: long soft folds from the thigh, and short ones across where the hem meets the shoe.
        float falls = noise3(vec3(vRest.x * 34.0, vRest.y * 3.0, vRest.z * 34.0)) * smoothstep(-0.05, -0.2, vRest.y);
        float gathers = noise3(vec3(vRest.x * 9.0, vRest.y * 52.0 + vRest.z * 14.0, vRest.z * 9.0)) * smoothstep(-0.52, -0.68, vRest.y) + 0.5 * noise3(vec3(vRest.x * 12.0, vRest.y * 34.0 - abs(vRest.x) * 30.0, vRest.z * 12.0)) * exp(-pow((vRest.y + 0.30) / 0.07, 2.0));
        diffuseColor.rgb *= 1.0 + leg * ((falls - 0.5) * 0.24 + (gathers - 0.3) * 0.14 * smoothstep(-0.52, -0.62, vRest.y));
        normal = normalize(mix(normal, normalize(vNormal) * faceDirection, leg));
        normal = bumped(normal, -vViewPosition, folds * 0.0014 + leg * (falls * 0.004 + gathers * 0.0025), 1.0);`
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

  /**
   * Braids and locs. Hair shines in its own colour, not white, and a plait is twisted strands, not a smooth tube: the
   * grooves between strands run round it at a slant and catch the light one by one.
   */
  function plait(T, tone) {
    const m = new T.MeshPhysicalMaterial({ color: tone, roughness: 0.5, specularIntensity: 0.32, specularColor: tone.clone().multiplyScalar(2.2).addScalar(0.18), sheen: 0.35, sheenRoughness: 0.5, sheenColor: tone.clone().multiplyScalar(1.6).addScalar(0.06), side: T.DoubleSide });
    return patch(m, 'player-plait', {}, {
      vertexHead: 'attribute vec3 aWay; varying vec2 vSheet; varying vec3 vRest; varying vec3 vWay;',
      vertexMain: 'vSheet = uv; vRest = position;',
      vertexEnd: 'vWay = (modelViewMatrix * vec4(aWay, 0.0)).xyz;',
      head: 'varying vec2 vSheet; varying vec3 vRest; varying vec3 vWay; float strand, wisp;',
      strands: true,
      lights: `
        // Inside a plait the fibres run at a slant, over one side and then the other.
        vec3 along = normalize(vWay), round = normalize(cross(along, normal));
        strandWay = normalize(along + round * mix(-0.9, 0.9, strand) + round * (wisp - 0.5));
        strandShift = (wisp - 0.5) * 0.4;
        strandGloss = 0.9;`,
      map: `
        #include <map_fragment>
        // uv.x goes round the plait, uv.y along it in units of about 17 mm.
        float twist = fract(vSheet.y * 0.29 + vSheet.x * 2.0);
        strand = smoothstep(0.0, 0.18, twist) * smoothstep(1.0, 0.7, twist);
        float fibre = even(noise3(vRest * vec3(2600.0, 900.0, 2600.0)), 2600.0);
        wisp = noise3(vRest * vec3(900.0, 260.0, 900.0));
        diffuseColor.rgb *= (0.30 + 0.70 * strand) * (0.55 + 0.9 * wisp) * (0.8 + 0.4 * fibre);`,
      rough: 'roughnessFactor = mix(0.72, 0.46, strand);',
      normal: 'normal = bumped(normal, -vViewPosition, strand * 0.0011 + fibre * 0.0002 + wisp * 0.0005, 1.0);'
    });
  }

  /** Locks and coils from strands.js: each ribbon is a few dozen hairs that thin out towards the tip. */
  function locks(T, u) {
    const m = new T.MeshPhysicalMaterial({ roughness: 0.7, specularIntensity: 0.25, side: T.DoubleSide });
    thin(m);
    return patch(m, 'player-locks', u, {
      vertexHead: 'attribute vec3 aWay; varying vec2 vSheet; varying vec3 vRest; varying vec3 vWay;',
      vertexMain: 'vSheet = uv; vRest = position;',
      vertexEnd: 'vWay = (modelViewMatrix * vec4(aWay, 0.0)).xyz;',
      head: 'varying vec2 vSheet; varying vec3 vRest; varying vec3 vWay; uniform vec3 uHairTone; uniform float uGrey, uCurl; float hair;',
      strands: true,
      map: `
        float one = floor(vSheet.x * 0.5), across = vSheet.x - one * 2.0;
        // Hairs finer than a pixel melt together.
        float fine = noise3(vec3(across * 34.0 + one * 7.3, vSheet.y * 2.2, one * 3.1)), broad = noise3(vec3(across * 8.0 + one * 5.1, vSheet.y * 1.2, one));
        hair = mix(fine, broad, smoothstep(0.00025, 0.0009, uPixel));
        float need = mix(0.02, 0.86, pow(vSheet.y, 3.0)) + 0.55 * pow(abs(across - 0.5) * 2.0, 5.0);
        float cover = smoothstep(need - 0.16, need + 0.16, hair);
        if (cover < 0.06) discard;
        diffuseColor.a = cover;
        float silver = smoothstep(-0.15, 0.15, uGrey * 1.1 - noise3(vec3(across * 26.0 + one * 7.3, one, 3.0))) * smoothstep(0.0, 0.1, uGrey);
        vec3 tone = mix(uHairTone * (0.85 + 0.3 * noise3(vec3(one * 1.7, 0.5, 2.0))), vec3(0.34, 0.33, 0.32), silver * 0.85) + 0.004;
        // Little light reaches the roots, or the gaps between hairs.
        diffuseColor.rgb = tone * (0.35 + 1.05 * hair) * mix(0.45, 1.1, smoothstep(0.0, 0.4, vSheet.y));`,
      normal: 'normal = normalize(vNormal);',
      lights: `
        strandWay = normalize(vWay);
        strandShift = (hair - 0.5) * 0.45 + (noise3(vec3(one * 2.3, 1.0, 1.0)) - 0.5) * 0.25;
        strandGloss = mix(1.0, 0.7, uCurl);`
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
        diffuseColor.rgb = mix(mix(ball, vec3(dot(ball, vec3(0.33, 0.5, 0.17))) * vec3(1.12, 0.98, 0.86), 0.55) * 0.8, pow(ball, vec3(1.0, 1.06, 1.16)) * 0.62, white) * lid * corner;`
    });
  }

  Object.assign(GM.figure, { materials: { skin, fur, cards, cloth, towel, tailored, leather, shoe, eye, plait, locks } });
})(window.GM = window.GM || {});
