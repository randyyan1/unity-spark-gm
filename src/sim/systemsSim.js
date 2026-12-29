(function (GM) {
  'use strict';

  GM.sim = GM.sim || {};

  // One place that ties the off-court systems to the season clock.

  /** Fills in anything missing. Safe to call on a brand-new state, an old save, or mid-season. */
  function ensureSystems(state) {
    GM.sim.ensureCareer(state);
    GM.sim.ensureStaff(state);
    GM.sim.ensureSquadFields(state);
    GM.core.choosePlans(state);
    GM.sim.ensureTraining(state);
    GM.sim.ensureClub(state);
    GM.sim.ensureDraft(state);
    GM.story.ensure(state);
    GM.clubs.note(state);
    GM.sim.keepScoutsBusy(state);
    GM.fans.ensure(state);
    if (GM.sim.ensureGlobalLeague) GM.sim.ensureGlobalLeague(state);
    [...state.players, ...(state.worldProPlayers || []), ...(state.draftClass || [])].forEach(GM.core.ensureBadges);
    state.players.forEach(p => { if (p.startOverall == null) p.startOverall = p.overall; });
    return state;
  }

  function runOfferExpiryAndVarietyMail(state) {
    if (GM.clubSite && GM.clubSite.checkLegacyMilestones && (state.dayOfYear || 0) % 15 === 0) GM.clubSite.checkLegacyMilestones(state);
    // Expire incoming trade offers after their 7-day window
    (state.tradeOffers || []).forEach(o => {
      if (o.status === 'open' && o.expiresDay && state.dayOfYear > o.expiresDay) {
        o.status = 'expired';
        (state.inbox || []).forEach(m => { if (m.offerId === o.id) m.status = 'expired'; });
        const partner = GM.core.getTeam(o.partnerId);
        GM.core.pushInbox({
          category: 'offer',
          title: `Trade offer from ${partner ? partner.short : 'rival'} expired`,
          body: `${partner ? partner.name : 'The other club'} pulled their offer off the table after 7 days without a response.`
        });
      }
    });

    // Organic world & club variety mails every ~5 days
    if (state.phaseIndex < 1 || state.phaseIndex > 5 || state.dayOfYear % 5 !== 0) return;
    const ut = GM.core.getUserTeam();
    const roster = GM.core.getTeamPlayers(ut.id, 'NBA').sort((a, b) => b.overall - a.overall);
    const star = roster[0];
    const coach = GM.core.coachPerson();
    const coachName = coach.name === 'You' ? 'your staff' : coach.name;
    const pick = state.dayOfYear % 20;
    if (pick === 5 && star) {
      const leg = GM.clubSite?.legacy ? GM.clubSite.legacy(state, ut.id).legends[0] : null;
      const speaker = leg ? leg.name : 'Franchise alumnus';
      GM.core.pushInbox({
        category: 'media',
        title: `${speaker} hails ${star.name}'s impact`,
        body: `Speaking on league radio, ${speaker} praised ${star.name}'s two-way consistency and leadership for the ${ut.name} this season.`,
        entityType: 'player',
        entityId: star.id
      });
    } else if (pick === 10) {
      const good = ut.w >= ut.l;
      GM.core.pushInbox({
        category: 'board',
        title: good ? 'Board pleased with club vision progress' : 'Board monitoring season trajectory',
        body: good
          ? `Ownership noted strong alignment with the ${ut.name} club culture and recent on-court execution (${ut.w}-${ut.l}).`
          : `The front office is watching chemistry and results closely (${ut.w}-${ut.l}) as the season unfolds.`
      });
    } else if (pick === 15) {
      GM.core.pushInbox({
        category: 'media',
        title: state.fanApproval >= 65 ? 'Supporters thrilled with club direction' : 'Supporters looking for a spark',
        body: state.fanApproval >= 65
          ? `Fan forums and local beat writers are buzzing about ${coachName} and the energy around ${ut.name} basketball.`
          : `Supporters are calling for sharper execution and rotation tweaks to build momentum.`
      });
    } else if (pick === 0) {
      const rival = state.teams.filter(t => t.id !== ut.id).sort((a, b) => b.w - a.w)[0];
      if (rival) {
        GM.core.pushInbox({
          category: 'media',
          title: `League pulse: ${rival.name} setting the pace`,
          body: `${rival.name} (${rival.w}-${rival.l}) have turned heads across the league with their recent run.`,
          entityType: 'team',
          entityId: rival.id
        });
      }
    }
  }

  function runDailySystems(state) {
    ensureSystems(state);
    GM.sim.runDynamicsDay(state);
    GM.sim.runBadgeDay(state);
    GM.sim.runStaffDay(state);
    GM.sim.runClubDay(state);
    GM.sim.runCareerDay(state);
    GM.sim.runAiTrades(state);
    GM.sim.runMarketDay(state);
    GM.targets.runDay(state);
    GM.sim.runGrowthDay(state);
    GM.sim.studyOwnPlayers(state);
    GM.sim.runDraftDay(state);
    GM.fans.runFanDay(state);
    if (state.dayOfYear % 7 === 0) GM.sim.refreshRequirements(state);
    runOfferExpiryAndVarietyMail(state);
  }

  /** Before the summer rollover wipes records and stats. */
  function runSeasonEnd(state) {
    ensureSystems(state);
    GM.sim.closeClubYear(state);
    GM.sim.closeDraftYear(state);
    GM.sim.closeCareerYear(state);
    GM.sim.settleOptions(state);
    GM.sim.closeTeamPromises(state);
    if (GM.core.updateMainPositions) GM.core.updateMainPositions(state, { endOfSeason: true });
    if (GM.core.reviewArchetypeMutations) GM.core.reviewArchetypeMutations(state);
  }

  function runSeasonStart(state) {
    const known = new Set(state.players.filter(p => p.squadRole || p.clubId).map(p => p.id));
    state.players.forEach(p => {
      if (!known.has(p.id) && p.age <= 22) p.rookieSeason = state.season;
      p.avgMin = null;
    });
    // AI clubs reset the pecking order each summer. The user's promises to players carry over.
    state.players.filter(p => p.teamId !== state.userTeamId).forEach(p => { p.squadRole = null; });
    ensureSystems(state);
    GM.sim.giveSeasonTokens(state);
    GM.sim.rollStaffContracts(state);
    GM.sim.openClubYear(state);
    GM.sim.openCareerYear(state);
  }

  const STOPS = {
    week: { label: 'One week', done: (s, start) => s.dayOfYear - start.day >= 7 },
    month: { label: 'One month', done: (s, start) => s.dayOfYear - start.day >= 28 },
    deadline: { label: 'Trade deadline', done: s => s.gamesPlayed >= GM.sim.DEADLINE_GAME - 1 },
    playoffs: { label: 'Playoffs', done: s => s.phaseIndex >= 4 },
    next: { label: 'Next important day', done: s => s.phaseIndex === 6 || (s.phaseIndex >= 1 && !!GM.sim.nextUserMatch(s) && !GM.sim.nextUserMatch(s).future) },
    offseason: { label: 'Offseason', done: s => s.phaseIndex === 6 }
  };

  /**
   * A run of days towards a target. "Continue" stops when something needs you; a holiday hands every duty to staff.
   * Play it with `advanceStep` until `done` is set.
   */
  function startAdvance(target, holiday) {
    const state = GM.core.getState();
    const stop = STOPS[target];
    const run = { stop, holiday: !!holiday, start: { day: state.dayOfYear, season: state.season }, days: 0, reason: '' };
    run.seen = new Set([...state.concerns.map(c => c.id), ...(state.tradeOffers || []).map(o => o.id)]);
    run.done = !stop || stop.done(state, run.start) || state.phaseIndex === 6 || state.job?.status === 'fired';
    return run;
  }

  /** What came up today that you should see before the next day starts. */
  function whyStop(state, run) {
    if (state.job?.status === 'fired') return 'The board dismissed you.';
    if (run.holiday) return '';
    if (state.concerns.some(c => c.status === 'open' && !run.seen.has(c.id))) return 'A player wants to talk.';
    if ((state.tradeOffers || []).some(o => o.status === 'open' && !run.seen.has(o.id))) return 'A trade offer arrived.';
    return '';
  }

  /** Plays the next day of a run. The holiday flag is only up during the day, so it is never left behind in a save. */
  function advanceStep(run) {
    const state = GM.core.getState();
    state.onHoliday = run.holiday;
    try {
      GM.sim.advanceDay();
    } finally {
      state.onHoliday = false;
      GM.core.saveState();
    }
    run.days += 1;
    run.reason = whyStop(state, run);
    run.done = !!run.reason || run.days >= 260 || state.phaseIndex === 6 || run.stop.done(state, run.start);
  }

  function advanceNote(run) {
    if (!run.stop) return 'Unknown date.';
    if (!run.days) return 'Already there.';
    const reason = run.reason || (run.done ? `Reached: ${run.stop.label.toLowerCase()}.` : 'You stopped here.');
    return `${GM.core.plural(run.days, 'day')} played. ${reason}`;
  }

  function advanceUntil(target, holiday) {
    const run = startAdvance(target, holiday);
    while (!run.done) advanceStep(run);
    return { message: advanceNote(run) };
  }

  /** Roughly how many days a run takes, for the loading bar. */
  function daysUntil(target) {
    const state = GM.core.getState();
    const left = game => Math.max(1, Math.round((game - state.gamesPlayed) * 2.1));
    const season = GM.data.CBA.REG_GAMES;
    return {
      week: 7,
      month: 28,
      deadline: left(GM.sim.DEADLINE_GAME - 1),
      playoffs: left(season),
      next: 16,
      offseason: state.phaseIndex >= 4 ? 16 : left(season) + 20
    }[target] || 28;
  }

  Object.assign(GM.sim, { ensureSystems, runDailySystems, runSeasonEnd, runSeasonStart, STOPS, startAdvance, advanceStep, advanceNote, advanceUntil, daysUntil });
})(window.GM = window.GM || {});
