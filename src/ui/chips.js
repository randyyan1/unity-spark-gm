(function (GM) {
  'use strict';

  GM.ui = GM.ui || {};

  function chipPlayer(p) {
    if (!p) return '';
    return `<button data-ctx-player="${p.id}" onclick="GM.actions.openPlayerModal('${p.id}')" class="chip">${p.name} <small>${GM.core.posLabel(p)}</small></button>`;
  }

  function chipGLeague(t) {
    return `<button data-ctx-team="${t.id}" onclick="GM.actions.openTeamPage('${t.id}')" class="chip chip-club">${t.gName}</button>`;
  }

  function chipComp(label, tab = 'nba') {
    return `<button onclick="GM.actions.openCompTab('${tab}')" class="chip chip-club">${label}</button>`;
  }

  function chipPromise(label) {
    return `<button onclick="GM.actions.setNav('promises')" class="link">${label}</button>`;
  }

  function showToast(msg) {
    const box = document.getElementById('toast-container');
    if (!box) return;
    // Only the newest two stay, so clicking through a week never buries the page.
    while (box.children.length > 1) box.firstChild.remove();
    const el = document.createElement('div');
    el.className = 'toast';
    el.textContent = msg;
    box.appendChild(el);
    setTimeout(() => {
      el.style.opacity = '0';
      el.style.transition = 'opacity 250ms';
      setTimeout(() => el.remove(), 260);
    }, 2400);
  }

  Object.assign(GM.ui, {
    chipPlayer,
    chipGLeague,
    chipComp,
    chipPromise,
    showToast
  });
})(window.GM = window.GM || {});
