(function (GM) {
  'use strict';

  GM.core = GM.core || {};

  function computeOverall(buckets, archName = 'Shot Creator') {
    const { ARCHETYPES } = GM.data;
    const { clamp } = GM.core;
    const arch = ARCHETYPES[archName] || ARCHETYPES['Shot Creator'];
    const w = arch.weights;
    const val =
      (buckets.shooting || 70) * w.shooting +
      (buckets.technical || 70) * w.technical +
      (buckets.physical || 70) * w.physical +
      (buckets.iq || 70) * w.iq;
    return Math.round(clamp(val, 55, 99));
  }

  // How often each archetype turns up at a position. A center who plays like a point guard is rare, not one in five.
  const POSITION_ARCHETYPES = {
    PG: { 'Floor General': 48, 'Shot Creator': 38, '3&D Wing': 12, 'Rim Runner': 2 },
    SG: { 'Shot Creator': 46, '3&D Wing': 38, 'Floor General': 14, 'Rim Runner': 2 },
    SF: { '3&D Wing': 48, 'Shot Creator': 30, 'Rim Runner': 12, 'Two-Way Anchor': 5, 'Floor General': 5 },
    PF: { 'Rim Runner': 32, 'Two-Way Anchor': 32, '3&D Wing': 24, 'Shot Creator': 12 },
    C: { 'Two-Way Anchor': 52, 'Rim Runner': 42, 'Shot Creator': 4, 'Floor General': 2 }
  };

  function archetypeFor(pos) {
    const odds = Object.entries(POSITION_ARCHETYPES[pos] || POSITION_ARCHETYPES.SF);
    let roll = Math.random() * 100;
    return (odds.find(([, share]) => (roll -= share) < 0) || odds[0])[0];
  }

  function createPlayer({
    teamId,
    league = 'NBA',
    pos = 'PG',
    archetype = 'Shot Creator',
    age = 24,
    baseOvr = 78,
    nationality = 'USA',
    isProspect = false,
    teammates = []
  }) {
    const { nextId, clamp, randName, sampleHeightCm } = GM.core;

    const buckets = {
      shooting: clamp(baseOvr + Math.round((Math.random() - 0.5) * 14), 55, 98),
      technical: clamp(baseOvr + Math.round((Math.random() - 0.5) * 14), 55, 98),
      physical: clamp(baseOvr + Math.round((Math.random() - 0.5) * 14), 55, 98),
      iq: clamp(baseOvr + Math.round((Math.random() - 0.5) * 14), 55, 98)
    };
    const overall = computeOverall(buckets, archetype);
    const pa = clamp(overall + Math.round(Math.random() * 12), overall, 99);
    const heightCm = sampleHeightCm(pos);

    const player = {
      id: nextId(),
      name: randName(nationality, teammates),
      pos,
      archetype,
      age,
      nationality,
      teamId,
      league,
      salary: Number((overall <= 70 ? 1.2 + Math.random() * 1.2 : overall <= 74 ? 2.5 + (overall - 71) * 0.8 + Math.random() * 0.6 : overall <= 78 ? 6 + (overall - 75) * 2.0 + Math.random() * 1.0 : Math.max(13, (overall - 70) * 2.1 + Math.random() * 3)).toFixed(1)),
      targetMpg: league === 'NBA' ? clamp(Math.round((overall - 52) * 0.9), 8, 36) : 22,
      morale: 76,
      form: 74,
      fitness: 92,
      // Somewhere between the first and the last year of a deal that fits the player.
      contractYears: isProspect ? 0 : 1 + Math.floor(Math.random() * GM.sim.dealLength({ age, overall }, true)),
      scoutKnowledge: isProspect ? 0 : 100,
      buckets,
      overall,
      pa,
      heightCm,
      badges: [],
      badgeTokens: isProspect ? 1 : 2,
      injury: null,
      injuryCapLoss: { physical: 0, technical: 0 },
      trainingFocus: 'Balanced',
      peakOverall: overall,
      peakAge: Math.max(26, age + 3),
      lastDelta: 0,
      hotStreak: 0,
      coldStreak: 0,
      scouted: !isProspect,
      pts: 0,
      reb: 0,
      ast: 0
    };
    if (GM.neural && typeof GM.neural.shapePlayer === 'function') {
      GM.neural.shapePlayer(player, { baseOvr });
    }
    if (isProspect && GM.newgen) {
      GM.newgen.shapeProspect(player, { baseOvr, state: GM.core.peekState ? GM.core.peekState() : null });
    }
    GM.core.giveBadges(player);
    return player;
  }

  Object.assign(GM.core, {
    computeOverall,
    POSITION_ARCHETYPES,
    archetypeFor,
    createPlayer
  });
})(window.GM = window.GM || {});
