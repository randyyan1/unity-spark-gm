(function (GM) {
  'use strict';

  GM.actions = GM.actions || {};

  // Buttons on the management screens. Each one runs a sim call, redraws, and reports what happened.

  function report(result) {
    GM.ui.renderAll();
    if (result && result.message) GM.ui.showToast(result.message);
    return result;
  }

  function value(id) {
    return document.getElementById(id)?.value;
  }

  function reopenProfile(playerId, result) {
    report(result);
    GM.ui.openPlayerModal(playerId);
  }

  function setTab(key, tab, view) {
    const state = GM.core.getState();
    state.ui[key] = tab;
    if (view) state.ui.view = view;
    GM.core.saveState();
    GM.ui.renderAll();
  }

  // Dynamics
  const talkToPlayer = id => reopenProfile(id, GM.sim.talkToPlayer(id, value('talk-topic'), value('talk-tone')));
  const answerConcern = (id, choice) => report(GM.sim.answerConcern(id, choice));
  const holdTeamMeeting = tone => report(GM.sim.holdTeamMeeting(tone));
  const setCaptain = id => report(GM.sim.setCaptain(id));
  const setSquadRole = (id, role) => reopenProfile(id, GM.sim.setSquadRole(id, role));

  // Roles
  function setPlayerRole(id, phase, roleId) {
    const team = GM.core.getUserTeam();
    const p = GM.core.findPlayerById(id);
    team.tactics.roles = team.tactics.roles || {};
    team.tactics.roles[id] = { ...GM.core.roleOf(team, p), [phase]: roleId };
    GM.core.saveState();
    report({ message: `${p.name}'s role updated.` });
  }

  function resetRoles() {
    GM.core.getUserTeam().tactics.roles = {};
    GM.core.saveState();
    report({ message: 'Everyone is back in their best role.' });
  }

  // Training
  function setTrainingSlot(day, slot, id) {
    GM.sim.setTrainingSlot(day, slot, id);
    takeOverDuty('training');
    GM.ui.renderAll();
  }

  function applyTrainingTemplate(id) {
    GM.sim.setTrainingTemplate(id);
    takeOverDuty('training');
    GM.core.logDecision('training', id, {});
    GM.core.saveState();
    report({ message: `Training set to ${GM.data.TRAINING_TEMPLATES[id].label}.` });
  }

  const setMentor = (mentorId, menteeId) => report(GM.sim.setMentor(mentorId, menteeId));

  // Staff
  const hireStaff = id => report(GM.sim.hireStaff(id));
  const sendStaffOnCourse = role => report(GM.sim.sendOnCourse(role));

  function takeOverDuty(key) {
    const { duties } = GM.core.getState();
    if (duties[key]) duties[key] = false;
  }

  function toggleDuty(key) {
    const state = GM.core.getState();
    state.duties[key] = !state.duties[key];
    GM.core.logDecision('staff', state.duties[key] ? 'delegate' : 'take_over', { duty: key });
    GM.core.saveState();
    GM.ui.renderAll();
  }

  // Recruitment
  function runSearch() {
    GM.core.getState().ui.search = {
      text: value('search-text'),
      pos: value('search-pos'),
      role: value('search-role'),
      status: value('search-status'),
      minOvr: value('search-ovr'),
      maxAge: value('search-age'),
      maxSalary: value('search-salary'),
      sort: value('search-sort')
    };
    GM.ui.renderAll();
  }

  function clearSearch() {
    GM.core.getState().ui.search = {};
    GM.ui.renderAll();
  }

  const addRequirement = () => report(GM.sim.addRequirement({
    pos: value('req-pos'), roleOn: value('req-role'), minOvr: value('req-ovr'), maxAge: value('req-age'), maxSalary: value('req-salary')
  }));

  function removeRequirement(id) {
    GM.sim.removeRequirement(id);
    GM.ui.renderAll();
  }

  const pitchPlayer = teamId => report(GM.sim.pitchPlayer(teamId, value(`pitch-${teamId}`)));

  function profileIsOpen() {
    return !document.getElementById('generic-modal-backdrop')?.classList.contains('hidden');
  }

  function toggleShortlist(id) {
    const added = GM.sim.toggleShortlist(id);
    const wasOpen = profileIsOpen();
    report({ message: added ? 'Added to your shortlist.' : 'Removed from your shortlist.' });
    if (wasOpen) GM.ui.openPlayerModal(id);
  }

  const toggleTradeListed = id => reopenProfile(id, GM.sim.toggleTradeListed(id));

  function comparePlayer(id) {
    const state = GM.core.getState();
    const first = state.ui.compareId;
    if (first && first !== id && GM.core.findPlayerById(first)) {
      state.ui.compareId = null;
      GM.ui.openCompareModal([first, id]);
      return;
    }
    state.ui.compareId = id;
    GM.ui.showToast('Now open another player and press Compare.');
  }

  function startTradeFor(id) {
    const state = GM.core.getState();
    const p = GM.core.findPlayerById(id);
    if (!p?.teamId) return;
    state.trade = { partnerId: p.teamId, outIds: [], inIds: [id] };
    GM.ui.closeModal();
    setTab('foTab', 'trade', 'frontoffice');
  }

  function askWhatItTakes() {
    const { trade } = GM.core.getState();
    const extra = GM.sim.whatWouldItTake(trade.partnerId, trade.outIds, trade.inIds);
    if (extra) trade.outIds.push(extra.id);
    report({ message: extra ? `They would do it if you add ${extra.name}.` : 'No single player of yours would get this done.' });
  }

  function negotiateOffer(offerId) {
    const state = GM.core.getState();
    const offer = (state.tradeOffers || []).find(o => o.id === offerId && o.status === 'open');
    if (!offer) return;
    state.trade = { partnerId: offer.partnerId, outIds: offer.outIds.slice(), inIds: offer.inIds.slice() };
    setTab('foTab', 'trade', 'frontoffice');
  }

  function submitContractOffer(id) {
    const result = GM.sim.offerContract(id, value('contract-years'), value('contract-salary'), {
      squadRole: value('contract-role'),
      option: value('contract-option'),
      noTrade: value('contract-ntc') === 'yes',
      bonus: value('contract-bonus')
    });
    if (result.ok) GM.ui.closeModal();
    report(result);
    if (!result.ok && GM.core.findPlayerById(id)?.talkRounds > 0) GM.ui.openContractTalks(id);
    return result;
  }

  // Club
  const makeBoardRequest = id => report(GM.sim.makeBoardRequest(id, value('board-arg') || 'results'));
  const signSponsor = id => report(GM.sim.signSponsor(id));

  function setTicketPrice(price) {
    GM.sim.setTicketPrice(price);
    GM.ui.renderAll();
  }

  // Career
  function saveManager() {
    GM.sim.setupManager(value('manager-name'), value('manager-bg'));
    report({ message: 'Profile saved.' });
  }

  const spendManagerPoint = key => report(GM.sim.spendPoint(key));
  const startManagerCourse = () => report(GM.sim.startManagerCourse());

  function openJobInterview(teamId) {
    const team = GM.core.getTeam(teamId);
    const { field, select, button } = GM.ui;
    GM.ui.showModal(`
      <div class="flex items-start justify-between gap-4 border-b border-obs-border pb-3">
        <div><div class="text-xs text-emerald-400 font-semibold">Job interview</div><h3 class="text-xl font-lexend font-bold text-white">${team.name}</h3></div>
        <button onclick="GM.actions.closeModal()" class="p-2 rounded-lg bg-obs-card hover:bg-obs-border text-slate-300" aria-label="Close">✕</button>
      </div>
      <p class="text-xs text-slate-400">The owner is a ${GM.data.OWNER_ARCHETYPES[team.ownerType].label}. Answer with that in mind. You get one interview.</p>
      ${GM.sim.JOB_QUESTIONS.map((q, i) => field(q.q, select(q.options.map(o => [o.id, o.label]), q.options[0].id, '', `id="job-q${i}"`))).join('')}
      <div class="flex justify-end">${button('Finish interview', `GM.actions.finishJobInterview('${teamId}')`, 'primary')}</div>
    `);
  }

  function finishJobInterview(teamId) {
    const result = GM.sim.interviewForJob(teamId, GM.sim.JOB_QUESTIONS.map((_, i) => value(`job-q${i}`)));
    GM.ui.closeModal();
    report(result);
  }

  function confirmResign() {
    GM.ui.showModal(`
      <h3 class="text-xl font-lexend font-bold text-white">Resign from ${GM.core.getUserTeam().name}?</h3>
      <p class="text-sm text-slate-300">You leave straight away and choose from the clubs that want you.</p>
      <div class="flex justify-end gap-2">${GM.ui.button('Stay', 'GM.actions.closeModal()')}${GM.ui.button('Resign', 'GM.actions.resign()', 'danger')}</div>
    `);
  }

  function resign() {
    GM.ui.closeModal();
    report(GM.sim.resign());
  }

  function advanceUntil(target, holiday) {
    GM.ui.closeModal();
    report(GM.sim.advanceUntil(target, holiday));
  }

  Object.assign(GM.actions, {
    setTab,
    talkToPlayer,
    answerConcern,
    holdTeamMeeting,
    setCaptain,
    setSquadRole,
    setPlayerRole,
    resetRoles,
    setTrainingSlot,
    applyTrainingTemplate,
    setMentor,
    hireStaff,
    sendStaffOnCourse,
    takeOverDuty,
    toggleDuty,
    runSearch,
    clearSearch,
    addRequirement,
    removeRequirement,
    pitchPlayer,
    toggleShortlist,
    toggleTradeListed,
    comparePlayer,
    startTradeFor,
    askWhatItTakes,
    negotiateOffer,
    submitContractOffer,
    makeBoardRequest,
    signSponsor,
    setTicketPrice,
    saveManager,
    spendManagerPoint,
    startManagerCourse,
    openJobInterview,
    finishJobInterview,
    confirmResign,
    resign,
    advanceUntil
  });
  GM.playLog.instrument(GM.actions);
})(window.GM = window.GM || {});
