(function (GM) {
  'use strict';

  GM.actions = GM.actions || {};
  GM.ui = GM.ui || {};

  // Buttons for growing the league. Every one that changes the league asks first.

  function report(result) {
    GM.ui.closeModal();
    GM.ui.renderAll();
    GM.ui.showToast(result.message);
    return result;
  }

  function chosenCities(state) {
    const open = GM.sim.expansionCities(state).map(c => c.id);
    return (state.ui.newClubs || []).filter(id => open.includes(id)).slice(0, 2);
  }

  function toggleNewClub(id) {
    const state = GM.core.getState();
    const now = chosenCities(state);
    // A third choice replaces the oldest one.
    state.ui.newClubs = now.includes(id) ? now.filter(x => x !== id) : [...now, id].slice(-2);
    GM.ui.renderAll();
  }

  const nameField = id => `new-club-${id}`;

  function openExpansionPlan() {
    const state = GM.core.getState();
    const clubs = chosenCities(state).map(id => GM.data.EXPANSION_CITIES.find(c => c.id === id));
    if (clubs.length !== 2) return;
    const { modalHead, field, input, button } = GM.ui;
    const total = state.teams.length + 2;
    GM.ui.showModal(`
      ${modalHead(`Add ${GM.core.listOf(clubs.map(c => c.city))}?`, `The league grows from ${state.teams.length} to ${total} clubs.`)}
      <div class="name-clubs">${clubs.map(c => `<div class="club-tile" style="${GM.ui.clubVars(c.id, c.colors)}"><b>${c.id}</b><span>${c.city}</span>${field('Nickname', input(nameField(c.id), c.nickname, `maxlength="${GM.data.EXPANSION.NICKNAME_LENGTH}" autocomplete="off"`))}</div>`).join('')}</div>
      <p class="note">An expansion draft fills both squads, and you can lose one player. The schedule, conferences and draft adjust to ${total} clubs. You can call it off until the expansion draft is held.</p>
      <div class="modal-foot confirm">
        ${button('Not now', 'GM.actions.closeModal()')}
        ${button('Add both clubs', 'GM.actions.announceExpansion()', 'primary')}
      </div>
    `);
  }

  function announceExpansion() {
    const state = GM.core.getState();
    const result = GM.sim.announceExpansion(chosenCities(state).map(id => ({ id, nickname: document.getElementById(nameField(id))?.value })));
    if (result.ok) state.ui.newClubs = [];
    return report(result);
  }

  function ask(title, note, yes, call, kind = 'primary') {
    GM.ui.showModal(`
      ${GM.ui.modalHead(title, note)}
      <div class="modal-foot confirm">
        ${GM.ui.button('Not yet', 'GM.actions.closeModal()')}
        ${GM.ui.button(yes, call, kind)}
      </div>
    `);
  }

  function openExpansionDraft() {
    const state = GM.core.getState();
    if (!state.expansion) return;
    ask('Hold the expansion draft?', `The ${GM.core.listOf(state.expansion.clubs.map(c => `${c.city} ${c.nickname}`))} pick their squads and join the league now. Every club gets a new schedule. This cannot be undone.`, 'Hold the draft', 'GM.actions.holdExpansionDraft()');
  }

  function openCancelExpansion() {
    const state = GM.core.getState();
    if (!state.expansion) return;
    ask('Call off the expansion?', `The league stays at ${state.teams.length} clubs. You can add new clubs later.`, 'Call it off', 'GM.actions.cancelExpansion()', 'danger');
  }

  Object.assign(GM.ui, { chosenCities });
  Object.assign(GM.actions, {
    toggleNewClub,
    openExpansionPlan,
    announceExpansion,
    openExpansionDraft,
    holdExpansionDraft: () => report(GM.sim.holdExpansionDraft()),
    openCancelExpansion,
    cancelExpansion: () => report(GM.sim.cancelExpansion()),
    toggleProtected: id => report(GM.sim.toggleProtected(id))
  });
  GM.playLog.instrument(GM.actions);
})(window.GM = window.GM || {});
