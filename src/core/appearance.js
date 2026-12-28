(function (GM) {
  'use strict';

  GM.core = GM.core || {};

  /**
   * What a player looks like at any age. This is the only place that decides it: the menus, the draft and the match
   * all read lookOf(p). Everything comes from the player's id, country, position, size and age, so a player keeps his
   * own face for life while his body fills out, his beard comes in, and lines, grey hair and a thinner hairline follow.
   */

  const SKIN = ['#4b3127', '#684434', '#8a5d47', '#a87354', '#c58e6b', '#dca986', '#e8bd9e'];
  // Odds of each SKIN tone, darkest first.
  const TONES = {
    nilotic: [0.7, 0.3],
    african: [0.16, 0.4, 0.31, 0.13],
    mixed: [0, 0, 0.25, 0.45, 0.3],
    asian: [0, 0, 0, 0, 0.35, 0.65],
    european: [0, 0, 0, 0, 0.12, 0.45, 0.43]
  };
  // Odds of each background among a country's professional players.
  const NATIONS = {
    USA: { african: 0.72, mixed: 0.11, european: 0.17 },
    CAN: { african: 0.52, mixed: 0.15, european: 0.33 },
    FRA: { african: 0.66, mixed: 0.12, european: 0.22 },
    GER: { african: 0.28, mixed: 0.16, european: 0.56 },
    ESP: { african: 0.16, mixed: 0.12, european: 0.72 },
    SRB: { mixed: 0.03, european: 0.97 },
    GRE: { african: 0.12, mixed: 0.04, european: 0.84 },
    AUS: { african: 0.22, mixed: 0.18, european: 0.6 },
    JPN: { asian: 0.84, mixed: 0.16 },
    BRA: { african: 0.36, mixed: 0.36, european: 0.28 },
    NGA: { african: 1 },
    SSD: { nilotic: 1 }
  };
  const FACES = {
    nilotic: { african: 1, caucasian: 0, asian: 0 },
    african: { african: 0.88, caucasian: 0.12, asian: 0 },
    mixed: { african: 0.5, caucasian: 0.5, asian: 0 },
    asian: { african: 0, caucasian: 0.18, asian: 0.82 },
    european: { african: 0, caucasian: 1, asian: 0 }
  };
  const BLACK_HAIR = ['#14100e', '#1d1512', '#0d0b0a', '#2a1b12'];
  const FAIR_HAIR = ['#2a1b12', '#3b281b', '#4a2f1b', '#6b4a2c', '#8f6a3f', '#b08d57', '#7a3f1f'];
  const TIGHT_CUTS = [['fade', 24], ['buzz', 16], ['hightop', 9], ['afro', 9], ['curls', 14], ['dreads', 13], ['braids', 13]];
  const LOOSE_CUTS = [['swept', 16], ['slick', 10], ['quiff', 18], ['crop', 24], ['buzz', 11], ['fade', 11], ['curls', 10]];
  const BEARDS = [['none', 18], ['stubble', 27], ['goatee', 15], ['short', 24], ['full', 16]];
  const IRIS = [['brown', 46], ['lightbrown', 16], ['blue', 18], ['green', 9], ['grey', 11]];
  // One era per haircut, so a man does not wear the same hair for twenty years.
  const ERAS = [23, 28, 33];

  // The face genes, in the order of scripts/player-models/genes.json. The number is how far each may stray.
  const GENES = {
    round: 0.7, square: 0.7, taper: 0.7, diamond: 0.5, headWidth: 0.8, headHeight: 0.8, headDepth: 0.7, fat: 0.6,
    foreheadHeight: 0.8, foreheadSlope: 0.8, temples: 0.7, browHeight: 0.8, browRidge: 0.9, browAngle: 0.8,
    eyeSize: 0.8, eyeSpacing: 0.8, eyeOpen: 0.7, eyeTilt: 0.9, eyeFold: 0.8, eyeDepth: 0.8,
    noseWidth: 0.9, noseLength: 0.9, noseDepth: 0.8, noseBridge: 0.9, noseCurve: 0.9, noseTip: 0.8, noseBulb: 0.8, nostrils: 0.8,
    mouthWidth: 0.9, mouthHeight: 0.6, lipUpper: 0.8, lipLower: 0.8, mouthCorners: 0.7,
    jawWidth: 0.9, chinHeight: 0.8, chinForward: 0.8, chinCleft: 0.6, cheekBones: 0.9, cheeks: 0.8,
    earSize: 0.8, earOut: 0.9, neckWidth: 0.6, crookedNose: 0.5, crookedJaw: 0.4, crookedBrow: 0.5
  };
  const SIZE_BY_POS = { PG: 0.08, SG: 0.24, SF: 0.45, PF: 0.72, C: 0.94 };
  const BMI = { slight: 22, guard: 23.7, wing: 24.8, big: 26.8, heavy: 29 };

  // How far the features and the skin have aged, by the age he looks. Slow through a whole career, quicker after 40.
  const OLD = [[25, 0], [30, 0.2], [35, 0.4], [40, 0.7], [46, 1.1], [52, 1.3]];
  const LINES = [[22, 0], [27, 0.12], [30, 0.27], [35, 0.42], [40, 0.62], [46, 0.88], [52, 1]];

  const clamp = (v, lo = 0, hi = 1) => Math.max(lo, Math.min(hi, v));
  const ease = (a, b, x) => { const t = clamp((x - a) / (b - a)); return t * t * (3 - 2 * t); };
  /** Reads a value off a list of [age, value] points. */
  const along = (points, age) => {
    const i = points.findIndex(([a]) => age < a);
    if (i < 1) return points[i < 0 ? points.length - 1 : 0][1];
    const [[a, from], [b, to]] = [points[i - 1], points[i]];
    return from + (to - from) * (age - a) / (b - a);
  };
  const round = v => Math.round(v * 1000) / 1000;

  /** A fixed random number from 0 to 1 for one trait of one player. */
  const roll = (p, trait) => GM.core.hash01(`${p.id}:look:${trait}`);

  /** Picks from [value, odds] pairs or an { value: odds } object. */
  function pick(options, at) {
    const list = Array.isArray(options) ? options : Object.entries(options);
    let left = at * list.reduce((s, [, w]) => s + w, 0);
    for (const [value, w] of list) if ((left -= w) < 0) return value;
    return list[list.length - 1][0];
  }

  function blend(a, b, t) {
    const part = (hex, i) => parseInt(hex.slice(i, i + 2), 16);
    return `#${[1, 3, 5].map(i => Math.round(part(a, i) + (part(b, i) - part(a, i)) * t).toString(16).padStart(2, '0')).join('')}`;
  }

  function hairAt(p, age, tight, hairline) {
    let cut = null;
    for (let era = 0; era <= ERAS.length && (!era || age >= ERAS[era - 1]); era++) {
      if (cut && roll(p, `keepcut${era}`) < 0.5) continue;
      cut = pick(tight ? TIGHT_CUTS : LOOSE_CUTS, roll(p, `cut${era}`));
      if (roll(p, `shaved${era}`) < 0.01 + era * 0.025) return 'bald'; // once he shaves it off, it stays off
    }
    // A thinning man cuts it short, then shaves it off.
    if (hairline > 0.72) return 'bald';
    if (hairline > 0.42 && !['bald', 'buzz', 'fade', 'crop'].includes(cut)) return 'buzz';
    return cut;
  }

  function beardAt(p, age) {
    const starts = 17.5 + roll(p, 'beardstart') * 5;
    const grown = ease(starts, starts + 5, age);
    let style = null;
    for (let era = 0; era <= ERAS.length && (!era || age >= ERAS[era - 1]); era++) {
      if (style && roll(p, `keepbeard${era}`) < 0.55) continue;
      style = pick(BEARDS, clamp(roll(p, `beard${era}`) + (era - 1) * 0.07, 0, 0.999));
    }
    if (grown < 0.12) return { style: 'none', amount: 0 };
    if (grown < 0.75 && (style === 'full' || style === 'short')) style = roll(p, 'youngbeard') < 0.5 ? 'goatee' : 'stubble';
    return { style, amount: style === 'none' ? 0 : round(grown * (0.7 + roll(p, 'beardthick') * 0.3)) };
  }

  /** How much of each body type he is. Rookies are slight; the mid-twenties fill them out; late careers add weight. */
  function buildAt(p, age) {
    const physical = (p.buckets && p.buckets.physical) || 75;
    const height = ((p.heightCm || 200) - 200) / 60;
    const homePos = p.bornPos || p.pos;
    const size = clamp((SIZE_BY_POS[homePos] == null ? 0.45 : SIZE_BY_POS[homePos]) + height * 0.4 + (roll(p, 'frame') - 0.5) * 0.4 + (physical - 76) / 130);
    const mix = { slight: 0, guard: Math.max(0, 1 - size * 2), wing: 1 - Math.abs(size * 2 - 1), big: Math.max(0, size * 2 - 1), heavy: 0 };
    const raw = (1 - ease(18, 25.5, age)) * (0.55 + roll(p, 'latebody') * 0.4);
    const older = ease(29, 41, age) * (0.15 + roll(p, 'weight') * 0.4) + Math.max(0, size - 0.8) * roll(p, 'heavy') * ease(20, 27, age);
    ['guard', 'wing', 'big'].forEach(k => { mix[k] *= (1 - raw) * (1 - older); });
    mix.slight = raw * (1 - older);
    mix.heavy = older;
    return mix;
  }

  // Four kinds of body. Lanky is all arms and legs, normal is a trained man, buff is wide shoulders and big arms, and stocky is
  // short in the leg and thick through the chest. `cut` is how clearly the muscles and tendons show.
  const PHYSIQUES = {
    lanky: { long: 0.55, thick: -0.6, broad: -0.15, strong: -0.3, waist: -0.35, hips: -0.5, cut: 0.8, score: ({ tall, power }) => -0.1 + 0.55 * tall - 0.8 * power },
    normal: { long: 0.1, thick: -0.15, broad: -0.1, strong: 0.05, waist: -0.25, hips: -0.35, cut: 0.85, score: () => 0.7 },
    buff: { long: 0, thick: 0.2, broad: 0.4, strong: 0.7, waist: -0.15, hips: -0.2, cut: 1.05, score: ({ tall, power }) => 0.05 + 0.1 * tall + 0.95 * power },
    stocky: { long: -0.55, thick: 0.35, broad: 0.1, strong: 0.1, waist: 0.3, hips: 0.15, cut: 0.7, score: ({ tall, power }) => -0.8 - 0.95 * tall + 0.35 * power }
  };

  /**
   * The frame he was born with and what he made of it: one of the bodies above, or somewhere on the way between two as he gains
   * muscle, with a little of his own on top. Teenagers are lanky first and fill out by their mid-twenties. From -1.3 to 1.3 each.
   */
  function frameOf(p, age) {
    const way = trait => (roll(p, `${trait}a`) + roll(p, `${trait}b`)) - 1;
    const him = { tall: clamp(((p.heightCm || 200) - 200) / 14, -1.6, 1.8), power: (((p.buckets && p.buckets.physical) || 75) - 76) / 16 };
    const grown = 0.4 + 0.6 * ease(18, 25, age), late = ease(30, 40, age);
    // His own luck is part of each score, so a body changes slowly with his strength instead of from one day to the next.
    const luck = k => -Math.log(-Math.log(clamp(roll(p, `body${k}`), 0.001, 0.999)));
    const share = {};
    Object.entries(PHYSIQUES).forEach(([k, b]) => { share[k] = Math.exp((b.score(him) + luck(k) * 0.85) / 0.22); });
    const all = Object.values(share).reduce((a, b) => a + b, 0);
    Object.keys(share).forEach(k => { share[k] = (share[k] / all) * grown + (k === 'lanky' ? 1 - grown : 0); });
    const of = part => Object.entries(PHYSIQUES).reduce((sum, [k, b]) => sum + b[part] * share[k], 0);
    const keep = v => round(clamp(v, -1.3, 1.3));
    return {
      type: Object.keys(share).reduce((a, b) => (share[b] > share[a] ? b : a)),
      cut: round(clamp(of('cut') + him.power * 0.1 - late * 0.3, 0.6, 1.5)),
      shape: {
        frameLong: keep(of('long') + him.tall * 0.2 + way('long') * 0.35),
        frameThick: keep(of('thick') + way('thick') * 0.18),
        frameBroad: keep(of('broad') + way('broad') * 0.25),
        frameStrong: keep(of('strong') + him.power * 0.1 + way('strong') * 0.2),
        frameWaist: keep(of('waist') + way('waist') * 0.25 + late * roll(p, 'weight') * 0.6),
        frameHips: keep(of('hips') + way('hips') * 0.25)
      }
    };
  }

  // What a man wears besides his kit, as in the NBA and in 2K: the same things every night, because players are creatures of
  // habit. The unity match and the menus both draw from this list.
  const GEAR = {
    band: [['none', 0], ['terry', 58], ['slim', 24], ['tied', 18]],
    arm: [['none', 56], ['full', 21], ['half', 13], ['pad', 6], ['forearm', 4]],
    offArm: [['none', 84], ['full', 7], ['half', 5], ['pad', 4]],
    wrist: [['none', 62], ['shooting', 10], ['other', 14], ['both', 14]],
    leg: [['none', 48], ['tights', 19], ['capri', 10], ['calf', 8], ['knee', 10], ['kneepad', 5]],
    tint: [['white', 38], ['black', 36], ['team', 26]]
  };

  /** Where a player comes from shows in what the player puts on: src/data/storyData.js multiplies these chances. */
  const leaning = (list, likes) => (likes ? list.map(([name, w]) => [name, w * (likes[name] || 1)]) : list);

  function gearOf(p, age, headband, lefty) {
    const past = (!p.isCoach && p.buckets && GM.story && GM.story.gear && GM.story.gear(p)) || {};
    const r = trait => roll(p, `gear:${trait}`);
    const near = pick(leaning(GEAR.arm, past.arm), r('arm'));
    // A full sleeve on both arms is common; two different sleeves are not.
    const far = near === 'none' ? pick(GEAR.offArm, r('offArm') * 0.93) : r('offArm') < 0.24 ? near : 'none';
    const wrist = pick(leaning(GEAR.wrist, past.wrist), r('wrist'));
    // Knees start to need help around thirty.
    const sore = ease(28, 35, age) * 0.4;
    const leg = r('sore') < sore ? pick([['knee', 6], ['kneepad', 2], ['tights', 2]], r('leg')) : pick(leaning(GEAR.leg, past.leg), r('leg'));
    const other = ['tights', 'capri', 'calf'].includes(leg) && r('legs') < 0.72 ? leg : ['knee', 'kneepad'].includes(leg) && r('legs') < 0.2 ? leg : 'none';
    const [near2, far2] = [wrist === 'shooting' || wrist === 'both' ? 'band' : 'none', wrist === 'other' || wrist === 'both' ? 'band' : 'none'];
    const left = r('side') < 0.5;
    return {
      band: headband ? pick(leaning(GEAR.band, past.band), r('band')) : 'none',
      armL: lefty ? near : far, armR: lefty ? far : near,
      wristL: lefty ? near2 : far2, wristR: lefty ? far2 : near2,
      legL: left ? leg : other, legR: left ? other : leg,
      tint: pick(leaning(GEAR.tint, past.tint), r('tint')), legTint: pick([['black', 52], ['white', 32], ['team', 16]], r('legTint'))
    };
  }

  const memo = new Map();

  /** Which of the face families someone belongs to: given, or drawn from their country. */
  const peopleOf = p => p.people || pick(NATIONS[p.nationality] || NATIONS.USA, roll(p, 'people'));

  /** The player's look now, or at another age. Plain data with no drawing in it. */
  function lookOf(p, at = p.age) {
    const age = Math.floor(at == null ? 24 : at);
    const physical = Math.round(((p.buckets && p.buckets.physical) || 75) / 4) * 4;
    const cg = p.customGear ? JSON.stringify(p.customGear) : '';
    const key = `${p.id}|${age}|${p.people || p.nationality}|${p.bornPos || p.pos}|${p.heightCm}|${physical}|${p.number}|${p.shoes || ''}|${p.years || ''}|${cg}`;
    if (memo.has(key)) return memo.get(key);

    const r = trait => roll(p, trait);
    const people = peopleOf(p);
    const tone = Number(pick(TONES[people].map((w, i) => [i, w]), r('tone')));
    const shift = r('shade') - 0.5;
    const next = SKIN[clamp(tone + (shift > 0 ? 1 : -1), 0, SKIN.length - 1)];
    const tight = people !== 'european' && people !== 'asian';

    // Some men look older than they are, some younger.
    const seen = age <= 24 ? age : age + (r('wear') - 0.45) * 5 * ease(24, 32, age);
    const wear = along(OLD, seen);
    const hairline = clamp(Math.pow(r('bald'), 1.7) * 1.25 * ease(22 + r('baldstart') * 7, 46, age));
    // The first grey hairs come between 35 and 49, a few at a time. A coach's body ages slowly here, but his hair goes by his real age.
    const greyFrom = 35 + r('grey') * 14;
    const greyAge = p.years || age;
    const greySlow = p.years ? 22 : 16;
    const style = hairAt(p, age, tight, hairline);
    const face = {};
    Object.entries(GENES).forEach(([gene, reach]) => {
      const spread = (r(`${gene}a`) + r(`${gene}b`) + r(`${gene}c`)) / 1.5 - 1;
      face[gene] = round(clamp(spread * 1.7 * reach, -1.15, 1.15));
    });
    face.browAngle = round(face.browAngle + 0.45); // the base head frowns
    // Tall in every way at once gives a head that ends in a point.
    const UPWARDS = { headHeight: 1, foreheadHeight: 1, foreheadSlope: 0.6 };
    const tall = Object.entries(UPWARDS).reduce((sum, [k, w]) => sum + Math.max(0, face[k]) * w, 0);
    if (tall > 0.7) Object.keys(UPWARDS).forEach(k => { if (face[k] > 0) face[k] = round((face[k] * 0.7) / tall); });
    const build = buildAt(p, age);
    Object.keys(build).forEach(k => { build[k] = round(build[k]); });
    const metres = (p.heightCm || 200) / 100;
    const { type: physique, cut, shape: frame } = frameOf(p, age);
    const bmi = Object.entries(build).reduce((s, [k, w]) => s + BMI[k] * w, 0) / Object.values(build).reduce((a, b) => a + b, 0)
      + frame.frameThick * 1.7 + frame.frameStrong + frame.frameWaist * 0.6 + frame.frameHips * 0.4 - frame.frameLong * 0.5;

    const look = {
      key,
      age,
      skin: blend(SKIN[tone], next, Math.abs(shift) * 0.8),
      ancestry: FACES[people],
      hair: people === 'european' ? pick([[FAIR_HAIR[0], 20], [FAIR_HAIR[1], 24], [FAIR_HAIR[2], 20], [FAIR_HAIR[3], 14], [FAIR_HAIR[4], 9], [FAIR_HAIR[5], 8], [FAIR_HAIR[6], 5]], r('haircolour')) : BLACK_HAIR[Math.floor(r('haircolour') * BLACK_HAIR.length)],
      hairstyle: style,
      tight,
      hairline: round(hairline),
      grey: round(clamp((greyAge - greyFrom) / greySlow) * 0.9),
      beard: beardAt(p, age),
      beardGrey: round(clamp((greyAge - greyFrom + 1) / (greySlow - 2))),
      // Hair on the forearms and shins. Some men have next to none.
      fuzz: round(((people === 'asian' ? 0.15 : people === 'european' ? 0.4 : 0.28) + r('fuzz') * 0.5) * ease(16, 22, age)),
      brows: Math.floor(r('brows') * 6),
      iris: people === 'european' ? pick(IRIS, r('iris')) : r('iris') < 0.95 ? 'brown' : 'lightbrown',
      face,
      mood: { smile: round(Math.max(0, r('smile') - 0.45) * 1.3), focus: round(Math.max(0, r('focus') - 0.6)) },
      // 0 to 1. `child` is the boy left in a rookie's face, `old` the change of features, `lines` the skin.
      child: round((1 - ease(17.5, 25, age)) * 0.62),
      old: round(along(OLD, seen)),
      lines: round(along(LINES, seen)),
      // Every man ages his own way: tired eyes, a heavier jaw, thinner cheeks.
      aged: { bags: round(wear * (0.35 + r('bags') * 0.75)), jowls: round(wear * Math.max(0, r('jowls') * 1.3 - 0.3)), hollow: round(wear * Math.max(0, r('hollow') * 1.3 - 0.3)) },
      build,
      frame,
      physique,
      cut,
      heightCm: p.heightCm || 200,
      weightKg: Math.round(bmi * metres * metres),
      headband: r('headband') < 0.17,
      lefty: r('lefty') < 0.125,
      number: p.number == null ? Math.floor(r('number') * 56) : p.number
    };
    look.gear = gearOf(p, age, look.headband, look.lefty);
    if (p.customGear) {
      const g = p.customGear;
      if (g.band) {
        look.headband = g.band !== 'none';
        look.gear.band = g.band;
      }
      if (g.arms === 'none') { look.gear.armL = 'none'; look.gear.armR = 'none'; }
      else if (g.arms === 'left') { look.gear.armL = 'full'; look.gear.armR = 'none'; }
      else if (g.arms === 'right') { look.gear.armL = 'none'; look.gear.armR = 'full'; }
      else if (g.arms === 'both') { look.gear.armL = 'full'; look.gear.armR = 'full'; }
      if (g.legs === 'none') { look.gear.legL = 'none'; look.gear.legR = 'none'; }
      else if (g.legs === 'tights') { look.gear.legL = 'tights'; look.gear.legR = 'tights'; }
      else if (g.legs === 'knee') { look.gear.legL = 'knee'; look.gear.legR = 'knee'; }
      if (g.wrist === 'none') { look.gear.wristL = 'none'; look.gear.wristR = 'none'; }
      else if (g.wrist === 'both') { look.gear.wristL = 'band'; look.gear.wristR = 'band'; }
      else if (g.wrist === 'left') { look.gear.wristL = 'band'; look.gear.wristR = 'none'; }
      else if (g.wrist === 'right') { look.gear.wristL = 'none'; look.gear.wristR = 'band'; }
      if (g.tint) look.gear.tint = look.gear.legTint = g.tint;
      if (g.shoe) look.shoeOverride = g.shoe;
    }
    look.sleeve = look.gear.armL === 'full' || look.gear.armR === 'full';
    look.shoe = GM.shoes && !p.isCoach ? GM.shoes.worn(p) : null;
    // Socks pulled up to the calf, where nothing else is on the leg.
    if (look.shoe && look.shoe.tall && look.gear.legL === 'none' && look.gear.legR === 'none') {
      look.gear.legL = look.gear.legR = 'sock';
      look.gear.legTint = look.shoe.sock;
    }
    if (memo.size > 1500) memo.clear();
    memo.set(key, look);
    return look;
  }

  /** Gives everyone a shirt number nobody else at the club wears. The man who was there first keeps his. */
  function ensureNumbers(state) {
    const clubs = new Map();
    (state.players || []).forEach(p => {
      if (!p.teamId) return;
      if (!clubs.has(p.teamId)) clubs.set(p.teamId, []);
      clubs.get(p.teamId).push(p);
    });
    clubs.forEach((squad, teamId) => {
      const taken = new Set();
      const settle = p => {
        let n = p.number == null ? Math.floor(roll(p, 'number') * 56) : p.number;
        for (let i = 0; taken.has(n); i++) n = Math.floor(roll(p, `number${teamId}${i}`) * (i < 40 ? 56 : 100));
        taken.add(n);
        p.number = n;
        p.numberTeam = teamId;
      };
      const settled = p => p.number != null && p.numberTeam === teamId;
      squad.filter(settled).forEach(settle);
      squad.filter(p => !settled(p)).forEach(settle);
    });
    [...(state.worldProPlayers || []), ...(state.draftClass || [])].forEach(p => {
      if (p.number == null) p.number = Math.floor(roll(p, 'number') * 56);
    });
  }

  /** Weight as shown on screen, in pounds and kilograms. */
  function formatWeight(kg) {
    return `${Math.round(kg * 2.20462)} lb (${Math.round(kg)} kg)`;
  }

  Object.assign(GM.core, { lookOf, peopleOf, ensureNumbers, formatWeight });
})(window.GM = window.GM || {});
