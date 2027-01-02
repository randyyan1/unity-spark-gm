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
    // Trades have a window of their own, over the screen you are on.
    if (key === 'foTab' && tab === 'trade') return GM.actions.openTradeDesk();
    const state = GM.core.getState();
    state.ui[key] = tab;
    if (view) state.ui.view = view;
    GM.core.saveState();
    return GM.ui.renderAll();
  }

  // Dynamics
  const talkToPlayer = id => reopenProfile(id, GM.sim.talkToPlayer(id, value('talk-topic'), value('talk-tone')));
  const answerConcern = (id, choice) => report(GM.sim.answerConcern(id, choice));
  const holdTeamMeeting = tone => report(GM.sim.holdTeamMeeting(tone));
  const setCaptain = id => report(GM.sim.setCaptain(id));
  const setSquadRole = (id, role) => reopenProfile(id, GM.sim.setSquadRole(id, role));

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

  const takeMentorAdvice = () => report(GM.sim.takeMentorAdvice());

  // Staff
  const hireStaff = id => report(GM.sim.hireStaff(id));
  /** Closes the person's pop-up once it is done, and leaves it open when it could not be. */
  function reportStaff(result) {
    if (result.ok) GM.ui.closeModal();
    return report(result);
  }

  const sendStaffOnCourse = id => reportStaff(GM.sim.sendOnCourse(id));
  const letStaffGo = id => reportStaff(GM.sim.letStaffGo(id));

  /** The hiring list, showing one job or all of them. */
  function openStaffMarket(post) {
    GM.core.getState().ui.staffPost = post;
    setTab('staffTab', 'market', 'staff');
  }

  function takeOverDuty(key) {
    const { duties } = GM.core.getState();
    if (duties[key]) duties[key] = false;
  }

  function toggleDuty(key) {
    const state = GM.core.getState();
    state.duties[key] = !state.duties[key];
    if (key === 'rotation' && state.duties.rotation && GM.sim.adjustRotation) GM.sim.adjustRotation(GM.core.getUserTeam());
    GM.core.logDecision('staff', state.duties[key] ? 'delegate' : 'take_over', { duty: key });
    GM.core.saveState();
    GM.ui.renderAll();
  }

  // Recruitment
  function runSearch() {
    GM.core.getState().ui.search = {
      text: value('search-text'),
      pos: value('search-pos'),
      style: value('search-style'),
      skill: value('search-skill'),
      potential: value('search-potential'),
      status: value('search-status'),
      minOvr: value('search-ovr'),
      maxAge: value('search-age'),
      maxSalary: value('search-salary'),
      sort: value('search-sort')
    };
    GM.ui.renderAll();
  }

  /** Longer list, same place in it. */
  function showMoreResults() {
    const { ui } = GM.core.getState();
    const at = document.querySelector('.page-body .table-wrap')?.scrollTop || 0;
    ui.search = { ...(ui.search || {}), shown: (ui.search?.shown || 40) + 60 };
    GM.ui.renderAll();
    const list = document.querySelector('.page-body .table-wrap');
    if (list) list.scrollTop = at;
  }

  // Main targets. The pop-up stays open while you work through it.
  const onTarget = (id, result) => { report(result); if (GM.targets.of(GM.core.getState(), id)) GM.ui.openTarget(id); };

  function addTarget(id) {
    const wasOpen = profileIsOpen();
    const result = report(GM.targets.add(id));
    if (wasOpen && result.ok) GM.ui.openTarget(id);
  }

  function dropTarget(id) {
    const wasOpen = profileIsOpen();
    report(GM.targets.remove(id));
    if (wasOpen) GM.ui.openPlayerModal(id);
  }

  function watchTarget(id, who) {
    const wasOpen = profileIsOpen();
    const result = GM.targets.send(id, who);
    if (wasOpen) onTarget(id, result);
    else report(result);
  }

  const talkAboutTarget = (id, how) => onTarget(id, GM.targets.speak(id, how));

  function clearSearch() {
    GM.core.getState().ui.search = {};
    GM.ui.renderAll();
  }

  const addRequirement = () => report(GM.sim.addRequirement({
    pos: value('req-pos'), style: value('req-style'), minOvr: value('req-ovr'), maxAge: value('req-age'), maxSalary: value('req-salary')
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
    if (extra) {
      const add = extra.ids || [extra.id];
      add.forEach(id => { if (!trade.outIds.includes(id)) trade.outIds.push(id); });
    }
    report({ message: extra ? `They would accept if you add ${extra.name}.` : 'No 1- or 2-asset package of yours gets this done.' });
  }

  function negotiateOffer(offerId) {
    if (GM.ui.openNegotiateOfferModal) return GM.ui.openNegotiateOfferModal(offerId);
    const state = GM.core.getState();
    const offer = (state.tradeOffers || []).find(o => o.id === offerId && o.status === 'open');
    if (!offer) return;
    state.trade = { partnerId: offer.partnerId, outIds: offer.outIds.slice(), inIds: offer.inIds.slice() };
    setTab('foTab', 'trade', 'frontoffice');
  }

  function submitContractOffer(id) {
    const offer = {
      years: Number(value('contract-years')) || 1,
      salary: Number(value('contract-salary')) || 0,
      squadRole: value('contract-role'),
      option: value('contract-option'),
      noTrade: value('contract-ntc') === 'yes',
      bonus: Number(value('contract-bonus')) || 0
    };
    const result = GM.sim.offerContract(id, offer.years, offer.salary, offer);
    GM.ui.hearContractAnswer(offer, result);
    return result;
  }

  // Club
  const makeBoardRequest = id => report(GM.sim.makeBoardRequest(id, value('board-arg') || 'results'));
  const signSponsor = id => report(GM.sim.signSponsor(id));

  function setTicketPrice(price) {
    GM.sim.setTicketPrice(price);
    GM.ui.renderAll();
  }

  function setWageBudget(value) {
    GM.sim.setWageBudget(value);
    GM.core.saveState();
    GM.ui.renderAll();
  }

  function setTestBudget(on) {
    GM.sim.setTestWageMode(on);
    GM.core.saveState();
    GM.ui.renderAll();
  }

  // Next opponent
  const applyOpponentPlan = () => report(GM.sim.applyOpponentPlan());

  const makeTeamPromise = id => {
    GM.ui.closeModal();
    return report(GM.sim.makeTeamPromise(id));
  };

  // Career
  const spendManagerPoint = key => report(GM.sim.spendPoint(key));
  const startManagerCourse = () => report(GM.sim.startManagerCourse());

  function openJobInterview(teamId) {
    const team = GM.core.getTeam(teamId);
    const { field, select, button } = GM.ui;
    GM.ui.showModal(`
      ${GM.ui.modalHead(`Job interview: ${team.name}`, `The owner is a ${GM.data.OWNER_ARCHETYPES[team.ownerType].label}. Answer with that in mind. You get one interview.`)}
      ${GM.sim.JOB_QUESTIONS.map((q, i) => field(q.q, select(q.options.map(o => [o.id, o.label]), q.options[0].id, '', `id="job-q${i}"`))).join('')}
      <div class="modal-foot">${button('Finish interview', `GM.actions.finishJobInterview('${teamId}')`, 'primary')}</div>
    `);
  }

  function finishJobInterview(teamId) {
    const result = GM.sim.interviewForJob(teamId, GM.sim.JOB_QUESTIONS.map((_, i) => value(`job-q${i}`)));
    GM.ui.closeModal();
    report(result);
  }

  function confirmResign() {
    GM.ui.confirm({
      title: `Resign from the ${GM.core.getUserTeam().name}?`,
      note: 'You leave straight away and choose from the clubs that want you.',
      yes: 'Resign',
      no: 'Stay',
      tone: 'danger',
      onYes: resign
    });
  }

  const resign = () => report(GM.sim.resign());

  Object.assign(GM.actions, {
    setTab,
    talkToPlayer,
    answerConcern,
    holdTeamMeeting,
    setCaptain,
    setSquadRole,
    setTrainingSlot,
    applyTrainingTemplate,
    setMentor,
    takeMentorAdvice,
    hireStaff,
    sendStaffOnCourse,
    letStaffGo,
    openStaffMarket,
    takeOverDuty,
    toggleDuty,
    runSearch,
    clearSearch,
    showMoreResults,
    addTarget,
    dropTarget,
    watchTarget,
    talkAboutTarget,
    openTarget: id => GM.ui.openTarget(id),
    askTeammate: (mateId, what, id) => GM.ui.askTeammate(mateId, what, id),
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
    setWageBudget,
    setTestBudget,
    applyOpponentPlan,
    makeTeamPromise,
    spendManagerPoint,
    startManagerCourse,
    openJobInterview,
    finishJobInterview,
    confirmResign,
    resign
  });
  GM.playLog.instrument(GM.actions);
})(window.GM = window.GM || {});
