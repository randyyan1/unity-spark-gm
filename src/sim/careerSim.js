(function (GM) {
  'use strict';

  GM.sim = GM.sim || {};

  const MONTH_GAMES = 14;
  const JOB_QUESTIONS = [
    {
      q: 'What would you do with this roster?',
      options: [
        { id: 'win', label: 'Go for it now', suits: ['win_now'] },
        { id: 'steady', label: 'Improve step by step', suits: ['balanced'] },
        { id: 'young', label: 'Build through young players', suits: ['rebuild'] }
      ]
    },
    {
      q: 'How do you see the budget?',
      options: [
        { id: 'spend', label: 'I need backing to compete', suits: ['win_now'] },
        { id: 'smart', label: 'I will work with what is there', suits: ['balanced', 'rebuild'] },
        { id: 'cut', label: 'I would cut payroll first', suits: ['rebuild'] }
      ]
    },
    {
      q: 'What should we expect in your first season?',
      options: [
        { id: 'title', label: 'A title challenge', suits: ['win_now'] },
        { id: 'playoffs', label: 'A solid playoff team', suits: ['balanced', 'win_now'] },
        { id: 'patience', label: 'Progress, not results', suits: ['rebuild'] }
      ]
    }
  ];

  function createManager(name, backgroundId) {
    const bg = GM.data.MANAGER_BACKGROUNDS[backgroundId] || GM.data.MANAGER_BACKGROUNDS.former_pro;
    return {
      name: String(name || 'You').slice(0, 40),
      background: GM.data.MANAGER_BACKGROUNDS[backgroundId] ? backgroundId : 'former_pro',
      attrs: { ...bg.attrs },
      reputation: bg.rep,
      points: 3,
      courseDays: 0,
      record: { w: 0, l: 0, titles: 0, seasons: 0 },
      honours: []
    };
  }

  function ensureCareer(state) {
    if (!state.manager) state.manager = createManager('You', 'former_pro');
    const m = state.manager;
    if (!m.look) Object.assign(m, { look: GM.core.defaultLook(), age: m.age || 44, nationality: m.nationality || 'USA' });
    ['concerns', 'requirements', 'shortlist', 'leagueNews', 'decisionLog', 'openings', 'awards', 'seasonHistory'].forEach(key => {
      if (!Array.isArray(state[key])) state[key] = [];
    });
    state.records = state.records || {};
  }

  function averages({ gp = 0, min = 0, pts = 0, reb = 0, ast = 0 }) {
    const n = Math.max(1, gp);
    return { gp, pts: pts / n, reb: reb / n, ast: ast / n, min: min / n };
  }

  /** Season averages in the league the player is in now. NBA and G League numbers are kept apart. */
  function perGame(p) {
    if (p.league === 'GLEAGUE') return averages(p.farm || {});
    return averages({ gp: p.gp, min: p.minTotal, pts: p.pts, reb: p.reb, ast: p.ast });
  }

  const STAT_WORDS = { pts: 'points', reb: 'rebounds', ast: 'assists', stl: 'steals', blk: 'blocks', tpm: 'threes' };

  /** All six per game this season. The ones not counted yet are left out. */
  function statLine(p) {
    const { pts, reb, ast } = perGame(p);
    const { gp = 0, stl, blk, tpm } = p.extra || {};
    return { pts, reb, ast, ...(gp ? { stl: stl / gp, blk: blk / gp, tpm: tpm / gp } : {}) };
  }

  /**
   * What a player does best next to the rest of the league: the stats in which the fewest regulars are ahead of him,
   * best first. Before his first game it is last season's line, and before that nothing.
   */
  function bestStats(state, p, count = 3) {
    if (!p.gp) {
      const last = GM.records.seasonsOf(p)[0];
      return last && last.gp ? ['pts', 'reb', 'ast'].map(key => ({ key, label: STAT_WORDS[key], value: last[key], last: true })) : [];
    }
    const regulars = eligible(state, 1).filter(o => perGame(o).min >= 15).map(statLine);
    return Object.entries(statLine(p)).map(([key, value]) => {
      const field = regulars.map(line => line[key] || 0);
      const top = Math.max(value, ...field) || 1;
      return { key, label: STAT_WORDS[key], value, ahead: field.filter(v => v > value).length, share: value / top };
    }).sort((a, b) => a.ahead - b.ahead || b.share - a.share).slice(0, count);
  }

  /** Averages in this year's playoffs, which do not count towards the season. */
  const playoffAverages = p => averages(p.post || {});

  function awardScore(state, p) {
    const s = perGame(p);
    const team = state.teams.find(t => t.id === p.teamId);
    const winPct = team && team.w + team.l ? team.w / (team.w + team.l) : 0.5;
    return s.pts + s.reb * 0.8 + s.ast * 1.1 + ((p.overall || 70) - 75) * 0.7 + winPct * 10;
  }

  function mvpScore(state, p) {
    const s = perGame(p);
    const team = state.teams.find(t => t.id === p.teamId);
    const winPct = team && team.w + team.l ? team.w / (team.w + team.l) : 0.5;
    const winBonus = winPct * 22 - (winPct < 0.48 ? (0.48 - winPct) * 30 : 0);
    const mvpWins = (state.awards || []).filter(a => a.label === 'Most Valuable Player' && (a.playerId === p.id || a.name === p.name) && a.season < state.season);
    const wonSeason = new Set(mvpWins.map(a => a.season));
    let streak = 0;
    for (let yr = state.season - 1; wonSeason.has(yr); yr -= 1) streak += 1;
    const streakPenalty = streak === 1 ? 2.8 : streak === 2 ? 5.8 : streak >= 3 ? 9.0 : 0;
    const totalPenalty = Math.min(2.4, mvpWins.length * 0.8);
    return s.pts + s.reb * 0.75 + s.ast * 1.05 + ((p.overall || 70) - 75) * 0.35 + winBonus - streakPenalty - totalPenalty;
  }

  function eligible(state, minGames) {
    return state.players.filter(p => p.teamId && p.league === 'NBA' && (p.gp || 0) >= minGames);
  }

  function giveAward(state, label, p, detail) {
    const team = state.teams.find(t => t.id === p.teamId);
    state.awards.unshift({ season: state.season, day: state.dayOfYear, label, name: p.name, playerId: p.id, team: team?.short || '', detail: detail || '' });
    if (state.awards.length > 240) state.awards.length = 240;
    p.honours = p.honours || [];
    p.honours.unshift(`${label}, ${GM.core.seasonName()}`);
    p.morale = GM.core.clamp((p.morale || 75) + 3, 1, 100);
    if (p.teamId === state.userTeamId) {
      GM.fans.award(state, p, label);
      GM.core.pushInbox({ category: 'awards', title: `${p.name}: ${label}`, body: detail || `${p.name} was recognised by the league.`, entityType: 'player', entityId: p.id });
    }
  }

  /** Points, rebounds and assists since the last snapshot decide the monthly award, one for each conference. */
  function monthlyAward(state) {
    const ranked = eligible(state, 5).map(p => {
      const from = p.monthMark || { pts: 0, reb: 0, ast: 0, gp: 0 };
      const gp = Math.max(1, p.gp - from.gp);
      const line = { pts: (p.pts - from.pts) / gp, reb: (p.reb - from.reb) / gp, ast: (p.ast - from.ast) / gp };
      return { p, line, score: line.pts + line.reb * 0.8 + line.ast * 1.1 + (p.form || 74) * 0.05 };
    }).sort((a, b) => b.score - a.score);
    state.players.forEach(p => { p.monthMark = { pts: p.pts || 0, reb: p.reb || 0, ast: p.ast || 0, gp: p.gp || 0 }; });
    (GM.core.hasConferences(state) ? GM.core.CONFERENCES : ['']).forEach(conf => {
      const best = ranked.find(x => !conf || state.teams.find(t => t.id === x.p.teamId).conf === conf);
      if (best) giveAward(state, `Player of the Month${conf ? ` (${conf})` : ''}`, best.p, `${best.line.pts.toFixed(1)} points, ${best.line.reb.toFixed(1)} rebounds and ${best.line.ast.toFixed(1)} assists a game.`);
    });
  }

  function seasonAwards(state) {
    const pool = eligible(state, Math.min(40, Math.floor(state.gamesPlayed * 0.5)));
    if (!pool.length) return;
    const top = (list, fn) => [...list].sort((a, b) => fn(b) - fn(a))[0];
    const line = p => {
      const s = perGame(p);
      return `${s.pts.toFixed(1)} points, ${s.reb.toFixed(1)} rebounds, ${s.ast.toFixed(1)} assists a game.`;
    };
    const score = p => awardScore(state, p);
    const mvp = top(pool, p => mvpScore(state, p));
    giveAward(state, 'Most Valuable Player', mvp, line(mvp));
    const defender = top(pool, p => {
      const a = GM.core.attributesFor(p);
      return a.perimD + a.interiorD + a.help + perGame(p).min;
    });
    giveAward(state, 'Defensive Player of the Year', defender);
    const sixth = top(pool.filter(p => perGame(p).min < 26), score);
    if (sixth) giveAward(state, 'Sixth Man of the Year', sixth, line(sixth));
    const rookie = top(pool.filter(p => p.rookieSeason === state.season), score);
    if (rookie) giveAward(state, 'Rookie of the Year', rookie, line(rookie));
    const improved = top(pool.filter(p => p.overall - (p.startOverall || p.overall) >= 2), p => (p.overall - p.startOverall) * 3 + score(p) * 0.1);
    if (improved) giveAward(state, 'Most Improved Player', improved, `Up ${improved.overall - improved.startOverall} rating points this season.`);
    ['PG', 'SG', 'SF', 'PF', 'C'].forEach(pos => {
      const best = top(pool.filter(p => p.pos === pos), score);
      if (best) giveAward(state, `All-League First Team (${pos})`, best);
    });
    // Voters like a good record, and love one that is better than last year's.
    const before = team => (team.lastWins == null ? GM.sim.expectedWins(state, team) : team.lastWins);
    const boss = [...state.teams].sort((a, b) => (b.w * 1.6 - before(b)) - (a.w * 1.6 - before(a)))[0];
    const isUser = boss.id === state.userTeamId;
    state.awards.unshift({ season: state.season, day: state.dayOfYear, label: 'Executive of the Year', name: isUser ? state.manager.name : boss.gm.name, playerId: null, team: boss.short, detail: `${boss.w}-${boss.l}` });
    if (isUser) {
      state.manager.honours.unshift(`Executive of the Year, ${GM.core.seasonName()}`);
      state.manager.reputation = GM.core.clamp(state.manager.reputation + 6, 1, 99);
    }
    state.awardedSeason = state.season;
    updateRecords(state, pool);
  }

  function updateRecords(state, pool) {
    const check = (key, label, value, holder) => {
      if (!state.records[key] || value > state.records[key].value) state.records[key] = { label, value: Number(value.toFixed(1)), holder, season: state.season };
    };
    pool.forEach(p => {
      const s = perGame(p);
      check('ppg', 'Points per game', s.pts, p.name);
      check('rpg', 'Rebounds per game', s.reb, p.name);
      check('apg', 'Assists per game', s.ast, p.name);
    });
    state.teams.forEach(t => check('wins', 'Team wins in a season', t.w, t.name));
  }

  const ALL_STARS = 12;
  const ALL_STAR_BREAK_GAME = 52;
  const ALL_STAR_VOTES = [
    { game: 24, key: 'allStarVoteOpenSeason', title: 'All-Star voting is open', lead: 'The first All-Star returns are in.' },
    { game: 36, key: 'allStarVoteUpdateSeason', title: 'All-Star voting update', lead: 'Here is where the All-Star vote stands.' }
  ];

  function clubShort(state, teamId) {
    return state.teams.find(t => t.id === teamId)?.short || '';
  }

  function named(state, players) {
    return players.map(p => `${p.name} (${clubShort(state, p.teamId)})`).join(', ');
  }

  function conferenceLeaders(state, conf, count, minGames) {
    const ids = state.teams.filter(t => t.conf === conf).map(t => t.id);
    return eligible(state, minGames)
      .filter(p => ids.includes(p.teamId))
      .sort((a, b) => awardScore(state, b) - awardScore(state, a))
      .slice(0, count);
  }

  function voteStandings(state) {
    const minGames = Math.min(12, Math.max(5, Math.floor(state.gamesPlayed * 0.4)));
    return GM.core.CONFERENCES.map(conf => `${conf}: ${named(state, conferenceLeaders(state, conf, 5, minGames))}`).join('. ');
  }

  function yoursInTheVote(state) {
    const minGames = Math.min(12, Math.max(5, Math.floor(state.gamesPlayed * 0.4)));
    return GM.core.CONFERENCES.flatMap(conf => conferenceLeaders(state, conf, ALL_STARS, minGames))
      .filter(p => p.teamId === state.userTeamId);
  }

  /** League Office notes so the GM can follow the All-Star vote without a separate ballot screen. */
  function mailAllStarVoting(state) {
    if (state.phaseIndex > 3 || state.allStarSeason === state.season) return;
    ALL_STAR_VOTES.forEach(mark => {
      if (state.gamesPlayed < mark.game || state[mark.key] === state.season) return;
      state[mark.key] = state.season;
      const yours = yoursInTheVote(state);
      const mine = yours.length
        ? ` Your players in the top 12: ${named(state, yours)}.`
        : ' None of your players are in the top 12 yet.';
      GM.core.pushInbox({
        category: 'awards',
        title: mark.title,
        body: `After ${state.gamesPlayed} games, ${mark.lead[0].toLowerCase()}${mark.lead.slice(1)} ${voteStandings(state)}.${mine}`
      });
    });
  }

  function namedAllStars(state, conf) {
    return state.awards
      .filter(a => a.season === state.season && a.label === `All-Star (${conf})`)
      .map(a => GM.core.findPlayerById(a.playerId))
      .filter(Boolean)
      .sort((a, b) => awardScore(state, b) - awardScore(state, a));
  }

  function runAllStar(state) {
    if (state.gamesPlayed !== 41 || state.allStarSeason === state.season) return;
    state.allStarSeason = state.season;
    GM.core.CONFERENCES.forEach(conf => {
      conferenceLeaders(state, conf, ALL_STARS, 20).forEach(p => giveAward(state, `All-Star (${conf})`, p));
    });
  }

  /** One break note after the last game before the scheduled All-Star break. */
  function mailAllStarBreak(state) {
    if (state.gamesPlayed < ALL_STAR_BREAK_GAME || state.phaseIndex > 3 || state.allStarBreakSeason === state.season) return;
    state.allStarBreakSeason = state.season;
    const teams = GM.core.CONFERENCES.map(conf => {
      const picked = namedAllStars(state, conf);
      const list = picked.length ? picked : conferenceLeaders(state, conf, ALL_STARS, 20);
      return `${conf}: ${named(state, list)}`;
    }).join('. ');
    const yours = GM.core.CONFERENCES.flatMap(conf => namedAllStars(state, conf)).filter(p => p.teamId === state.userTeamId);
    const mine = yours.length
      ? ` From your club: ${yours.map(p => p.name).join(', ')}.`
      : ' None of your players made the team.';
    GM.core.pushInbox({
      category: 'awards',
      title: 'All-Star break',
      body: `The league is off for the All-Star break. ${teams}.${mine}`
    });
  }

  function awardLine(state, label) {
    const award = state.awards.find(a => a.season === state.season && a.label === label);
    return award ? `${label}: ${award.name}${award.team ? ` (${award.team})` : ''}` : '';
  }

  /** Digest of the regular-season awards, including honours that never reach a club inbox on their own. */
  function mailSeasonAwards(state) {
    if (state.awardedSeason !== state.season || state.awardsMailSeason === state.season) return;
    state.awardsMailSeason = state.season;
    const parts = [
      'Most Valuable Player',
      'Defensive Player of the Year',
      'Sixth Man of the Year',
      'Rookie of the Year',
      'Most Improved Player',
      'Executive of the Year'
    ].map(label => awardLine(state, label)).filter(Boolean);
    const first = ['PG', 'SG', 'SF', 'PF', 'C'].map(pos => state.awards.find(a => a.season === state.season && a.label === `All-League First Team (${pos})`)).filter(Boolean);
    if (first.length) parts.push(`All-League First Team: ${first.map(a => `${a.name} (${a.team})`).join(', ')}`);
    const eoy = state.awards.find(a => a.season === state.season && a.label === 'Executive of the Year');
    const yours = eoy && eoy.name === state.manager?.name && state.teams.find(t => t.id === state.userTeamId)?.short === eoy.team;
    GM.core.pushInbox({
      category: 'awards',
      title: 'Season awards',
      body: `The league has handed out the ${GM.core.seasonName()} awards. ${parts.join('. ')}.${yours ? ' You were named Executive of the Year.' : ''}`
    });
  }

  function postScore(p) {
    const s = playoffAverages(p);
    return s.pts + s.reb * 0.8 + s.ast * 1.1;
  }

  function crownFinalsMvp(state) {
    const champ = state.playoffs?.champion;
    if (!champ || state.finalsSeason === state.season) return;
    state.finalsSeason = state.season;
    const best = state.players.filter(p => p.teamId === champ && p.league === 'NBA').sort((a, b) => postScore(b) - postScore(a))[0];
    if (best) {
      const s = playoffAverages(best);
      giveAward(state, 'Finals MVP', best, `${s.pts.toFixed(1)} points, ${s.reb.toFixed(1)} rebounds and ${s.ast.toFixed(1)} assists a game in the playoffs.`);
    }
    if (champ === state.userTeamId) {
      state.manager.record.titles += 1;
      state.manager.reputation = GM.core.clamp(state.manager.reputation + 12, 1, 99);
      state.manager.honours.unshift(`League champion, ${GM.core.seasonName()}`);
    }
  }

  function runCareerDay(state) {
    const m = state.manager;
    if (m.courseDays > 0) {
      m.courseDays -= 1;
      if (m.courseDays === 0) {
        m.points += 2;
        GM.core.pushInbox({ category: 'board', title: 'Course completed', body: 'You earned 2 attribute points. Spend them in Club & Career, under Your Coach.' });
      }
    }
    if (state.phaseIndex <= 3 && state.gamesPlayed > 0 && state.gamesPlayed % MONTH_GAMES === 0 && state.gamesPlayed < 82) monthlyAward(state);
    mailAllStarVoting(state);
    runAllStar(state);
    mailAllStarBreak(state);
    if (state.phaseIndex >= 4 && state.awardedSeason !== state.season) {
      seasonAwards(state);
      mailSeasonAwards(state);
      refreshOpenings(state);
    } else {
      mailSeasonAwards(state);
    }
    crownFinalsMvp(state);
    if (state.gamesPlayed === 45 && state.phaseIndex <= 3) refreshOpenings(state, true);
  }

  /** Struggling clubs change GM. The vacancy stays open for you until it is filled the next season. */
  function refreshOpenings(state, midseason) {
    const ranked = state.teams.filter(t => t.id !== state.userTeamId).sort((a, b) => a.w - b.w);
    const shaky = Math.max(1, Math.round(state.teams.length / (midseason ? 15 : 6)));
    ranked.slice(0, shaky).forEach(team => {
      if (state.openings.some(o => o.teamId === team.id) || Math.random() > (midseason ? 0.4 : 0.7)) return;
      state.openings.push({ teamId: team.id, formerGm: team.gm.name, status: 'open' });
      state.gmCarouselLog.unshift({ year: state.year, text: `${team.name} dismissed GM ${team.gm.name}.` });
      GM.core.pushSocial({ type: 'mail', author: 'League Wire', tag: 'GM MARKET', title: `${team.short} are looking for a GM`, body: `${team.name} parted ways with ${team.gm.name} at ${team.w}-${team.l}.`, entityType: 'team', entityId: team.id });
    });
  }

  // What each honour adds to a Hall of Fame case. 12 points, or a peak that few players ever reach, gets a player in.
  const HALL_POINTS = { 'Most Valuable Player': 5, 'Finals MVP': 4, 'Defensive Player of the Year': 2, 'All-League': 2, 'All-Star': 1, 'Player of the Month': 0.5 };
  const HALL_LINE = 12;
  const HALL_PEAK = 95;

  function hallCase(p) {
    return (p.honours || []).reduce((sum, text) => {
      const key = Object.keys(HALL_POINTS).find(k => text.startsWith(k));
      return sum + (key ? HALL_POINTS[key] : 0);
    }, 0);
  }

  /** Great careers go into the Hall of Fame when they end, not while the player is still active. */
  function recordRetirement(state, p) {
    const peak = Math.max(p.peakOverall || 0, p.overall || 0, ...GM.records.seasonsOf(p).map(h => h.ovr || 0));
    const inducted = hallCase(p) >= HALL_LINE || peak >= HALL_PEAK;
    const club = state.teams.find(t => t.id === p.teamId)?.name || GM.records.seasonsOf(p)[0]?.team || 'Free agent';
    if (inducted) state.hallOfFame.unshift({ id: p.id, name: p.name, team: club, season: state.season });
    if (inducted || (p.honours || []).length) GM.sim.leagueNews(state, `${p.name} retired at ${Math.floor(p.age)}${inducted ? ' and goes into the Hall of Fame' : ''}.`);
    if (p.teamId === state.userTeamId) {
      GM.core.pushInbox({ category: 'contract', title: `${p.name} retired`, body: `${p.name} retired at ${Math.floor(p.age)}.${inducted ? ' The Hall of Fame has already called.' : ''}` });
    }
  }

  function fillOpenings(state) {
    state.openings.forEach(o => {
      const team = state.teams.find(t => t.id === o.teamId);
      if (team && team.id !== state.userTeamId) {
        team.gm = { name: GM.core.randName(), competency: 70 + Math.floor(Math.random() * 22) };
        state.gmCarouselLog.unshift({ year: state.year, text: `${team.name} hired ${team.gm.name} as GM.` });
      }
    });
    state.openings = [];
    state.gmCarouselLog = state.gmCarouselLog.slice(0, 40);
  }

  function interviewForJob(teamId, answers) {
    const state = GM.core.getState();
    const opening = state.openings.find(o => o.teamId === teamId && o.status === 'open');
    const team = GM.core.getTeam(teamId);
    if (!opening) return { ok: false, message: 'That job is no longer open to you.' };
    const hits = answers.filter((id, i) => JOB_QUESTIONS[i]?.options.find(o => o.id === id)?.suits.includes(team.ownerType)).length;
    const m = state.manager;
    const score = m.reputation - (team.prestige - 35) + hits * 9 + (m.attrs.boardroom - 10) * 1.5 + (Math.random() - 0.5) * 12;
    GM.core.logDecision('job', 'interview', { hits, hired: score >= 10 });
    if (score < 10) {
      opening.status = 'rejected';
      GM.core.saveState();
      return { ok: false, message: `${team.name} went with another candidate.` };
    }
    return takeNewJob(teamId);
  }

  function takeNewJob(teamId) {
    const { getState, getTeam, saveState, defaultBoard, pushInbox } = GM.core;
    const state = getState();
    const team = state.teams.find(t => t.id === teamId);
    if (!team) return { ok: false, message: 'Club not found.' };
    const previous = getTeam(state.userTeamId);
    previous.gm = { name: GM.core.randName(), competency: 78 };
    if (state.testWages || GM.data.isTestWageMode()) {
      // When testing budget mode is opted in, it follows the user and restores the old club's normal budget.
      previous.finances.wageBudget = GM.core.wageBudgetFor(previous, GM.core.getTeamPayroll(previous.id));
    }
    state.userTeamId = team.id;
    if (state.testWages || GM.data.isTestWageMode()) {
      team.finances.wageBudget = GM.data.TEST_WAGE_BUDGET;
    }
    state.ui.selectedTeamId = team.id;
    state.job = { status: 'employed', firedDay: null, hiredSeason: state.season };
    state.board = defaultBoard(state, team);
    state.openings = state.openings.filter(o => o.teamId !== team.id);
    team.ownerPatience = Math.max(team.ownerPatience || 60, 58);
    adoptClub(state, team);
    state.gmCarouselLog.unshift({ year: state.year, text: `${team.name} hired you as General Manager.` });
    pushInbox({
      category: 'board',
      title: `Hired by ${team.name}`,
      body: 'A new ownership group handed you the keys. Deliver on the board card.',
      entityType: 'team',
      entityId: team.id
    });
    saveState();
    return { ok: true, message: `You are now GM of ${team.name}.` };
  }

  /** Resets everything that belonged to the old club when the user moves. */
  function adoptClub(state, team) {
    state.concerns = [];
    state.requirements = [];
    state.promises = state.promises.filter(pr => !pr.playerId);
    state.trade = { partnerId: state.teams.find(t => t.id !== team.id).id, outIds: [], inIds: [] };
    (state.tradeOffers || []).forEach(o => { if (o.status === 'open') o.status = 'expired'; });
    state.inbox.forEach(i => { if (i.status === 'open') i.status = 'expired'; });
    state.vision = GM.sim.buildVision(team, state);
    state.sponsorOffers = GM.sim.buildSponsorOffers(state);
    team.tactics.rotation = [];
    team.tactics.starters = [];
    playMyWay(state, team);
    GM.sim.ensureStaff(state);
    state.players.filter(p => p.teamId === team.id).forEach(p => {
      p.scouted = true;
      p.scoutKnowledge = 100;
      GM.potential.watch(p);
      p.potKnown = GM.potential.settled(p) ? 100 : Math.max(p.potKnown || 0, 60);
      p.trust = 60;
    });
  }

  function resign() {
    const state = GM.core.getState();
    if (state.job?.status === 'fired') return { ok: false, message: 'You are already between jobs.' };
    state.job = { status: 'fired', firedDay: state.dayOfYear, resigned: true };
    state.manager.reputation = GM.core.clamp(state.manager.reputation - 4, 1, 99);
    GM.core.logDecision('job', 'resign', {});
    GM.core.saveState();
    return { ok: true, message: 'You resigned. Pick your next job.' };
  }

  function spendPoint(key) {
    const m = GM.core.getState().manager;
    if (!m.points || !(key in m.attrs) || m.attrs[key] >= 20) return { ok: false, message: 'No points to spend there.' };
    m.points -= 1;
    m.attrs[key] += 1;
    GM.core.saveState();
    return { ok: true, message: `${GM.data.MANAGER_ATTRS[key].label} is now ${GM.core.traitRating(m.attrs[key])}.` };
  }

  function startManagerCourse() {
    const state = GM.core.getState();
    const team = GM.core.getUserTeam();
    if (state.manager.courseDays) return { ok: false, message: 'You are already on a course.' };
    if (team.finances.cash < 8) return { ok: false, message: 'The club cannot fund a course right now.' };
    if (team.ownerPatience < 45) return { ok: false, message: 'The board will not fund a course while your job is under pressure.' };
    team.finances.cash = Number((team.finances.cash - 1).toFixed(2));
    state.manager.courseDays = 40;
    GM.core.logDecision('job', 'course', {});
    GM.core.saveState();
    return { ok: true, message: 'The club is paying for a 40-day executive course.' };
  }

  const underWay = state => state.manager.record.seasons > 0 || state.gamesPlayed > 0;

  /** The coach made in the editor walks into a new career. */
  function hireCoach(state, coach) {
    state.manager = { ...createManager(coach.name, coach.background), attrs: { ...coach.attrs }, points: coach.points };
    Object.assign(state.manager, { look: coach.look, age: coach.age, nationality: coach.nationality, style: coach.style });
    playMyWay(state, state.teams.find(t => t.id === state.userTeamId));
  }

  /** His own offence and defence, at any club he takes over. */
  function playMyWay(state, team) {
    const { offense, defense } = state.manager.style || {};
    if (GM.data.OFFENSE_SETS.includes(offense)) team.tactics.offense = offense;
    if (GM.data.DEF_SHELLS.includes(defense)) team.tactics.defense = defense;
  }

  /** Changes from the coach editor. After the first game the background is fixed, and points can only be spent, not moved. */
  function updateCoach(coach) {
    const state = GM.core.getState();
    const m = state.manager;
    if (!underWay(state)) hireCoach(state, coach);
    else {
      const spent = Object.keys(m.attrs).reduce((sum, key) => sum + Math.max(0, coach.attrs[key] - m.attrs[key]), 0);
      Object.assign(m, { name: String(coach.name || m.name).slice(0, 40), look: coach.look, age: coach.age, nationality: coach.nationality, style: coach.style });
      if (spent && spent <= m.points) {
        Object.keys(m.attrs).forEach(key => { m.attrs[key] = Math.min(20, Math.max(m.attrs[key], coach.attrs[key])); });
        m.points -= spent;
      }
    }
    GM.core.saveState();
    return { ok: true, message: `${m.name === 'You' ? 'Your coach' : state.manager.name} is saved.` };
  }

  function setupManager(name, backgroundId) {
    const state = GM.core.getState();
    const next = createManager(name, backgroundId);
    const keep = state.manager;
    state.manager = { ...keep, ...next, record: keep.record, honours: keep.honours };
    GM.core.saveState();
  }

  function closeCareerYear(state) {
    const team = GM.core.getUserTeam();
    const m = state.manager;
    m.age += 1;
    if (team.w + team.l > 0 && state.job?.status !== 'fired') {
      m.record.w += team.w;
      m.record.l += team.l;
      m.record.seasons += 1;
      m.points += 1;
      const target = state.vision.plan.find(x => x.season === state.season)?.wins || 41;
      m.reputation = Math.round(GM.core.clamp(m.reputation + GM.core.clamp((team.w - target) * 0.5, -6, 8), 1, 99));
    }
    const champion = state.teams.find(t => t.id === state.playoffs?.champion);
    state.seasonHistory.unshift({
      season: state.season,
      year: state.year,
      team: team.name,
      w: team.w,
      l: team.l,
      champion: champion?.name || '',
      mvp: state.awards.find(a => a.season === state.season && a.label === 'Most Valuable Player')?.name || ''
    });
    state.seasonHistory = state.seasonHistory.slice(0, 30);
    state.players.forEach(p => {
      if (p.gp) {
        const s = perGame(p);
        GM.records.addSeason(p, { season: state.season, team: state.teams.find(t => t.id === p.teamId)?.short || 'FA', gp: p.gp, pts: Number(s.pts.toFixed(1)), reb: Number(s.reb.toFixed(1)), ast: Number(s.ast.toFixed(1)), ovr: p.overall });
      }
      p.gp = 0;
      p.minTotal = 0;
      p.monthMark = null;
      p.seasonGain = 0;
      p.seasonHighs = { pts: 0, reb: 0, ast: 0, stl: 0, blk: 0, tpm: 0 };
    });
  }

  function openCareerYear(state) {
    fillOpenings(state);
    state.players.forEach(p => { p.startOverall = p.overall; });
  }

  Object.assign(GM.sim, {
    JOB_QUESTIONS,
    ensureCareer,
    perGame,
    bestStats,
    awardScore,
    playoffAverages,
    recordRetirement,
    runCareerDay,
    interviewForJob,
    takeNewJob,
    adoptClub,
    resign,
    spendPoint,
    startManagerCourse,
    setupManager,
    hireCoach,
    updateCoach,
    coachUnderWay: underWay,
    closeCareerYear,
    openCareerYear
  });
})(window.GM = window.GM || {});
