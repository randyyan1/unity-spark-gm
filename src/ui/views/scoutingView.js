(function (GM) {
  'use strict';

  GM.views = GM.views || {};

  function viewScouting() {
    const { getState, formatHeight } = GM.core;
    const { chipPlayer } = GM.ui;
    const state = getState();
    const label = GM.sim.scoutingViewLabel || (p => (p.scouted ? `OVR ${p.overall} / PA ${p.pa}` : 'Unscouted'));
    const targets = [...state.draftClass, ...(state.worldProPlayers || [])];

    return `
      <div class="space-y-4">
        <div class="flex items-center justify-between">
          <h2 class="text-xl font-lexend font-bold text-white">Scouting Assignments & Reports</h2>
          <button onclick="GM.actions.runScoutTick()" class="px-3.5 py-2 rounded-xl bg-emerald-500 text-slate-950 font-bold text-xs">Run Scout Tick</button>
        </div>
        <div class="grid grid-cols-1 md:grid-cols-3 gap-3">
          ${state.scouts.map(sc => {
            const target = targets.find(p => p.id === sc.targetId);
            return `
            <div class="p-4 rounded-2xl bg-obs-panel border border-obs-border space-y-2">
              <div class="font-bold text-white text-sm">${sc.name}</div>
              <div class="text-xs text-slate-400">${sc.region} • Acc ${sc.accuracy}%</div>
              <div class="text-xs text-slate-300">${target ? `Watching ${target.name}` : 'No assignment'}</div>
              <div class="mt-2 h-2 rounded-full bg-obs-bg overflow-hidden"><div class="h-full bg-emerald-400" style="width:${sc.assignmentProgress || sc.progress || 0}%"></div></div>
              <select onchange="GM.actions.assignScout('${sc.id}', this.value)" class="w-full p-2 rounded-xl bg-obs-card border border-obs-border text-xs text-white">
                <option value="">Assign a prospect</option>
                ${targets.map(p => `<option value="${p.id}" ${sc.targetId === p.id ? 'selected' : ''}>${p.name} (${p.league})</option>`).join('')}
              </select>
            </div>
          `;
          }).join('')}
        </div>
        <div class="grid grid-cols-1 md:grid-cols-2 gap-3">
          ${state.draftClass.map(p => `
            <div class="p-3.5 rounded-2xl bg-obs-panel border border-obs-border flex items-center justify-between text-xs">
              <div>${chipPlayer(p)} <span class="text-slate-400 ml-1">${formatHeight(p.heightCm)} • Age ${p.age}</span></div>
              <span class="font-bold text-sky-300">${label(p)}</span>
            </div>
          `).join('')}
        </div>
        <div class="p-4 rounded-2xl bg-obs-panel border border-obs-border space-y-2">
          <h3 class="font-lexend font-bold text-sm text-white">Global Pros</h3>
          ${(state.worldProPlayers || []).map(p => `
            <div class="p-2.5 rounded-xl bg-obs-card border border-obs-border flex items-center justify-between text-xs">
              <div>${chipPlayer(p)} <span class="text-slate-400">${p.league}</span></div>
              <span class="font-bold text-sky-300">${label(p)}</span>
            </div>
          `).join('')}
        </div>
        <div class="p-4 rounded-2xl bg-obs-panel border border-obs-border space-y-2">
          <h3 class="font-lexend font-bold text-sm text-white">Filed Reports</h3>
          ${(state.scoutReports || []).slice(0, 8).map(r => `
            <div class="p-3 rounded-xl bg-obs-card border border-obs-border text-xs text-slate-300">${r.notes}</div>
          `).join('') || '<div class="text-xs text-slate-400">No reports yet. Assign a scout and advance the clock.</div>'}
        </div>
      </div>
    `;
  }

  GM.views.scouting = viewScouting;
})(window.GM = window.GM || {});
