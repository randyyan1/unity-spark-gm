(function (GM) {
  'use strict';

  GM.sim = GM.sim || {};

  const AI_CASH_FLOOR = 10;

  function marketSalary(player) {
    const ovr = player?.overall || 70;
    if (ovr <= 70) return Number((1.2 + Math.max(0, ovr - 60) * 0.12).toFixed(1));
    if (ovr <= 74) return Number((2.5 + (ovr - 71) * 0.9).toFixed(1));
    if (ovr <= 78) return Number((5.5 + (ovr - 75) * 1.95).toFixed(1));
    return Number(Math.min(48, 12.0 + (ovr - 78) * 2.35).toFixed(1));
  }

  /** The longest deal the league allows, option year included: five years with a player's own club, four with a new one. */
  const maxContractYears = own => (own ? GM.data.CBA.MAX_YEARS_OWN : GM.data.CBA.MAX_YEARS_NEW);

  /** How long a deal fits a player: stars get the longest, older players and the end of the bench short ones. */
  function dealLength(p, own) {
    const byAge = p.age <= 30 ? 4 : p.age <= 33 ? 3 : p.age <= 35 ? 2 : 1;
    const byLevel = p.overall >= 82 ? 1 : p.overall < 74 ? (p.age <= 24 ? -1 : -2) : 0;
    return GM.core.clamp(byAge + byLevel, 1, maxContractYears(own));
  }

  /** What other clubs settle on: often a year short of that. */
  const aiDealLength = (p, own) => Math.max(1, dealLength(p, own) - (Math.random() < 0.4 ? 1 : 0));

  function getWageRoom(teamId) {
    const { getTeam, getTeamPayroll } = GM.core;
    const team = getTeam(teamId);
    const budget = team.finances?.wageBudget || 0;
    return Number((budget - getTeamPayroll(teamId)).toFixed(1));
  }

  /** Switches the $300M testing budget on or off. The owner pays what goes over the tax line while it is on. */
  function setTestWageMode(enabled, state = GM.core.getState()) {
    const on = !!enabled;
    try {
      if (typeof localStorage !== 'undefined') localStorage.setItem('gm_test_wages', on ? '1' : '0');
    } catch (_) {}
    state.testWages = on;
    const team = state.teams.find(t => t.id === state.userTeamId);
    if (team) {
      const next = on ? GM.data.TEST_WAGE_BUDGET : GM.core.wageBudgetFor(team, GM.core.getTeamPayroll(team.id));
      setWageBudget(next, state);
    }
  }

  /** Sets what the user's club may spend on wages, and the board's payroll target with it. */
  function setWageBudget(value, state = GM.core.getState(), { granted = false } = {}) {
    const team = state.teams.find(t => t.id === state.userTeamId);
    const amount = Math.round(Number(value));
    if (!team || !(amount > 0)) return;
    team.finances.wageBudget = GM.core.clamp(amount, 50, 999);
    // More than the club can carry is a testing budget, unless the board itself granted it.
    if (!granted && team.finances.wageBudget > GM.core.wageBudgetFor(team, GM.core.getTeamPayroll(team.id))) {
      state.testWages = true;
    }
    const goal = state.board?.objectives?.find(o => o.metric === 'payroll');
    if (goal) goal.target = team.finances.wageBudget;
  }

  /** Available wage room when extending/re-signing a player (replaces current salary, honors Bird room for expiring deals). */
  function reSignRoom(teamId, player) {
    const { getTeam, getTeamPayroll } = GM.core;
    const team = getTeam(teamId);
    const budget = team?.finances?.wageBudget || 0;
    const own = player && player.teamId === teamId;
    const current = own ? (player.salary || 0) : 0;
    const baseRoom = budget - (getTeamPayroll(teamId) - current);
    if (own && (player.contractYears || 0) <= 1) {
      const askSalary = GM.sim.contractDemand ? GM.sim.contractDemand(player).salary : marketSalary(player);
      return Number(Math.max(baseRoom, current * 1.2, marketSalary(player) * 1.15, askSalary * 1.15).toFixed(1));
    }
    return Number(Math.max(0, baseRoom).toFixed(1));
  }

  function pushLedger(team, label, amount) {
    if (!team.finances) return;
    team.finances.ledger = team.finances.ledger || [];
    team.finances.ledger.unshift({
      day: GM.core.getState().dayOfYear,
      label,
      amount: Number(amount.toFixed(2))
    });
    if (team.finances.ledger.length > 16) team.finances.ledger.pop();
  }

  function applyGameFinance(team, info) {
    const { getTeamPayroll, clamp } = GM.core;
    if (!team.finances) return;
    const state = GM.core.getState();
    const gate = GM.sim.gateFor(team, state);
    const homeIncome = info.home ? (1.6 + (team.prestige || 80) / 80 + (info.won ? 0.4 : 0.15)) * gate.factor : 0.28;
    const sponsors = GM.sim.sponsorIncomePerGame(team);
    const staffShare = GM.sim.staffBill(team) / 82;
    const taxLine = GM.data.CBA.LUXURY_TAX;
    const covered = team.id === state.userTeamId && state.testWages;
    const payroll = covered ? Math.min(taxLine, getTeamPayroll(team.id)) : getTeamPayroll(team.id);
    const wageShare = payroll / 120 + staffShare;
    const tax = payroll > taxLine ? 0.45 : 0;
    team.finances.cash = Number((team.finances.cash + homeIncome + sponsors - wageShare - tax).toFixed(2));
    team.finances.incomeYtd = Number((team.finances.incomeYtd + homeIncome + sponsors).toFixed(2));
    team.finances.expenseYtd = Number((team.finances.expenseYtd + wageShare + tax).toFixed(2));
    // Rival owners cover losses as they come, so no club is broke when you take it over.
    if (team.id !== state.userTeamId) team.finances.cash = Math.max(AI_CASH_FLOOR, team.finances.cash);
    if (team.id === state.userTeamId) {
      pushLedger(team, info.home ? `Home gate (${gate.crowd.toLocaleString('en-US')}) and local TV` : 'Road share', homeIncome);
      if (sponsors) pushLedger(team, 'Sponsors', sponsors);
      pushLedger(team, 'Player and staff wages', -(wageShare + tax));
    }
    if (team.finances.cash < 8) {
      team.ownerPatience = clamp((team.ownerPatience || 70) - 1, 1, 99);
    }
  }

  function applyPostGameCondition(team, players, minutesById, won, lines = {}) {
    const { clamp } = GM.core;
    const state = GM.core.getState();
    const today = state ? (state.dayOfYear || 1) : 1;
    const aggressive = team.tactics?.matchPlan?.defIntensity === 'Aggressive';
    GM.sim.recordPlayingTime(team, minutesById);
    players.forEach(p => {
      const mins = minutesById[p.id] || 18;
      const b2b = p.lastGameDay != null && today - p.lastGameDay <= 1 ? 5.0 : 0;
      const ageTax = Math.max(0, (p.age || 25) - 31) * 0.6;
      const drain = mins * 0.42 + (aggressive ? 4.5 : 1.8) + b2b + ageTax;
      p.fitness = clamp((p.fitness == null ? 92 : p.fitness) - drain, 40, 100);
      p.lastGameDay = today;
      // Form follows results and how the player did against what is normal for them, and always drifts back to average.
      const line = lines[p.id];
      const night = line ? clamp((line.pts - line.expected) * 0.35, -3, 3) : 0;
      const form = p.form || 74;
      p.form = clamp(Math.round(form + (won ? 2 : -2) + night + (74 - form) * 0.12), 40, 99);
      p.morale = clamp((p.morale || 76) + (won ? 0.7 : -0.7), 1, 100);
      if (won) {
        p.hotStreak = (p.hotStreak || 0) + 1;
        p.coldStreak = 0;
      } else {
        p.coldStreak = (p.coldStreak || 0) + 1;
        p.hotStreak = 0;
      }
      if ((p.fitness || 90) < 62) {
        p.morale = clamp((p.morale || 76) - 1, 1, 100);
      }
    });
  }

  function reviewBoard(state, userResult) {
    const { getUserTeam, getTeamPayroll, getTeamPlayers, computeTeamChemistry, clamp, pushInbox } = GM.core;
    const ut = getUserTeam();
    if (!state.board) state.board = GM.core.defaultBoard(state, ut);

    if (userResult) {
      // An owner who likes you lets a defeat go now and then, and one who does not makes it worse.
      const delta = userResult.won ? 1 : -1 + GM.bonds.grace(ut);
      const blowout = Math.abs(userResult.hScore - userResult.aScore) >= 16 && !userResult.won ? -1 : 0;
      const floor = state.job?.hiredSeason === state.season ? 25 : 1;
      ut.ownerPatience = clamp((ut.ownerPatience || 70) + delta + blowout, Math.min(floor, ut.ownerPatience || 70), 99);
      GM.interviews.noteResult(state, userResult);
    } else {
      GM.interviews.maybeInvite(state);
    }

    const chem = computeTeamChemistry(ut, getTeamPlayers(ut.id, 'NBA')).chemistry;
    const payroll = getTeamPayroll(ut.id);
    const cash = ut.finances?.cash || 0;
    const winsObj = state.board.objectives.find(o => o.id === 'wins');
    const paceTarget = winsObj ? Math.round((winsObj.target / 82) * Math.max(1, state.gamesPlayed || 1)) : 0;
    // The board weighs pace and payroll twice a week, on top of its reaction to each result.
    // A GM hired this season inherited the roster, so pace is not held against them yet.
    const inherited = state.job?.hiredSeason === state.season;
    const reviewDay = !userResult && state.dayOfYear % 4 === 0;
    if (reviewDay && !inherited && winsObj && state.gamesPlayed >= 8 && ut.w + 3 < paceTarget) {
      ut.ownerPatience = clamp(ut.ownerPatience - 1, 1, 99);
    }
    if (reviewDay && payroll > (ut.finances?.wageBudget || 999)) {
      GM.bonds.boss(-0.5, 'You are over the wage budget');
      ut.ownerPatience = clamp(ut.ownerPatience - 1, 1, 99);
    }
    if (chem >= 78) ut.ownerPatience = clamp(ut.ownerPatience + 0, 1, 99);

    if (ut.ownerPatience <= 22 && !state.board.warningSent) {
      state.board.warningSent = true;
      pushInbox({
        category: 'board',
        title: 'Board patience is thinning',
        body: `${ut.name} ownership wants a clearer plan. Job security is ${ut.ownerPatience}%.`,
        entityType: 'team',
        entityId: ut.id
      });
    }

    if (ut.ownerPatience <= 1 && state.job?.status !== 'fired') {
      state.job = { status: 'fired', firedDay: state.dayOfYear };
      pushInbox({
        category: 'board',
        title: 'The board has dismissed you',
        body: 'Ownership ended your tenure. You can take another opening or start a new career.',
        entityType: 'team',
        entityId: ut.id
      });
    }

    state.board.snapshot = {
      wins: ut.w,
      payroll,
      chemistry: chem,
      cash,
      security: ut.ownerPatience
    };
  }

  function expireTradeOffers(state) {
    (state.tradeOffers || []).forEach(offer => {
      if (offer.status === 'open' && offer.expiresDay < state.dayOfYear) {
        offer.status = 'expired';
        (state.inbox || []).forEach(item => {
          if (item.offerId === offer.id) item.status = 'expired';
        });
      }
    });
  }

  function respondToOffer(offerId, accept) {
    const { getState, saveState, pushInbox } = GM.core;
    const state = getState();
    const offer = (state.tradeOffers || []).find(o => o.id === offerId);
    if (!offer || offer.status !== 'open') {
      return { ok: false, message: 'That offer is no longer open.' };
    }
    if (!accept) {
      offer.status = 'declined';
      (state.inbox || []).forEach(item => {
        if (item.offerId === offer.id) {
          item.status = 'declined';
          item.unread = false;
        }
      });
      saveState();
      return { ok: true, message: 'Trade offer declined.' };
    }

    state.trade.partnerId = offer.partnerId;
    state.trade.outIds = offer.outIds.slice();
    state.trade.inIds = offer.inIds.slice();
    const result = GM.sim.executeTrade({ agreed: true });
    offer.status = result.ok ? 'accepted' : 'open';
    if (!result.ok) {
      state.trade.outIds = [];
      state.trade.inIds = [];
    }
    (state.inbox || []).forEach(item => {
      if (item.offerId === offer.id && result.ok) {
        item.status = 'accepted';
        item.unread = false;
      }
    });
    if (result.ok) {
      pushInbox({
        category: 'offer',
        title: 'Trade completed from inbox',
        body: result.message
      });
    }
    saveState();
    return result;
  }

  /** Players of yours whose deal runs out before the next season, best first. An option may still keep some of them. */
  function expiringPlayers(state) {
    return state.players
      .filter(p => p.teamId === state.userTeamId && !p.reSignedThisOffseason && (p.contractYears || 0) <= 1 && !p.option)
      .sort((a, b) => b.overall - a.overall);
  }

  function processContractExpiry(state) {
    const { pushInbox } = GM.core;
    state.players.forEach(p => {
      if (!p.teamId) return;
      if (p.reSignedThisOffseason) {
        delete p.reSignedThisOffseason;
        return;
      }
      p.contractYears = Math.max(0, (p.contractYears || 1) - 1);
      if (p.contractYears <= 0) {
        const aiClub = p.teamId !== state.userTeamId;
        // Clubs keep the G League players they are still developing. The summer clear-out decides who stays.
        if (aiClub && p.league === 'GLEAGUE' && p.age < 26) {
          p.contractYears = 2;
          return;
        }
        const asking = marketSalary(p);
        const rising = p.age < 26 && p.pa >= p.overall + 4;
        // Clubs stretch for true core talents, while non-contending tax clubs show cap discipline.
        const core = p.age < 28 && p.overall >= 81;
        const youngCore = rising && p.overall >= 77;
        const team = aiClub ? GM.core.getTeam(p.teamId) : null;
        const overTax = aiClub && GM.core.getTeamPayroll(p.teamId) > GM.data.CBA.LUXURY_TAX;
        const contending = team?.windowState === 'Contending';
        const room = aiClub ? getWageRoom(p.teamId) + (p.salary || 0) : 0;
        const canStretch = core || youngCore;
        const taxBlocked = overTax && !contending && p.overall < 84 && room < asking * 0.85;
        const affordable = aiClub && !taxBlocked && room >= asking * (canStretch ? 0.3 : 1);
        const chance = core || youngCore ? 0.90 : p.overall >= 78 ? (overTax && !contending ? 0.55 : 0.78) : 0.55;
        if (affordable && Math.random() < chance) {
          p.salary = Number(Math.min(asking, Math.max(room, asking * 0.6)).toFixed(1));
          p.contractYears = aiDealLength(p, true);
          return;
        }
        p.leftTeamId = p.teamId;
        const wasUser = p.teamId === state.userTeamId;
        if (wasUser && p.league === 'NBA') GM.fans.left(state, p);
        const name = p.name;
        p.teamId = null;
        p.league = 'FA';
        p.morale = Math.max(50, (p.morale || 75) - 6);
        if (wasUser) {
          pushInbox({
            category: 'contract',
            title: `${name} hit free agency`,
            body: `${name} left after the deal expired. You can still make an offer in Front Office, under Contracts.`,
            entityType: 'player',
            entityId: p.id
          });
        }
      }
    });
  }

  Object.assign(GM.sim, {
    marketSalary,
    maxContractYears,
    dealLength,
    aiDealLength,
    getWageRoom,
    setWageBudget, setTestWageMode,
    reSignRoom,
    applyGameFinance,
    applyPostGameCondition,
    reviewBoard,
    expireTradeOffers,
    respondToOffer,
    expiringPlayers,
    processContractExpiry
  });
})(window.GM = window.GM || {});
