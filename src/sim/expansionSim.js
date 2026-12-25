(function (GM) {
  'use strict';

  GM.sim = GM.sim || {};

  // Growing the league, which is always the user's choice: two new clubs, an expansion draft that stocks them,
  // and a place in a conference. Nothing here runs unless the user asks for it.

  const POSITIONS = ['PG', 'SG', 'SF', 'PF', 'C'];

  const clubName = club => `${club.city} ${club.nickname}`;

  /** Cities without a club yet. */
  function expansionCities(state) {
    return GM.data.EXPANSION_CITIES.filter(c => !state.teams.some(t => t.id === c.id));
  }

  /** True before the first game of a season, when new clubs can still get a full schedule. Clubs that just lost a player get a season's rest. */
  const canJoinNow = state => state.phaseIndex === 0 && !state.gamesPlayed && state.expansionLog?.[0]?.season !== state.season;

  /** Whether the league can grow now. A league without two full conferences has to reach 30 clubs first. */
  function expansionStatus(state) {
    const { CLUBS_AT_ONCE, MOST_CLUBS } = GM.data.EXPANSION;
    if (state.expansion) return { ok: false, message: 'Two clubs are already on their way.' };
    if (!GM.core.hasConferences(state)) return { ok: false, message: 'The other NBA clubs join first, before the next season.' };
    if (state.teams.length + CLUBS_AT_ONCE > MOST_CLUBS || expansionCities(state).length < CLUBS_AT_ONCE) return { ok: false, message: `The league is full at ${state.teams.length} clubs.` };
    return { ok: true, message: '' };
  }

  /** `picks` is a list of { id, nickname }. A nickname left empty keeps the suggested one. `askYou` is false when the staff's protected list is used right away. */
  function announceExpansion(picks, askYou = true) {
    const state = GM.core.getState();
    const status = expansionStatus(state);
    if (!status.ok) return status;
    const open = expansionCities(state);
    const clubs = picks.map(pick => {
      const city = open.find(c => c.id === pick.id);
      const nickname = String(pick.nickname || '').replace(/[<>&"'`]/g, '').replace(/\s+/g, ' ').trim().slice(0, GM.data.EXPANSION.NICKNAME_LENGTH);
      return city && { ...city, nickname: nickname || city.nickname };
    });
    if (clubs.length !== GM.data.EXPANSION.CLUBS_AT_ONCE || clubs.includes(undefined) || clubs[0].id === clubs[1].id) return { ok: false, message: 'Choose two different cities.' };
    state.expansion = { clubs, season: canJoinNow(state) ? state.season : state.season + 1, protect: null };
    const names = GM.core.listOf(clubs.map(clubName));
    GM.sim.leagueNews(state, `The league will add the ${names}.`);
    GM.core.pushSocial({ type: 'mail', author: 'Commissioner Office', tag: 'EXPANSION', title: `Two new clubs: ${names}`, body: 'An expansion draft will fill their squads. Every club can protect eight players and loses one at most.' });
    if (askYou) GM.core.pushInbox({
      category: 'board',
      title: 'Choose your eight protected players',
      body: `The ${names} are joining. You can protect ${GM.data.EXPANSION.PROTECTED} players from the expansion draft under Competitions, Expansion. Your staff have made a first list.`
    });
    GM.core.saveState();
    return { ok: true, message: `The ${names} are joining the league.` };
  }

  function cancelExpansion() {
    const state = GM.core.getState();
    if (!state.expansion) return { ok: false, message: 'There is no expansion to call off.' };
    const names = GM.core.listOf(state.expansion.clubs.map(clubName));
    state.expansion = null;
    GM.sim.leagueNews(state, `The league called off its plans for the ${names}.`);
    GM.core.saveState();
    return { ok: true, message: 'Expansion called off. The league stays as it is.' };
  }

  // The expansion draft

  /** Players a club could lose: the main roster, under contract for the coming season. */
  function exposedTo(state, team) {
    return GM.core.getTeamPlayers(team.id, 'NBA').filter(p => p.contractYears > 0);
  }

  /** How much a club wants to keep a player, or a new club wants to have him. */
  function worth(p) {
    const upside = p.age <= 25 ? Math.max(0, (p.pa || p.overall) - p.overall) * 0.45 : 0;
    const age = Math.max(0, p.age - 30) * 1.2;
    const overpaid = Math.max(0, (p.salary || 0) - GM.sim.marketSalary(p)) * 0.25;
    return p.overall + upside - age - overpaid;
  }

  const staffList = players => [...players].sort((a, b) => worth(b) - worth(a)).slice(0, GM.data.EXPANSION.PROTECTED).map(p => p.id);

  /** The ids of the players a club holds back. The user's own list counts once they have changed it. */
  function protectedIds(state, team = GM.core.clubOf(state)) {
    const pool = exposedTo(state, team);
    const chosen = team.id === state.userTeamId && state.expansion?.protect;
    if (!chosen) return staffList(pool);
    return chosen.filter(id => pool.some(p => p.id === id));
  }

  /** The final list. Staff fill the places the user left open or lost over the summer. */
  function finalList(state, team) {
    const ids = protectedIds(state, team);
    const rest = exposedTo(state, team).filter(p => !ids.includes(p.id));
    return [...ids, ...staffList(rest)].slice(0, GM.data.EXPANSION.PROTECTED);
  }

  function toggleProtected(playerId) {
    const state = GM.core.getState();
    if (!state.expansion) return { ok: false, message: 'There is no expansion draft coming.' };
    const now = protectedIds(state);
    const on = now.includes(playerId);
    if (!on && now.length >= GM.data.EXPANSION.PROTECTED) return { ok: false, message: `You can protect ${GM.data.EXPANSION.PROTECTED} players. Take someone off the list first.` };
    state.expansion.protect = on ? now.filter(id => id !== playerId) : [...now, playerId];
    GM.core.saveState();
    const p = GM.core.findPlayerById(playerId);
    return { ok: true, message: on ? `${p.name} can be picked in the expansion draft.` : `${p.name} is protected.` };
  }

  /** The new clubs pick in turn. Each old club loses one player at most, and nobody ends up without a centre. */
  function draftSquads(state, clubs, others) {
    const pool = others.flatMap(team => {
      const safe = new Set(finalList(state, team));
      return exposedTo(state, team).filter(p => !safe.has(p.id));
    });
    const squads = clubs.map(() => []);
    const hit = new Set();
    const log = [];
    const rounds = Math.min(GM.data.CBA.MAX_ROSTER, Math.floor(others.length / clubs.length));
    for (let round = 0; round < rounds; round++) {
      const order = round % 2 ? [...clubs.keys()].reverse() : [...clubs.keys()];
      order.forEach(i => {
        const open = pool.filter(p => !hit.has(p.teamId));
        if (!open.length) return;
        const depth = pos => squads[i].filter(p => p.pos === pos).length;
        const fewest = Math.min(...POSITIONS.map(depth));
        const value = p => worth(p) - (depth(p.pos) - fewest) * 2.5;
        const best = open.reduce((a, b) => (value(b) > value(a) ? b : a));
        hit.add(best.teamId);
        squads[i].push(best);
        log.push({ no: log.length + 1, teamId: clubs[i].id, from: best.teamId, playerId: best.id, name: best.name, pos: best.pos, ovr: best.overall });
      });
    }
    return { squads, log };
  }

  function levelDivisions(state, conf) {
    const inDiv = div => state.teams.filter(t => t.conf === conf && t.div === div);
    for (let i = 0; i < 3; i++) {
      const order = [...GM.data.DIVISIONS[conf]].sort((a, b) => inDiv(a).length - inDiv(b).length);
      const [small, big] = [order[0], order[order.length - 1]];
      if (inDiv(big).length - inDiv(small).length < 2) return;
      const near = GM.data.EXPANSION.SHIFTS[big][small];
      (inDiv(big).find(t => t.id === near) || inDiv(big)[0]).div = small;
    }
  }

  /** Keeps both conferences the same size, and every new club in a division with room. */
  function placeClubs(state, clubs) {
    const count = conf => GM.core.inConference(state, conf).length;
    const place = (club, conf, div) => {
      const limit = Math.ceil((state.teams.length / 2) / GM.data.DIVISIONS[conf].length);
      const size = d => state.teams.filter(t => t !== club && t.conf === conf && t.div === d).length;
      const best = size(div) < limit && GM.data.DIVISIONS[conf].includes(div) ? div : [...GM.data.DIVISIONS[conf]].sort((a, b) => size(a) - size(b))[0];
      Object.assign(club, { conf, div: best });
    };
    const moved = [];
    ['West', 'East'].forEach(conf => {
      const other = conf === 'West' ? 'East' : 'West';
      if (count(conf) <= count(other) + 1) return;
      const next = GM.data.EXPANSION.MOVES[conf].map(([id, div]) => ({ team: state.teams.find(t => t.id === id && t.conf === conf), div })).find(x => x.team)
        || { team: clubs.find(c => c.conf === conf), div: '' };
      place(next.team, other, next.div);
      moved.push(next.team);
    });
    clubs.filter(c => !moved.includes(c)).forEach(c => place(c, c.conf, c.div));
    GM.core.CONFERENCES.forEach(conf => levelDivisions(state, conf));
    return moved.filter(t => !clubs.includes(t));
  }

  /** Two clubs join: they pick their squads, take their place in the table and get their own draft picks. */
  function joinLeague(state) {
    const { clubs: seeds } = state.expansion;
    const season = canJoinNow(state) ? state.season : state.season + 1;
    const others = [...state.teams];
    const { squads, log } = draftSquads(state, seeds, others);
    const clubs = seeds.map((seed, i) => {
      const { farm, ...rest } = seed;
      const team = GM.core.createClub({ ...rest, name: clubName(seed), short: seed.id, gName: `${farm} ${seed.nickname}`, ownerType: 'rebuild', salary: 141, joined: season }, others.length + i);
      state.teams.push(team);
      squads[i].forEach(p => {
        GM.sim.movePlayer(p, team.id);
        p.contractYears = Math.max(p.contractYears, 2);
      });
      state.players.push(...GM.core.createFarm(team));
      return team;
    });
    const moved = placeClubs(state, clubs);
    GM.core.ensureDivisions(state);
    [...new Set(state.draftPicks.map(p => p.year))].forEach(year => GM.sim.addPickYear(state, year));
    state.expansionLog = [{ season, clubs: clubs.map(t => t.id), moved: moved.map(t => ({ id: t.id, conf: t.conf })), picks: log }, ...(state.expansionLog || [])];
    state.expansion = null;
    GM.core.migrateState(state);
    report(state, clubs, moved, log);
    return clubs;
  }

  function report(state, clubs, moved, log) {
    const names = GM.core.listOf(clubs.map(t => t.name));
    const lost = log.find(x => x.from === state.userTeamId);
    const taker = lost && GM.core.getTeam(lost.teamId);
    const shift = moved.map(t => ` The ${t.name} move to the ${t.conf} to keep the conferences level.`).join('');
    GM.sim.leagueNews(state, `The ${names} joined the league, which now has ${state.teams.length} clubs.${shift}`);
    GM.core.pushInbox({
      category: 'board',
      title: lost ? `Expansion draft: ${lost.name} goes to the ${GM.core.nickname(taker)}` : 'Expansion draft: you lost nobody',
      body: `The ${names} are in. ${lost ? `The ${taker.name} took ${lost.name} (${lost.pos}, ${lost.ovr}) from you.` : 'None of your unprotected players was picked.'}${shift} Every pick is under Competitions, Expansion.`,
      entityType: 'team',
      entityId: clubs[0].id
    });
  }

  /** Holds the expansion draft now. Only possible before the first game of a season. */
  function holdExpansionDraft() {
    const state = GM.core.getState();
    if (!state.expansion) return { ok: false, message: 'There is no expansion draft to hold.' };
    if (!canJoinNow(state)) return { ok: false, message: 'The expansion draft is held in the summer, before the next season.' };
    const clubs = joinLeague(state);
    state.schedule = GM.sim.generateSchedule(state.teams);
    GM.core.saveState();
    return { ok: true, message: `The ${GM.core.listOf(clubs.map(t => t.name))} are in the league.` };
  }

  /**
   * Adds two clubs in one step, before the first game: announces them and holds the expansion draft with the staff's protected list.
   * A new career can call this right after it is created. `picks` is a list of two { id, nickname }.
   */
  function expandLeague(picks) {
    const result = announceExpansion(picks, false);
    return result.ok ? holdExpansionDraft() : result;
  }

  /** Runs in the summer, after contracts end and before clubs sign free agents. */
  function runExpansionSummer(state) {
    if (state.expansion && state.expansion.season <= state.season + 1) joinLeague(state);
  }

  Object.assign(GM.sim, {
    expansionCities,
    expansionStatus,
    announceExpansion,
    cancelExpansion,
    protectedIds,
    exposedTo,
    toggleProtected,
    holdExpansionDraft,
    expandLeague,
    runExpansionSummer,
    canJoinNow
  });
})(window.GM = window.GM || {});
