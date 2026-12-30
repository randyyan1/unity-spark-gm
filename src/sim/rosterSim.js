(function (GM) {
  'use strict';

  GM.sim = GM.sim || {};

  const POSITIONS = ['PG', 'SG', 'SF', 'PF', 'C'];
  const AI_TARGET = 10;
  const USER_MINIMUM = 8;
  const GLEAGUE_TARGET = 3;
  const RETIRE_AGE = 39;
  const FREE_AGENTS_PER_CLUB = 2;
  const YOUTH_EDGE = 5;
  const MARKET_GAMES = [6, 18, 36, 60];

  function nbaRoster(state, teamId) {
    return state.players.filter(p => p.teamId === teamId && p.league === 'NBA');
  }

  function thinnestPosition(roster) {
    const counts = POSITIONS.map(pos => ({ pos, n: roster.filter(p => p.pos === pos).length }));
    return counts.sort((a, b) => a.n - b.n)[0].pos;
  }

  function generatePlayer(state, { teamId, league, pos, baseOvr, age }) {
    const player = GM.core.createPlayer({
      teamId,
      league,
      pos,
      archetype: GM.core.archetypeFor(pos),
      age,
      baseOvr,
      nationality: GM.core.randNation()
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

  /** How many players the user's club is short of a playable roster. Staff sign that many before the next game. */
  const squadGap = state => Math.max(0, USER_MINIMUM - nbaRoster(state, state.userTeamId).length);

  /**
   * Contracts expire every summer, so every club needs a way back to a playable roster.
   * Order: own G League call-ups, then free agents, then a minimum-salary signing.
   * A club never signs a player the user just lost until the season starts.
   */
  function fillRosters(state, { includeUser = false } = {}) {
    const added = [];
    const touched = new Map();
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
          if (pick === callUp) pick.calledUp = true;
          // A call-up keeps the deal they are on.
          placeOnRoster(pick, team.id, (pick === callUp && pick.contractYears) || GM.sim.aiDealLength(pick, pick === callUp));
        } else {
          pick = generatePlayer(state, {
            teamId: team.id,
            league: 'NBA',
            pos,
            baseOvr: 71 + Math.floor(Math.random() * 5),
            age: 22 + Math.floor(Math.random() * 9)
          });
          pick.salary = 2;
          pick.contractYears = 1;
          state.players.push(pick);
        }
        const info = touched.get(team.id) || { promotedId: null, addedIds: [] };
        if (pick === callUp) info.promotedId = pick.id;
        else info.addedIds.push(pick.id);
        touched.set(team.id, info);
        if (isUser) added.push(pick);
        roster = nbaRoster(state, team.id);
      }
    });

    if (state === GM.core.getState() && GM.sim.adjustRotation) {
      touched.forEach((info, teamId) => {
        const team = state.teams.find(t => t.id === teamId);
        if (team && (team.id === state.userTeamId || team.tactics?.rotation?.length)) GM.sim.adjustRotation(team, info);
      });
    }

    if (added.length && GM.core.pushInbox) {
      GM.core.pushInbox({
        category: 'contract',
        title: `Roster filled to ${USER_MINIMUM} players`,
        body: `You were short of a playable roster, so staff added ${added.map(p => p.name).join(', ')}.`
      });
    }
    return added;
  }

  /** Players stop when nobody wants them any more or when their game has gone, and at 39 at the latest. */
  function callsItADay(p) {
    if (p.age >= RETIRE_AGE) return true;
    if (p.age < 34) return false;
    const pull = (p.teamId ? 0 : 0.45) + Math.max(0, 78 - p.overall) * 0.05 + (p.age - 34) * 0.05;
    return Math.random() < pull;
  }

  function retireAndTrim(state) {
    const retiring = state.players.filter(callsItADay);
    retiring.forEach(p => GM.sim.recordRetirement(state, p));
    const gone = new Set(retiring.map(p => p.id));
    state.players
      .filter(p => !p.teamId && !gone.has(p.id) && p.leftTeamId !== state.userTeamId)
      .sort((a, b) => b.overall + (b.age <= 24 ? YOUTH_EDGE : 0) - a.overall - (a.age <= 24 ? YOUTH_EDGE : 0))
      .slice(state.teams.length * FREE_AGENTS_PER_CLUB)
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
          baseOvr: 69 + Math.floor(Math.random() * 6),
          age: 19 + Math.floor(Math.random() * 4)
        }));
      }
    });
  }

  /**
   * AI clubs with a full bench still sign a free agent who is clearly better than what they have.
   * The user gets a first look at anyone who just left the user's club.
   * An injury puts clubs off during the season, but not in the summer, when there is time to heal.
   */
  function signFreeAgents(state, perClub, inSeason) {
    const taken = {};
    const market = state.players.filter(p => !p.teamId && (inSeason ? !p.injury : p.leftTeamId !== state.userTeamId)).sort((a, b) => b.overall - a.overall);
    market.forEach(p => {
      const suitors = state.teams.filter(t => t.id !== state.userTeamId && (taken[t.id] || 0) < perClub).map(t => {
        const squad = nbaRoster(state, t.id).sort((a, b) => b.overall - a.overall);
        const bench = squad[8]?.overall || 0;
        const same = squad.filter(x => x.pos === p.pos && x.overall >= p.overall).length;
        return { t, squad, gain: p.overall - bench - same * 2, room: GM.sim.getWageRoom(t.id) };
      }).filter(s => s.gain >= 3 && (s.room >= 2 || s.gain >= 6 || s.squad.length < AI_TARGET));
      const best = suitors.sort((a, b) => (b.gain + Math.min(25, b.room) * 0.4) - (a.gain + Math.min(25, a.room) * 0.4))[0];
      if (!best) return;
      const asking = GM.sim.marketSalary(p);
      p.salary = Number(Math.max(2, Math.min(asking, best.room)).toFixed(1));
      placeOnRoster(p, best.t.id, p.salary < asking * 0.8 ? 1 : 2 + Math.floor(Math.random() * 2));
      p.league = 'NBA';
      p.squadRole = null;
      taken[best.t.id] = (taken[best.t.id] || 0) + 1;
      GM.fans.leagueMove(state, p, best.t);
      if (p.overall >= 84) GM.sim.leagueNews(state, `${best.t.name} signed free agent ${p.name} (${p.pos}, ${p.overall}).`);
    });
    GM.sim.trimAiRosters(state);
  }

  /** A few market days a season, so good players do not sit at home all year. */
  function runMarketDay(state) {
    const key = `${state.season}:${state.gamesPlayed}`;
    if (state.phaseIndex > 5 || !MARKET_GAMES.includes(state.gamesPlayed) || state.marketMark === key) return;
    state.marketMark = key;
    signFreeAgents(state, 1, true);
  }

  function runOffseasonRosters(state) {
    retireAndTrim(state);
    GM.sim.trimAiRosters(state);
    signFreeAgents(state, 2, false);
    fillRosters(state);
    refillGLeague(state);
  }

  Object.assign(GM.sim, { squadGap, fillRosters, runMarketDay, runOffseasonRosters });
})(window.GM = window.GM || {});
