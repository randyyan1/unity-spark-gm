(function (GM) {
  'use strict';

  GM.views = GM.views || {};

  function viewSocials() {
    const state = GM.core.getState();
    const filter = state.ui.socialFilter || 'all';
    const items = state.socials.filter(s => filter === 'all' || s.type === filter);

    return `
      <div class="space-y-4">
        <div class="flex flex-wrap items-center justify-between gap-2">
          <h2 class="text-xl font-lexend font-bold text-white">Socials & Mail</h2>
          <div class="flex gap-2">
            ${[['all', 'All'], ['mail', 'Mail'], ['fan', 'Fan Buzz']].map(([k, lbl]) => `
              <button onclick="GM.actions.setSocialFilter('${k}')" class="px-3 py-1.5 rounded-xl text-xs font-bold ${filter === k ? 'bg-emerald-500 text-slate-950' : 'bg-obs-panel text-slate-300 border border-obs-border'}">${lbl}</button>
            `).join('')}
            <button onclick="GM.actions.markAllSocialsRead()" class="px-3 py-1.5 rounded-xl text-xs font-semibold bg-obs-card border border-obs-border text-slate-200">Mark All Read</button>
          </div>
        </div>
        <div class="space-y-2.5">
          ${items.map(s => `
            <div class="p-4 rounded-2xl bg-obs-panel border ${s.unread ? 'border-emerald-500/40' : 'border-obs-border'} space-y-1">
              <div class="flex items-center justify-between text-xs">
                <span class="font-bold text-white">${s.author} <span class="text-slate-400 font-normal">${s.handle || ''}</span></span>
                <span class="px-2 py-0.5 rounded bg-obs-card text-amber-300 font-bold">${s.tag || 'MAIL'}</span>
              </div>
              ${s.title ? `<div class="font-semibold text-sm text-emerald-300">${s.title}</div>` : ''}
              <p class="text-xs text-slate-300">${s.body}</p>
            </div>
          `).join('')}
        </div>
      </div>
    `;
  }

  GM.views.socials = viewSocials;
})(window.GM = window.GM || {});
