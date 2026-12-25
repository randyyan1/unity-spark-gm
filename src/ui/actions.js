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
    GM.ui.showModal(`
      <h3 class="text-xl font-lexend font-bold text-white">Start a new career?</h3>
      <p class="text-sm text-slate-300">This erases your current save. It cannot be undone.</p>
      <div class="flex justify-end gap-2">
        <button onclick="GM.actions.closeModal()" class="px-4 py-2 rounded-xl bg-obs-card border border-obs-border text-sm font-semibold text-slate-200">Keep my career</button>
        <button onclick="GM.actions.resetCareer()" class="px-4 py-2 rounded-xl bg-rose-500 text-slate-950 text-sm font-bold">Erase and start over</button>
      </div>
    `);
  }

  function resetCareer() {
    GM.ui.closeModal();
    GM.core.resetState();
    GM.ui.renderAll();
    GM.ui.showToast('Started a fresh GM career.');
  }

  function setUserTeam(teamId) {
    const state = GM.core.getState();
    state.userTeamId = teamId;
    state.ui.selectedTeamId = teamId;
    GM.sim.adoptClub(state, GM.core.getTeam(teamId));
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
    if (state.promises.some(pr => pr.title === 'Win 50 Games' && pr.status === 'Active')) {
      GM.ui.showToast('You already promised the board 50 wins.');
      return;
    }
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
    const result = GM.sim.executeTrade();
    if (result.ok) GM.ui.renderAll();
    GM.ui.showToast(result.message);
    return result;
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

  function openMatch() {
    GM.ui.closeModal();
    GM.ui.matchView.open();
  }

  /** The coached game stands in for the user's fixture while the rest of the day plays out as normal. */
  function finishCoachedMatch(live) {
    const { getTeam } = GM.core;
    GM.sim.advanceDay({ liveMatch: live });
    GM.ui.renderAll();
    GM.ui.showToast(`Final: ${getTeam(live.homeId).short} ${live.hScore} – ${live.aScore} ${getTeam(live.awayId).short}`);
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
    GM.actions.takeOverDuty('rotation');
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
    sendScoutTo,
    setTradePartner,
    toggleTradePick,
    executeTrade,
    openMatch,
    finishCoachedMatch,
    exportLinkFile,
    importLinkFile,
    setInboxFilter,
    openInboxItem,
    markAllInboxRead,
    respondToOffer,
    setMatchPlan,
    setRotationMinutes,
    assignScout,
    setFoTab,
    openContractTalks,
    takeNewJob,
    closeModal: GM.ui.closeModal,
    handleModalBackdropClick: GM.ui.handleModalBackdropClick,
    openTeamPage: GM.ui.openTeamPage,
    openPlayerModal: GM.ui.openPlayerModal,
    openCompareModal: GM.ui.openCompareModal,
    openPressConference: GM.ui.openPressConference,
    startPress: GM.ui.startPress,
    answerPress: GM.ui.answerPress,
    delegatePress: GM.ui.delegatePress,
    skipPress: GM.ui.skipPress,
    openProspectInterview: GM.ui.openProspectInterview,
    askProspect: GM.ui.askProspect,
    openQuickSimModal: GM.ui.openQuickSimModal
  });
  GM.playLog.instrument(GM.actions);
})(window.GM = window.GM || {});
