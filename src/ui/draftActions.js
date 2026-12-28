(function (GM) {
  'use strict';

  GM.actions = GM.actions || {};

  // Buttons on the Draft screen.

  function report(result) {
    GM.ui.renderAll();
    if (result && result.message) GM.ui.showToast(result.message);
    return result;
  }

  function profileIsOpen() {
    const box = document.getElementById('generic-modal-backdrop');
    return !!box && !box.classList.contains('hidden');
  }

  /** Runs an action from a table row or from an open profile, and keeps the profile open if it was. */
  function onProspect(id, run) {
    const open = profileIsOpen();
    const result = report(run(id));
    if (open && GM.core.findPlayerById(id)) GM.ui.openPlayerModal(id);
    return result;
  }

  function showRoom() {
    const state = GM.core.getState();
    state.ui.view = 'draft';
    state.ui.draftTab = 'room';
  }

  function stepDraft() {
    const state = GM.core.getState();
    const slot = state.draft.stage === 'live' && GM.sim.onClock(state);
    const waiting = slot && slot.owner === state.userTeamId;
    if (!slot) GM.sim.advanceDraft();
    else if (!waiting) GM.sim.runDraft(state, 'mine');
    showRoom();
    GM.core.saveState();
    GM.ui.renderAll();
    if (waiting) askToPick(state, slot);
  }

  /** The main button cannot skip a pick, so on the clock it offers the staff's choice instead. */
  function askToPick(state, slot) {
    const p = GM.sim.staffChoice(state);
    GM.ui.showModal(`
      ${GM.ui.modalHead(`You are on the clock at No. ${slot.no}`, `Your staff would take ${p.name} (${GM.core.posLabel(p)}), ranked No. ${p.draft.rank} by the media.`)}
      <div class="modal-foot confirm">
        ${GM.ui.button('I will choose', 'GM.actions.closeModal()')}
        ${GM.ui.button('Trade this pick', `GM.actions.openPickOffers('${slot.pickId}')`)}
        ${GM.ui.button(`Take ${p.name}`, 'GM.actions.takeStaffPick()', 'primary')}
      </div>
    `);
  }

  function takeStaffPick() {
    GM.ui.closeModal();
    runDraft('staff');
  }

  function runDraft(mode) {
    GM.sim.runDraft(GM.core.getState(), mode);
    GM.core.saveState();
    GM.ui.renderAll();
  }

  const scoutProspect = id => onProspect(id, GM.sim.sendScoutTo);
  const workOut = id => onProspect(id, GM.sim.workOut);
  const askToGoUndrafted = id => onProspect(id, GM.sim.askToGoUndrafted);

  const rankProspect = (id, move) => onProspect(id, () => {
    GM.sim.rankOnBoard(id, move);
    return null;
  });

  function draftProspect(id) {
    GM.ui.closeModal();
    return report(GM.sim.makeUserPick(id));
  }

  const offerTwoWay = id => report(GM.sim.offerTwoWay(id));

  function acceptPickOffer(id) {
    const state = GM.core.getState();
    const offer = state.draft.offers.find(o => o.id === id);
    const slot = GM.sim.onClock(state);
    const run = () => GM.sim.acceptPickOffer(id);
    return offer && slot ? GM.ui.settleTrade({ partnerId: offer.teamId, out: [slot.pickId], in: offer.give }, run) : report(run());
  }

  function askPickPrice(pickId) {
    const state = GM.core.getState();
    const give = GM.sim.quoteFor(state, pickId);
    const pick = GM.sim.findPick(state, pickId);
    if (!pick) return;
    const label = GM.sim.pickLabel(state, pick);
    const club = GM.core.getTeam(pick.owner);
    if (!give) {
      buildPickDeal(pickId);
      GM.ui.showToast(`Your picks are not enough to get ${label}. Add a player.`);
      return;
    }
    GM.ui.showModal(`
      ${GM.ui.modalHead(`${club.name} would trade it`, `Their price for ${label}`)}
      <div class="swap">
        <div><h4>You send</h4>${give.map(id => GM.ui.pickCard(state, GM.sim.findPick(state, id))).join('')}</div>
        <div><h4>You get</h4>${GM.ui.pickCard(state, pick)}</div>
      </div>
      <div class="modal-foot confirm">
        ${GM.ui.button('Walk away', 'GM.actions.closeModal()')}
        ${GM.ui.button('Build your own deal', `GM.actions.buildPickDeal('${pickId}')`)}
        ${GM.ui.button('Make the trade', `GM.actions.tradeUp('${pickId}')`, 'primary')}
      </div>
    `);
  }

  function tradeUp(pickId) {
    GM.ui.closeModal();
    const state = GM.core.getState();
    const give = GM.sim.quoteFor(state, pickId);
    const run = () => GM.sim.tradeUp(pickId);
    return give ? GM.ui.settleTrade({ partnerId: GM.sim.findPick(state, pickId).owner, out: give, in: [pickId] }, run) : report(run());
  }

  /** Every club's best offer for one of your picks, split into picks and players. */
  function openPickOffers(pickId) {
    const state = GM.core.getState();
    const pick = GM.sim.findPick(state, pickId);
    if (!pick || pick.owner !== state.userTeamId) return;
    if (!GM.sim.tradeWindowOpen(state)) {
      GM.ui.showToast('The trade deadline has passed. Picks can move again in the offseason.');
      return;
    }
    const { modalHead, card, table, clubCell, crest, playerCell, ovr, button } = GM.ui;
    const offers = GM.sim.shopPick(state, pickId);
    const playerIn = o => o.give.map(id => state.players.find(p => p.id === id)).find(Boolean);
    const accept = o => `<div class="acts">${button('Accept', `GM.actions.sendPick('${pickId}', '${o.teamId}', '${o.give.join(',')}')`, 'primary')}</div>`;
    const picksOnly = offers.filter(o => !playerIn(o));
    const players = offers.filter(playerIn);
    GM.ui.showModal(`
      ${modalHead(`Trade ${GM.sim.pickLabel(state, pick)}`, `Your pick has a value of ${Math.round(GM.sim.pickValue(state, pick))}. These are the best offers from the other clubs.`)}
      ${card('For picks', table(['Club', 'They send', 'Value', ''], picksOnly.map(o => [
        clubCell(GM.core.getTeam(o.teamId)), GM.sim.assetNames(state, o.give).join('<br>'), Math.round(o.value), accept(o)
      ]), 'Nobody will send picks for this one.'))}
      ${card('For a player', table(['Club', 'They send', 'Rating', 'Potential', 'Salary', 'Value', ''], players.map(o => {
        const p = playerIn(o);
        const plus = GM.sim.assetNames(state, o.give.filter(id => id !== p.id));
        return [crest(o.teamId), playerCell(p, `${GM.core.posLabel(p)}, age ${Math.floor(p.age)}${plus.length ? `, plus ${plus[0]}` : ''}`), ovr(GM.ui.knownRating(p)), GM.ui.potential(p), `$${p.salary}M`, Math.round(o.value), accept(o)];
      }), 'Nobody has a player who fits your wage budget for this one.'))}
      <div class="modal-foot">
        ${button('Keep the pick', 'GM.actions.closeModal()')}
        ${button('Build your own deal', `GM.actions.buildPickDeal('${pickId}')`)}
      </div>
    `);
  }

  function sendPick(pickId, teamId, give) {
    const state = GM.core.getState();
    state.trade = { partnerId: teamId, outIds: [pickId], inIds: give.split(',') };
    GM.ui.closeModal();
    return GM.actions.executeTrade.now();
  }

  /** Opens the trade desk with the pick already in the deal, on whichever side owns it. */
  function buildPickDeal(pickId) {
    const state = GM.core.getState();
    const { owner } = GM.sim.findPick(state, pickId);
    const mine = owner === state.userTeamId;
    const partner = state.teams.find(t => t.id === (mine ? state.trade.partnerId : owner) && t.id !== state.userTeamId) || state.teams.find(t => t.id !== state.userTeamId);
    state.trade = { partnerId: partner.id, outIds: mine ? [pickId] : [], inIds: mine ? [] : [pickId] };
    GM.ui.closeModal();
    GM.actions.setTab('foTab', 'trade', 'frontoffice');
  }

  function moveYoungster(id) {
    GM.actions.toggleLeagueAssign(id);
  }

  function askRelease(id) {
    const p = GM.core.findPlayerById(id);
    GM.ui.confirm({
      title: `Release ${p.name}?`,
      note: 'Any club can sign a released player. You could lose them for good.',
      yes: 'Release',
      no: 'Keep',
      tone: 'danger',
      onYes: () => releaseYoungster(id)
    });
  }

  function releaseYoungster(id) {
    return report(GM.sim.releaseYoungster(id));
  }

  Object.assign(GM.actions, {
    stepDraft,
    takeStaffPick,
    runDraft,
    scoutProspect,
    workOut,
    askToGoUndrafted,
    rankProspect,
    draftProspect,
    offerTwoWay,
    acceptPickOffer,
    askPickPrice,
    tradeUp,
    openPickOffers,
    sendPick,
    buildPickDeal,
    moveYoungster,
    askRelease,
    releaseYoungster
  });
  GM.playLog.instrument(GM.actions);
})(window.GM = window.GM || {});
