(function (GM) {
  'use strict';

  GM.match = GM.match || {};

  /**
   * Everything the Unity match engine needs to know about a game, as plain JSON.
   * Field names match unity/Assets/Match/Engine/Spec.cs.
   */

  const ORDER = ['PG', 'SG', 'SF', 'PF', 'C'];
  const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));

  /** A player's look for Unity: the same one the menus draw, with the shapes of his face and body as names and amounts. */
  function lookFor(p, age) {
    const l = GM.core.appearanceOf(p, age);
    const shapes = [];
    const amounts = [];
    const add = (name, amount) => {
      if (Math.abs(amount) < 0.004) return;
      shapes.push(name);
      amounts.push(Math.round(amount * 1000) / 1000);
    };
    Object.entries(l.build).forEach(([k, w]) => add(`build:${k}`, w));
    Object.entries(l.ancestry).forEach(([k, w]) => {
      add(`ancestry:${k}`, w);
      add(`old:${k}`, w * l.old);
      add(`child:${k}`, w * l.child);
    });
    [l.frame || {}, l.face, l.aged, l.mood].forEach(genes => Object.entries(genes).forEach(([g, v]) => add(g + (v < 0 ? '-' : '+'), Math.abs(v))));
    const { skin, hair, hairstyle, headband, sleeve, lefty, beardGrey, grey, hairline, old, lines, tight, iris, brows, gear } = l;
    return {
      skin, hair, hairstyle, headband, sleeve, lefty, beardGrey, grey, hairline, old, lines, tight, iris, brows, shapes, amounts, gear,
      beard: !['none', 'stubble'].includes(l.beard.style),
      beardStyle: l.beard.style,
      beardAmount: l.beard.amount
    };
  }

  /** The user's coach comes from the coach editor. The others have no page of their own, so their look comes from their name and club. */
  const WILD = ['hightop', 'dreads', 'braids', 'afro'];

  function coachLook(teamId, coach) {
    const state = GM.core.getState();
    if (teamId === state.userTeamId && state.manager?.look) {
      const me = GM.core.coachPerson(state);
      const { outfit } = GM.core.coachKit(me.look, teamId);
      // What the present Unity build does not know it leaves alone: it dresses every coach in a suit of its own choice.
      return { ...lookFor(me), outfit: outfit.type, cloth: outfit.main, shirt: outfit.shirt, tie: outfit.tie, trousers: outfit.trousers, glasses: me.look.clothes.glasses };
    }
    const look = lookFor({ id: `coach_${teamId}_${coach?.name || ''}`, nationality: 'USA', pos: 'SG', heightCm: 188, number: 0 }, coach?.age || 50);
    return { ...look, headband: false, sleeve: false, gear: null, hairstyle: WILD.includes(look.hairstyle) ? 'fade' : look.hairstyle };
  }

  // Who is in the locker room and on the bench with your head coach, the assistant first.
  const CREW = ['assistant', 'defenseCoach', 'shootingCoach', 'skillsCoach', 'trainer'];

  /** Who comes into the locker room with you, in the order Unity counts them: { role, name, rating, ... }. Yours only. */
  function crewInRoom(team) {
    if (!team || team.id !== GM.core.getState().userTeamId || !team.staff) return [];
    return CREW.filter(role => team.staff[role]).map(role => ({ ...team.staff[role], role }));
  }

  /** Your own staff as people. The same person always looks the same, whichever job they hold. */
  function crewOf(team) {
    if (team.id !== GM.core.getState().userTeamId) return undefined;
    return crewInRoom(team).map(({ name, id, role }) => {
      const luck = [...`${id}${name}`].reduce((h, c) => Math.imul(h ^ c.charCodeAt(0), 16777619) >>> 0, 2166136261);
      const heightCm = 176 + luck % 17;
      const look = lookFor({ id: `staff_${id}_${name}`, nationality: 'USA', pos: 'SG', heightCm, number: 0 }, 33 + (luck >>> 5) % 27);
      return { name, role, heightCm, look: { ...look, headband: false, sleeve: false, gear: null, hairstyle: WILD.includes(look.hairstyle) ? 'fade' : look.hairstyle } };
    });
  }

  GM.match.crewInRoom = crewInRoom;

  /** How a player goes about it: his shares of every move as plain lists, and what he looks like doing them. */
  function styleFor(p) {
    const mind = GM.moves || GM.moveStart;
    const shares = kind => {
      const odds = mind.odds(p, kind);
      return GM.data.MOVES[kind].map(move => Math.round((odds[move.id] || 0) * 1000) / 1000);
    };
    return { handle: mind.favourite(p, 'handle'), form: mind.favourite(p, 'form'), dribble: shares('dribble'), shot: shares('shot'), finish: shares('finish'), pass: shares('pass') };
  }

  const known = (team, side) => Object.keys(side === 'offense' ? GM.data.OFFENSE_NEEDS : GM.data.DEFENSE_NEEDS).map(name => team.tactics.familiarity?.[side]?.[name] ?? 25);

  /** The tables behind every set, so the match weighs tactics exactly as the season does. */
  function planSpec() {
    const { OFFENSE_NEEDS, DEFENSE_NEEDS, COUNTERS } = GM.data;
    const centres = GM.core.planCentres();
    const sets = (table, side) => Object.entries(table).map(([name, needs]) => ({
      name,
      team: Object.keys(needs.team),
      teamWeight: Object.values(needs.team),
      best: Object.keys(needs.best),
      bestWeight: Object.values(needs.best),
      centre: centres[side][name]
    }));
    return {
      offense: sets(OFFENSE_NEEDS, 'offense'),
      defense: sets(DEFENSE_NEEDS, 'defense'),
      counters: Object.keys(OFFENSE_NEEDS).flatMap(o => Object.keys(DEFENSE_NEEDS).map(d => COUNTERS[o][d]))
    };
  }

  /** `guests` train with the squad without being in it. */
  function teamSpec(teamId, guests = []) {
    const { getTeam, getTeamPlayers, computeTeamChemistry, defaultMatchPlan, attributesFor, intangiblesFor, takeoverOf } = GM.core;
    const team = getTeam(teamId);
    const squad = getTeamPlayers(teamId, 'NBA');
    const { players: rotation, minutesById } = GM.sim.selectRotation(team);
    const available = [...squad.filter(p => !p.injury), ...guests];
    const numbers = GM.match.jerseys(available);
    const called = GM.match.shortNames(available);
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
      knownOffense: known(team, 'offense'),
      knownDefense: known(team, 'defense'),
      starters,
      coachLook: coachLook(teamId, team.staff?.headCoach),
      staff: crewOf(team),
      players: available.map(p => {
        const takeover = takeoverOf(p);
        return {
          id: p.id,
          name: p.name,
          last: called[p.id],
          number: numbers[p.id],
          pos: p.pos,
          archetype: p.archetype,
          heightCm: p.heightCm || 200,
          overall: p.overall,
          energy: clamp(p.fitness == null ? 90 : p.fitness, 45, 100),
          confidence: clamp(50 + ((p.morale || 75) - 75) * 0.5 + ((p.form || 74) - 74) * 0.5, 20, 80),
          targetMin: minutesById[p.id] || 0,
          vision: GM.core.visionOf(p),
          rookie: p.rookieSeason === GM.core.getState().season,
          takeover: takeover.active ? takeover.boost * 2 : (p.coldStreak || 0) >= 3 ? -1.5 : 0,
          ratings: { ...attributesFor(p), ...intangiblesFor(p) },
          badges: (p.badges || []).map(b => ({ id: b.id, tier: b.tier })),
          look: lookFor(p),
          style: styleFor(p)
        };
      })
    };
  }

  function createSpec(fixture) {
    const { homeId, awayId, userTeamId, label = '', seed = null } = fixture;
    return {
      seed: seed == null ? Math.floor(Math.random() * 0x7fffffff) : seed,
      // What kind of night it is, for the crowd: playoffs, opening night, a rivalry.
      occasion: GM.match.occasionFor ? GM.match.occasionFor(fixture) : undefined,
      userSide: homeId === userTeamId ? 0 : awayId === userTeamId ? 1 : -1,
      autoSubs: true,
      label,
      plan: planSpec(),
      teams: [teamSpec(homeId), teamSpec(awayId)]
    };
  }

  /** A practice: the two groups as two sides, the second one playing the way the next opponent does. */
  function createPracticeSpec(practice, seed = Math.floor(Math.random() * 0x7fffffff)) {
    const state = GM.core.getState();
    const club = GM.core.getUserTeam();
    const own = new Set(GM.core.getTeamPlayers(club.id, 'NBA').map(p => p.id));
    const whole = teamSpec(club.id, practice.groups.flat().filter(p => !own.has(p.id)));
    const rival = GM.sim.nextRival(state);
    const sides = practice.groups.map((group, i) => ({
      ...whole,
      id: `${club.id}-${i + 1}`,
      group: i ? '2ND' : '1ST',
      tactics: { ...whole.tactics, ...(i && rival ? { offense: rival.tactics.offense, defense: rival.tactics.defense } : {}) },
      players: group.map(p => whole.players.find(x => x.id === p.id)),
      starters: group.slice(0, 5).map(p => p.id)
    }));
    return {
      seed,
      occasion: { kind: 'practice' },
      userSide: 0,
      autoSubs: false,
      label: 'Practice',
      plan: planSpec(),
      practice: { drills: practice.drills.map(id => { const { kind, reps, seconds = 0 } = GM.data.DRILLS[id]; return { id, kind, reps, seconds }; }) },
      teams: sides
    };
  }

  Object.assign(GM.match, { createSpec, createPracticeSpec, lookFor, styleFor });
})(window.GM = window.GM || {});
