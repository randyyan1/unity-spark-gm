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

  const seedOf = id => GM.data.TEAM_SEED.find(s => s.id === id);

  /** Older saves know their clubs but not the divisions. */
  function ensureDivisions(state) {
    state.teams.forEach(t => {
      const seed = seedOf(t.id);
      if (seed && !t.div) Object.assign(t, { conf: seed.conf, div: seed.div });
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
    // On the court and in the box score players go by surname, so a new squad has no two alike.
    const teammates = [];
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
        nationality: randNation(),
        teammates
      });
      teammates.push(player.name);
      // Only the young still have room to grow, or the whole league would improve in its first years.
      const room = age <= 22 ? 11 : age <= 25 ? 6 : age <= 28 ? 3 : 1;
      player.pa = Math.min(99, player.overall + Math.round(Math.random() * room));
      player.peakAge = Math.max(27, age);
      return player;
    });
    return [...squad, ...createFarm(team)];
  }

  const missingClubs = state => GM.data.TEAM_SEED.filter(s => !state.teams.some(t => t.id === s.id));

  /** How good a club's five best players are. */
  const topFive = (state, id) => GM.core.avg(state.players.filter(p => p.teamId === id && p.league === 'NBA').map(p => p.overall).sort((a, b) => b - a).slice(0, 5));

  /**
   * Careers that began with eight clubs get the rest of the NBA. The new clubs are as strong, next to the old ones, as in a new career.
   * Only call this between seasons: everyone needs a new schedule afterwards.
   */
  function completeLeague(state) {
    const missing = missingClubs(state);
    if (!missing.length) return [];
    ensureDivisions(state);
    const known = state.teams.filter(t => seedOf(t.id));
    const lift = GM.core.avg(known.map(t => topFive(state, t.id))) - GM.core.avg(known.map(t => seedOf(t.id).level));
    const added = missing.map((seed, i) => createClub(seed, known.length + i));
    state.teams.push(...added);
    added.forEach((team, i) => state.players.push(...createSquad({ ...team, level: team.level + lift }, known.length + i)));
    // A draft with 30 clubs has two rounds.
    const { ROUNDS } = GM.data.DRAFT;
    if (state.draftPicks) state.draftPicks = state.draftPicks.filter(p => p.round <= ROUNDS || state.draft?.order?.some(o => o.pickId === p.id));
    [...new Set((state.draftPicks || []).map(p => p.year))].forEach(year => GM.sim.addPickYear(state, year));
    if (state.draftClass?.length) state.draftClass = GM.draftClass.upgradeClass(state, state.draftClass);
    return added;
  }

  /** A save with eight clubs that has not played a game this season grows as soon as it is opened. */
  function completeLeagueOnLoad(state) {
    if (state.phaseIndex !== 0 || state.gamesPlayed || !missingClubs(state).length) return;
    completeLeague(state);
    state.schedule = null;
    announceClubs(state);
  }

  function announceClubs(state) {
    // This can run on a save that is not the open one, so it does not go through pushInbox.
    state.inbox = state.inbox || [];
    state.inbox.unshift({
      id: GM.core.nextId(),
      unread: true,
      day: state.dayOfYear,
      season: state.season,
      year: state.year,
      category: 'board',
      title: `All ${state.teams.length} NBA clubs are in the league`,
      body: 'Every NBA club now has a squad. There are two conferences of three divisions, an 82-game schedule against everyone, a play-in and four playoff rounds. The draft has two rounds.'
    });
  }

  Object.assign(GM.core, { missingClubs, completeLeague, completeLeagueOnLoad, announceClubs });
  Object.assign(GM.core, { CONFERENCES, hasConferences, inConference, divisionsOf, ensureDivisions, createClub, createSquad, createFarm });
})(window.GM = window.GM || {});
