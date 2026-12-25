(function (GM) {
  'use strict';

  GM.sim = GM.sim || {};

  const POSITIONS = ['PG', 'SG', 'SF', 'PF', 'C'];
  const AI_TARGET = 10;
  const USER_MINIMUM = 8;
  const GLEAGUE_TARGET = 3;
  const RETIRE_AGE = 39;
  const MAX_FREE_AGENTS = 36;
  const YOUTH_EDGE = 5;

  function nbaRoster(state, teamId) {
    return state.players.filter(p => p.teamId === teamId && p.league === 'NBA');
  }

  function thinnestPosition(roster) {
    const counts = POSITIONS.map(pos => ({ pos, n: roster.filter(p => p.pos === pos).length }));
    return counts.sort((a, b) => a.n - b.n)[0].pos;
  }

  function generatePlayer(state, { teamId, league, pos, baseOvr, age }) {
    const archetypes = Object.keys(GM.data.ARCHETYPES);
    const nations = GM.data.FIBA_COUNTRIES_INIT.map(c => c.code);
    const player = GM.core.createPlayer({
      teamId,
      league,
      pos,
      archetype: archetypes[Math.floor(Math.random() * archetypes.length)],
      age,
      baseOvr,
      nationality: nations[Math.floor(Math.random() * nations.length)]
    });
    if (teamId === state.userTeamId) player.scouted = true;
    return player;
  }

  function placeOnRoster(player, teamId, years) {
    player.teamId = teamId;
    player.league = 'NBA';
    player.contractYears = years;
    player.reSignedThisOffseason = false;
    player.leftTeamId = null;
  }

  /**
   * Contracts expire every summer, so every club needs a way back to a playable roster.
   * Order: own G League call-ups, then free agents, then a minimum-salary signing.
   * A club never signs a player the user just lost until the season starts.
   */
  function fillRosters(state, { includeUser = false } = {}) {
    const added = [];
    state.teams.forEach(team => {
      const isUser = team.id === state.userTeamId;
      if (isUser && !includeUser) return;
      const target = isUser ? USER_MINIMUM : AI_TARGET;
      let roster = nbaRoster(state, team.id);

      while (roster.length < target) {
        const pos = thinnestPosition(roster);
        const byFit = (a, b) => ((b.pos === pos) - (a.pos === pos)) * 4 + (b.overall - a.overall);
        const callUp = state.players
          .filter(p => p.teamId === team.id && p.league === 'GLEAGUE' && !p.injury)
          .sort(byFit)[0];
        const freeAgent = isUser ? null : state.players
          .filter(p => !p.teamId && !p.injury && (includeUser || p.leftTeamId !== state.userTeamId))
          .sort(byFit)[0];

        let pick = callUp && (!freeAgent || callUp.overall >= freeAgent.overall) ? callUp : freeAgent;
        if (pick) {
          if (pick === freeAgent) pick.salary = Math.max(2, Math.min(GM.sim.marketSalary(pick), GM.sim.getWageRoom(team.id)));
          placeOnRoster(pick, team.id, 1 + Math.floor(Math.random() * 3));
        } else {
          pick = generatePlayer(state, {
            teamId: team.id,
            league: 'NBA',
            pos,
            baseOvr: 68 + Math.floor(Math.random() * 5),
            age: 22 + Math.floor(Math.random() * 9)
          });
          pick.salary = 2;
          pick.contractYears = 1;
          state.players.push(pick);
        }
        if (isUser) added.push(pick);
        roster = nbaRoster(state, team.id);
      }
    });

    if (added.length && GM.core.pushInbox) {
      GM.core.pushInbox({
        category: 'contract',
        title: `Roster filled to ${USER_MINIMUM} players`,
        body: `You were short of a playable roster, so staff added ${added.map(p => p.name).join(', ')}.`
      });
    }
    return added;
  }

  function retireAndTrim(state) {
    const retiring = state.players.filter(p => p.age >= RETIRE_AGE);
    retiring.filter(p => p.teamId === state.userTeamId).forEach(p => GM.core.pushInbox({
      category: 'contract',
      title: `${p.name} retired`,
      body: `${p.name} retired at ${Math.floor(p.age)}.`
    }));
    const gone = new Set(retiring.map(p => p.id));
    state.players
      .filter(p => !p.teamId && !gone.has(p.id) && p.leftTeamId !== state.userTeamId)
      .sort((a, b) => b.overall + (b.age <= 24 ? YOUTH_EDGE : 0) - a.overall - (a.age <= 24 ? YOUTH_EDGE : 0))
      .slice(MAX_FREE_AGENTS)
      .forEach(p => gone.add(p.id));
    state.players = state.players.filter(p => !gone.has(p.id));
  }

  function refillGLeague(state) {
    state.teams.forEach(team => {
      let n = state.players.filter(p => p.teamId === team.id && p.league === 'GLEAGUE').length;
      for (; n < GLEAGUE_TARGET; n++) {
        state.players.push(generatePlayer(state, {
          teamId: team.id,
          league: 'GLEAGUE',
          pos: POSITIONS[Math.floor(Math.random() * 5)],
          baseOvr: 66 + Math.floor(Math.random() * 6),
          age: 19 + Math.floor(Math.random() * 4)
        }));
      }
    });
  }

  function runOffseasonRosters(state) {
    retireAndTrim(state);
    GM.sim.trimAiRosters(state);
    fillRosters(state);
    refillGLeague(state);
  }

  Object.assign(GM.sim, { fillRosters, runOffseasonRosters });
})(window.GM = window.GM || {});
