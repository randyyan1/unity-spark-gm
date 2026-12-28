(function (GM) {
  'use strict';

  GM.core = GM.core || {};

  /**
   * What the user's own coach looks like and wears. His looks are a plain record on state.manager.look, made in the
   * coach editor. coachLook() turns it into the same kind of look players have, so every place that can draw a player
   * can draw him, and he gets older the way they do.
   */

  const TONES = ['#4b3127', '#5a3b2d', '#684434', '#795040', '#8a5d47', '#99684e', '#a87354', '#b78160', '#c58e6b', '#d19c79', '#dca986', '#e8bd9e'];
  const HAIR = [['Black', '#14100e'], ['Dark brown', '#2a1b12'], ['Brown', '#4a2f1b'], ['Light brown', '#6b4a2c'], ['Dark blond', '#8f6a3f'], ['Blond', '#b08d57'], ['Auburn', '#7a3f1f'], ['Red', '#94431c']];
  const STYLES = [['bald', 'Shaved'], ['buzz', 'Buzz cut'], ['crop', 'Crop'], ['fade', 'Fade'], ['quiff', 'Quiff'], ['slick', 'Slicked back'], ['swept', 'Side part'], ['curls', 'Curls'], ['hightop', 'High top'], ['afro', 'Afro'], ['braids', 'Cornrows'], ['dreads', 'Locs']];
  const BEARDS = [['none', 'Clean shaven'], ['stubble', 'Stubble'], ['goatee', 'Goatee'], ['short', 'Short beard'], ['full', 'Full beard']];
  const IRIS = [['brown', 'Brown'], ['lightbrown', 'Hazel'], ['blue', 'Blue'], ['green', 'Green'], ['grey', 'Gray']];

  // Groups for the sliders. Each name is one of the face shapes in data/players.
  const FACE = [
    ['Head', [['headWidth', 'Width'], ['headHeight', 'Height'], ['round', 'Roundness'], ['square', 'Squareness'], ['fat', 'Fullness'], ['foreheadHeight', 'Forehead']]],
    ['Eyes', [['eyeSize', 'Size'], ['eyeSpacing', 'Spacing'], ['eyeOpen', 'Openness'], ['eyeTilt', 'Tilt'], ['eyeDepth', 'Depth']]],
    ['Brow', [['browHeight', 'Height'], ['browRidge', 'Ridge'], ['browAngle', 'Angle']]],
    ['Nose', [['noseWidth', 'Width'], ['noseLength', 'Length'], ['noseBridge', 'Bridge'], ['noseCurve', 'Curve'], ['noseTip', 'Tip'], ['nostrils', 'Nostrils']]],
    ['Mouth', [['mouthWidth', 'Width'], ['mouthHeight', 'Height'], ['lipUpper', 'Upper lip'], ['lipLower', 'Lower lip'], ['mouthCorners', 'Corners']]],
    ['Jaw and cheeks', [['jawWidth', 'Jaw'], ['chinHeight', 'Chin height'], ['chinForward', 'Chin depth'], ['chinCleft', 'Chin cleft'], ['cheekBones', 'Cheekbones'], ['cheeks', 'Cheeks']]],
    ['Ears and neck', [['earSize', 'Ear size'], ['earOut', 'Ears out'], ['neckWidth', 'Neck']]]
  ];

  const OUTFITS = [['suit', 'Suit'], ['shirt', 'Shirt and slacks'], ['zip', 'Quarter-zip'], ['polo', 'Sideline polo'], ['crew', 'Crewneck sweater'], ['track', 'Track jacket']];
  const CLOTH = [['Charcoal', '#343840'], ['Obsidian', '#1a1d23'], ['Navy', '#1e2c4d'], ['Slate', '#4c5463'], ['Mid gray', '#6b707a'], ['Light gray', '#9da2ad'], ['Espresso', '#43342a'], ['Camel', '#9f8566'], ['Royal blue', '#23448a'], ['Burgundy', '#4e1f2d'], ['Forest', '#213f34'], ['Club color', 'club']];
  const SHIRTS = [['White', '#eceef2'], ['Ice blue', '#b4c9e0'], ['Blush', '#dfc0c4'], ['Heather gray', '#a7abb3'], ['Black', '#17181c'], ['Navy', '#22304e'], ['Club color', 'club']];
  const TIES = [['Club color', 'club'], ['Second club color', 'club2'], ['Navy', '#1b2747'], ['Black', '#101114'], ['Burgundy', '#7a1f28'], ['Silver', '#9ba0aa'], ['Gold', '#b08a35'], ['No tie', 'none']];
  const SHOES = [['Black', '#121214'], ['Dark brown', '#2e1c12'], ['Tan', '#6e4526'], ['White court', '#e6e7ea']];
  const GLASSES = [['none', 'None'], ['round', 'Round'], ['square', 'Square']];

  // Twelve starting faces. People and seed name one face for good, the same way a player's id does.
  const FACES = [
    ['european', 'e5', { hairstyle: 'crop', hair: '#2a1b12', beard: 'short', grey: 0.12, hairline: 0.1 }],
    ['african', 'a0', { hairstyle: 'fade', beard: 'goatee', grey: 0.05, hairline: 0.1 }],
    ['mixed', 'm1', { hairstyle: 'curls', beard: 'short', grey: 0.1, hairline: 0 }],
    ['asian', 'a3', { hairstyle: 'swept', beard: 'none', grey: 0.08, hairline: 0 }],
    ['african', 'a3', { hairstyle: 'bald', beard: 'short', grey: 0.35 }],
    ['european', 'e1', { hairstyle: 'slick', hair: '#4a2f1b', beard: 'stubble', grey: 0.6, hairline: 0.2 }],
    ['nilotic', 'n0', { hairstyle: 'buzz', beard: 'none', grey: 0.05, hairline: 0.1 }],
    ['european', 'e0', { hairstyle: 'quiff', hair: '#8f6a3f', beard: 'none', grey: 0, hairline: 0 }],
    ['african', 'a6', { hairstyle: 'afro', beard: 'stubble', grey: 0.55, hairline: 0.1 }],
    ['asian', 'a0', { hairstyle: 'crop', beard: 'goatee', grey: 0.3, hairline: 0.1 }],
    ['mixed', 'm2', { hairstyle: 'fade', beard: 'full', grey: 0.45, hairline: 0.15 }],
    ['european', 'e3', { hairstyle: 'bald', beard: 'full', grey: 0.7 }]
  ];

  // A coach on the sideline wears better than a player's body does, and his career runs on into his seventies.
  const looksLike = age => (age < 30 ? age : 30 + (age - 30) * 0.55);

  const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
  const round = v => Math.round(v * 1000) / 1000;
  const BUILDS = ['slight', 'guard', 'wing', 'big', 'heavy'];
  const BMI = { slight: 21.5, guard: 23.7, wing: 25, big: 27.5, heavy: 31 };

  /** The natural look of one of the faces at an age, before anyone changes it. */
  const natural = ({ people, seed }, age, heightCm = 188) => GM.core.lookOf({ id: `coach:${people}:${seed}`, people, nationality: 'USA', pos: 'SG', heightCm, number: 0, years: Math.floor(age) }, looksLike(age));

  const nearestTone = hex => {
    const rgb = h => [1, 3, 5].map(i => parseInt(h.slice(i, i + 2), 16));
    const far = tone => rgb(tone).reduce((s, v, i) => s + (v - rgb(hex)[i]) ** 2, 0);
    return TONES.reduce((best, tone, i) => (far(tone) < far(TONES[best]) ? i : best), 0);
  };

  /** A full record for a face, with hair, beard and clothes that suit it. `keep` holds what the user already chose. */
  function lookFrom(people, seed, age, keep = {}) {
    const own = natural({ people, seed }, age);
    const plain = ['braids', 'dreads', 'hightop'].includes(own.hairstyle) ? 'fade' : own.hairstyle;
    return {
      people, seed, bornLook: age,
      tone: nearestTone(own.skin),
      genes: { ...own.face },
      hair: HAIR.reduce((best, [, hex]) => (hex === own.hair ? hex : best), HAIR[0][1]),
      hairstyle: plain,
      hairline: own.hairline,
      grey: own.grey,
      beard: own.beard.style,
      brows: own.brows,
      iris: own.iris,
      smile: 0.3,
      heightCm: 188,
      build: 0.4,
      clothes: { type: 'suit', main: '#474a53', shirt: '#eceef2', tie: 'club', trousers: '#474a53', shoes: '#121214', glasses: 'none' },
      ...keep
    };
  }

  const defaultLook = () => lookFrom(FACES[0][0], FACES[0][1], 44, FACES[0][2]);

  /** Everything at random, but nothing that clashes. */
  function randomLook(age) {
    const any = list => list[Math.floor(Math.random() * list.length)];
    const people = any(['african', 'african', 'european', 'european', 'mixed', 'asian', 'nilotic']);
    const look = lookFrom(people, `r${Math.floor(Math.random() * 1e6)}`, age);
    const main = any(CLOTH.slice(0, 6))[1];
    const type = any(['suit', 'suit', 'shirt', 'zip']);
    return {
      ...look,
      hairstyle: any(look.hairline > 0.6 ? ['bald', 'buzz'] : ['african', 'mixed', 'nilotic'].includes(people) ? ['bald', 'buzz', 'fade', 'fade', 'curls', 'crop', 'afro'] : ['crop', 'quiff', 'slick', 'swept', 'swept', 'buzz', 'bald']),
      heightCm: 172 + Math.floor(Math.random() * 30),
      build: round(0.2 + Math.random() * 0.65),
      clothes: { type, main, trousers: type === 'suit' ? main : any(CLOTH.slice(0, 5))[1], shirt: any(SHIRTS.slice(0, 4))[1], tie: any(TIES)[1], shoes: any(SHOES)[1], glasses: any(['none', 'none', 'none', 'round', 'square']) }
    };
  }

  /** The coach's looks as drawn, at an age. Same fields as lookOf(). */
  function coachLook(look, age) {
    const at = Math.floor(age);
    const now = natural(look, at, look.heightCm);
    const then = natural(look, look.bornLook == null ? at : look.bornLook, look.heightCm);
    const code = JSON.stringify(look);
    const spot = clamp(look.build, 0, 1) * (BUILDS.length - 1);
    const build = Object.fromEntries(BUILDS.map((name, i) => [name, round(Math.max(0, 1 - Math.abs(spot - i)))]));
    const frame = { frameBroad: 0.1, frameStrong: -0.3, frameWaist: 0.55, frameThick: 0.3, frameHips: -0.1 }; // an ordinary man's shoulders under the jacket
    build.plain = 0.38; // takes away the training that is in the other builds
    const metres = look.heightCm / 100;
    // The years add grey and take hair on top of what he started with.
    const grey = round(clamp(look.grey + now.grey - then.grey, 0, 1));
    return {
      ...now,
      age: at,
      key: `coach:${look.seed}|${GM.core.hash01(code)}${GM.core.hash01(`${code}.`)}|${at}`,
      skin: TONES[look.tone] || TONES[5],
      hair: look.hair,
      hairstyle: look.hairstyle,
      hairline: round(clamp(look.hairline + now.hairline - then.hairline, 0, 1)),
      grey,
      beard: { style: look.beard, amount: look.beard === 'none' ? 0 : 0.95 },
      beardGrey: round(clamp(grey * 1.15, 0, 1)),
      brows: look.brows,
      iris: look.iris,
      face: { ...now.face, ...look.genes },
      mood: { smile: look.smile || 0, focus: 0 },
      build,
      frame,
      heightCm: look.heightCm,
      weightKg: Math.round(BUILDS.reduce((s, name) => s + BMI[name] * build[name], 0) * metres * metres),
      headband: false,
      sleeve: false,
      gear: null,
      glasses: look.clothes.glasses === 'none' ? null : look.clothes.glasses
    };
  }

  const light = hex => [1, 3, 5].reduce((s, i, k) => s + parseInt(hex.slice(i, i + 2), 16) * [0.3, 0.59, 0.11][k], 0) / 255;

  /** His clothes in the colours of the club he works for. */
  function coachKit(look, teamId) {
    const [primary, secondary] = GM.data.TEAM_COLORS[teamId] || ['#2b3142', '#c9ced8'];
    const c = look.clothes;
    const dye = hex => ({ club: primary, club2: secondary }[hex] || hex);
    const shirt = dye(c.shirt);
    const seed = (GM.data.TEAM_SEED || []).find(t => t.id === teamId);
    const isAth = ['zip', 'polo', 'crew', 'track'].includes(c.type);
    const outfit = {
      type: c.type,
      main: dye(isAth ? (c.zip || 'club') : c.type === 'shirt' ? c.shirt : c.main),
      shirt,
      tie: c.tie === 'none' ? shirt : dye(c.tie),
      trousers: dye(c.type === 'suit' ? c.main : c.trousers),
      shoes: dye(c.shoes),
      open: c.tie === 'none' && c.type === 'suit'
    };
    const trim = Math.abs(light(primary) - light(secondary)) > 0.28 ? secondary : light(primary) > 0.55 ? '#14161c' : '#ffffff';
    if (isAth) Object.assign(outfit, { shirt: trim, tie: trim });
    // Staff wear the club's dark top: its colour is only in the zip and the badge.
    const accent = light(primary) > 0.2 ? primary : trim;
    const quiet = isAth && c.quiet;
    if (quiet) Object.assign(outfit, { main: c.main, shirt: c.main, tie: accent });
    // His own color, with the club's in the zip/trim and the badge where it shows.
    const own = isAth && !quiet && c.zip && c.zip !== 'club';
    const mark = own && [primary, secondary].find(hex => Math.abs(light(hex) - light(c.zip)) > 0.2) || (own && light(c.zip) > 0.55 ? '#14161c' : '#ffffff');
    if (own) Object.assign(outfit, { main: c.zip, shirt: c.zip, tie: mark });
    if (c.type === 'track' && !own && !quiet) Object.assign(outfit, { shirt: secondary, tie: trim });
    return { outfit, main: primary, trim: own ? mark : quiet ? accent : trim, short: seed ? seed.short : '' };
  }

  /** The user's coach as a person the menus can draw: GM.ui.portrait(GM.core.coachPerson()). */
  function coachPerson(state = GM.core.getState()) {
    const m = state.manager;
    return { isCoach: true, id: 'coach', name: m.name, look: m.look || defaultLook(), age: m.age || 44, teamId: state.job?.status === 'fired' ? null : state.userTeamId };
  }

  /** The look of anyone the menus can draw, player or coach. */
  const appearanceOf = (p, age) => (p.isCoach ? coachLook(p.look, age == null ? p.age : age) : GM.core.lookOf(p, age));

  Object.assign(GM.core, { appearanceOf, coachLook, coachKit, coachPerson, lookFrom, defaultLook, randomLook });
  GM.data = GM.data || {};
  GM.data.COACH = { TONES, HAIR, STYLES, BEARDS, IRIS, FACE, OUTFITS, CLOTH, SHIRTS, TIES, SHOES, GLASSES, FACES };
})(window.GM = window.GM || {});
