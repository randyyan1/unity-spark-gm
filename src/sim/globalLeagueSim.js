(function (GM) {
  'use strict';

  GM.data = GM.data || {};
  GM.sim = GM.sim || {};

  const GLOBAL_CLUBS = [
    { id: 'RMA', name: 'Real Madrid Baloncesto', short: 'RMA', city: 'Madrid', country: 'ESP', conf: 'EuroLeague', div: 'Europe', arena: 'WiZink Center', founded: 1931, prestige: 90, level: 82, ownerType: 'win_now', colors: ['#1d4ed8', '#f8fafc'] },
    { id: 'OLY', name: 'Olympiacos Piraeus', short: 'OLY', city: 'Piraeus', country: 'GRE', conf: 'EuroLeague', div: 'Europe', arena: 'Peace and Friendship Stadium', founded: 1931, prestige: 88, level: 81, ownerType: 'win_now', colors: ['#dc2626', '#f8fafc'] },
    { id: 'PAO', name: 'Panathinaikos Athens', short: 'PAO', city: 'Athens', country: 'GRE', conf: 'EuroLeague', div: 'Europe', arena: 'OAKA Arena', founded: 1919, prestige: 89, level: 81, ownerType: 'win_now', colors: ['#15803d', '#f8fafc'] },
    { id: 'FNB', name: 'Fenerbahce Beko', short: 'FNB', city: 'Istanbul', country: 'TUR', conf: 'EuroLeague', div: 'Europe', arena: 'Ulker Sports Arena', founded: 1913, prestige: 86, level: 80, ownerType: 'win_now', colors: ['#eab308', '#1e3a8a'] },
    { id: 'FCB', name: 'FC Barcelona', short: 'FCB', city: 'Barcelona', country: 'ESP', conf: 'EuroLeague', div: 'Europe', arena: 'Palau Blaugrana', founded: 1926, prestige: 88, level: 80, ownerType: 'balanced', colors: ['#991b1b', '#1d4ed8'] },
    { id: 'ASM', name: 'AS Monaco', short: 'ASM', city: 'Monaco', country: 'FRA', conf: 'EuroLeague', div: 'Europe', arena: 'Salle Gaston Medecin', founded: 1924, prestige: 84, level: 79, ownerType: 'win_now', colors: ['#e11d48', '#f8fafc'] },
    { id: 'PRT', name: 'Partizan Belgrade', short: 'PRT', city: 'Belgrade', country: 'SRB', conf: 'EuroLeague', div: 'Europe', arena: 'Belgrade Arena', founded: 1945, prestige: 85, level: 78, ownerType: 'balanced', colors: ['#27272a', '#f8fafc'] },
    { id: 'VIR', name: 'Virtus Bologna', short: 'VIR', city: 'Bologna', country: 'ITA', conf: 'EuroLeague', div: 'Europe', arena: 'Segafredo Arena', founded: 1929, prestige: 83, level: 77, ownerType: 'balanced', colors: ['#18181b', '#e2e8f0'] },
    { id: 'BAY', name: 'Bayern Munich', short: 'BAY', city: 'Munich', country: 'GER', conf: 'EuroLeague', div: 'Europe', arena: 'SAP Garden', founded: 1946, prestige: 82, level: 77, ownerType: 'balanced', colors: ['#b91c1c', '#f8fafc'] },
    { id: 'MEL', name: 'Melbourne United', short: 'MEL', city: 'Melbourne', country: 'AUS', conf: 'NBL / Global', div: 'Asia-Pacific', arena: 'John Cain Arena', founded: 1984, prestige: 80, level: 76, ownerType: 'balanced', colors: ['#0f172a', '#38bdf8'] },
    { id: 'SYD', name: 'Sydney Kings', short: 'SYD', city: 'Sydney', country: 'AUS', conf: 'NBL / Global', div: 'Asia-Pacific', arena: 'Qudos Bank Arena', founded: 1988, prestige: 80, level: 76, ownerType: 'balanced', colors: ['#6b21a8', '#facc15'] },
    { id: 'ALV', name: 'Alvark Tokyo', short: 'ALV', city: 'Tokyo', country: 'JPN', conf: 'NBL / Global', div: 'Asia-Pacific', arena: 'Yoyogi National Gymnasium', founded: 1948, prestige: 78, level: 75, ownerType: 'rebuild', colors: ['#111827', '#ef4444'] }
  ];

  const POS5 = ['PG', 'SG', 'SF', 'PF', 'C'];
  const MINUTES = [33, 32, 31, 30, 28, 24, 22, 20, 12, 8];

  function ensureGlobalLeague(state) {
    if (!state) return;
    if (Array.isArray(state.globalClubs) && state.globalClubs.length) return;
    state.globalClubs = GLOBAL_CLUBS.map(c => ({
      ...c,
      w: 0,
      l: 0,
      pf: 0,
      pa: 0,
      recent: []
    }));
    // Populate full 10-man rosters for each global club using worldProPlayers + generated players
    const existing = state.worldProPlayers || [];
    const pool = [...existing];
    state.globalClubs.forEach((club, ci) => {
      const assigned = [];
      for (let i = 0; i < 10; i++) {
        const pos = POS5[i % 5];
        let p = i < 2 ? pool.shift() : null;
        if (!p) {
          p = GM.core.createPlayer({
            teamId: null,
            league: club.conf,
            pos,
            archetype: GM.core.archetypeFor(pos),
            age: 20 + ((ci * 3 + i * 2) % 13),
            baseOvr: GM.core.clamp(club.level - 4 + (i < 5 ? 3 : -3) + ((ci + i) % 4), 68, 86),
            nationality: i % 2 === 0 ? club.country : GM.core.randNation(0.4)
          });
          state.worldProPlayers = state.worldProPlayers || [];
          state.worldProPlayers.push(p);
        }
        p.globalClubId = club.id;
        p.league = club.conf;
        assigned.push(p.id);
      }
      club.rosterIds = assigned;
    });
  }

  function playGlobalRound(state, roundNumber) {
    ensureGlobalLeague(state);
    const clubs = state.globalClubs || [];
    if (clubs.length < 2) return;
    // Play ~44 games per season across the 82-round NBA calendar
    const gamesBy = n => Math.ceil((n * 44) / (GM.data.CBA?.REG_GAMES || 82));
    if (gamesBy(roundNumber) === gamesBy(roundNumber - 1)) return;

    const shuffled = [...clubs].sort((a, b) => GM.core.hash01(`${state.season}:${roundNumber}:${a.id}`) - GM.core.hash01(`${state.season}:${roundNumber}:${b.id}`));
    for (let i = 0; i + 1 < shuffled.length; i += 2) {
      const home = shuffled[i];
      const away = shuffled[i + 1];
      const rosterOf = c => {
        const players = (state.worldProPlayers || []).filter(p => p.globalClubId === c.id && !p.injury).sort((a, b) => b.overall - a.overall).slice(0, 10);
        const minutesById = {};
        players.forEach((p, idx) => { minutesById[p.id] = MINUTES[idx] || 10; });
        const rating = players.length ? players.reduce((s, p, idx) => s + p.overall * (MINUTES[idx] || 10), 0) / 240 : c.level;
        return { players, minutesById, rating };
      };
      const hSq = rosterOf(home);
      const aSq = rosterOf(away);
      const edge = (hSq.rating + 2.0 - aSq.rating) * 0.85;
      const hScore = Math.round(86 + edge + (GM.sim.gauss ? GM.sim.gauss() * 8 : 0));
      let aScore = Math.round(86 - edge + (GM.sim.gauss ? GM.sim.gauss() * 8 : 0));
      if (hScore === aScore) aScore += Math.random() < 0.5 ? 2 : -2;

      const applyStats = (sq, score) => {
        if (!sq.players.length || !GM.sim.simBoxScore) return;
        const lines = GM.sim.simBoxScore(sq, score);
        sq.players.forEach(p => {
          const line = lines[p.id];
          if (!line) return;
          const st = p.globalStats || (p.globalStats = { gp: 0, min: 0, pts: 0, reb: 0, ast: 0 });
          st.gp += 1;
          st.min += line.min;
          st.pts += line.pts;
          st.reb += line.reb;
          st.ast += line.ast;
        });
      };
      applyStats(hSq, hScore);
      applyStats(aSq, aScore);

      home.pf += hScore; home.pa += aScore;
      away.pf += aScore; away.pa += hScore;
      if (hScore > aScore) {
        home.w += 1; away.l += 1;
        home.recent = [...(home.recent || []).slice(-4), 'W'];
        away.recent = [...(away.recent || []).slice(-4), 'L'];
      } else {
        away.w += 1; home.l += 1;
        away.recent = [...(away.recent || []).slice(-4), 'W'];
        home.recent = [...(home.recent || []).slice(-4), 'L'];
      }
    }
  }


  function buyoutFeeOf(p) {
    const ovr = Math.round(p?.overall || 75);
    return Math.round(GM.core.clamp(0.5 + Math.max(0, ovr - 72) * 0.16, 0.5, 2.8) * 10) / 10;
  }

  function signGlobalPlayer(playerId) {
    const state = GM.core.getState();
    const team = GM.core.getUserTeam();
    const pool = state.worldProPlayers || [];
    const idx = pool.findIndex(p => p.id === playerId);
    if (idx < 0) return { ok: false, message: 'Player not found in Global Pro League.' };
    const roster = GM.core.getTeamPlayers(team.id, 'NBA');
    if (roster.length >= (GM.data.CBA?.MAX_ROSTER || 15)) {
      return { ok: false, message: 'Roster is full (15 players). Waive or assign a player first.' };
    }
    const p = pool[idx];
    const club = (state.globalClubs || []).find(c => c.id === p.globalClubId);
    const fee = buyoutFeeOf(p);
    const salary = Math.round(GM.core.clamp((p.overall - 68) * 0.65, 2.2, 14.5) * 10) / 10;
    const years = 2;

    pool.splice(idx, 1);
    if (club && Array.isArray(club.rosterIds)) {
      club.rosterIds = club.rosterIds.filter(id => id !== p.id);
    }
    delete p.globalClubId;
    p.teamId = team.id;
    p.league = 'NBA';
    p.salary = salary;
    p.contractYears = years;
    p.option = null;
    p.noTrade = false;
    p.contract = { salary, yearsLeft: years, option: null, noTrade: false };
    p.squadRole = p.overall >= 82 ? 'starter' : p.overall >= 76 ? 'sixth' : 'rotation';
    p.acquiredFrom = club ? club.name : 'Global Pro League';
    state.players.push(p);
    if (team.finances) team.finances.cash = Math.round(((team.finances.cash || 20) - fee) * 10) / 10;

    if (GM.core.pushInbox) {
      GM.core.pushInbox({
        category: 'contract',
        title: `International Signing: ${p.name} joins ${team.short}`,
        body: `${team.name} paid a $${fee}M FIBA buyout to ${club ? club.name : 'his international club'} to bring ${p.name} (${Math.round(p.overall)} OVR) to the NBA on a ${years}-year, $${salary}M/yr deal.`,
        entityType: 'player',
        entityId: p.id,
        attachment: {
          type: 'dealConfirm',
          kind: 'signing',
          playerId: p.id,
          teamId: team.id,
          terms: `${years} yrs · $${salary}M / yr (+ $${fee}M buyout from ${club ? club.name : 'Global League'})`,
          boardReaction: `Front office likes adding proven international talent (${Math.round(p.overall)} OVR) without giving up draft capital.`,
          fanReaction: `Fans are buzzing to see how ${p.name}'s ${club ? club.conf : 'international'} game translates to the NBA.`
        }
      });
    }
    GM.core.saveState();
    GM.ui.renderAll();
    return { ok: true, message: `Signed ${p.name} ($${fee}M buyout, $${salary}M/yr).` };
  }

  function assignToGLeague(playerId) {
    const state = GM.core.getState();
    const team = GM.core.getUserTeam();
    const p = GM.core.findPlayerById(playerId);
    if (!p || p.teamId !== team.id) return { ok: false, message: 'Player is not on your roster.' };
    const active = GM.core.getTeamPlayers(team.id, 'NBA');
    if (active.length <= 10) return { ok: false, message: 'Keep at least 10 active players on your NBA roster.' };
    p.league = 'GLEAGUE';
    p.assignedGLeague = true;
    p.farm = p.farm || { gp: 0, pts: 0, reb: 0, ast: 0 };
    GM.core.saveState();
    GM.ui.renderAll();
    return { ok: true, message: `Assigned ${p.name} to ${team.gName} for development minutes.` };
  }

  function recallFromGLeague(playerId) {
    const team = GM.core.getUserTeam();
    const p = GM.core.findPlayerById(playerId);
    if (!p || p.teamId !== team.id) return { ok: false, message: 'Player not found.' };
    p.league = 'NBA';
    p.assignedGLeague = false;
    GM.core.saveState();
    GM.ui.renderAll();
    return { ok: true, message: `Recalled ${p.name} from ${team.gName} to the NBA roster.` };
  }

  function callUpGLeaguePlayer(playerId) {
    const state = GM.core.getState();
    const team = GM.core.getUserTeam();
    const p = GM.core.findPlayerById(playerId);
    if (!p) return { ok: false, message: 'G League player not found.' };
    if (p.teamId === team.id) return recallFromGLeague(playerId);
    if (GM.core.getTeamPlayers(team.id, 'NBA').length >= (GM.data.CBA?.MAX_ROSTER || 15)) {
      return { ok: false, message: 'Roster is full (15 players). Waive or assign someone first.' };
    }
    p.teamId = team.id;
    p.league = 'NBA';
    p.twoWay = true;
    p.salary = 1.2;
    p.contractYears = 1;
    p.option = null;
    p.noTrade = false;
    p.contract = { salary: 1.2, yearsLeft: 1, option: null, noTrade: false };
    p.squadRole = 'depth';
    if (GM.core.pushInbox) {
      GM.core.pushInbox({
        category: 'contract',
        title: `G League Call-Up: ${p.name} signed to Two-Way Deal`,
        body: `${team.name} called up ${p.name} (${Math.round(p.overall)} OVR) from the G League on a 1-year, $1.2M two-way contract.`,
        entityType: 'player',
        entityId: p.id,
        attachment: {
          type: 'dealConfirm',
          kind: 'signing',
          playerId: p.id,
          teamId: team.id,
          terms: '1 yr · $1.2M Two-Way Call-Up',
          boardReaction: 'Smart low-cost depth addition from the G League pipeline.',
          fanReaction: `Supporters love seeing a G League grinder earn a shot with ${team.short}.`
        }
      });
    }
    GM.core.saveState();
    GM.ui.renderAll();
    return { ok: true, message: `Called up ${p.name} on a Two-Way deal ($1.2M).` };
  }

  GM.actions = GM.actions || {};
  Object.assign(GM.actions, {
    signGlobalPlayer: id => { const r = signGlobalPlayer(id); if (GM.ui.showToast && r.message) GM.ui.showToast(r.message); },
    assignToGLeague: id => { const r = assignToGLeague(id); if (GM.ui.showToast && r.message) GM.ui.showToast(r.message); },
    recallFromGLeague: id => { const r = recallFromGLeague(id); if (GM.ui.showToast && r.message) GM.ui.showToast(r.message); },
    callUpGLeaguePlayer: id => { const r = callUpGLeaguePlayer(id); if (GM.ui.showToast && r.message) GM.ui.showToast(r.message); }
  });

  GM.data.GLOBAL_CLUBS = GLOBAL_CLUBS;

  /** Resets Global Pro League standings/stats, ages & retires veterans, and replenishes all 12 clubs to 10 players each offseason. */
  function resetGlobalSeason(state) {
    ensureGlobalLeague(state);
    const clubs = state.globalClubs || [];
    if (!clubs.length) return;
    // Record outgoing Global Pro League champion if games were played
    const top = [...clubs].sort((a, b) => (b.w || 0) - (a.w || 0) || ((b.pf || 0) - (b.pa || 0)) - ((a.pf || 0) - (a.pa || 0)))[0];
    if (top && ((top.w || 0) + (top.l || 0)) > 0) {
      state.globalHistory = state.globalHistory || [];
      state.globalHistory.unshift({ year: state.year, champion: top.name, record: `${top.w}-${top.l}` });
      if (state.globalHistory.length > 30) state.globalHistory.length = 30;
    }
    // Reset club standings
    clubs.forEach(c => { c.w = 0; c.l = 0; c.pf = 0; c.pa = 0; c.recent = []; });
    // Age players, reset season stats, and retire veterans >= 37
    state.worldProPlayers = (state.worldProPlayers || []).filter(p => {
      p.age = (p.age || 24) + 1;
      p.globalStats = { gp: 0, min: 0, pts: 0, reb: 0, ast: 0 };
      if (p.age >= 37) return false;
      if (p.age <= 24) p.overall = GM.core.clamp(Math.round((p.overall || 75) + 1), 66, 89);
      else if (p.age >= 33) p.overall = GM.core.clamp(Math.round((p.overall || 75) - 1), 64, 88);
      return true;
    });
    // Replenish each club back to 10 players
    clubs.forEach((club, ci) => {
      const roster = state.worldProPlayers.filter(p => p.globalClubId === club.id);
      for (let i = roster.length; i < 10; i++) {
        const pos = POS5[i % 5];
        const fresh = GM.core.createPlayer({
          teamId: null,
          league: club.conf,
          pos,
          archetype: GM.core.archetypeFor(pos),
          age: 19 + ((state.year + ci + i) % 7),
          baseOvr: GM.core.clamp(club.level - 5 + ((state.year + ci + i) % 8), 68, 84),
          nationality: i % 2 === 0 ? club.country : GM.core.randNation(0.4)
        });
        fresh.globalClubId = club.id;
        fresh.league = club.conf;
        fresh.globalStats = { gp: 0, min: 0, pts: 0, reb: 0, ast: 0 };
        state.worldProPlayers.push(fresh);
        roster.push(fresh);
      }
      club.rosterIds = roster.map(p => p.id);
    });
  }

  Object.assign(GM.sim, { ensureGlobalLeague, playGlobalRound, resetGlobalSeason, buyoutFeeOf, signGlobalPlayer, assignToGLeague, recallFromGLeague, callUpGLeaguePlayer });
})(window.GM = window.GM || {});
