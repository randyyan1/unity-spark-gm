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
