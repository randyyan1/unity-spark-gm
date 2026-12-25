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

  function resetCareerConfirm() {
    GM.core.resetState();
    GM.ui.renderAll();
    GM.ui.showToast('Started a fresh GM career.');
  }

  function setUserTeam(teamId) {
    const state = GM.core.getState();
    state.userTeamId = teamId;
    state.ui.selectedTeamId = teamId;
    if (state.trade.partnerId === teamId) {
      const nextPartner = state.teams.find(t => t.id !== teamId);
      state.trade.partnerId = nextPartner ? nextPartner.id : teamId;
      state.trade.outIds = [];
      state.trade.inIds = [];
    }
    GM.core.saveState();
    GM.ui.renderAll();
  }

  function advanceDay() {
    const res = GM.sim.advanceDay();
    GM.ui.renderAll();
    if (res && res.message) GM.ui.showToast(res.message);
  }

  function setHomeSub(sub) {
    const state = GM.core.getState();
    state.ui.homeSub = sub;
    GM.ui.renderAll();
  }

  function setSocialFilter(filter) {
    const state = GM.core.getState();
    state.ui.socialFilter = filter;
    GM.ui.renderAll();
  }

  function markAllSocialsRead() {
    const state = GM.core.getState();
    state.socials.forEach(x => { x.unread = false; });
    GM.core.saveState();
    GM.ui.renderAll();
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
    p.league = p.league === 'NBA' ? 'GLEAGUE' : 'NBA';
    GM.core.saveState();
    GM.ui.renderAll();
    GM.ui.showToast(`${p.name} moved to ${p.league}.`);
  }

  function setTactic(field, value) {
    const ut = GM.core.getUserTeam();
    ut.tactics[field] = value;
    GM.core.saveState();
    GM.ui.renderAll();
  }

  function setPace(value, shouldSave) {
    const ut = GM.core.getUserTeam();
    ut.tactics.pace = Number(value);
    const labelEl = document.getElementById('tactics-pace-label');
    if (labelEl) labelEl.textContent = `Tempo / Pace (${ut.tactics.pace})`;
    if (shouldSave) GM.core.saveState();
  }

  function setTrainingFocus(id, focus) {
    const state = GM.core.getState();
    const p = state.players.find(x => x.id === id);
    if (p) {
      p.trainingFocus = focus;
      GM.core.saveState();
      GM.ui.showToast(`${p.name} focus: ${focus}`);
    }
  }

  function upgradePlayerBadge(id) {
    const { BADGE_CATALOG, BADGE_TIERS } = GM.data;
    const state = GM.core.getState();
    const p = state.players.find(x => x.id === id);
    if (!p || (p.badgeTokens || 0) <= 0) return;

    p.badges = p.badges || [];
    let targetBadge = null;
    if (!p.badges.length) {
      targetBadge = { id: BADGE_CATALOG[0].id, tier: 1 };
      p.badges.push(targetBadge);
    } else {
      targetBadge = p.badges.find(b => (b.tier || 0) < 4) || null;
      if (!targetBadge) {
        GM.ui.showToast(`${p.name}'s badges are already maxed at HOF!`);
        return;
      }
      targetBadge.tier = Math.min(4, (targetBadge.tier || 1) + 1);
    }

    p.badgeTokens -= 1;
    GM.core.saveState();
    GM.ui.renderAll();
    GM.ui.showToast(`Upgraded ${p.name}'s badge to ${BADGE_TIERS[targetBadge.tier]}!`);
  }

  function addPromise() {
    const state = GM.core.getState();
    state.promises.push({
      id: GM.core.nextId(),
      title: 'Win 50 Games',
      target: 50,
      current: GM.core.getUserTeam().w,
      status: 'Active'
    });
    GM.core.saveState();
    GM.ui.renderAll();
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
      GM.ui.showToast(`${result.tournament.name} has already been completed this season.`);
      return;
    }
    GM.ui.renderAll();
    GM.ui.openFibaResultsModal(result);
  }

  function runScoutTick() {
    GM.sim.advanceScouting();
    GM.core.saveState();
    GM.ui.renderAll();
    GM.ui.showToast('Scouts filed new reports.');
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
    const result = GM.sim.executeTrade();
    if (result.ok) GM.ui.renderAll();
    GM.ui.showToast(result.message);
    return result;
  }

  function connectGithubLink() {
    const field = id => document.getElementById(id).value;
    return GM.githubLink.connect(field('github-link-repo'), field('github-link-token')).then(result => {
      if (result.ok) GM.ui.renderAll();
      GM.ui.showToast(result.message);
    });
  }

  function disconnectGithubLink() {
    GM.githubLink.disconnect();
    GM.ui.renderAll();
    GM.ui.showToast('Disconnected. You can also delete the token on GitHub.');
  }

  function syncGithubLink() {
    return GM.githubLink.sync({ force: true }).then(ok => {
      GM.ui.renderAll();
      GM.ui.showToast(ok ? 'Synced with GitHub.' : GM.githubLink.status().error);
    });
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

  function finishLiveMatch(homeId, awayId) {
    const { message } = GM.match.finishLiveMatch(homeId, awayId);
    GM.ui.closeModal();
    GM.ui.renderAll();
    GM.ui.showToast(message);
  }

  function setInboxFilter(filter) {
    const state = GM.core.getState();
    state.ui.inboxFilter = filter;
    GM.ui.renderAll();
  }

  function markAllInboxRead() {
    const state = GM.core.getState();
    (state.inbox || []).forEach(x => { x.unread = false; });
    GM.core.saveState();
    GM.ui.renderAll();
  }

  function respondToOffer(offerId, accept) {
    const result = GM.sim.respondToOffer(offerId, accept === true || accept === 'true');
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

  function setRotationMinutes(playerId, minutes) {
    const ut = GM.core.getUserTeam();
    const roster = GM.core.getTeamPlayers(ut.id, 'NBA');
    if (!Array.isArray(ut.tactics.rotation) || !ut.tactics.rotation.length) {
      ut.tactics.rotation = roster.map((p, idx) => ({ playerId: p.id, minutes: idx < 5 ? 32 : idx < 9 ? 20 : 0 }));
    }
    const row = ut.tactics.rotation.find(r => r.playerId === playerId);
    if (row) row.minutes = Math.max(0, Math.min(42, Number(minutes) || 0));
    else ut.tactics.rotation.push({ playerId, minutes: Math.max(0, Math.min(42, Number(minutes) || 0)) });
    const p = roster.find(x => x.id === playerId);
    if (p) p.targetMpg = Math.max(0, Math.min(42, Number(minutes) || 0));
    GM.core.saveState();
    GM.ui.renderAll();
  }

  function assignScout(scoutId, playerId) {
    if (!playerId) return;
    const result = GM.sim.assignScout(scoutId, playerId);
    GM.ui.renderAll();
    GM.ui.showToast(result.message);
  }

  function setFoTab(tab) {
    const state = GM.core.getState();
    state.ui.foTab = tab;
    GM.ui.renderAll();
  }

  function openContractTalks(playerId) {
    GM.ui.openContractTalks(playerId);
  }

  function submitContractOffer(playerId) {
    const years = document.getElementById('contract-years')?.value;
    const salary = document.getElementById('contract-salary')?.value;
    const result = GM.sim.offerContract(playerId, years, salary);
    GM.ui.closeModal();
    GM.ui.renderAll();
    GM.ui.showToast(result.message);
    return result;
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
    setUserTeam,
    advanceDay,
    setHomeSub,
    setSocialFilter,
    markAllSocialsRead,
    setSquadTab,
    toggleLeagueAssign,
    setTactic,
    setPace,
    setTrainingFocus,
    upgradePlayerBadge,
    addPromise,
    openCompTab,
    setCompTab,
    simulateFIBA,
    runScoutTick,
    setTradePartner,
    toggleTradePick,
    executeTrade,
    connectGithubLink,
    disconnectGithubLink,
    syncGithubLink,
    exportLinkFile,
    importLinkFile,
    finishLiveMatch,
    setInboxFilter,
    markAllInboxRead,
    respondToOffer,
    setMatchPlan,
    setRotationMinutes,
    assignScout,
    setFoTab,
    openContractTalks,
    submitContractOffer,
    takeNewJob,
    closeModal: GM.ui.closeModal,
    handleModalBackdropClick: GM.ui.handleModalBackdropClick,
    openTeamPage: GM.ui.openTeamPage,
    openPlayerModal: GM.ui.openPlayerModal,
    openPressConference: GM.ui.openPressConference,
    startPress: GM.ui.startPress,
    answerPress: GM.ui.answerPress,
    delegatePress: GM.ui.delegatePress,
    skipPress: GM.ui.skipPress,
    openProspectInterview: GM.ui.openProspectInterview,
    askProspect: GM.ui.askProspect,
    openQuickSimModal: GM.ui.openQuickSimModal,
    openLiveMatchModal: GM.ui.openLiveMatchModal
  });
  GM.playLog.instrument(GM.actions);
})(window.GM = window.GM || {});
