(function (GM) {
  'use strict';

  GM.actions = GM.actions || {};

  function toggleSidebar(open) {
    GM.ui.toggleSidebar(open);
  }

  function setNav(viewId) {
    const state = GM.core.getState();
    state.ui.view = viewId;
    GM.ui.toggleSidebar(false);
    GM.core.saveState();
    GM.ui.renderAll();
  }

  function setFontPref(font) {
    const state = GM.core.getState();
    state.ui.font = font;
    GM.core.saveState();
    GM.ui.renderAll();
  }

  /** A new career starts from the menu, which puts the present one aside first. */
  const resetCareerConfirm = () => GM.front.openNew();

  /** Starts the same career over without asking. For the automatic checks only: it erases the save. */
  function resetCareer() {
    GM.ui.closeModal();
    GM.core.resetState();
    GM.ui.renderAll();
    GM.ui.showToast('Started a fresh GM career.');
  }

  function setUserTeam(teamId) {
    const state = GM.core.getState();
    const freshCareer = state.season === 1 && state.gamesPlayed === 0;
    GM.ui.closeModal();
    const result = GM.sim.takeNewJob(teamId);
    // Choosing a club before the first game is not a mid-season rescue job, so the board judges you as normal.
    if (result.ok && freshCareer) state.job.hiredSeason = null;
    GM.core.saveState();
    GM.ui.renderAll();
    GM.ui.showToast(result.message);
  }

  function advanceDay() {
    const state = GM.core.getState();
    if (state.phaseIndex === 6 && state.draft.stage !== 'done' && state.job?.status !== 'fired') return GM.actions.stepDraft();
    if (state.phaseIndex === 6 && state.job?.status !== 'fired' && GM.ui.openExpiringReminder()) return;
    runDay();
  }

  /** What follows once the day screen closes: the season review if the season just ended, otherwise a short message. */
  function afterDays(phase, message) {
    if (phase !== 6 && GM.core.getState().phaseIndex === 6) GM.ui.openSeasonReview();
    else if (message) GM.ui.showToast(message);
  }

  /** After a game you land on its email, however the game was played. `before` is from GM.sim.dayBefore. */
  function openGameEmail(before) {
    const state = GM.core.getState();
    const mail = state.job?.status !== 'fired' && state.lastMatch !== before.match && state.inbox.find(m => m.category === 'result' && !before.inbox.has(m.id));
    if (mail) openInboxItem(mail.id);
    return !!mail;
  }

  /** Plays one day, then shows it going by. */
  function runDay(options) {
    const state = GM.core.getState();
    const phase = state.phaseIndex;
    GM.ui.closeWindows();
    const before = GM.sim.dayBefore(state);
    const res = GM.sim.advanceDay(options);
    const emailed = openGameEmail(before);
    if (!emailed) GM.ui.renderAll();
    if (res.type === 'fired') GM.ui.showToast(res.message);
    else {
      GM.ui.playDay(GM.sim.dayReport(state, before), () => {
        afterDays(phase, emailed ? '' : res.message);
        // You were there, so the press conference is next.
        if (options && options.liveMatch && state.press.pending && state.job?.status !== 'fired' && document.getElementById('generic-modal-backdrop').classList.contains('hidden')) GM.ui.openPressConference();
      });
    }
    return res;
  }

  /** Plays days until the date you picked, until something needs you, or until you stop it. */
  function advanceUntil(target, holiday) {
    GM.ui.closeModal();
    GM.ui.closeWindows();
    const phase = GM.core.getState().phaseIndex;
    const before = GM.sim.dayBefore(GM.core.getState());
    const run = GM.sim.startAdvance(target, holiday);
    if (run.done) return GM.ui.showToast(GM.sim.advanceNote(run));
    return GM.ui.playDays(run, GM.sim.daysUntil(target), () => {
      if (!openGameEmail(before)) GM.ui.renderAll();
      afterDays(phase, GM.sim.advanceNote(run));
    });
  }

  /** The reminder's own button: the user has seen who leaves and goes ahead. */
  function startNextSeason() {
    GM.ui.closeModal();
    runDay();
  }

  function setSocialFilter(filter) {
    const state = GM.core.getState();
    state.ui.socialFilter = filter;
    GM.ui.renderAll();
  }

  /** Opens one of the fans' chats, from wherever you are. */
  function openFanChat(id) {
    const { ui } = GM.core.getState();
    Object.assign(ui, { socialFilter: 'fans', fanChat: id });
    GM.actions.setNav('socials');
  }

  function setSquadTab(tab) {
    const state = GM.core.getState();
    state.ui.squadTab = tab;
    GM.ui.renderAll();
  }

  function toggleLeagueAssign(playerId) {
    const state = GM.core.getState();
    const p = state.players.find(x => x.id === playerId);
    if (!p) return;
    const promoted = p.league !== 'NBA';
    p.league = promoted ? 'NBA' : 'GLEAGUE';
    if (promoted) p.calledUp = true; else delete p.calledUp;
    if (!promoted) p.targetMpg = 0;
    const team = GM.core.getTeam(p.teamId);
    if (team && GM.sim.adjustRotation) GM.sim.adjustRotation(team, promoted ? { promotedId: p.id } : {});
    GM.core.saveState();
    GM.ui.renderAll();
    GM.ui.showToast(p.league === 'NBA' ? `${p.name} is back with the first team.` : `${p.name} joins ${GM.core.getUserTeam().gName}.`);
  }

  function setTactic(field, value) {
    const ut = GM.core.getUserTeam();
    ut.tactics[field] = field === 'pace' ? Number(value) : value;
    GM.core.saveState();
    GM.ui.renderAll();
  }

  const setPace = value => setTactic('pace', Number(value));

  /** How the players decide. Sets, tempo and match plan stay as they are. */
  function setPhilosophy(id) {
    const { tactics } = GM.core.getUserTeam();
    tactics.philosophy = id;
    delete tactics.habits;
    GM.core.saveState();
    GM.ui.renderAll();
  }

  function setHabit(id, value) {
    const { tactics } = GM.core.getUserTeam();
    tactics.habits = { ...tactics.habits, [id]: Number(value) };
    GM.core.saveState();
    GM.ui.renderAll();
  }

  /** Tactics for the next few games only, or 0 for the usual plan. */
  function planFor(games) {
    GM.core.planFor(GM.core.getUserTeam().tactics, Number(games));
    GM.core.saveState();
    GM.ui.renderAll();
  }

  /** What was meant for a few games becomes the usual plan. */
  function keepPlan() {
    delete GM.core.getUserTeam().tactics.short;
    GM.core.saveState();
    GM.ui.renderAll();
  }

  function setTrainingFocus(id, focus) {
    const state = GM.core.getState();
    const p = state.players.find(x => x.id === id);
    if (p) {
      p.trainingFocus = focus;
      GM.core.saveState();
      GM.ui.closeModal();
      GM.ui.renderAll();
      GM.ui.showToast(`${p.name} works on ${GM.data.SKILL_WORK[focus] ? GM.ui.workName(focus).toLowerCase() : 'a bit of everything'}.`);
    }
  }

  function upgradePlayerBadge(id, badgeId) {
    const result = GM.sim.spendBadgeToken(id, badgeId);
    GM.ui.renderAll();
    GM.ui.showToast(result.message);
  }

  function setBadgeFocus(id, badgeId) {
    const result = GM.sim.setBadgeFocus(id, badgeId);
    GM.ui.renderAll();
    GM.ui.showToast(result.message);
  }

  function addPromise() {
    GM.ui.openPromisePicker();
  }

  function openCompTab(tab) {
    const state = GM.core.getState();
    state.ui.view = 'competitions';
    state.ui.compTab = tab;
    GM.ui.toggleSidebar(false);
    GM.core.saveState();
    GM.ui.renderAll();
  }

  function setCompTab(tab) {
    const state = GM.core.getState();
    state.ui.compTab = tab;
    GM.ui.renderAll();
  }

  function simulateFIBA(tourneyId) {
    const result = GM.sim.simulateFIBATournament(tourneyId);
    if (result.status === 'already_completed') {
      GM.ui.showToast(`${result.tournament.name} has already been played this summer.`);
      return;
    }
    if (result.status === 'not_open') {
      GM.ui.showToast(`${result.tournament.title} is played in the summer, after the NBA season.`);
      return;
    }
    GM.ui.renderAll();
    GM.ui.openFibaResultsModal(result);
  }

  function runScoutTick() {
    const result = GM.sim.runScoutTick();
    GM.ui.renderAll();
    GM.ui.showToast(result.message);
  }

  function sendScoutTo(playerId) {
    const result = GM.sim.sendScoutTo(playerId);
    GM.ui.renderAll();
    GM.ui.showToast(result.message);
  }

  function setTradePartner(partnerId) {
    const state = GM.core.getState();
    state.trade.partnerId = partnerId;
    state.trade.outIds = [];
    state.trade.inIds = [];
    GM.core.saveState();
    GM.ui.renderAll();
  }

  function toggleTradePick(side, id) {
    GM.sim.toggleTradePick(side, id);
    GM.ui.renderAll();
  }

  function executeTrade() {
    const { partnerId, outIds, inIds } = GM.core.getState().trade;
    return GM.ui.settleTrade({ partnerId, out: outIds, in: inIds }, () => GM.sim.executeTrade());
  }

  function exportLinkFile() {
    const blob = new Blob([JSON.stringify(GM.bridge.collectExport())], { type: 'application/json' });
    const link = document.createElement('a');
    link.href = URL.createObjectURL(blob);
    link.download = 'bm-signals.json';
    link.click();
    setTimeout(() => URL.revokeObjectURL(link.href), 1000);
  }

  function importLinkFile(input) {
    const file = input.files && input.files[0];
    if (!file) return;
    if (file.size > 256 * 1024) {
      GM.ui.showToast('That is not a Study Forge link file.');
      return;
    }
    file.text().then(text => {
      const result = GM.bridge.importText(text);
      GM.ui.renderAll();
      GM.ui.showToast(result.message);
    });
  }

  function afterLink(result) {
    GM.ui.renderAll();
    GM.ui.showToast(result.message);
  }

  const typed = id => document.getElementById(id).value;
  const joinGithubLink = () => GM.githubLink.connectCode(typed('github-link-code')).then(afterLink);
  const startGithubLink = () => GM.githubLink.connect(typed('github-link-repo'), typed('github-link-key')).then(afterLink);
  const syncGithubLink = () => GM.githubLink.sync({ force: true }).then(ok => afterLink({ message: ok ? 'Shared through GitHub.' : GM.githubLink.status().error }));

  function copyGithubCode() {
    return navigator.clipboard.writeText(GM.githubLink.code()).then(
      () => GM.ui.showToast('Code copied. Paste it in Study Forge or on your other device.'),
      () => GM.ui.showToast('The code could not be copied.')
    );
  }

  function leaveGithubLink() {
    GM.githubLink.disconnect();
    afterLink({ message: 'This device no longer shares through GitHub.' });
  }

  /** The way to the arena goes past the reporters, unless you have already talked to them or `straight` is true. */
  function openMatch(straight = false) {
    GM.ui.closeModal();
    const toArena = () => { if (GM.ui.matchView.open()) GM.interviews.enterArena(GM.core.getState()); };
    const night = GM.interviews.beginNight(GM.core.getState());
    const pre = straight === true ? null : night;
    if (pre && pre.status === 'open') GM.ui.openPressConference({ then: toArena });
    else toArena();
  }

  /** The coached game stands in for the user's fixture while the rest of the day plays out as normal. */
  function finishCoachedMatch(live) {
    runDay({ liveMatch: live });
  }

  function setInboxFilter(filter) {
    const state = GM.core.getState();
    state.ui.inboxFilter = filter;
    GM.ui.renderAll();
  }

  function openInboxItem(id) {
    const state = GM.core.getState();
    const item = (state.inbox || []).find(m => m.id === id);
    if (item) item.unread = false;
    if (state.ui.view !== 'inbox') state.ui.inboxFilter = 'all';
    state.ui.inboxOpen = id;
    setNav('inbox');
  }

  function markAllInboxRead() {
    const state = GM.core.getState();
    (state.inbox || []).forEach(x => { x.unread = false; });
    GM.core.saveState();
    GM.ui.renderAll();
  }

  function respondToOffer(offerId, accept) {
    const yes = accept === true || accept === 'true';
    const offer = GM.core.getState().tradeOffers?.find(o => o.id === offerId);
    if (yes && offer) return GM.ui.settleTrade({ partnerId: offer.partnerId, out: offer.outIds, in: offer.inIds }, () => GM.sim.respondToOffer(offerId, true));
    const result = GM.sim.respondToOffer(offerId, yes);
    GM.ui.renderAll();
    GM.ui.showToast(result.message);
    return result;
  }

  function setMatchPlan(field, value) {
    const ut = GM.core.getUserTeam();
    ut.tactics.matchPlan = ut.tactics.matchPlan || GM.core.defaultMatchPlan();
    ut.tactics.matchPlan[field] = field === 'restStars' ? (value === true || value === 'true') : value;
    GM.core.saveState();
    GM.ui.renderAll();
  }

  function assignScout(scoutId, playerId) {
    const result = playerId ? GM.sim.assignScout(scoutId, playerId) : GM.sim.freeScout(scoutId);
    GM.ui.renderAll();
    GM.ui.showToast(result.message);
  }

  function setScoutJob(scoutId, key, value) {
    GM.sim.setScoutJob(scoutId, key, value);
    GM.ui.renderAll();
  }

  function setFoTab(tab) {
    const state = GM.core.getState();
    state.ui.foTab = tab;
    GM.ui.renderAll();
  }

  function openContractTalks(playerId) {
    GM.ui.openContractTalks(playerId);
  }

  function takeNewJob(teamId) {
    const result = GM.sim.takeNewJob(teamId);
    GM.ui.renderAll();
    GM.ui.showToast(result.message);
  }

  Object.assign(GM.actions, {
    toggleSidebar,
    setNav,
    setFontPref,
    resetCareerConfirm,
    resetCareer,
    setUserTeam,
    advanceDay,
    advanceUntil,
    startNextSeason,
    setSocialFilter,
    openFanChat,
    setSquadTab,
    toggleLeagueAssign,
    setTactic,
    setPace,
    setPhilosophy,
    setHabit,
    planFor,
    keepPlan,
    setTrainingFocus,
    upgradePlayerBadge,
    setBadgeFocus,
    addPromise,
    openCompTab,
    setCompTab,
    simulateFIBA,
    runScoutTick,
    sendScoutTo,
    setTradePartner,
    toggleTradePick,
    executeTrade,
    openMatch,
    finishCoachedMatch,
    exportLinkFile,
    importLinkFile,
    joinGithubLink,
    startGithubLink,
    syncGithubLink,
    copyGithubCode,
    leaveGithubLink,
    setInboxFilter,
    openInboxItem,
    markAllInboxRead,
    respondToOffer,
    setMatchPlan,
    assignScout,
    setScoutJob,
    setFoTab,
    openContractTalks,
    takeNewJob,
    closeModal: GM.ui.closeModal,
    handleModalBackdropClick: GM.ui.handleModalBackdropClick,
    openTeamPage: GM.ui.openTeamPage,
    openBoxScore: GM.ui.openBoxScore,
    openPlayerModal: GM.ui.openPlayerModal,
    openCompareModal: GM.ui.openCompareModal,
    openPressConference: GM.ui.openPressConference,
    openPressLobby: GM.ui.openPressLobby,
    seatPress: GM.ui.seatPress,
    startPress: GM.ui.startPress,
    choosePress: GM.ui.choosePress,
    closePressRoom: GM.ui.closePressRoom,
    skipContractScene: GM.ui.skipContractScene,
    leaveContractTalks: GM.ui.leaveContractTalks,
    leavePress: GM.ui.leavePress,
    answerPress: GM.ui.answerPress,
    nextPress: GM.ui.nextPress,
    delegatePress: GM.ui.delegatePress,
    skipPress: GM.ui.skipPress,
    openProspectInterview: GM.ui.openProspectInterview,
    askProspect: GM.ui.askProspect,
    openQuickSimModal: GM.ui.openQuickSimModal
  });
  GM.playLog.instrument(GM.actions);
})(window.GM = window.GM || {});
