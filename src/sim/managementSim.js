(function (GM) {
  'use strict';

  GM.sim = GM.sim || {};

  function marketSalary(player) {
    const ovr = player?.overall || 70;
    return Number(Math.max(2, (ovr - 62) * 1.15 + 2).toFixed(1));
  }

  function getWageRoom(teamId) {
    const { getTeam, getTeamPayroll } = GM.core;
    const team = getTeam(teamId);
    const budget = team.finances?.wageBudget || 0;
    return Number((budget - getTeamPayroll(teamId)).toFixed(1));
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
    const homeIncome = info.home ? 1.6 + (team.prestige || 80) / 80 + (info.won ? 0.4 : 0.15) : 0.28;
    const wageShare = getTeamPayroll(team.id) / 120;
    const tax = getTeamPayroll(team.id) > (GM.data.CBA.LUXURY_TAX || 165) ? 0.45 : 0;
    team.finances.cash = Number((team.finances.cash + homeIncome - wageShare - tax).toFixed(2));
    team.finances.incomeYtd = Number((team.finances.incomeYtd + homeIncome).toFixed(2));
    team.finances.expenseYtd = Number((team.finances.expenseYtd + wageShare + tax).toFixed(2));
    if (team.id === GM.core.getState().userTeamId) {
      pushLedger(team, info.home ? 'Home gate + local TV' : 'Road share', homeIncome);
      pushLedger(team, 'Daily wage share', -(wageShare + tax));
    }
    if (team.finances.cash < 8) {
      team.ownerPatience = clamp((team.ownerPatience || 70) - 1, 1, 99);
    }
  }

  function recoverCondition(state) {
    const { clamp } = GM.core;
    state.players.forEach(p => {
      if (!p.teamId) return;
      const team = state.teams.find(t => t.id === p.teamId);
      const trainer = team?.staff?.trainer?.rating || 78;
      const condBonus = p.trainingFocus === 'Conditioning' ? 3 : 0;
      p.fitness = clamp((p.fitness || 90) + 4 + condBonus + (trainer - 75) * 0.08, 40, 100);
      p.form = clamp((p.form || 74) + ((74 - (p.form || 74)) * 0.08), 40, 99);
    });
  }

  function applyTrainingTick(state) {
    if ((state.dayOfYear || 1) % 7 !== 0) return;
    const { clamp, computeOverall } = GM.core;
    const focusMap = {
      Shooting: 'shooting',
      Playmaking: 'technical',
      Defense: 'iq',
      Conditioning: 'physical',
      Balanced: null
    };
    state.players.forEach(p => {
      if (!p.teamId || p.injury) return;
      const key = focusMap[p.trainingFocus] || null;
      if (key && Math.random() < 0.35) {
        p.buckets[key] = clamp((p.buckets[key] || 70) + 1, 40, 99);
        p.overall = computeOverall(p.buckets, p.archetype);
      } else if (!key && Math.random() < 0.18) {
        const keys = ['shooting', 'technical', 'physical', 'iq'];
        const pick = keys[Math.floor(Math.random() * keys.length)];
        p.buckets[pick] = clamp((p.buckets[pick] || 70) + 1, 40, 99);
        p.overall = computeOverall(p.buckets, p.archetype);
      }
      if (p.trainingFocus === 'Conditioning') {
        p.fitness = clamp((p.fitness || 90) + 4, 40, 100);
      }
    });
  }

  function applyPostGameCondition(team, players, minutesById, won, scoreFor) {
    const { clamp } = GM.core;
    const aggressive = team.tactics?.matchPlan?.defIntensity === 'Aggressive';
    players.forEach(p => {
      const mins = minutesById[p.id] || 18;
      const drain = mins * 0.32 + (aggressive ? 3.5 : 1.2);
      p.fitness = clamp((p.fitness || 90) - drain, 40, 100);
      const swing = won ? 3 : -3;
      p.form = clamp((p.form || 74) + swing + (mins >= 24 ? 1 : -1), 40, 99);
      p.morale = clamp((p.morale || 76) + (won ? 2 : -2) + (mins >= 20 ? 1 : -1), 1, 100);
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
    void scoreFor;
  }

  function reviewBoard(state, userResult) {
    const { getUserTeam, getTeamPayroll, getTeamPlayers, computeTeamChemistry, clamp, pushInbox } = GM.core;
    const ut = getUserTeam();
    if (!state.board) state.board = GM.core.defaultBoard(state, ut);

    if (userResult) {
      const delta = userResult.won ? 1 : -1;
      const blowout = Math.abs(userResult.hScore - userResult.aScore) >= 16 && !userResult.won ? -1 : 0;
      ut.ownerPatience = clamp((ut.ownerPatience || 70) + delta + blowout, 1, 99);
    }

    const chem = computeTeamChemistry(ut, getTeamPlayers(ut.id, 'NBA')).chemistry;
    const payroll = getTeamPayroll(ut.id);
    const cash = ut.finances?.cash || 0;
    const winsObj = state.board.objectives.find(o => o.id === 'wins');
    const paceTarget = winsObj ? Math.round((winsObj.target / 82) * Math.max(1, state.gamesPlayed || 1)) : 0;
    if (winsObj && state.gamesPlayed >= 8 && ut.w + 3 < paceTarget) {
      ut.ownerPatience = clamp(ut.ownerPatience - 1, 1, 99);
    }
    if (payroll > (ut.finances?.wageBudget || 999)) {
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

  function maybeGenerateTradeOffer(state) {
    const { getUserTeam, getTeamPlayers, nextId, pushInbox } = GM.core;
    if (state.phaseIndex < 1 || state.phaseIndex > 3) return;
    if ((state.gamesPlayed || 0) < 6 || state.gamesPlayed % 11 !== 0) return;
    if ((state.inbox || []).some(i => i.category === 'offer' && i.status === 'open')) return;

    const ut = getUserTeam();
    const partners = state.teams.filter(t => t.id !== ut.id);
    const partner = partners[Math.floor(Math.random() * partners.length)];
    if (!partner) return;
    const mine = getTeamPlayers(ut.id, 'NBA').sort((a, b) => a.overall - b.overall);
    const theirs = getTeamPlayers(partner.id, 'NBA').sort((a, b) => b.overall - a.overall);
    const outP = mine[Math.min(3, mine.length - 1)];
    const inP = theirs[Math.min(4, theirs.length - 1)];
    if (!outP || !inP) return;

    const offer = {
      id: nextId(),
      partnerId: partner.id,
      outIds: [outP.id],
      inIds: [inP.id],
      expiresDay: (state.dayOfYear || 1) + 4,
      status: 'open'
    };
    state.tradeOffers = state.tradeOffers || [];
    state.tradeOffers.unshift(offer);
    pushInbox({
      category: 'offer',
      title: `${partner.short} wants a deal`,
      body: `${partner.name} offered ${inP.name} for ${outP.name}. Open the inbox to accept or decline.`,
      status: 'open',
      offerId: offer.id,
      entityType: 'player',
      entityId: inP.id
    });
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
    const result = GM.sim.executeTrade();
    offer.status = result.ok ? 'accepted' : 'open';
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

  function offerContract(playerId, years, salary) {
    const { getState, findPlayerById, getUserTeam, getTeamPayroll, clamp, saveState, pushInbox } = GM.core;
    const { CBA } = GM.data;
    const state = getState();
    const p = findPlayerById(playerId);
    const ut = getUserTeam();
    if (!p) return { ok: false, message: 'Player not found.' };

    const yrs = Math.max(1, Math.min(4, Number(years) || 1));
    const wage = Number(Number(salary).toFixed(1));
    if (!(wage > 0)) return { ok: false, message: 'Enter a valid wage.' };

    const current = p.teamId === ut.id && p.league === 'NBA' ? (p.salary || 0) : 0;
    const nextPayroll = getTeamPayroll(ut.id) - current + wage;
    const budget = ut.finances?.wageBudget || CBA.LUXURY_TAX;
    if (nextPayroll > budget) {
      return { ok: false, message: `Offer exceeds the $${budget}M wage budget.` };
    }

    const rosterCount = state.players.filter(x => x.teamId === ut.id && x.league === 'NBA').length;
    if (p.teamId !== ut.id && rosterCount >= (CBA.MAX_ROSTER || 15)) {
      return { ok: false, message: 'NBA roster is full.' };
    }

    const market = marketSalary(p);
    const moraleBoost = ((p.morale || 75) - 70) * 0.01;
    const neuralChance = GM.neural && GM.neural.contractLean ? GM.neural.contractLean(p, wage, market) : null;
    const acceptChance = neuralChance == null
      ? clamp(0.42 + (wage - market) * 0.08 + moraleBoost + (ut.w - ut.l) * 0.01, 0.12, 0.95)
      : clamp(neuralChance + (ut.w - ut.l) * 0.01, 0.12, 0.95);
    if (Math.random() > acceptChance && wage < market * 1.12) {
      p.morale = clamp((p.morale || 75) - 2, 1, 100);
      saveState();
      return { ok: false, message: `${p.name} rejected $${wage}M. Market value is about $${market}M.` };
    }

    p.salary = wage;
    p.contractYears = yrs;
    p.reSignedThisOffseason = true;
    p.teamId = ut.id;
    p.league = p.league === 'GLEAGUE' ? 'GLEAGUE' : 'NBA';
    p.morale = clamp((p.morale || 75) + 4, 1, 100);
    pushInbox({
      category: 'contract',
      title: `${p.name} signed`,
      body: `${yrs}-year deal at $${wage}M. Wage room is now $${getWageRoom(ut.id)}M.`,
      entityType: 'player',
      entityId: p.id
    });
    saveState();
    return { ok: true, message: `${p.name} agreed to ${yrs} year(s) at $${wage}M.` };
  }

  function processContractExpiry(state) {
    const { pushInbox } = GM.core;
    state.players.forEach(p => {
      if (!p.teamId) return;
      if (p.reSignedThisOffseason) {
        p.reSignedThisOffseason = false;
        return;
      }
      p.contractYears = Math.max(0, (p.contractYears || 1) - 1);
      if (p.contractYears <= 0) {
        const aiClub = p.teamId !== state.userTeamId;
        const asking = marketSalary(p);
        const affordable = aiClub && getWageRoom(p.teamId) + (p.salary || 0) >= asking;
        if (affordable && Math.random() < (p.overall >= 78 ? 0.85 : 0.6)) {
          p.salary = asking;
          p.contractYears = 1 + Math.floor(Math.random() * 3);
          return;
        }
        p.leftTeamId = p.teamId;
        const wasUser = p.teamId === state.userTeamId;
        const name = p.name;
        p.teamId = null;
        p.league = 'FA';
        p.morale = Math.max(50, (p.morale || 75) - 6);
        if (wasUser) {
          pushInbox({
            category: 'contract',
            title: `${name} hit free agency`,
            body: `${name} left after the deal expired. Re-sign from Front Office if the wage budget allows.`,
            entityType: 'player',
            entityId: p.id
          });
        }
      }
    });
  }

  function takeNewJob(teamId) {
    const { getState, getTeam, saveState, defaultBoard, pushInbox } = GM.core;
    const state = getState();
    const team = getTeam(teamId);
    if (!team) return { ok: false, message: 'Club not found.' };
    state.userTeamId = team.id;
    state.ui.selectedTeamId = team.id;
    state.job = { status: 'employed', firedDay: null };
    state.board = defaultBoard(state, team);
    team.ownerPatience = Math.max(team.ownerPatience || 60, 58);
    state.players.forEach(p => {
      if (p.teamId === team.id) {
        p.scouted = true;
        p.scoutKnowledge = 100;
      }
    });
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

  Object.assign(GM.sim, {
    marketSalary,
    getWageRoom,
    applyGameFinance,
    recoverCondition,
    applyTrainingTick,
    applyPostGameCondition,
    reviewBoard,
    maybeGenerateTradeOffer,
    expireTradeOffers,
    respondToOffer,
    offerContract,
    processContractExpiry,
    takeNewJob
  });
})(window.GM = window.GM || {});
