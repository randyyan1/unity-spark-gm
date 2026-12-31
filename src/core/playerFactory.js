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

  const BASE_FAMILIES = ['Shot Creator', '3&D Wing', 'Rim Runner', 'Floor General', 'Two-Way Anchor'];
  const RARITY_BUDGET = { common: 58, uncommon: 28, rare: 11.5, unicorn: 2.5 };

  /** Builds rarity-weighted archetype odds for each position from GM.data.ARCHETYPES. */
  function buildPositionArchetypes() {
    const out = {};
    ['PG', 'SG', 'SF', 'PF', 'C'].forEach(pos => {
      const odds = {};
      const byTier = { common: [], uncommon: [], rare: [], unicorn: [] };
      Object.entries(GM.data.ARCHETYPES).forEach(([name, def]) => {
        if ((def.positions || []).includes(pos)) {
          (byTier[def.rarity || 'common'] || byTier.common).push(name);
        }
      });
      Object.entries(RARITY_BUDGET).forEach(([tier, budget]) => {
        const list = byTier[tier];
        if (!list.length) return;
        const weights = list.map(name => (tier === 'common' && BASE_FAMILIES.includes(name) ? 1.8 : 1));
        const totalW = weights.reduce((s, w) => s + w, 0);
        list.forEach((name, i) => {
          odds[name] = Number(((budget * weights[i]) / totalW).toFixed(4));
        });
      });
      const sum = Object.values(odds).reduce((s, v) => s + v, 0) || 1;
      Object.keys(odds).forEach(name => {
        odds[name] = Number(((odds[name] / sum) * 100).toFixed(4));
      });
      out[pos] = odds;
    });
    return out;
  }

  // How often each archetype turns up at a position. Rarer archetypes appear less often.
  const POSITION_ARCHETYPES = buildPositionArchetypes();

  function archetypeFor(pos) {
    const odds = Object.entries(POSITION_ARCHETYPES[pos] || POSITION_ARCHETYPES.SF);
    const total = odds.reduce((s, [, share]) => s + share, 0) || 1;
    let roll = Math.random() * total;
    return (odds.find(([, share]) => (roll -= share) < 0) || odds[0])[0];
  }

  function archetypeFamily(name) {
    return GM.data.ARCHETYPES[name]?.family || (BASE_FAMILIES.includes(name) ? name : 'Shot Creator');
  }

  function archetypeRarity(name) {
    return GM.data.ARCHETYPES[name]?.rarity || 'common';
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
      bornPos: pos,
      archetype,
      age,
      nationality,
      teamId,
      league,
      salary: Number((overall <= 70 ? 1.2 + Math.random() * 1.2 : overall <= 74 ? 2.5 + (overall - 71) * 0.75 + Math.random() * 0.5 : overall <= 78 ? 5.5 + (overall - 75) * 1.75 + Math.random() * 0.8 : Math.max(11.5, (overall - 71) * 1.95 + Math.random() * 2.5)).toFixed(1)),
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
      ast: 0,
      gameHighs: { pts: 0, reb: 0, ast: 0, stl: 0, blk: 0, tpm: 0 },
      seasonHighs: { pts: 0, reb: 0, ast: 0, stl: 0, blk: 0, tpm: 0 }
    };
    if (GM.neural && typeof GM.neural.shapePlayer === 'function') {
      GM.neural.shapePlayer(player, { baseOvr });
    }
    if (isProspect && GM.newgen) {
      GM.newgen.shapeProspect(player, { baseOvr, state: GM.core.peekState ? GM.core.peekState() : null });
    }
    player.pos2 = GM.core.secondaryPos ? GM.core.secondaryPos(player) : null;
    GM.core.giveBadges(player);
    return player;
  }

  Object.assign(GM.core, {
    computeOverall,
    POSITION_ARCHETYPES,
    archetypeFor,
    archetypeFamily,
    archetypeRarity,
    createPlayer
  });
})(window.GM = window.GM || {});
