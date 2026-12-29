(function (GM) {
  'use strict';

  GM.sim = GM.sim || {};

  function startNewSeason() {
    const { getState, getUserTeam, computeOverall, clamp, saveState, defaultBoard, pushInbox } = GM.core;
    const state = getState();

    // Staff settle whatever is left of the draft before contracts and birthdays roll over.
    GM.sim.finishDraft(state);
    GM.sim.finishSummerTournaments(state);
    GM.sim.runSeasonEnd(state);
    if (GM.sim.resetGlobalSeason) GM.sim.resetGlobalSeason(state);
    GM.moves.endSeason(state);
    GM.shoes.endSeason(state);
    // Only players lost this summer are held back from other clubs, so older cases can move on.
    state.players.forEach(p => { if (!p.teamId) p.leftTeamId = null; });
    if (GM.sim.processContractExpiry) GM.sim.processContractExpiry(state);
    const joined = GM.core.completeLeague(state);
    if (joined.length) GM.core.migrateState(state);
    GM.sim.runExpansionSummer(state);
    if (GM.sim.runOffseasonRosters) GM.sim.runOffseasonRosters(state);

    GM.sim.healOverSummer(state);

    state.season += 1;
    state.year += 1;
    state.dayOfYear = 1;
    state.phaseIndex = 0;
    state.gamesPlayed = 0;
    state.playoffs = null;
    state.tournamentAwards = {};
    state.schedule = GM.sim.generateSchedule(state.teams);
    state.tradeOffers = [];

    state.teams.forEach(t => {
      t.lastWins = t.w + t.l ? t.w : null;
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
      p.extra = null;
      p.farm = null;
      p.post = null;
      delete p.posMin;
      p.fitness = 92;
      p.form = 74;
      const cap = GM.potential.trainingCap(p);
      if (p.age < p.peakAge && p.overall < cap) {
        const delta = GM.newgen.yearlyGrowth(p);
        if (delta > 0) {
          bucketKeys.forEach(k => {
            p.buckets[k] = clamp((p.buckets[k] || 70) + delta, 40, 99);
          });
          p.overall = clamp(computeOverall(p.buckets, p.archetype), 55, cap);
        }
        p.lastDelta = delta;
      } else if (p.age > p.peakAge + 3 || p.age >= 32) {
        // Decline starts around 30 and speeds up in the mid-thirties, which is what opens places for young players.
        const drop = p.age >= 37 ? 4 : p.age >= 34 ? 3 : p.age >= 32 ? 2 : 1;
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
      text: `The ${GM.core.seasonName()} season tips off for the ${ut.name}.`
    });
    if (pushInbox) {
      pushInbox({
        category: 'board',
        title: `What the board wants in ${GM.core.seasonName()}`,
        body: `${(state.board.objectives || []).map(o => o.title).join('. ')}.`
      });
    }

    GM.sim.runSeasonStart(state);
    if (joined.length) GM.core.announceClubs(state);
    saveState();
    return { type: 'new_season', message: `The ${GM.core.seasonName()} season is here. Opening night is next.` };
  }

  /** Uses the coached result when this is the game the user just played, otherwise sims it. */
  function playGame(homeId, awayId, { liveMatch = null, isPlayoff = false, playIn = false } = {}) {
    if (liveMatch && liveMatch.homeId === homeId && liveMatch.awayId === awayId) {
      return GM.sim.commitLiveGame(liveMatch, { isPlayoff, playIn });
    }
    return GM.sim.simGamePair(homeId, awayId, { isPlayoff, playIn });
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
      GM.sim.playGLeagueRound(state, roundNumber, round.games);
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
    const { CBA } = GM.data;
    const { getState, getUserTeam, pushInbox, saveState } = GM.core;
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

    GM.sim.runInjuryDay(state);

    const ut = getUserTeam();
    if (state.phaseIndex >= 1 && state.phaseIndex <= 3 && state.gamesPlayed < CBA.REG_GAMES) {
      const nextRound = GM.sim.getRound(state, state.gamesPlayed + 1);
      const isGameDay = !!liveMatch || !nextRound || !nextRound.gameDay || state.dayOfYear >= nextRound.gameDay;
      if (state.meetingCooldown > 0) state.meetingCooldown -= 1;
      GM.sim.advanceScouting();
      if (GM.sim.maybeGenerateTradeOffer) GM.sim.maybeGenerateTradeOffer(state);

      if (isGameDay) {
        playScheduledRound(state, liveMatch);
        state.gamesPlayed += 1;
        GM.sim.updateTeamPromises(state);
        if (GM.sim.reviewBoard) GM.sim.reviewBoard(state, null);

        if (state.gamesPlayed % 5 === 0) {
          GM.fans.buzz(state);
        }
        if (state.gamesPlayed % 20 === 0 && ut.finances) {
          pushInbox({
            category: 'finance',
            title: 'Finance desk update',
            body: `The club has $${Math.round(ut.finances.cash)}M in cash and $${GM.sim.getWageRoom(ut.id)}M of wage room. Income so far this season is $${Math.round(ut.finances.incomeYtd)}M.`
          });
        }

        if (state.gamesPlayed >= CBA.REG_GAMES) {
          GM.sim.setupPlayoffs();
          if (pushInbox) {
            pushInbox({
              category: 'board',
              title: state.phaseIndex === 4 ? 'The play-in is next' : 'Playoffs are set',
              body: playoffBrief(state, ut)
            });
          }
        } else {
          state.phaseIndex = state.gamesPlayed >= 58 ? 3 : state.gamesPlayed >= 28 ? 2 : 1;
        }
      }
    } else if ([4, 5].includes(state.phaseIndex) && state.playoffs) {
      GM.sim.advancePlayoffsDay(liveMatch);
    } else if (state.phaseIndex === 0 || state.gamesPlayed >= CBA.REG_GAMES) {
      GM.sim.advanceScouting();
    }

    GM.sim.runDailySystems(state);
    saveState();
    return { type: 'day', message: dayMessage(state) };
  }

  function playoffBrief(state, ut) {
    // A dismissed GM has no next game.
    if (state.job?.status === 'fired') return 'The regular season is over and the playoffs begin.';
    const record = `You finished ${ut.w}-${ut.l}`;
    const seed = state.playoffs.seedNo[ut.id];
    const next = GM.sim.nextUserMatch(state);
    const opp = next && GM.core.getTeam(next.homeId === ut.id ? next.awayId : next.homeId);
    if (state.phaseIndex === 5) return `${record} and go in as the No. ${seed} seed. You open against the ${opp.name}, best of seven. The better seed hosts games 1, 2, 5 and 7.`;
    const place = `${GM.core.ordinal(GM.sim.seeding(state, ut.conf).indexOf(ut) + 1)} in the ${ut.conf}`;
    if (!seed) return `${record}, ${place}. That is outside the top 10, so your season is over. The draft lottery is next for you.`;
    if (seed <= 6) return `${record}, ${place}, and go straight to the first round. Your opponent comes out of the play-in games or the seeds below you.`;
    return `${record}, ${place}, and go into the play-in against the ${opp.name}. ${seed <= 8 ? 'Win one of two games and you are in the playoffs.' : 'You need to win twice to reach the playoffs.'}`;
  }

  /** What happened to the user's team today, in one line. */
  function dayMessage(state) {
    const ut = GM.core.getUserTeam();
    const last = state.lastMatch;
    if (!last || last.day !== state.dayOfYear || last.season !== state.season) {
      if (state.phaseIndex === 6) return 'The season is over.';
      if (state.phaseIndex >= 4) return GM.sim.playoffNews(state);
      const next = GM.sim.nextUserMatch && GM.sim.nextUserMatch(state);
      if (next && next.future) {
        const opp = GM.core.getTeam(next.homeId === ut.id ? next.awayId : next.homeId);
        return `Off-day complete. ${GM.core.plural(next.daysAway, 'day')} until ${next.label} vs ${opp ? opp.short : 'next opponent'}.`;
      }
      return 'Off-day complete. Next up: game day.';
    }
    const home = last.homeId === ut.id;
    const [mine, theirs] = home ? [last.hScore, last.aScore] : [last.aScore, last.hScore];
    const opp = GM.core.getTeam(home ? last.awayId : last.homeId);
    return `${mine > theirs ? 'Won' : 'Lost'} ${mine}-${theirs} ${home ? 'against' : 'at'} the ${opp.name}.`;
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
