(function (GM) {
  'use strict';

  const BUCKETS = ['shooting', 'technical', 'physical', 'iq'];
  const TRAITS = ['professionalism', 'ambition', 'loyalty', 'temperament', 'determination', 'leadership', 'consistency'];
  const INTERVIEWS_PER_SEASON = 10;
  const HUMAN_SHARE = 0.4;

  const TOPICS = {
    work: { label: 'Work habits', traits: ['professionalism', 'determination'] },
    pressure: { label: 'Handling pressure', traits: ['temperament', 'consistency'] },
    team: { label: 'Role in a team', traits: ['leadership', 'loyalty', 'ambition'] },
    past: { label: 'The road here', traits: [] }
  };

  const QUOTES = {
    professionalism: ['"I lift when the coach is watching. That is honest."', '"I follow the plan the staff give me."', '"I am first in and last out. That is not a slogan, ask the janitor."'],
    determination: ['"If it is not going my way, I move on to the next thing."', '"I have good days and bad days with the grind."', '"Tell me I cannot do something and come back in a month."'],
    temperament: ['"Refs get in my head. I am working on it."', '"I get heated, but I come back down."', '"Nothing on a court has ever felt as heavy as home did."'],
    consistency: ['"When I am hot nobody can guard me. When I am not, well."', '"I have been steadier this year."', '"Coach says he can write my box score before the game."'],
    leadership: ['"I would rather let the older guys talk."', '"I speak up when it matters."', '"I ran the huddle as a freshman. Somebody had to."'],
    loyalty: ['"This is a business. I look after me first."', '"I will see how it goes."', '"Whoever drafts me gets everything, for as long as they want me."'],
    ambition: ['"I just want to stick in the league."', '"I want to start one day."', '"I want my number in the rafters."']
  };

  const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));

  function gauss() {
    const u = Math.max(1e-9, Math.random());
    return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * Math.random());
  }

  function hash01(text) {
    let h = 2166136261;
    for (let i = 0; i < text.length; i++) h = Math.imul(h ^ text.charCodeAt(i), 16777619) >>> 0;
    h = Math.imul(h ^ (h >>> 15), 2246822507) >>> 0;
    return ((h ^ (h >>> 13)) >>> 0) / 4294967296;
  }

  // Every career has its own run of weak years, normal years and golden generations.
  function classStrength(state) {
    if (!state || !state.teams) return 0;
    const salt = state.teams.map(t => (t.gm && t.gm.name) || '').join('|');
    const year = state.year || GM.data.FIRST_YEAR;
    return (hash01(`${salt}:${year}`) + hash01(`${year}:${salt}`) - 1) * 2;
  }

  function human() {
    return GM.bridge && GM.bridge.humanModel ? GM.bridge.humanModel() : { weight: 0 };
  }

  // A share of prospects inherit the habits of a real person (from play and Study Forge) in place of the flat average.
  function rollPersonality(existing) {
    const h = human();
    const led = h.weight > 0 && Math.random() < HUMAN_SHARE;
    const lean = led ? {
      professionalism: (h.depth + h.consistency) / 2,
      determination: h.learning,
      temperament: h.stamina,
      consistency: h.consistency,
      ambition: h.boldness
    } : {};
    const out = Object.assign({}, existing);
    TRAITS.forEach(key => {
      if (Number.isFinite(out[key])) return;
      const centre = 10.5 + (lean[key] == null ? 0 : (lean[key] - 0.5) * 14 * h.weight);
      out[key] = clamp(Math.round(centre + gauss() * (lean[key] == null ? 3.6 : 2.4)), 1, 20);
    });
    return { personality: out, humanLed: led };
  }

  function mediaStyle(p) {
    if (p.temperament <= 5) return p.ambition >= 12 ? 'Confrontational' : 'Volatile';
    if (p.temperament >= 14 && p.professionalism >= 12) return 'Level-headed';
    if (p.leadership >= 14) return 'Media-friendly';
    if (p.ambition >= 15) return 'Outspoken';
    if (p.leadership <= 6) return 'Reserved';
    return p.loyalty <= 6 ? 'Evasive' : 'Unflappable';
  }

  function personalityLabel(player) {
    if (GM.core.personalityLabel) return GM.core.personalityLabel(player);
    const p = player.personality;
    if (p.professionalism >= 17 && p.determination >= 15) return 'Model Pro';
    if (p.professionalism >= 14) return 'Professional';
    if (p.determination >= 16) return 'Driven';
    if (p.ambition >= 16) return 'Ambitious';
    if (p.leadership >= 16) return 'Born Leader';
    if (p.professionalism <= 5) return 'Casual';
    if (p.temperament <= 5) return 'Hot-headed';
    if (p.consistency <= 5) return 'Streaky';
    return 'Balanced';
  }

  function rollGrowth(personality) {
    const roll = Math.random();
    const curve = roll < 0.22 ? 'early' : roll < 0.8 ? 'steady' : 'late';
    const peakAge = curve === 'early' ? 24 : curve === 'steady' ? 27 : 29;
    const drive = (personality.professionalism * 0.6 + personality.determination * 0.4) / 20;
    // growth is a multiplier where 1 is normal. Weekly training reads it too.
    return { curve, peakAge, growth: Number(clamp(0.45 + drive * 1.1 + gauss() * 0.12, 0.6, 1.5).toFixed(2)) };
  }

  function matrixLean(player) {
    try {
      const fw = GM.neural.runNet({ channel: 'creation', ovr: player.overall, age: player.age });
      const mean = fw.gmGated.reduce((a, b) => a + b, 0) / fw.gmGated.length;
      return fw.gmGated.map(v => (v - mean) * 12);
    } catch (err) {
      return [0, 0, 0, 0, 0, 0];
    }
  }

  function rollRatings(player, baseOvr, nation, strength) {
    const weights = GM.data.ARCHETYPES[player.archetype].weights;
    const lean = matrixLean(player);
    BUCKETS.forEach((key, i) => {
      const role = (weights[key] - 0.25) * 34;
      const academy = nation.lean === key ? 2 : 0;
      player.buckets[key] = Math.round(clamp(baseOvr - 2 + role + academy + lean[i] + strength + gauss() * 3.4, 48, 96));
    });
    player.overall = GM.core.computeOverall(player.buckets, player.archetype);
    // Most prospects have a modest ceiling, a few have a high one, and about 1 in 50 is generational.
    let headroom = 3 - Math.log(Math.max(1e-6, Math.random())) * 4.5 + strength * 1.6 + (nation.youth - 0.65) * 4 + lean[4] * 0.4;
    if (Math.random() < 0.02 + Math.max(0, strength) * 0.02) headroom += 10;
    player.pa = Math.round(clamp(player.overall + Math.max(1, headroom), player.overall, 99));
  }

  function shapeProspect(player, { baseOvr = 74, state = null } = {}) {
    const nation = GM.data.NEWGEN_NATIONS[player.nationality] || GM.data.NEWGEN_NATIONS.USA;
    rollRatings(player, baseOvr, nation, classStrength(state));
    describe(player);
    player.peakOverall = player.overall;
    player.peakAge = player.newgen.peakAge;
    return player;
  }

  function describe(player) {
    const rolled = rollPersonality(player.personality);
    player.personality = rolled.personality;
    player.newgen = {
      ver: 1,
      media: mediaStyle(rolled.personality),
      ...rollGrowth(rolled.personality),
      humanLed: rolled.humanLed,
      known: []
    };
  }

  // Prospects from older saves keep their name and ratings and only gain a character.
  function ensureProspects(state) {
    (state.draftClass || []).forEach(p => {
      if (p.newgen) return;
      describe(p);
    });
  }

  // Yearly growth in rating points. Players without a generated background keep the old 65% chance of one point.
  function yearlyGrowth(player) {
    if (!player.newgen) return Math.random() < 0.65 ? 1 : 0;
    const young = player.age <= 21 ? 1.25 : 1;
    return clamp(Math.floor(player.newgen.growth * young + Math.random()), 0, 3);
  }

  function interviewBudget(state) {
    if (!state.prospectInterviews || state.prospectInterviews.season !== state.season) {
      state.prospectInterviews = { season: state.season, used: 0 };
    }
    return INTERVIEWS_PER_SEASON - state.prospectInterviews.used;
  }

  function interviewProspect(playerId, topic) {
    const state = GM.core.getState();
    const player = state.draftClass.find(p => p.id === playerId);
    const spec = TOPICS[topic];
    if (!player || !player.newgen || !spec) return { ok: false, message: 'That prospect is not available to interview.' };
    if (player.newgen.known.includes(topic)) return { ok: false, message: `You already asked ${player.name} about that.` };
    if (interviewBudget(state) <= 0) return { ok: false, message: 'No interview slots left this season.' };
    state.prospectInterviews.used += 1;
    player.newgen.known.push(topic);
    player.scoutKnowledge = Math.min(100, (player.scoutKnowledge || 0) + 8);
    if (topic === 'past') {
      GM.core.saveState();
      return { ok: true, quote: `"${GM.story.quote(player)}"`, left: interviewBudget(state) };
    }
    const trait = spec.traits.slice().sort((a, b) => Math.abs(player.personality[b] - 10.5) - Math.abs(player.personality[a] - 10.5))[0];
    const value = player.personality[trait];
    GM.core.saveState();
    return { ok: true, quote: QUOTES[trait][value <= 7 ? 0 : value <= 13 ? 1 : 2], left: interviewBudget(state) };
  }

  function traitWord(value) {
    if (value >= 17) return 'Outstanding';
    if (value >= 13) return 'Good';
    if (value >= 8) return 'Average';
    if (value >= 5) return 'Poor';
    return 'Very poor';
  }

  /** Whether the questions about character have all been asked. */
  const readFully = player => Object.keys(TOPICS).every(id => !TOPICS[id].traits.length || player.newgen.known.includes(id));

  function knownTraits(player) {
    if (!player.newgen) return [];
    return player.newgen.known.flatMap(topic => TOPICS[topic].traits.map(t => ({ trait: t, word: traitWord(player.personality[t]) })));
  }

  // The preview is the lead scout's opinion, so a weak scout can misjudge the class.
  function classPreview(state) {
    const list = (state.draftClass || []).filter(p => p.arc);
    if (!list.length) return null;
    const ut = GM.core.getUserTeam();
    const seen = GM.draftClass.boardOrder({ ...state, draft: null }, list);
    // The class grade follows the opening media ranking, so it does not swing as your own scouts learn more.
    const top = GM.core.avg([...list].sort((a, b) => a.draft.openRank - b.draft.openRank).slice(0, 10).map(p => p.pa));
    const grade = top >= 86.3 ? 'Golden generation' : top >= 85.2 ? 'Strong class' : top >= 84.2 ? 'Decent class' : 'Thin class';
    const byPos = {};
    seen.slice(0, 12).forEach(p => { byPos[p.pos] = (byPos[p.pos] || 0) + 1; });
    const deep = Object.keys(byPos).sort((x, y) => byPos[y] - byPos[x])[0];
    return { grade, deep, standout: seen[0], scout: GM.staff.voice(ut, 'scoutLead').name };
  }

  GM.newgen = {
    TOPICS,
    TRAITS,
    INTERVIEWS_PER_SEASON,
    classStrength,
    shapeProspect,
    ensureProspects,
    personalityLabel,
    yearlyGrowth,
    interviewBudget,
    interviewProspect,
    knownTraits,
    readFully,
    classPreview
  };
})(window.GM = window.GM || {});
