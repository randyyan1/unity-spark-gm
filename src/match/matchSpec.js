(function (GM) {
  'use strict';

  GM.match = GM.match || {};

  /**
   * Everything the Unity match engine needs to know about a game, as plain JSON.
   * Field names match unity/Assets/Match/Engine/Spec.cs.
   */

  const SKIN = ['#8d5a3b', '#6b4027', '#c58c62', '#e0ac83', '#4f2f1e', '#a86f48'];
  const HAIR = ['#14100e', '#1d1512', '#2a1b12', '#4a2f1b', '#0c0a0a'];
  const STYLES = ['buzz', 'fade', 'hightop', 'afro', 'curls', 'dreads', 'swept', 'braids'];
  const ORDER = ['PG', 'SG', 'SF', 'PF', 'C'];
  const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));

  function hash(text) {
    let h = 2166136261;
    for (let i = 0; i < text.length; i++) h = Math.imul(h ^ text.charCodeAt(i), 16777619);
    return (h ^ (h >>> 13)) >>> 0;
  }

  /** How a player looks, fixed by their id, so portraits and the court can agree. */
  function lookOf(playerId) {
    const h = hash(playerId);
    return {
      skin: SKIN[h % SKIN.length],
      hair: HAIR[(h >>> 4) % HAIR.length],
      hairstyle: (h >>> 7) % 9 === 0 ? 'bald' : STYLES[(h >>> 11) % STYLES.length],
      headband: (h >>> 15) % 5 === 0,
      beard: (h >>> 18) % 3 === 0,
      sleeve: (h >>> 21) % 4 === 0,
      lefty: (h >>> 24) % 8 === 0
    };
  }

  function jerseys(ids) {
    const taken = new Set();
    return ids.reduce((map, id) => {
      let n = hash(`${id}:number`) % 56;
      while (taken.has(n)) n = (n + 1) % 56;
      taken.add(n);
      map[id] = n;
      return map;
    }, {});
  }

  /** The front office's own portrait of a player when it has one, in the terms Unity reads. */
  function courtLook(p) {
    const look = GM.core.lookOf ? GM.core.lookOf(p) : lookOf(p.id);
    const beard = look.beard;
    return { ...look, beard: beard && typeof beard === 'object' ? (beard.amount == null ? beard.style !== 'none' : beard.amount > 0.3) : !!beard };
  }

  function teamSpec(teamId) {
    const { getTeam, getTeamPlayers, computeTeamChemistry, defaultMatchPlan, attributesFor, intangiblesFor, takeoverOf } = GM.core;
    const team = getTeam(teamId);
    const squad = getTeamPlayers(teamId, 'NBA');
    const { players: rotation, minutesById } = GM.sim.selectRotation(team);
    const available = squad.filter(p => !p.injury);
    const numbers = jerseys(available.map(p => p.id));
    const plan = { ...defaultMatchPlan(), ...(team.tactics.matchPlan || {}) };
    const [primary, secondary] = (GM.data.TEAM_COLORS || {})[teamId] || ['#1f5fae', '#ffffff'];
    const starters = [...rotation]
      .sort((a, b) => (minutesById[b.id] || 0) - (minutesById[a.id] || 0) || b.overall - a.overall)
      .slice(0, 5)
      .sort((a, b) => ORDER.indexOf(a.pos) - ORDER.indexOf(b.pos) || a.heightCm - b.heightCm)
      .map(p => p.id);
    return {
      id: teamId,
      name: team.name,
      shortName: team.short,
      primary,
      secondary,
      coach: team.staff?.headCoach?.rating || 78,
      chemistry: computeTeamChemistry(team, squad).courtOvrBonus || 0,
      tactics: {
        offense: team.tactics.offense,
        defense: team.tactics.defense,
        pace: team.tactics.pace || 100,
        threeVolume: plan.threeVolume,
        defIntensity: plan.defIntensity,
        crashBoards: plan.crashBoards
      },
      starters,
      players: available.map(p => {
        const takeover = takeoverOf(p);
        return {
          id: p.id,
          name: p.name,
          last: p.name.split(' ').slice(1).join(' ') || p.name,
          number: p.number ?? numbers[p.id],
          pos: p.pos,
          archetype: p.archetype,
          heightCm: p.heightCm || 200,
          overall: p.overall,
          energy: clamp(p.fitness == null ? 90 : p.fitness, 45, 100),
          confidence: clamp(50 + ((p.morale || 75) - 75) * 0.5 + ((p.form || 74) - 74) * 0.5, 20, 80),
          targetMin: minutesById[p.id] || 0,
          takeover: takeover.active ? takeover.boost * 2 : (p.coldStreak || 0) >= 3 ? -1.5 : 0,
          ratings: { ...attributesFor(p), ...intangiblesFor(p) },
          badges: (p.badges || []).map(b => ({ id: b.id, tier: b.tier })),
          look: courtLook(p)
        };
      })
    };
  }

  function createSpec({ homeId, awayId, userTeamId, label = '', seed = null }) {
    return {
      seed: seed == null ? Math.floor(Math.random() * 0x7fffffff) : seed,
      userSide: homeId === userTeamId ? 0 : awayId === userTeamId ? 1 : -1,
      autoSubs: true,
      label,
      teams: [teamSpec(homeId), teamSpec(awayId)]
    };
  }

  Object.assign(GM.match, { createSpec, lookOf });
})(window.GM = window.GM || {});
