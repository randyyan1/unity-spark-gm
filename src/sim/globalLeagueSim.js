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

  GM.data.GLOBAL_CLUBS = GLOBAL_CLUBS;
  Object.assign(GM.sim, { ensureGlobalLeague, playGlobalRound });
})(window.GM = window.GM || {});
