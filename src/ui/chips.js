(function (GM) {
  'use strict';

  GM.ui = GM.ui || {};

  function chipPlayer(p) {
    if (!p) return '';
    return `<button onclick="GM.actions.openPlayerModal('${p.id}')" class="inline-flex items-center gap-1.5 px-2 py-0.5 rounded-md bg-obs-card hover:bg-obs-border border border-obs-border text-xs font-semibold text-sky-300 transition">${p.name} <span class="text-slate-400 font-normal">${p.pos}</span></button>`;
  }

  function chipGLeague(t) {
    return `<button onclick="GM.actions.openTeamPage('${t.id}')" class="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-emerald-500/10 hover:bg-emerald-500/20 border border-emerald-500/30 text-xs font-medium text-emerald-300 transition">${t.gName}</button>`;
  }

  function chipComp(label, tab = 'nba') {
    return `<button onclick="GM.actions.openCompTab('${tab}')" class="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-obs-card hover:bg-obs-border border border-obs-border text-xs font-medium text-amber-300 transition">${label}</button>`;
  }

  function chipPromise(label) {
    return `<button onclick="GM.actions.setNav('promises')" class="text-xs font-semibold text-emerald-400 hover:text-emerald-300 transition">${label}</button>`;
  }

  function showToast(msg) {
    const box = document.getElementById('toast-container');
    if (!box) return;
    const el = document.createElement('div');
    el.className = 'px-4 py-2.5 rounded-xl bg-obs-card border border-emerald-500/40 text-xs font-semibold text-white shadow-xl';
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
