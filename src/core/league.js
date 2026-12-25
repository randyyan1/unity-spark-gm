(function (GM) {
  'use strict';

  GM.core = GM.core || {};

  // The clubs that make up the league, and how a club gets its first squad.

  const CONFERENCES = ['East', 'West'];
  const POSITIONS = ['PG', 'SG', 'SF', 'PF', 'C'];
  // Real clubs lean on one or two men, so the starting five steps down from the star instead of being level.
  const STARTERS = [5, 1.5, -0.5, -2.5, -3.5];
  const BENCH_GAP = 11;
  // Generated players come out about this much better than asked for.
  const LIFT = 2.4;
  const AGE_SHIFT = { win_now: 1, balanced: 0, rebuild: -2 };

  const inConference = (state, conf) => state.teams.filter(t => t.conf === conf);

  /** Two conferences deep enough for a play-in. Careers that began with eight clubs lack them until the league grows. */
  function hasConferences(state) {
    return CONFERENCES.every(conf => inConference(state, conf).length >= 10);
  }

  /** The divisions of a conference, in the order they are always listed. */
  function divisionsOf(state, conf) {
    const order = GM.data.DIVISIONS[conf];
    return [...new Set(inConference(state, conf).map(t => t.div))].sort((a, b) => order.indexOf(a) - order.indexOf(b));
  }

  /** Older saves know their clubs but not the divisions. */
  function ensureDivisions(state) {
    state.teams.forEach(t => {
      const seed = GM.data.TEAM_SEED.find(s => s.id === t.id);
      if (seed && !t.div) t.div = seed.div;
      // A club that joined by expansion brings its own colours.
      if (t.colors) GM.data.TEAM_COLORS[t.id] = t.colors;
    });
  }

  function createClub(seed, idx) {
    const { OWNER_ARCHETYPES, OFFENSE_SETS, DEF_SHELLS } = GM.data;
    const { clamp, randName } = GM.core;
    return {
      ...seed,
      w: 0,
      l: 0,
      gw: 0,
      gl: 0,
      ptsFor: 0,
      ptsAgainst: 0,
      ownerPatience: clamp(72 + (OWNER_ARCHETYPES[seed.ownerType]?.patienceBonus || 0), 30, 95),
      windowState: 'Balanced',
      gm: { name: randName(), competency: clamp(74 + ((idx * 7) % 20), 65, 95) },
      staff: {
        headCoach: { name: randName(), rating: clamp(76 + (idx % 5) * 3, 70, 95), specialty: 'Player Dev' },
        trainer: { name: randName(), rating: clamp(75 + ((idx + 2) % 5) * 3, 70, 94) },
        scoutLead: { name: randName(), rating: clamp(77 + ((idx + 1) % 5) * 3, 70, 95) }
      },
      tactics: {
        offense: OFFENSE_SETS[idx % OFFENSE_SETS.length],
        defense: DEF_SHELLS[idx % DEF_SHELLS.length],
        pace: 99 + (idx % 5)
      }
    };
  }

  function shuffled(list) {
    const out = [...list];
    for (let i = out.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [out[i], out[j]] = [out[j], out[i]];
    }
    return out;
  }

  const farmhand = (team, i) => GM.core.createPlayer({
    teamId: team.id,
    league: 'GLEAGUE',
    pos: POSITIONS[i % 5],
    archetype: GM.core.archetypeFor(POSITIONS[i % 5]),
    age: 19 + (i % 4),
    baseOvr: 67 + (i % 4) * 2,
    nationality: GM.core.randNation()
  });

  const createFarm = team => Array.from({ length: 4 }, (_, i) => farmhand(team, i));

  /** Five starters, five on the bench and four in the G League, as good as the club's `level`. */
  function createSquad(team, idx) {
    const { clamp, archetypeFor, createPlayer, randNation } = GM.core;
    const level = (team.level || team.prestige - 6) - LIFT;
    const order = shuffled(POSITIONS);
    const squad = Array.from({ length: 10 }, (_, i) => {
      const starter = i < 5;
      const pos = starter ? order[i] : POSITIONS[i % 5];
      const step = starter ? STARTERS[i] : -BENCH_GAP;
      const age = Math.max(19, 20 + ((idx * 3 + i * 2) % 14) + (AGE_SHIFT[team.ownerType] || 0));
      const player = createPlayer({
        teamId: team.id,
        league: 'NBA',
        pos,
        archetype: archetypeFor(pos),
        age,
        baseOvr: Math.round(clamp(level + step + (Math.random() - 0.5) * 6, 64, 95)),
        nationality: randNation()
      });
      // Only the young still have room to grow, or the whole league would improve in its first years.
      const room = age <= 22 ? 11 : age <= 25 ? 6 : age <= 28 ? 3 : 1;
      player.pa = Math.min(99, player.overall + Math.round(Math.random() * room));
      player.peakAge = Math.max(27, age);
      return player;
    });
    return [...squad, ...createFarm(team)];
  }

  Object.assign(GM.core, { CONFERENCES, hasConferences, inConference, divisionsOf, ensureDivisions, createClub, createSquad, createFarm });
})(window.GM = window.GM || {});
