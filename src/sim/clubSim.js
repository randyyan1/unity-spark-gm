(function (GM) {
  'use strict';

  GM.sim = GM.sim || {};

  const MAX_LEVEL = 10;
  const REQUEST_COOLDOWN = 15;
  const DEFAULT_TICKET = 100;

  function ensureClub(state) {
    state.teams.forEach(team => {
      if (!team.facilities) {
        const base = Math.round(((team.prestige || 85) - 80) / 3) + 3;
        const vary = key => Math.max(2, Math.min(9, base + Math.round((GM.core.hash01(`${team.id}:${key}`) - 0.5) * 4)));
        team.facilities = { training: vary('training'), medical: vary('medical'), youth: vary('youth'), analytics: vary('analytics'), arena: vary('arena') };
      }
      team.projects = team.projects || [];
      team.ticketPrice = team.ticketPrice || DEFAULT_TICKET;
      team.sponsors = team.sponsors || {};
      if (team.id !== state.userTeamId) fillAiSponsors(team);
    });
    refreshWindows(state);
    if (!state.vision) state.vision = buildVision(GM.core.clubOf(state), state);
    if (!Array.isArray(state.sponsorOffers)) state.sponsorOffers = buildSponsorOffers(state);
  }

  const OWNER_LEAN = { win_now: 1, rebuild: -1 };
  // Wins a club gains for every point its best eight are better than the league's average.
  const WINS_PER_POINT = 3.6;
  const OWNER_WINS = { win_now: 3, rebuild: -3 };

  function squadStrength(state, team) {
    return GM.core.avg(state.players.filter(p => p.teamId === team.id && p.league === 'NBA').map(p => p.overall).sort((a, b) => b - a).slice(0, 8));
  }

  /** What a squad this good usually wins over 82 games. */
  function expectedWins(state, team) {
    const mean = GM.core.avg(state.teams.map(t => squadStrength(state, t)));
    return Math.round(GM.core.clamp(41 + (squadStrength(state, team) - mean) * WINS_PER_POINT, 16, 62));
  }

  /** What an owner asks for: a little more than the squad should manage if they want to win now, less if they are building. */
  function winsTarget(state, team) {
    return GM.core.clamp(expectedWins(state, team) + (OWNER_WINS[team.ownerType] || 0), 18, 58);
  }

  /** Clubs decide each summer, and again as results come in, whether to chase a title or build for later. */
  function refreshWindows(state) {
    const mark = `${state.season}:${Math.floor((state.gamesPlayed || 0) / 20)}`;
    if (state.windowMark === mark) return;
    state.windowMark = mark;
    const strength = team => {
      const games = team.w + team.l;
      return squadStrength(state, team) + (OWNER_LEAN[team.ownerType] || 0) + (games >= 15 ? (team.w / games - 0.5) * 8 : 0);
    };
    const rows = state.teams.map(team => ({ team, value: strength(team) }));
    const mean = GM.core.avg(rows.map(r => r.value));
    rows.forEach(({ team, value }) => {
      team.windowState = value >= mean + 0.8 ? 'Contending' : value <= mean - 1.4 ? 'Rebuilding' : 'Balanced';
    });
  }

  function buildVision(team, state) {
    const first = winsTarget(state, team);
    const steps = { win_now: [0, 3, 5], balanced: [0, 4, 7], rebuild: [0, 6, 12] }[team.ownerType] || [0, 4, 7];
    const plans = steps.map(step => Math.max(first, Math.min(58, first + step)));
    const culture = {
      win_now: [['stars', 'Keep a star rated 88 or better', 'Required'], ['fans', 'Keep fanbase support above 60%', 'Preferred'], ['budget', 'Keep payroll inside the wage budget', 'Desired']],
      balanced: [['youth', 'Give players under 23 real minutes', 'Preferred'], ['budget', 'Keep payroll inside the wage budget', 'Required'], ['harmony', 'Keep a united locker room', 'Preferred']],
      rebuild: [['youth', 'Give players under 23 real minutes', 'Required'], ['age', 'Keep the average age under 27', 'Preferred'], ['budget', 'Keep payroll inside the wage budget', 'Required']]
    }[team.ownerType] || [];
    return {
      startSeason: state.season,
      plan: plans.map((wins, i) => ({ season: state.season + i, wins, result: null })),
      culture: culture.map(([id, label, weight]) => ({ id, label, weight }))
    };
  }

  function cultureMet(state, id) {
    const team = GM.core.getUserTeam();
    const roster = GM.core.getTeamPlayers(team.id, 'NBA');
    const checks = {
      stars: () => roster.some(p => p.overall >= 88),
      fans: () => state.fanApproval > 60,
      budget: () => GM.core.getTeamPayroll(team.id) <= team.finances.wageBudget,
      youth: () => roster.filter(p => p.age <= 23).reduce((s, p) => s + (p.avgMin || 0), 0) >= 30,
      harmony: () => team.dynamics.cohesion >= 60 && team.dynamics.support >= 58,
      age: () => GM.core.avg(roster.map(p => p.age)) < 27
    };
    return checks[id] ? checks[id]() : true;
  }

  /** Share of the building filled, and what that does to gate income compared with a normal night. */
  function gateFor(team, state) {
    const games = team.w + team.l;
    const winPct = games >= 5 ? team.w / games : 0.5;
    const fans = team.id === state.userTeamId ? state.fanApproval : 62;
    const price = team.ticketPrice || DEFAULT_TICKET;
    const demand = 0.9 + (winPct - 0.5) * 0.35 + (fans - 62) * 0.003 - (price / DEFAULT_TICKET - 1) * 0.6;
    const attendance = GM.core.clamp(demand, 0.35, 1);
    const capacity = 15500 + (team.facilities?.arena || 5) * 550;
    return {
      attendance,
      crowd: Math.round(capacity * attendance),
      capacity,
      factor: (attendance / 0.9) * (price / DEFAULT_TICKET) * (1 + ((team.facilities?.arena || 5) - 5) * 0.03)
    };
  }

  function sponsorIncomePerGame(team) {
    return Object.values(team.sponsors || {}).reduce((s, d) => s + d.annual / 82, 0);
  }

  function fillAiSponsors(team) {
    Object.entries(GM.data.SPONSOR_SLOTS).forEach(([slot, def], i) => {
      if (team.sponsors[slot]) return;
      const pick = Math.floor(GM.core.hash01(`${team.id}:${slot}`) * GM.data.SPONSOR_BRANDS.length + i) % GM.data.SPONSOR_BRANDS.length;
      team.sponsors[slot] = { brand: GM.data.SPONSOR_BRANDS[pick], annual: def.base, years: 3, bonus: 0, bonusWins: 0 };
    });
  }

  // An owner lets the club keep this much, in $M, and takes most of the rest as profit each summer.
  const CASH_KEPT = 90;

  /** Owners cover losses each summer, but the user pays for it in trust and wage budget. They also take profits out. */
  function settleBooks(state) {
    state.teams.forEach(team => {
      const { cash } = team.finances;
      if (cash > CASH_KEPT) {
        const share = Math.round((cash - CASH_KEPT) * 0.7);
        if (share < 1) return;
        team.finances.cash = Number((cash - share).toFixed(2));
        if (team.id !== state.userTeamId) return;
        team.ownerPatience = GM.core.clamp(team.ownerPatience + 3, 2, 99);
        GM.bonds.boss(6, 'You made the club money');
        GM.core.pushInbox({
          category: 'finance',
          title: 'The owner took a share of the profit',
          body: `The club ended the year with $${Math.round(cash)}M in cash. The owner took $${share}M and is happy with the books. Money you put into players, staff and facilities stays in the club.`
        });
        return;
      }
      if (cash >= 12) return;
      team.finances.cash = 12;
      if (team.id !== state.userTeamId) return;
      team.ownerPatience = GM.core.clamp(team.ownerPatience - 8, 2, 99);
      GM.bonds.boss(-8, 'They had to cover your losses');
      GM.sim.setWageBudget(Math.max(GM.data.CBA.SOFT_CAP, team.finances.wageBudget - 6), state);
      GM.core.pushInbox({
        category: 'finance',
        title: 'The owner covered your losses',
        body: `Cash fell to $${Math.round(cash)}M. The owner topped it up to $12M and set the wage budget at $${team.finances.wageBudget}M.`
      });
    });
  }

  function buildSponsorOffers(state) {
    const team = GM.core.clubOf(state);
    const open = Object.keys(GM.data.SPONSOR_SLOTS).filter(slot => !team.sponsors[slot]);
    const brands = [...GM.data.SPONSOR_BRANDS].sort(() => Math.random() - 0.5);
    return open.flatMap(slot => [0, 1].map(i => {
      const base = GM.data.SPONSOR_SLOTS[slot].base * (0.6 + (team.prestige || 85) / 200) * (0.85 + Math.random() * 0.3);
      const risky = i === 1;
      return {
        id: GM.core.nextId(),
        slot,
        brand: brands.pop() || 'Local partner',
        annual: Number((base * (risky ? 0.75 : 1)).toFixed(1)),
        years: risky ? 1 : 2 + Math.floor(Math.random() * 2),
        bonus: risky ? Number((base * 0.7).toFixed(1)) : 0,
        bonusWins: risky ? Math.min(58, winsTarget(state, team) + 4) : 0
      };
    }));
  }

  function signSponsor(offerId) {
    const state = GM.core.getState();
    const team = GM.core.getUserTeam();
    const offer = state.sponsorOffers.find(o => o.id === offerId);
    if (!offer || team.sponsors[offer.slot]) return { ok: false, message: 'That offer is gone.' };
    const { id, slot, ...deal } = offer;
    team.sponsors[slot] = deal;
    state.sponsorOffers = state.sponsorOffers.filter(o => o.slot !== slot);
    GM.core.logDecision('board', 'sponsor', { slot, risky: !!deal.bonus });
    GM.core.saveState();
    return { ok: true, message: `${deal.brand} signed for $${deal.annual}M a year.` };
  }

  function requestCatalog(team) {
    const facility = key => {
      const level = team.facilities[key];
      return {
        id: `facility_${key}`,
        label: `Improve ${GM.data.FACILITIES[key].label} to level ${level + 1}`,
        note: GM.data.FACILITIES[key].effect,
        cost: Number((level * (key === 'arena' ? 4 : 2) + 3).toFixed(1)),
        blocked: level >= MAX_LEVEL || team.projects.some(p => p.key === key),
        difficulty: 0.05 + level * 0.03
      };
    };
    return [
      ...Object.keys(GM.data.FACILITIES).map(facility),
      { id: 'wages', label: 'Raise the payroll cap by $8M', note: 'Permanent increase', cost: 0, difficulty: 0.3 },
      { id: 'scout', label: 'Add another scout', note: 'Up to six scouts', cost: 1.5, blocked: GM.core.getState().scouts.length >= 6, difficulty: 0.1 },
      { id: 'time', label: 'Ask for more time', note: 'Eases job pressure if they agree', cost: 0, difficulty: 0.25 }
    ];
  }

  function makeBoardRequest(requestId, argument) {
    const { clamp } = GM.core;
    const state = GM.core.getState();
    const team = GM.core.getUserTeam();
    const req = requestCatalog(team).find(r => r.id === requestId);
    if (!req || req.blocked) return { ok: false, message: 'The board is not considering that.' };
    const now = GM.sim.clock(state);
    const wait = REQUEST_COOLDOWN - (now - (state.lastRequestAt || 0));
    if (wait > 0) return { ok: false, message: `The board wants ${GM.core.plural(wait, 'more day')} before another request.` };
    if (req.cost && team.finances.cash - req.cost < 8) return { ok: false, message: `That costs $${req.cost}M and the club must keep $8M in reserve.` };
    state.lastRequestAt = now;

    const games = team.w + team.l;
    const winPct = games >= 5 ? team.w / games : 0.5;
    const arguments_ = {
      results: (winPct - 0.5) * 1.2,
      ambition: team.ownerType === 'win_now' ? 0.15 : 0,
      finances: team.finances.cash > 45 ? 0.15 : -0.1,
      ultimatum: (state.manager.reputation - 60) * 0.012
    };
    const skill = (state.manager.attrs.boardroom - 10) * 0.02;
    const chance = clamp(0.35 + (team.ownerPatience - 50) * 0.008 + (arguments_[argument] || 0) + skill + GM.bonds.favour(team) - req.difficulty, 0.05, 0.95);
    const granted = Math.random() < chance;
    GM.core.logDecision('board', requestId, { argument, granted });

    if (!granted) {
      const hit = argument === 'ultimatum' ? 10 : 2;
      if (argument === 'ultimatum') GM.bonds.boss(-14, 'You gave them an ultimatum');
      team.ownerPatience = clamp(team.ownerPatience - hit, 2, 99);
      GM.core.saveState();
      return { ok: false, message: argument === 'ultimatum' ? 'The board did not like being threatened.' : 'The board said no this time.' };
    }
    if (req.cost) team.finances.cash = Number((team.finances.cash - req.cost).toFixed(2));
    if (requestId === 'wages') GM.sim.setWageBudget(team.finances.wageBudget + 8, state, { granted: true });
    else if (requestId === 'time') team.ownerPatience = clamp(team.ownerPatience + 10, 1, 95);
    else if (requestId === 'scout') {
      const regions = ['South America', 'Africa', 'Balkans', 'Asia-Oceania'];
      state.scouts.push({ id: GM.core.nextId(), name: GM.core.randName(), region: regions[state.scouts.length % regions.length], accuracy: 78 + Math.floor(Math.random() * 12), progress: 0, targetId: null, assignmentProgress: 0 });
    } else {
      const key = requestId.replace('facility_', '');
      team.projects.push({ key, daysLeft: 25 + team.facilities[key] * 5 });
    }
    GM.core.saveState();
    return { ok: true, message: requestId.startsWith('facility_') ? 'Approved. Construction starts today.' : 'The board agreed.' };
  }

  function supporterConfidence(state) {
    const team = GM.core.getUserTeam();
    const roster = GM.core.getTeamPlayers(team.id, 'NBA').sort((a, b) => b.overall - a.overall);
    const games = team.w + team.l;
    const winPct = games >= 5 ? team.w / games : 0.5;
    const c = v => Math.round(GM.core.clamp(v, 1, 99));
    const last = GM.sim.userResults(state).slice(-5);
    const parts = [
      { label: 'Results', value: c(50 + (winPct - 0.45) * 110) },
      { label: 'Recent form', value: c(last.length ? 30 + last.filter(r => r.won).length * 12 : 60) },
      { label: 'Star power', value: c(40 + ((roster[0]?.overall || 75) - 78) * 4) },
      { label: 'Ticket prices', value: c(70 - (team.ticketPrice - DEFAULT_TICKET) * 0.8) },
      { label: 'Squad harmony', value: c(team.dynamics.support) }
    ];
    return { parts, target: GM.core.avg(parts.map(p => p.value)) };
  }

  function runClubDay(state) {
    const { clamp } = GM.core;
    state.teams.forEach(team => {
      team.projects = team.projects.filter(job => {
        job.daysLeft -= 1;
        if (job.daysLeft > 0) return true;
        team.facilities[job.key] = Math.min(MAX_LEVEL, team.facilities[job.key] + 1);
        if (team.id === state.userTeamId) {
          GM.core.pushInbox({ category: 'finance', title: `${GM.data.FACILITIES[job.key].label} upgraded`, body: `Now level ${team.facilities[job.key]}. ${GM.data.FACILITIES[job.key].effect}.` });
        }
        return false;
      });
    });
    // A good medical center and trainer sometimes win back an extra day of rehab.
    state.players.forEach(p => {
      if (!p.injury || !p.teamId || p.injury.daysLeft <= 1) return;
      const team = state.teams.find(t => t.id === p.teamId);
      const chance = team.facilities.medical * 0.03 + (GM.staff.rating(team, 'trainer', 'Quick returns') - 75) * 0.005;
      if (Math.random() < chance) p.injury.daysLeft -= 1;
    });
    if (state.dayOfYear % 5 === 0) {
      const goal = supporterConfidence(state).target;
      state.fanApproval = Math.round(clamp(state.fanApproval + clamp((goal - state.fanApproval) * 0.2, -3, 3), 1, 99));
    }
    if (state.dayOfYear % 28 === 0 && state.job?.status !== 'fired') {
      const team = GM.core.getUserTeam();
      const weight = { Required: 3, Preferred: 2, Desired: 1 };
      const net = state.vision.culture.reduce((s, item) => s + (cultureMet(state, item.id) ? 1 : -1) * weight[item.weight], 0);
      team.ownerPatience = clamp(team.ownerPatience + Math.sign(net) * Math.min(3, Math.abs(net)), 2, 99);
      GM.bonds.boss(Math.sign(net) * 3, net > 0 ? 'You run the club their way' : 'You do not run the club their way');
      GM.core.pushInbox({
        category: 'board',
        title: 'Monthly board review',
        body: state.vision.culture.map(item => `${item.label}: ${cultureMet(state, item.id) ? 'on track' : 'not met'}`).join('. ') + `. Job security is ${team.ownerPatience}%.`
      });
    }
  }

  function closeClubYear(state) {
    const team = GM.core.getUserTeam();
    const step = state.vision.plan.find(x => x.season === state.season);
    if (step && team.w + team.l >= 60) {
      step.result = team.w;
      const champion = state.playoffs?.champion === team.id;
      const gap = team.w - step.wins;
      team.ownerPatience = GM.core.clamp(team.ownerPatience + (champion ? 25 : GM.core.clamp(gap, -14, 12)), 2, 99);
      GM.bonds.boss(champion ? 25 : GM.core.clamp(gap, -10, 10), champion ? 'You won them a title' : gap >= 0 ? 'You won as many as they asked' : 'You won fewer than they asked');
    }
    Object.entries(team.sponsors).forEach(([slot, deal]) => {
      if (deal.bonus && team.w >= deal.bonusWins) {
        team.finances.cash = Number((team.finances.cash + deal.bonus).toFixed(2));
        GM.core.pushInbox({ category: 'finance', title: `${deal.brand} pay a win bonus`, body: `$${deal.bonus}M for reaching ${deal.bonusWins} wins.` });
      }
      deal.years -= 1;
      if (deal.years <= 0) delete team.sponsors[slot];
    });
  }

  function openClubYear(state) {
    const last = state.vision.plan[state.vision.plan.length - 1];
    if (state.season > last.season) state.vision = buildVision(GM.core.getUserTeam(), state);
    state.sponsorOffers = buildSponsorOffers(state);
    settleBooks(state);
  }

  function setTicketPrice(value) {
    const team = GM.core.getUserTeam();
    team.ticketPrice = GM.core.clamp(Math.round(Number(value) || DEFAULT_TICKET), 50, 180);
    GM.core.saveState();
  }

  Object.assign(GM.sim, {
    ensureClub,
    expectedWins,
    winsTarget,
    buildVision,
    buildSponsorOffers,
    cultureMet,
    gateFor,
    sponsorIncomePerGame,
    signSponsor,
    requestCatalog,
    makeBoardRequest,
    supporterConfidence,
    runClubDay,
    closeClubYear,
    openClubYear,
    setTicketPrice
  });
})(window.GM = window.GM || {});
