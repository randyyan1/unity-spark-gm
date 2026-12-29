(function (GM) {
  'use strict';

  GM.clubSite = GM.clubSite || {};

  // Authentic franchise metadata for the 30 NBA clubs (with clean fallbacks for expansion teams).
  const CLUB_META = {
    BOS: { founded: 1946, arena: 'TD Garden', rival: 'LAL', titles: 18, confTitles: 23, divTitles: 34, nickname: 'Celtics' },
    BKN: { founded: 1967, arena: 'Barclays Center', rival: 'NYK', titles: 0, confTitles: 2, divTitles: 5, nickname: 'Nets' },
    NYK: { founded: 1946, arena: 'Madison Square Garden', rival: 'BOS', titles: 2, confTitles: 8, divTitles: 8, nickname: 'Knicks' },
    PHI: { founded: 1946, arena: 'Wells Fargo Center', rival: 'BOS', titles: 3, confTitles: 9, divTitles: 12, nickname: '76ers' },
    TOR: { founded: 1995, arena: 'Scotiabank Arena', rival: 'BOS', titles: 1, confTitles: 1, divTitles: 7, nickname: 'Raptors' },
    CHI: { founded: 1966, arena: 'United Center', rival: 'DET', titles: 6, confTitles: 6, divTitles: 9, nickname: 'Bulls' },
    CLE: { founded: 1970, arena: 'Rocket Mortgage FieldHouse', rival: 'GSW', titles: 1, confTitles: 5, divTitles: 7, nickname: 'Cavaliers' },
    DET: { founded: 1941, arena: 'Little Caesars Arena', rival: 'CHI', titles: 3, confTitles: 7, divTitles: 11, nickname: 'Pistons' },
    IND: { founded: 1967, arena: 'Gainbridge Fieldhouse', rival: 'NYK', titles: 0, confTitles: 1, divTitles: 6, nickname: 'Pacers' },
    MIL: { founded: 1968, arena: 'Fiserv Forum', rival: 'BOS', titles: 2, confTitles: 3, divTitles: 19, nickname: 'Bucks' },
    ATL: { founded: 1946, arena: 'State Farm Arena', rival: 'MIA', titles: 1, confTitles: 4, divTitles: 12, nickname: 'Hawks' },
    CHA: { founded: 1988, arena: 'Spectrum Center', rival: 'MIA', titles: 0, confTitles: 0, divTitles: 0, nickname: 'Hornets' },
    MIA: { founded: 1988, arena: 'Kaseya Center', rival: 'BOS', titles: 3, confTitles: 7, divTitles: 16, nickname: 'Heat' },
    ORL: { founded: 1989, arena: 'Kia Center', rival: 'MIA', titles: 0, confTitles: 2, divTitles: 7, nickname: 'Magic' },
    WAS: { founded: 1961, arena: 'Capital One Arena', rival: 'CLE', titles: 1, confTitles: 4, divTitles: 8, nickname: 'Wizards' },
    DEN: { founded: 1967, arena: 'Ball Arena', rival: 'LAL', titles: 1, confTitles: 1, divTitles: 10, nickname: 'Nuggets' },
    MIN: { founded: 1989, arena: 'Target Center', rival: 'DEN', titles: 0, confTitles: 0, divTitles: 1, nickname: 'Timberwolves' },
    OKC: { founded: 1967, arena: 'Paycom Center', rival: 'DAL', titles: 1, confTitles: 4, divTitles: 12, nickname: 'Thunder' },
    POR: { founded: 1970, arena: 'Moda Center', rival: 'LAL', titles: 1, confTitles: 3, divTitles: 6, nickname: 'Trail Blazers' },
    UTA: { founded: 1974, arena: 'Delta Center', rival: 'DEN', titles: 0, confTitles: 2, divTitles: 11, nickname: 'Jazz' },
    GSW: { founded: 1946, arena: 'Chase Center', rival: 'LAL', titles: 7, confTitles: 12, divTitles: 12, nickname: 'Warriors' },
    LAC: { founded: 1970, arena: 'Intuit Dome', rival: 'LAL', titles: 0, confTitles: 0, divTitles: 3, nickname: 'Clippers' },
    LAL: { founded: 1947, arena: 'Crypto.com Arena', rival: 'BOS', titles: 17, confTitles: 32, divTitles: 33, nickname: 'Lakers' },
    PHX: { founded: 1968, arena: 'Footprint Center', rival: 'SAS', titles: 0, confTitles: 3, divTitles: 8, nickname: 'Suns' },
    SAC: { founded: 1923, arena: 'Golden 1 Center', rival: 'LAL', titles: 1, confTitles: 1, divTitles: 6, nickname: 'Kings' },
    DAL: { founded: 1980, arena: 'American Airlines Center', rival: 'SAS', titles: 1, confTitles: 3, divTitles: 5, nickname: 'Mavericks' },
    HOU: { founded: 1967, arena: 'Toyota Center', rival: 'DAL', titles: 2, confTitles: 4, divTitles: 8, nickname: 'Rockets' },
    MEM: { founded: 1995, arena: 'FedExForum', rival: 'GSW', titles: 0, confTitles: 0, divTitles: 2, nickname: 'Grizzlies' },
    NOP: { founded: 2002, arena: 'Smoothie King Center', rival: 'MEM', titles: 0, confTitles: 0, divTitles: 1, nickname: 'Pelicans' },
    SAS: { founded: 1967, arena: 'Frost Bank Center', rival: 'DAL', titles: 5, confTitles: 6, divTitles: 22, nickname: 'Spurs' }
  };

  function meta(team) {
    if (!team) return { founded: 2026, arena: 'Main Arena', rival: null, titles: 0, confTitles: 0, divTitles: 0, nickname: '' };
    return CLUB_META[team.id] || {
      founded: 2026,
      arena: `${team.city || team.name} Arena`,
      rival: null,
      titles: 0,
      confTitles: 0,
      divTitles: 0,
      nickname: GM.core.nickname(team)
    };
  }

  function facilityLabel(level) {
    const n = Number(level) || 5;
    if (n >= 9) return { text: 'State-of-the-art', cls: 'good' };
    if (n >= 7) return { text: 'Great', cls: 'good' };
    if (n >= 5) return { text: 'Good', cls: 'info' };
    if (n >= 3) return { text: 'Adequate', cls: 'warn' };
    return { text: 'Basic', cls: 'bad' };
  }

  function conferenceStandings(state, conf) {
    return state.teams
      .filter(t => t.conf === conf)
      .sort((a, b) => (b.w / Math.max(1, b.w + b.l)) - (a.w / Math.max(1, a.w + a.l)) || b.w - a.w || b.prestige - a.prestige);
  }

  function currentSeed(state, team) {
    const list = conferenceStandings(state, team.conf);
    const idx = list.findIndex(t => t.id === team.id);
    return idx >= 0 ? idx + 1 : 8;
  }

  /**
   * Builds a multi-season conference finish series (1 = 1st in conf, 15 = 15th) for the League History chart.
   * Seeds realistic pre-save recent history deterministically from club prestige/level, then appends live seasons.
   */
  function seasonSeries(state, teamId) {
    const team = GM.core.getTeam(teamId);
    if (!team) return [];
    const baseYear = GM.data.FIRST_YEAR || 2026;
    const preCount = 8;
    const series = [];
    const baseRank = GM.core.clamp(Math.round(16 - ((team.level || 82) - 73) * 0.9), 2, 14);
    for (let i = preCount; i >= 1; i--) {
      const y = baseYear - i;
      const h = GM.core.hash01(`${team.id}:hist:${y}`);
      const drift = Math.round((h - 0.5) * 8);
      const pos = GM.core.clamp(baseRank + drift, 1, 15);
      const label = `${String(y).slice(2)}/${String(y + 1).slice(2)}`;
      series.push({ season: 1 - i, label, pos, live: false });
    }
    // Live completed seasons
    (state.seasonHistory || []).forEach(h => {
      const y = baseYear + (h.season - 1);
      const label = `${String(y).slice(2)}/${String(y + 1).slice(2)}`;
      let pos = null;
      if (h.standings && h.standings[team.id]) pos = h.standings[team.id];
      else if (h.team === team.short || h.team === team.name) {
        pos = GM.core.clamp(Math.round(16 - (h.w / 82) * 15), 1, 15);
      } else {
        const hh = GM.core.hash01(`${team.id}:live:${h.season}`);
        pos = GM.core.clamp(baseRank + Math.round((hh - 0.5) * 6), 1, 15);
      }
      series.push({ season: h.season, label, pos, live: true });
    });
    // Current season
    const curY = baseYear + (state.season - 1);
    series.push({
      season: state.season,
      label: `${String(curY).slice(2)}/${String(curY + 1).slice(2)}`,
      pos: currentSeed(state, team),
      live: true,
      current: true
    });
    return series.slice(-12);
  }

  /**
   * Computes a club's Legends, Icons, and Favoured Personnel by scoring every player
   * who has played for the club (active, former, Hall of Fame, plus deterministic club-era alumni
   * so day-1 saves already have a living benchmark to surpass).
   */
  function legacy(state, teamId) {
    const team = GM.core.getTeam(teamId);
    if (!team) return { legends: [], icons: [], favoured: [], all: [] };
    const m = meta(team);
    const curYear = state.year || GM.data.FIRST_YEAR || 2026;
    const candidates = [];

    // Helper: count awards won by a player while with this team
    const teamAwardsFor = p => {
      const list = [];
      (state.awards || []).forEach(a => {
        if ((a.playerId === p.id || a.name === p.name) && (a.team === team.short || a.team === team.name || a.teamId === team.id)) {
          list.push(a.label);
        }
      });
      (p.honours || []).forEach(h => {
        if (!list.includes(h)) list.push(h);
      });
      return list;
    };

    // 1. Evaluate all active players who are currently on or previously played for this team
    (state.players || []).forEach(p => {
      const spans = GM.clubs ? GM.clubs.spans(p).filter(s => s.id === team.id) : [];
      const onClub = p.teamId === team.id;
      if (!onClub && !spans.length) return;

      const pastAtClub = GM.records.seasonsOf(p).filter(h => h.team === team.short || h.team === team.id);
      const curStats = onClub ? GM.sim.perGame(p) : { gp: 0, pts: 0, reb: 0, ast: 0 };
      const poStats = onClub ? GM.sim.playoffAverages(p) : { gp: 0, pts: 0 };

      const spanYears = spans.reduce((sum, s) => sum + Math.max(1, (s.to ?? curYear) - s.from + 1), 0);
      const seasons = Math.max(pastAtClub.length + (onClub ? 1 : 0), spanYears);
      const gp = (curStats.gp || 0) + pastAtClub.reduce((sum, h) => sum + (h.gp || 0), 0);
      const totalPts = (curStats.gp || 0) * (curStats.pts || 0) + pastAtClub.reduce((sum, h) => sum + (h.gp || 0) * Number(h.pts || 0), 0);
      const totalReb = (curStats.gp || 0) * (curStats.reb || 0) + pastAtClub.reduce((sum, h) => sum + (h.gp || 0) * Number(h.reb || 0), 0);
      const totalAst = (curStats.gp || 0) * (curStats.ast || 0) + pastAtClub.reduce((sum, h) => sum + (h.gp || 0) * Number(h.ast || 0), 0);
      const ppg = gp > 0 ? totalPts / gp : 0;
      const rpg = gp > 0 ? totalReb / gp : 0;
      const apg = gp > 0 ? totalAst / gp : 0;
      const peakOvr = Math.max(Math.round(p.overall || 75), ...pastAtClub.map(h => Number(h.ovr) || 0));
      const awards = teamAwardsFor(p);

      // Weight awards heavily (MVP / Finals MVP / Championship / All-NBA / All-Star)
      const awardPts = awards.reduce((sum, a) => {
        const low = String(a).toLowerCase();
        if (low.includes('finals mvp') || low.includes('champion')) return sum + 42;
        if (low.includes('mvp')) return sum + 40;
        if (low.includes('dpoy') || low.includes('all-nba')) return sum + 22;
        if (low.includes('all-star') || low.includes('sixth')) return sum + 14;
        return sum + 8;
      }, 0);

      // Performance + tenure + draft/homegrown loyalty + awards
      const draftedHere = p.draft?.teamId === team.id;
      const ovrScore = Math.max(0, peakOvr - 72) * 3.1;
      const tenureScore = Math.min(14, seasons) * 7.5 + Math.min(800, gp) * 0.08;
      const prodScore = ppg * 1.45 + rpg * 0.55 + apg * 0.85 + (poStats.gp ? 10 : 0);
      const loyaltyBonus = (draftedHere ? 14 : 0) + (onClub && p.squadRole === 'star' ? 12 : 0);
      const score = Math.round(ovrScore + tenureScore + prodScore + awardPts + loyaltyBonus);

      const firstFrom = spans.length ? Math.min(...spans.map(s => s.from)) : curYear;
      const yearsLabel = onClub ? `${firstFrom}–Present` : `${firstFrom}–${Math.max(...spans.map(s => s.to || curYear))}`;

      const reasons = [];
      if (awards.length) reasons.push(awards.slice(0, 2).join(' · '));
      if (gp >= 40) reasons.push(`${ppg.toFixed(1)} PPG in ${gp} GP`);
      else if (peakOvr >= 88) reasons.push(`Franchise star (${peakOvr} OVR)`);
      else if (draftedHere) reasons.push('Homegrown draft pick');
      else reasons.push(`${seasons} ${seasons === 1 ? 'season' : 'seasons'} with ${team.short}`);

      candidates.push({
        id: p.id,
        name: p.name,
        pos: GM.core.posLabel(p),
        active: true,
        onClub,
        years: yearsLabel,
        seasons,
        gp,
        ppg: Number(ppg.toFixed(1)),
        rpg: Number(rpg.toFixed(1)),
        apg: Number(apg.toFixed(1)),
        peakOvr,
        awards,
        reason: reasons.slice(0, 2).join(' · '),
        score
      });
    });

    // 2. Include Hall of Fame retirees from this club
    (state.hallOfFame || []).forEach(h => {
      if (h.team !== team.short && h.team !== team.name && h.teamId !== team.id) return;
      if (candidates.some(c => c.name === h.name)) return;
      candidates.push({
        id: h.playerId || null,
        name: h.name,
        pos: h.pos || 'HOF',
        active: false,
        onClub: false,
        years: h.years || `Inducted ${GM.core.seasonName(h.season || 1)}`,
        seasons: h.seasons || 10,
        gp: h.gp || 720,
        ppg: h.ppg || 24.5,
        rpg: h.rpg || 6.4,
        apg: h.apg || 5.2,
        peakOvr: h.ovr || 94,
        awards: h.awards || ['Hall of Fame'],
        reason: 'Hall of Fame inductee',
        score: 215
      });
    });

    // 3. Seed deterministic franchise alumni greats so Day-1 saves have a real historical benchmark
    //    that active stars can overtake over multi-season careers.
    const ALUMNI_FIRST = ['Marcus', 'Derrick', 'Cedric', 'Ray', 'Vince', 'Alonzo', 'Terrence', 'Isaiah', 'Dominique', 'Kareem', 'Reggie', 'Byron', 'Hakeem', 'Clyde', 'Walt', 'Elgin'];
    const ALUMNI_LAST = ['Vance', 'Holloway', 'Mercer', 'Callahan', 'Thornton', 'Delgado', 'Sutton', 'Whitaker', 'Benson', 'Kowalski', 'Starks', 'Galloway', 'Bridges', 'Kemp', 'Malone', 'Wilkins'];
    const POS5 = ['PG', 'SG', 'SF', 'PF', 'C'];
    const alumniCount = m.titles >= 3 ? 4 : 3;
    for (let i = 0; i < alumniCount; i++) {
      const h1 = GM.core.hash01(`${team.id}:alum:f:${i}`);
      const h2 = GM.core.hash01(`${team.id}:alum:l:${i}`);
      const h3 = GM.core.hash01(`${team.id}:alum:y:${i}`);
      const name = `${ALUMNI_FIRST[Math.floor(h1 * ALUMNI_FIRST.length)]} ${ALUMNI_LAST[Math.floor(h2 * ALUMNI_LAST.length)]}`;
      const pos = POS5[Math.floor(h3 * POS5.length)];
      const startY = Math.max(m.founded + 2, 1982 + Math.floor(h3 * 28));
      const yrs = 9 + Math.floor(h1 * 6);
      const isLegend = i === 0 || (i === 1 && m.titles >= 2);
      const titlesWon = isLegend && m.titles > 0 ? Math.min(m.titles, 1 + (i === 0 && m.titles >= 3 ? 2 : 0)) : 0;
      const awards = [];
      if (titlesWon) awards.push(`${titlesWon}× NBA Champion`);
      if (isLegend) awards.push(i === 0 ? '1× League MVP' : '6× All-NBA');
      else awards.push('4× All-Star');
      const gp = yrs * 74;
      const ppg = Number((isLegend ? 24.2 + h2 * 4.5 : 18.8 + h2 * 4.2).toFixed(1));
      const rpg = Number((pos === 'C' || pos === 'PF' ? 9.8 + h1 * 2.4 : 4.5 + h1 * 2.2).toFixed(1));
      const apg = Number((pos === 'PG' ? 8.1 + h3 * 2.3 : 3.4 + h3 * 2.1).toFixed(1));
      candidates.push({
        id: null,
        name,
        pos,
        active: false,
        onClub: false,
        alumni: true,
        years: `${startY}–${startY + yrs}`,
        seasons: yrs,
        gp,
        ppg,
        rpg,
        apg,
        peakOvr: isLegend ? 95 : 89,
        awards,
        reason: `${awards.join(' · ')} · ${ppg} PPG`,
        score: isLegend ? 185 + titlesWon * 18 : 138 + Math.round(h2 * 18)
      });
    }

    candidates.sort((a, b) => b.score - a.score);

    // Relative tiering compared to the club's all-time pool
    const topScore = candidates[0]?.score || 150;
    const legends = [];
    const icons = [];
    const favoured = [];

    candidates.forEach((c, idx) => {
      const rel = c.score / Math.max(1, topScore);
      c.pct = Math.min(100, Math.round(rel * 100));
      if (legends.length < 5 && (c.score >= 165 || (idx < 2 && rel >= 0.82))) {
        c.tier = 'Legend';
        legends.push(c);
      } else if (icons.length < 6 && (c.score >= 115 || rel >= 0.62)) {
        c.tier = 'Icon';
        icons.push(c);
      } else if (favoured.length < 8 && (c.score >= 70 || c.onClub)) {
        c.tier = 'Fan Favorites';
        favoured.push(c);
      }
    });

    return { legends, icons, favoured, all: candidates };
  }

  /** Complete club overview data for the unified Club Site. */
  function profile(state, teamId) {
    const team = GM.core.getTeam(teamId) || GM.core.getUserTeam();
    const m = meta(team);
    const rival = m.rival ? GM.core.getTeam(m.rival) : null;
    const series = seasonSeries(state, team.id);
    const leg = legacy(state, team.id);
    const seed = currentSeed(state, team);

    // Count live championships won in this save
    const liveTitles = (state.seasonHistory || []).filter(h => h.champion === team.name || h.champion === team.short).length;
    const totalTitles = m.titles + liveTitles;
    const totalHonours = totalTitles + m.confTitles + m.divTitles;

    const bestSeason = [...series].sort((a, b) => a.pos - b.pos)[0] || { pos: seed, label: GM.core.seasonName(state.season) };

    const honours = [
      { label: 'NBA Championships', count: totalTitles },
      { label: `${team.conf}ern Conference Titles`, count: m.confTitles + liveTitles },
      { label: `${team.div} Division Titles`, count: m.divTitles }
    ];

    const owner = GM.data.OWNER_ARCHETYPES[team.ownerType] || GM.data.OWNER_ARCHETYPES.balanced;
    const bestPlayer = GM.core.getTeamPlayers(team.id, 'NBA').sort((a, b) => b.overall - a.overall)[0];
    const background = [
      `Founded in ${m.founded}, the ${team.name} compete in the ${team.div} Division of the ${team.conf}ern Conference. Currently ${team.w}-${team.l} (${GM.core.ordinal(seed)} in the ${team.conf}), the franchise operates under a ${owner.label.toLowerCase()} mandate.`,
      `Home games are played at ${m.arena}, with G League development run through ${team.gName} (${team.gw}-${team.gl}).${rival ? ` The club maintains a longstanding rivalry with the ${rival.name}.` : ''}`,
      totalTitles > 0
        ? `Across franchise history, the ${m.nickname} have captured ${GM.core.plural(totalTitles, 'NBA Championship')} and ${GM.core.plural(m.confTitles + liveTitles, 'Conference title')}.${bestPlayer ? ` Today's roster is headlined by ${bestPlayer.name}.` : ''}`
        : `Still chasing their first NBA Championship, the ${m.nickname} have claimed ${GM.core.plural(m.divTitles, 'Division title')} in franchise history.${bestPlayer ? ` Today's core is led by ${bestPlayer.name}.` : ''}`
    ];

    const me = GM.core.coachPerson();
    const isMine = team.id === state.userTeamId;
    const coachHistory = [
      {
        name: isMine ? (me.name === 'You' ? 'You (Head Coach / GM)' : me.name) : team.staff?.headCoach?.name || 'Head Coach',
        role: isMine ? 'Head Coach & GM' : 'Head Coach',
        span: `${GM.core.seasonName(state.season)} – Present`
      }
    ];
    if (!isMine && team.gm?.name) {
      coachHistory.push({ name: team.gm.name, role: `General Manager (${team.gm.competency})`, span: 'Current' });
    }
    (state.gmCarouselLog || []).filter(l => l.text && l.text.includes(team.name)).slice(0, 3).forEach(l => {
      coachHistory.push({ name: l.text.replace(team.name, '').trim().slice(0, 48), role: 'Front Office Log', span: String(l.year) });
    });

    const landmarks = [];
    if (liveTitles > 0) landmarks.push({ title: 'NBA Champions', sub: `${liveTitles} title in save` });
    if (bestPlayer) landmarks.push({ title: `Franchise Leader: ${bestPlayer.name}`, sub: `${GM.core.posLabel(bestPlayer)} · Current era` });
    if (leg.legends[0]) landmarks.push({ title: `All-Time Icon: ${leg.legends[0].name}`, sub: leg.legends[0].years });

    return {
      team,
      meta: m,
      rival,
      seed,
      series,
      legacy: leg,
      totalTitles,
      totalHonours,
      honours,
      bestSeason,
      background,
      coachHistory,
      landmarks,
      facilityLabel
    };
  }


  function jerseyNumFor(name, seedStr) {
    const h = Math.round(GM.core.hash01(`jersey:${seedStr}:${name}`) * 55);
    return [3, 6, 7, 8, 10, 11, 12, 13, 15, 20, 21, 22, 23, 24, 30, 32, 33, 34, 41, 44][h % 20];
  }

  function retiredJerseysOf(state, teamId) {
    const team = GM.core.getTeam(teamId) || GM.core.getUserTeam();
    if (!team) return [];
    if (!Array.isArray(team.retiredJerseys)) {
      const leg = legacy(state, team.id);
      const used = new Set();
      team.retiredJerseys = (leg.legends || []).slice(0, 2).map(e => {
        let num = jerseyNumFor(e.name, team.id);
        while (used.has(num)) num = ((num + 3) % 55) + 1;
        used.add(num);
        return { number: num, name: e.name, years: e.years, pos: e.pos };
      });
    }
    return team.retiredJerseys;
  }

  function retireJersey(playerName, years, pos) {
    const state = GM.core.getState();
    const team = GM.core.getUserTeam();
    if (!team || !playerName) return { ok: false, message: 'Could not retire jersey.' };
    const list = retiredJerseysOf(state, team.id);
    if (list.some(r => r.name === playerName)) return { ok: false, message: `${playerName}'s jersey is already in the rafters.` };
    const used = new Set(list.map(r => r.number));
    let num = jerseyNumFor(playerName, team.id);
    while (used.has(num)) num = ((num + 1) % 98) + 1;
    list.push({ number: num, name: playerName, years: years || GM.core.seasonName(state.season), pos: pos || '' });
    if (GM.core.pushInbox) {
      GM.core.pushInbox({
        category: 'awards',
        title: `Jersey Retirement: #${num} ${playerName} raised to the rafters`,
        body: `In a packed ceremony at ${meta(team).arena}, the ${team.name} officially retired #${num} in honor of franchise great ${playerName} (${years || 'Club Era'}). No player will wear #${num} for ${team.short} again.`
      });
    }
    GM.core.saveState();
    GM.ui.renderAll();
    return { ok: true, message: `Retired #${num} for ${playerName}!` };
  }

  function checkLegacyMilestones(state) {
    const team = GM.core.getUserTeam();
    if (!state || !team) return;
    const leg = legacy(state, team.id);
    state.legacySnapshots = state.legacySnapshots || {};
    const prev = state.legacySnapshots[team.id];
    const now = {};
    (leg.legends || []).forEach(e => { now[e.name] = 'Legend'; });
    (leg.icons || []).forEach(e => { if (!now[e.name]) now[e.name] = 'Icon'; });
    (leg.favoured || []).forEach(e => { if (!now[e.name]) now[e.name] = 'Fan Favorite'; });
    if (!prev) {
      state.legacySnapshots[team.id] = now;
      return;
    }
    const rank = { 'Fan Favorite': 1, Icon: 2, Legend: 3 };
    Object.entries(now).forEach(([name, tier]) => {
      if ((rank[tier] || 0) > (rank[prev[name]] || 0)) {
        const active = GM.core.getTeamPlayers(team.id).find(p => p.name === name);
        if (active && GM.core.pushInbox) {
          GM.core.pushInbox({
            category: 'awards',
            title: `Franchise Legacy: ${name} reaches ${tier} status`,
            body: `Supporters and franchise historians now recognize ${name} as a ${team.name} ${tier} based on their sustained impact and achievements with the club.`,
            entityType: 'player',
            entityId: active.id
          });
        }
      }
    });
    state.legacySnapshots[team.id] = now;
  }

  GM.actions = GM.actions || {};
  GM.actions.retireJersey = (name, years, pos) => {
    const r = retireJersey(name, years, pos);
    if (GM.ui.showToast && r.message) GM.ui.showToast(r.message);
  };

  Object.assign(GM.clubSite, { meta, legacy, seasonSeries, profile, facilityLabel, currentSeed, retiredJerseysOf, retireJersey, checkLegacyMilestones });
})(window.GM = window.GM || {});
