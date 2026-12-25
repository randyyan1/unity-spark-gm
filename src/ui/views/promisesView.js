(function (GM) {
  'use strict';

  GM.views = GM.views || {};

  function viewPromises() {
    const state = GM.core.getState();

    return `
      <div class="space-y-4">
        <div class="flex items-center justify-between">
          <h2 class="text-xl font-lexend font-bold text-white">Board & Locker Room Promises</h2>
          <button onclick="GM.actions.addPromise()" class="px-3.5 py-2 rounded-xl bg-emerald-500 text-slate-950 font-bold text-xs">+ Add Promise</button>
        </div>
        <div class="p-4 rounded-2xl bg-obs-panel border border-obs-border space-y-2">
          <div class="flex items-center justify-between">
            <h3 class="font-lexend font-bold text-sm text-white">Board Card & Job Security</h3>
            <span class="text-xs font-bold text-amber-300">${GM.core.getUserTeam().ownerPatience}% security</span>
          </div>
          ${(state.board?.objectives || []).map(obj => `
            <div class="p-3 rounded-xl bg-obs-card border border-obs-border text-xs flex items-center justify-between">
              <span class="text-white font-semibold">${obj.title}</span>
              <span class="text-slate-400">Target ${obj.target}</span>
            </div>
          `).join('') || '<div class="text-xs text-slate-400">Board card loads with the career.</div>'}
        </div>
        <div class="space-y-2.5">
          ${state.promises.map(pr => `
            <div class="p-4 rounded-2xl bg-obs-panel border border-obs-border flex items-center justify-between">
              <div><div class="font-bold text-white text-sm">${pr.title}</div><div class="text-xs text-slate-400">Progress: ${pr.current} / ${pr.target}</div></div>
              <span class="px-3 py-1 rounded-lg bg-emerald-500/15 text-emerald-300 text-xs font-bold">${pr.status}</span>
            </div>
          `).join('')}
        </div>
      </div>
    `;
  }

  GM.views.promises = viewPromises;
})(window.GM = window.GM || {});
