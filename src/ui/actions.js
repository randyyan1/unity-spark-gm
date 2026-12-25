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
    } else if (tone === 'accountable' || tone === 'future') {
      state.mediaRep = clamp(state.mediaRep + 3, 1, 99);
      getUserTeam().ownerPatience = clamp(getUserTeam().ownerPatience + 2, 1, 99);
    } else {
      state.mediaRep = clamp(state.mediaRep + 4, 1, 99);
      getUserTeam().ownerPatience = clamp(getUserTeam().ownerPatience + 3, 1, 99);
    }
    state.lastInterview = { tone, day: state.dayOfYear, fanApproval: state.fanApproval, mediaRep: state.mediaRep };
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
    setTradePartner,
    toggleTradePick,
    executeTrade,
    answerPress,
    openMatch,
    finishCoachedMatch,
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
    openQuickSimModal: GM.ui.openQuickSimModal
  });
})(window.GM = window.GM || {});
