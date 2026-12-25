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
    GM.sim.advanceDraft();
    showRoom();
    GM.core.saveState();
    GM.ui.renderAll();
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
  const acceptPickOffer = id => report(GM.sim.acceptPickOffer(id));

  function askPickPrice(pickId) {
    const state = GM.core.getState();
    const give = GM.sim.quoteFor(state, pickId);
    const pick = GM.sim.findPick(state, pickId);
    if (!pick) return;
    const label = GM.sim.pickLabel(state, pick);
    const club = GM.core.getTeam(pick.owner);
    if (!give) {
      GM.ui.showToast(`Your picks are not enough to get ${label}. Try adding a player on the trade desk.`);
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
        ${GM.ui.button('Make the trade', `GM.actions.tradeUp('${pickId}')`, 'primary')}
      </div>
    `);
  }

  function tradeUp(pickId) {
    GM.ui.closeModal();
    return report(GM.sim.tradeUp(pickId));
  }

  function moveYoungster(id) {
    GM.actions.toggleLeagueAssign(id);
  }

  function askRelease(id) {
    const p = GM.core.findPlayerById(id);
    GM.ui.showModal(`
      ${GM.ui.modalHead(`Release ${p.name}?`, `Any club can sign a released player. You could lose ${p.name} for good.`)}
      <div class="modal-foot confirm">
        ${GM.ui.button('Keep', 'GM.actions.closeModal()')}
        ${GM.ui.button('Release', `GM.actions.releaseYoungster('${id}')`, 'danger')}
      </div>
    `);
  }

  function releaseYoungster(id) {
    GM.ui.closeModal();
    return report(GM.sim.releaseYoungster(id));
  }

  Object.assign(GM.actions, {
    stepDraft,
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
    moveYoungster,
    askRelease,
    releaseYoungster
  });
  GM.playLog.instrument(GM.actions);
})(window.GM = window.GM || {});
