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
    if (!result.ok) {
      GM.ui.showToast(result.message);
      return;
    }
    GM.ui.renderAll();
    GM.ui.showToast(result.message);
  }

  function answerPress(tone) {
    const { getState, getUserTeam, clamp, pushSocial, saveState } = GM.core;
    const state = getState();
    if (tone === 'passionate') {
      state.fanApproval = clamp(state.fanApproval + 4, 1, 99);
      state.mediaRep = clamp(state.mediaRep + 1, 1, 99);
    } else {
      state.mediaRep = clamp(state.mediaRep + 4, 1, 99);
      getUserTeam().ownerPatience = clamp(getUserTeam().ownerPatience + 3, 1, 99);
    }
    pushSocial({
      type: 'mail',
      author: 'Press Pool',
      tag: 'QUOTED',
      title: `GM ${tone === 'passionate' ? 'Challenges Rivals' : 'Stays Composed'}`,
      body: 'Media reaction posted after podium remarks.'
    });
    saveState();
    GM.ui.closeModal();
    GM.ui.renderAll();
    GM.ui.showToast('Press conference logged.');
  }

  function finishLiveMatch(homeId, awayId) {
    const { message } = GM.match.finishLiveMatch(homeId, awayId);
    GM.ui.closeModal();
    GM.ui.renderAll();
    GM.ui.showToast(message);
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
    answerPress,
    finishLiveMatch,
    closeModal: GM.ui.closeModal,
    handleModalBackdropClick: GM.ui.handleModalBackdropClick,
    openTeamPage: GM.ui.openTeamPage,
    openPlayerModal: GM.ui.openPlayerModal,
    openPressConference: GM.ui.openPressConference,
    openQuickSimModal: GM.ui.openQuickSimModal,
    openLiveMatchModal: GM.ui.openLiveMatchModal
  });
})(window.GM = window.GM || {});
