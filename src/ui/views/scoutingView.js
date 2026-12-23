(function (GM) {
  'use strict';

  GM.views = GM.views || {};

  function viewScouting() {
    const { getState, formatHeight } = GM.core;
    const { chipPlayer } = GM.ui;
    const state = getState();

    return `
      <div class="space-y-4">
        <div class="flex items-center justify-between">
          <h2 class="text-xl font-lexend font-bold text-white">Scouting & Draft Class</h2>
          <button onclick="GM.actions.runScoutTick()" class="px-3.5 py-2 rounded-xl bg-emerald-500 text-slate-950 font-bold text-xs">Run Scout Tick</button>
        </div>
        <div class="grid grid-cols-1 md:grid-cols-3 gap-3">
          ${state.scouts.map(sc => `
            <div class="p-4 rounded-2xl bg-obs-panel border border-obs-border">
              <div class="font-bold text-white text-sm">${sc.name}</div>
              <div class="text-xs text-slate-400">${sc.region} • Acc ${sc.accuracy}%</div>
              <div class="mt-2 h-2 rounded-full bg-obs-bg overflow-hidden"><div class="h-full bg-emerald-400" style="width:${sc.progress}%"></div></div>
            </div>
          `).join('')}
        </div>
        <div class="grid grid-cols-1 md:grid-cols-2 gap-3">
          ${state.draftClass.map(p => `
            <div class="p-3.5 rounded-2xl bg-obs-panel border border-obs-border flex items-center justify-between text-xs">
              <div>${chipPlayer(p)} <span class="text-slate-400 ml-1">${formatHeight(p.heightCm)} • Age ${p.age}</span></div>
              <span class="font-bold text-sky-300">${p.scouted ? `OVR ${p.overall} / PA ${p.pa}` : 'Unscouted'}</span>
            </div>
          `).join('')}
        </div>
      </div>
    `;
  }

  GM.views.scouting = viewScouting;
})(window.GM = window.GM || {});
