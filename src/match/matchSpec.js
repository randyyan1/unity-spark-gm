(function (GM) {
  'use strict';

  GM.match = GM.match || {};

  /**
   * Everything the Unity match engine needs to know about a game, as plain JSON.
   * Field names match unity/Assets/Match/Engine/Spec.cs. Tactics, rotation and
   * playbook ids come from ordersOf, which the JavaScript fallback also reads.
   * rules is the shared tactic table from src/data/tacticRules.js.
   */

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
    const { skin, hair, hairstyle, headband, sleeve, lefty, beardGrey, grey, hairline, old, lines, tight, iris, brows, gear, fuzz, cut, shoe } = l;
    return {
      skin, hair, hairstyle, headband, sleeve, lefty, beardGrey, grey, hairline, old, lines, tight, iris, brows, shapes, amounts, gear, fuzz, cut, shoe,
      beard: !['none', 'stubble'].includes(l.beard.style),
      beardStyle: l.beard.style,
      beardAmount: l.beard.amount
    };
  }

  /** What a coach has on, by the names Unity reads: the same clothes he wears in the menus. */
  function dressed(clothes, teamId) {
    const { outfit } = GM.core.coachKit({ clothes }, teamId);
    return { outfit: outfit.type, cloth: outfit.main, shirt: outfit.shirt, tie: outfit.tie, trousers: outfit.trousers, shoes: outfit.shoes, open: outfit.open };
  }

  // Most coaches wear a club top these days, some still a suit.
  const RIVALS = [['zip', '#1e1f24'], ['zip', '#33353b'], ['suit', '#24304a'], ['suit', '#1e1f24'], ['shirt', '#33353b']];

  /** The user's coach comes from the coach editor. The others have no page of their own, so their look comes from their name and club. */
  function coachLook(teamId, coach) {
    const state = GM.core.getState();
    if (teamId === state.userTeamId && state.manager?.look) {
      const me = GM.core.coachPerson(state);
      return { ...lookFor(me), ...dressed(me.look.clothes, teamId), glasses: me.look.clothes.glasses || 'none', heightCm: me.look.heightCm || 185 };
    }
    // A coach's body, not a player's: nobody on a sideline has a player's shoulders under his suit.
    const id = `coach_${teamId}_${coach?.name || ''}`;
    const luck = what => GM.core.hash01(`${id}:${what}`);
    const age = coach?.age || 50;
    const [type, main] = RIVALS[Math.floor(luck('clothes') * RIVALS.length)];
    const clothes = { type, main, quiet: main !== '#33353b', trousers: main, shirt: '#eceef2', tie: 'club', shoes: '#121214', glasses: 'none' };
    const heightCm = 178 + Math.floor(luck('height') * 18);
    const look = GM.core.lookFrom(GM.core.peopleOf({ id, nationality: 'USA' }), id, age, { heightCm, build: 0.25 + luck('build') * 0.55, clothes });
    return { ...lookFor({ isCoach: true, id, look, age }), ...dressed(clothes, teamId), heightCm };
  }

  // Who walks in behind you: both assistants, then one from each of these jobs, then whoever else is there. Unity has room for five.
  const CREW = ['assistantOffense', 'assistantDefense', 'defenseCoach', 'shootingCoach', 'trainer'];
  const CREW_SIZE = 5;

  /** Who comes into the locker room with you, in the order Unity counts them: { role, name, rating, ... }. Yours only. */
  function crewInRoom(team) {
    if (!team || team.id !== GM.core.getState().userTeamId || !team.staff) return [];
    const first = CREW.map(post => GM.staff.lead(team, post)).filter(Boolean);
    const others = GM.staff.coaches(team).filter(p => !first.includes(p));
    return [...first, ...others].slice(0, CREW_SIZE).map(p => ({ ...p, role: p.post }));
  }

  /** Your own staff as people, with the faces they have in the menus. */
  function crewOf(team) {
    if (team.id !== GM.core.getState().userTeamId) return undefined;
    return crewInRoom(team).map(p => {
      const who = GM.staff.person(p, team);
      return { name: p.name, role: p.role, heightCm: who.look.heightCm, look: { ...lookFor(who), ...dressed(who.look.clothes, team.id) } };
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

  /** Playbook ids the match may call, in the same order the Unity spec carries. */
  function playbookOf(team) {
    return GM.core.matchPlaybook ? GM.core.matchPlaybook(team, 6) : [];
  }

  /** Tactics the Unity spec and the JavaScript fallback both start from. */
  function tacticsOf(team) {
    const plan = { ...GM.core.defaultMatchPlan(), ...(team.tactics.matchPlan || {}) };
    return {
      offense: team.tactics.offense,
      defense: team.tactics.defense,
      pace: team.tactics.pace || 100,
      threeVolume: plan.threeVolume,
      defIntensity: plan.defIntensity,
      crashBoards: plan.crashBoards,
      philosophy: team.tactics.philosophy || '',
      ...GM.core.habitsOf(team.tactics),
      playbook: playbookOf(team),
      offenseOrder: GM.core.offenseOrder ? GM.core.offenseOrder(team) : { builtAround: '', first: '', second: '', set: false }
    };
  }

  /** Rotation, starters and tactics for one club: the contract createSpec writes and createMatch reads. */
  function ordersOf(teamId) {
    const team = GM.core.getTeam(teamId);
    const rotation = GM.sim.selectRotation(team);
    return {
      team,
      rotation,
      tactics: tacticsOf(team),
      starters: GM.core.startingFive(team, rotation).map(p => p.id)
    };
  }

  /** The tables behind every set, so the match weighs tactics exactly as the season does. `even` fades set against set between unequal squads. */
  function planSpec(even = 1) {
    const { OFFENSE_NEEDS, DEFENSE_NEEDS, COUNTERS, PLAN_WEIGHTS, MATCH_LEVEL } = GM.data;
    const centres = GM.core.planCentres();
    const sets = (table, side) => Object.entries(table).map(([name, needs]) => ({
      name,
      team: Object.keys(needs.team),
      teamWeight: Object.values(needs.team),
      best: Object.keys(needs.best),
      bestWeight: Object.values(needs.best),
      centre: centres[side][name],
      level: MATCH_LEVEL[name] / GM.core.POINTS_PER_EDGE
    }));
    return {
      fit: PLAN_WEIGHTS.fit,
      misfit: PLAN_WEIGHTS.misfit,
      fitScale: PLAN_WEIGHTS.fitScale,
      counter: PLAN_WEIGHTS.counter,
      know: PLAN_WEIGHTS.know,
      offense: sets(OFFENSE_NEEDS, 'offense'),
      defense: sets(DEFENSE_NEEDS, 'defense'),
      counters: Object.keys(OFFENSE_NEEDS).flatMap(o => Object.keys(DEFENSE_NEEDS).map(d => COUNTERS[o][d] * even))
    };
  }

  /** `guests` train with the squad without being in it. */
  function teamSpec(teamId, guests = []) {
    const { getTeamPlayers, computeTeamChemistry, attributesFor, intangiblesFor, takeoverOf } = GM.core;
    const { team, rotation, tactics, starters } = ordersOf(teamId);
    const { players, minutesById } = rotation;
    const squad = getTeamPlayers(teamId, 'NBA');
    const available = [...squad.filter(p => !p.injury), ...guests];
    const leans = GM.core.targetLean(team, rotation);
    const numbers = GM.match.jerseys(available);
    const called = GM.match.shortNames(available);
    const [primary, secondary] = (GM.data.TEAM_COLORS || {})[teamId] || ['#1f5fae', '#ffffff'];
    // The committed coached match decides who wants the shot from overall and from the live focus.
    // Until that build reads the order itself, the order is written into those two.
    const order = GM.core.offenseOrder ? GM.core.offenseOrder(team) : null;
    const shooter = order && GM.core.firstOption ? GM.core.firstOption(order) : '';
    const best = Math.max(0, ...squad.map(p => p.overall || 0));
    const matchOverall = p => {
      const ovr = GM.core.ratingAt(p, GM.core.placeOf(team, p));
      if (!order || !order.set) return ovr;
      if (p.id === shooter) return Math.min(99, Math.max(ovr, best + 2));
      if (p.id === order.second) return Math.min(99, Math.max(ovr, best));
      return ovr;
    };
    return {
      id: teamId,
      name: team.name,
      shortName: team.short,
      primary,
      secondary,
      coach: Math.round(GM.staff.bench(team)),
      chemistry: computeTeamChemistry(team, squad).courtOvrBonus || 0,
      tactics,
      balance: GM.core.squadBalance(GM.core.planOf(team, { players, minutesById }).ratings).worth * GM.data.PLAN_WEIGHTS.balance,
      knownOffense: known(team, 'offense'),
      knownDefense: known(team, 'defense'),
      starters,
      coachLook: coachLook(teamId, team.staff?.headCoach),
      staff: crewOf(team),
      players: available.map(p => {
        const takeover = takeoverOf(p);
        const dir = team.tactics?.playerInstructions?.[p.id] || null;
        const baseRatings = { ...attributesFor(p), ...intangiblesFor(p) };
        if (dir) {
          const nudge = (k, d) => { if (baseRatings[k] != null) baseRatings[k] = clamp(Math.round(baseRatings[k] + d), 25, 99); };
          if (dir.shotVolume === 'green_light') { nudge('three', 2); nudge('mid', 2); nudge('shotIq', -1); }
          else if (dir.shotVolume === 'selective') { nudge('shotIq', 4); nudge('three', 1); }
          if (dir.attackStyle === 'spot_up') { nudge('three', 4); nudge('offball', 4); nudge('post', -4); nudge('dunk', -3); }
          else if (dir.attackStyle === 'rim') { nudge('layup', 5); nudge('dunk', 5); nudge('speedBall', 2); nudge('three', -3); }
          if (dir.playmaking === 'creator') { nudge('pass', 5); nudge('vision', 5); nudge('handle', 4); }
          else if (dir.playmaking === 'finisher') { nudge('offball', 4); nudge('close', 3); nudge('handle', -2); }
          if (dir.postScreen === 'post') { nudge('post', 5); nudge('close', 4); nudge('strength', 2); nudge('three', -3); }
          else if (dir.postScreen === 'roll') { nudge('dunk', 4); nudge('standDunk', 4); nudge('vertical', 3); }
          else if (dir.postScreen === 'pop') { nudge('three', 4); nudge('mid', 4); nudge('orb', -2); }
          if (dir.offBoards === 'crash') nudge('orb', 5);
          else if (dir.offBoards === 'get_back') { nudge('perimD', 3); nudge('orb', -3); }
          if (dir.defBoards === 'box_out') { nudge('drb', 5); nudge('strength', 2); }
          else if (dir.defBoards === 'leak_out') { nudge('speed', 3); nudge('drb', -3); }
          if (dir.onBall === 'pressure') { nudge('steal', 5); nudge('perimD', 4); }
          else if (dir.onBall === 'cushion') { nudge('help', 3); nudge('steal', -2); }
          if (dir.screenNav === 'switch') { nudge('interiorD', 2); nudge('perimD', 2); }
          else if (dir.screenNav === 'over') { nudge('perimD', 4); nudge('agility', 2); }
          else if (dir.screenNav === 'under') { nudge('help', 3); nudge('interiorD', 3); }
          if (dir.helpDef === 'roam') { nudge('block', 5); nudge('help', 4); }
          else if (dir.helpDef === 'stay_home') { nudge('perimD', 4); nudge('block', -2); }
        }
        return {
          id: p.id,
          name: p.name,
          last: called[p.id],
          number: numbers[p.id],
          pos: GM.core.placeOf(team, p),
          eligiblePos: GM.core.eligiblePositions ? GM.core.eligiblePositions(p) : [p.pos, p.pos2].filter(Boolean),
          role: p.squadRole || 'rotation',
          roleRank: GM.data.SQUAD_ROLES?.[p.squadRole || 'rotation']?.rank ?? 2,
          archetype: p.archetype,
          archetypeFamily: GM.core.archetypeFamily(p.archetype),
          heightCm: p.heightCm || 200,
          overall: matchOverall(p),
          energy: clamp(p.fitness == null ? 90 : p.fitness, 45, 100),
          confidence: clamp(50 + ((p.morale || 75) - 75) * 0.5 + ((p.form || 74) - 74) * 0.5, 20, 80),
          targetMin: minutesById[p.id] || 0,
          vision: GM.core.visionOf(p),
          rookie: p.rookieSeason === GM.core.getState().season,
          // A young player with a lot left to give plays above the rating, as in simulated games. So does a man in a better position, and below it in a worse one.
          takeover: (takeover.active ? takeover.boost * 2 : (p.coldStreak || 0) >= 3 ? -1.5 : 0) + GM.potential.promise(p) * 0.15 + GM.core.effectFor(team, p),
          ratings: GM.match.withTargets(baseRatings, leans[p.id]),
          directives: dir,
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
      plan: planSpec(GM.core.evenness(...[homeId, awayId].map(id => GM.core.levelOf(GM.core.getTeam(id))))),
      rules: GM.data.packedTacticRules(),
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
      // The match dresses side one in white and side two in its primary colour, so the second group is the dark one.
      ...(i ? { primary: '#20242c', secondary: '#e6e8ec' } : {}),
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
      rules: GM.data.packedTacticRules(),
      practice: { drills: practice.drills.map(id => { const { kind, reps, seconds = 0 } = GM.data.DRILLS[id]; return { id, kind, reps, seconds }; }) },
      teams: sides
    };
  }

  /** A drawing from the film room's board as plain lists of numbers. */
  function boardSpec(name) {
    const b = GM.data.BOARDS[name];
    return {
      at: b.at.flat(),
      against: (b.against || []).flat(),
      runs: Object.entries(b.run).map(([man, path]) => ({ man: Number(man), path: path.flat() })),
      pass: b.pass || []
    };
  }

  /**
   * What the court plays for a clip, in the words of unity/Assets/Match/Engine/Spec.cs. Side 0 is the user's club. The
   * trip shows what the clip asks about, never the answer.
   */
  const FILMED = {
    attack: c => ({ side: 0, want: 'stop', board: boardSpec(c.board) }),
    stop: c => ({ side: 1, want: 'score', board: boardSpec(c.board) }),
    star: c => ({ side: 1, want: 'score', playerId: c.playerId, play: { outside: 'three', drive: 'iso', post: 'post' }[c.right] }),
    edge: () => ({ side: 0, want: 'score' }),
    last: c => (c.right === 'boards' ? { side: 1, want: 'board' } : c.right === 'star' ? { side: 1, want: 'score', playerId: c.manId } : { side: 0, want: 'score' })
  };

  /** A film session against one club: every clip on it that could be shown, so that adding one needs no new start. */
  function createFilmSpec(rivalId, clips, seed = Math.floor(Math.random() * 0x7fffffff)) {
    const { userTeamId } = GM.core.getState();
    return {
      seed,
      userSide: 0,
      autoSubs: false,
      label: 'Film',
      plan: planSpec(),
      rules: GM.data.packedTacticRules(),
      film: {
        clips: clips.map(c => {
          const man = c.playerId && GM.core.findPlayerById(c.playerId);
          return { playerId: '', play: 'auto', title: man ? man.name : c.id === 'last' ? 'Last game' : 'Next up', big: c.id === 'last' ? c.score : man ? String(man.overall) : GM.core.nickname(GM.core.getTeam(rivalId)), ...FILMED[c.id](c) };
        })
      },
      teams: [teamSpec(userTeamId), teamSpec(rivalId)]
    };
  }

  Object.assign(GM.match, { createSpec, createPracticeSpec, createFilmSpec, lookFor, styleFor, ordersOf, tacticsOf, playbookOf });
})(window.GM = window.GM || {});
