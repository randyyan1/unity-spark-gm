(function (GM) {
  'use strict';

  GM.sim = GM.sim || {};

  function startNewSeason() {
    const { getState, getUserTeam, computeOverall, clamp, saveState, defaultBoard, pushInbox } = GM.core;
    const state = getState();

    // Staff settle whatever is left of the draft before contracts and birthdays roll over.
    GM.sim.finishDraft(state);
    GM.sim.runSeasonEnd(state);
    // Only players lost this summer are held back from other clubs, so older cases can move on.
    state.players.forEach(p => { if (!p.teamId) p.leftTeamId = null; });
    if (GM.sim.processContractExpiry) GM.sim.processContractExpiry(state);
    if (GM.sim.runOffseasonRosters) GM.sim.runOffseasonRosters(state);

    state.season += 1;
    state.year += 1;
    state.dayOfYear = 1;
    state.phaseIndex = 0;
    state.gamesPlayed = 0;
    state.playoffs = null;
    state.tournamentAwards = {};
    state.schedule = GM.sim.generateSchedule(state.teams.map(t => t.id));
    state.tradeOffers = [];

    state.teams.forEach(t => {
      t.w = 0;
      t.l = 0;
      t.gw = 0;
      t.gl = 0;
      t.ptsFor = 0;
      t.ptsAgainst = 0;
      if (t.finances) {
        t.finances.incomeYtd = 0;
        t.finances.expenseYtd = 0;
        t.finances.cash = Number(((t.finances.cash || 30) + 8).toFixed(1));
      }
    });

    const bucketKeys = ['shooting', 'technical', 'physical', 'iq'];
    state.players.forEach(p => {
      p.age += 1;
      p.pts = 0;
      p.reb = 0;
      p.ast = 0;
      p.fitness = 92;
      p.form = 74;
      if (p.age < p.peakAge && p.overall < p.pa) {
        const delta = GM.newgen.yearlyGrowth(p);
        if (delta > 0) {
          bucketKeys.forEach(k => {
            p.buckets[k] = clamp((p.buckets[k] || 70) + delta, 40, 99);
          });
          p.overall = clamp(computeOverall(p.buckets, p.archetype), 55, p.pa);
        }
        p.lastDelta = delta;
      } else if (p.age > p.peakAge + 4 || p.age >= 33) {
        // Decline speeds up in the mid-thirties, which is what opens places for young players.
        const drop = p.age >= 37 ? 4 : p.age >= 35 ? 3 : p.age >= 33 ? 2 : 1;
        bucketKeys.forEach(k => {
          p.buckets[k] = clamp((p.buckets[k] || 70) - drop, 40, 99);
        });
        p.overall = clamp(computeOverall(p.buckets, p.archetype), 55, 99);
        p.lastDelta = -drop;
      } else {
        p.lastDelta = 0;
      }
    });

    const ut = getUserTeam();
    state.board = defaultBoard(state, ut);
    ut.ownerPatience = clamp((ut.ownerPatience || 70) + 4, 30, 95);
    if (state.job?.status === 'fired') {
      // Stay fired until the user takes a new job or starts a new career.
    }

    state.gmCarouselLog.unshift({
      year: state.year,
      text: `Season ${state.season} tipped off for ${ut.name}.`
    });
    if (pushInbox) {
      pushInbox({
        category: 'board',
        title: `Season ${state.season} board card`,
        body: (state.board.objectives || []).map(o => o.title).join(' • ')
      });
    }

    GM.sim.runSeasonStart(state);
    saveState();
    return { type: 'new_season', message: `Season ${state.season} (${state.year}) initialized!` };
  }

  /** Uses the coached result when this is the game the user just played, otherwise sims it. */
  function playGame(homeId, awayId, { liveMatch = null, isPlayoff = false } = {}) {
    if (liveMatch && liveMatch.homeId === homeId && liveMatch.awayId === awayId) {
      return GM.sim.commitLiveGame(liveMatch, { isPlayoff });
    }
    return GM.sim.simGamePair(homeId, awayId, { isPlayoff });
  }

  function playScheduledRound(state, liveMatch) {
    GM.sim.ensureSchedule(state);
    const roundNumber = state.gamesPlayed + 1;
    const round = GM.sim.getRound(state, roundNumber);
    const results = [];
    if (round) {
      round.games.forEach(g => {
        if (g.played) return;
        results.push(playGame(g.homeId, g.awayId, { liveMatch }));
      });
      GM.sim.markRoundPlayed(state, roundNumber, results);
    } else {
      const shuffled = [...state.teams].sort(() => Math.random() - 0.5);
      for (let i = 0; i < shuffled.length - 1; i += 2) {
        results.push(GM.sim.simGamePair(shuffled[i].id, shuffled[i + 1].id));
      }
    }
    return results;
  }

  function advanceDay({ liveMatch = null } = {}) {
    const { CBA, PHASES, INJURY_TYPES } = GM.data;
    const {
      getState,
      getUserTeam,
      getTeamPlayers,
      computeOverall,
      computeTeamChemistry,
      clamp,
      formatHeight,
      pushSocial,
      pushInbox,
      saveState
    } = GM.core;
    const state = getState();

    if (state.job?.status === 'fired') {
      return { type: 'fired', message: 'The board dismissed you. Take a new job or start a career.' };
    }

    if (state.phaseIndex === 6) {
      return startNewSeason();
    }

    if (GM.sim.fillRosters) GM.sim.fillRosters(state, { includeUser: true });
    if (state.phaseIndex === 0) state.phaseIndex = 1;
    state.dayOfYear = (state.dayOfYear || 1) + 1;

    if (GM.sim.recoverCondition) GM.sim.recoverCondition(state);
    if (GM.sim.applyTrainingTick) GM.sim.applyTrainingTick(state);
    if (GM.sim.expireTradeOffers) GM.sim.expireTradeOffers(state);

    state.players.forEach(p => {
      if (!p.teamId) {
        // Free agents heal too. Otherwise an injured star could never be signed again.
        if (p.injury && --p.injury.daysLeft <= 0) p.injury = null;
        return;
      }
      if (p.injury) {
        p.injury.daysLeft -= 1;
        if (p.injury.daysLeft <= 0) {
          pushSocial({
            type: 'mail',
            author: 'Medical Staff',
            tag: 'CLEARED',
            title: `${p.name} Cleared to Return`,
            body: `${p.name} (${formatHeight(p.heightCm)}) has recovered from ${p.injury.name}.`,
            entityType: 'player',
            entityId: p.id
          });
          if (p.teamId === state.userTeamId && pushInbox) {
            pushInbox({
              category: 'injury',
              title: `${p.name} cleared`,
              body: `${p.name} is available again after ${p.injury.name}.`,
              entityType: 'player',
              entityId: p.id
            });
          }
          p.injury = null;
          p.fitness = clamp((p.fitness || 70) + 8, 40, 100);
        }
      } else {
        const fitnessRisk = GM.sim.injuryRisk(p).value;
        const intensity = 1;
        if (Math.random() < 0.0022 * fitnessRisk * intensity) {
          const inj = INJURY_TYPES[Math.floor(Math.random() * INJURY_TYPES.length)];
          p.injury = { name: inj.name, daysLeft: inj.days, capHit: inj.physCapHit };
          p.buckets.physical = clamp(p.buckets.physical - inj.physCapHit);
          p.overall = computeOverall(p.buckets, p.archetype);
          if (p.teamId === state.userTeamId) {
            pushSocial({
              type: 'mail',
              author: 'Medical Staff',
              tag: 'INJURY',
              title: `${p.name} Injured (${inj.name})`,
              body: `Expected out ${inj.days} days.`,
              entityType: 'player',
              entityId: p.id
            });
            if (pushInbox) {
              pushInbox({
                category: 'injury',
                title: `${p.name} injured`,
                body: `${inj.name}. Expected out ${inj.days} days.`,
                entityType: 'player',
                entityId: p.id
              });
            }
          }
        }
      }
    });

    const ut = getUserTeam();
    if (state.phaseIndex >= 1 && state.phaseIndex <= 3 && state.gamesPlayed < CBA.REG_GAMES) {
      playScheduledRound(state, liveMatch);
      state.gamesPlayed += 1;
      if (state.meetingCooldown > 0) state.meetingCooldown -= 1;

      state.promises.forEach(pr => {
        if (pr.status !== 'Active') return;
        if (pr.title.includes('Playoffs')) pr.current = ut.w;
        if (pr.title.includes('Chemistry')) pr.current = computeTeamChemistry(ut, getTeamPlayers(ut.id, 'NBA')).chemistry;
        if (pr.current >= pr.target) pr.status = 'Fulfilled';
      });

      GM.sim.advanceScouting();
      if (GM.sim.maybeGenerateTradeOffer) GM.sim.maybeGenerateTradeOffer(state);
      if (GM.sim.reviewBoard) GM.sim.reviewBoard(state, null);

      if (state.gamesPlayed % 8 === 0) {
        const star = getTeamPlayers(ut.id, 'NBA').sort((a, b) => b.overall - a.overall)[0];
        const fanBody = GM.neural && GM.neural.composeSocial
          ? GM.neural.composeSocial('fan', { star })
          : `Day ${state.dayOfYear} (${ut.w}-${ut.l}): ${star ? `${star.name} [${formatHeight(star.heightCm)}]` : 'Core'} is trending on timelines.`;
        pushSocial({
          type: 'fan',
          author: `${ut.short} Hoops Pod`,
          handle: `@${ut.short.toLowerCase()}Pod`,
          tag: 'FAN BUZZ',
          body: fanBody,
          entityType: 'player',
          entityId: star?.id,
          canReply: true
        });
        if (pushInbox) {
          pushInbox({
            category: 'board',
            title: 'Fan desk note',
            body: fanBody
          });
        }
        if (pushInbox && ut.finances) {
          pushInbox({
            category: 'finance',
            title: 'Finance desk update',
            body: `Cash $${ut.finances.cash}M • Wage room $${GM.sim.getWageRoom(ut.id)}M • Income YTD $${ut.finances.incomeYtd}M.`
          });
        }
      }

      if (state.gamesPlayed >= CBA.REG_GAMES) {
        state.phaseIndex = 5;
        GM.sim.setupPlayoffs();
        if (pushInbox) {
          pushInbox({
            category: 'board',
            title: 'Playoffs are set',
            body: `${ut.name} finished the regular season ${ut.w}-${ut.l}.`
          });
        }
      } else if (state.gamesPlayed >= 58 && state.phaseIndex < 3) {
        state.phaseIndex = 3;
      } else if (state.gamesPlayed >= 52 && state.phaseIndex < 2) {
        state.phaseIndex = 2;
      }
    } else if (state.phaseIndex === 5 && state.playoffs) {
      GM.sim.advancePlayoffsDay(liveMatch);
    } else if (state.phaseIndex === 0 || state.gamesPlayed >= CBA.REG_GAMES) {
      GM.sim.advanceScouting();
    }

    GM.sim.runDailySystems(state);
    saveState();
    return {
      type: 'day',
      message: `Day ${state.dayOfYear} • ${PHASES[state.phaseIndex]} • Gm ${state.gamesPlayed}/${CBA.REG_GAMES}`
    };
  }

  function simGames() {
    return advanceDay();
  }

  Object.assign(GM.sim, {
    startNewSeason,
    advanceDay,
    simGames,
    playGame,
    playScheduledRound
  });
})(window.GM = window.GM || {});
