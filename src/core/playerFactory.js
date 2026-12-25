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

  function createPlayer({
    teamId,
    league = 'NBA',
    pos = 'PG',
    archetype = 'Shot Creator',
    age = 24,
    baseOvr = 78,
    nationality = 'USA',
    isProspect = false
  }) {
    const { BADGE_CATALOG } = GM.data;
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
      name: randName(),
      pos,
      archetype,
      age,
      nationality,
      teamId,
      league,
      salary: Number((Math.max(2, (overall - 62) * 1.15 + Math.random() * 4)).toFixed(1)),
      targetMpg: league === 'NBA' ? clamp(Math.round((overall - 52) * 0.9), 8, 36) : 22,
      morale: 76,
      form: 74,
      fitness: 92,
      contractYears: isProspect ? 0 : 1 + Math.floor(Math.random() * 3),
      scoutKnowledge: isProspect ? 0 : 100,
      buckets,
      overall,
      pa,
      heightCm,
      badges: [
        { id: BADGE_CATALOG[Math.floor(Math.random() * 4)].id, tier: 1 },
        { id: BADGE_CATALOG[4 + Math.floor(Math.random() * 4)].id, tier: 1 }
      ],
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
    return player;
  }

  Object.assign(GM.core, {
    computeOverall,
    createPlayer
  });
})(window.GM = window.GM || {});
