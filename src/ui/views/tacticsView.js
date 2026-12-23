(function (GM) {
  'use strict';

  GM.views = GM.views || {};

  function viewTactics() {
    const { OFFENSE_SETS, DEF_SHELLS, BADGE_CATALOG } = GM.data;
    const { getUserTeam, getTeamPlayers, formatHeight } = GM.core;

    const ut = getUserTeam();
    const starters = getTeamPlayers(ut.id, 'NBA').sort((a, b) => b.overall - a.overall).slice(0, 5);

    return `
      <div class="space-y-5">
        <div class="p-5 rounded-2xl bg-obs-panel border border-obs-border space-y-4">
          <h2 class="text-xl font-lexend font-bold text-white">FM Tactics + 2K Strategy Board</h2>
          <div class="grid grid-cols-1 md:grid-cols-3 gap-4">
            <label class="space-y-1 text-xs">
              <span class="text-slate-400 font-semibold">Freelance / Offense</span>
              <select onchange="GM.actions.setTactic('offense', this.value)" class="w-full p-2.5 rounded-xl bg-obs-card border border-obs-border text-white">
                ${OFFENSE_SETS.map(s => `<option value="${s}" ${ut.tactics.offense === s ? 'selected' : ''}>${s}</option>`).join('')}
              </select>
            </label>
            <label class="space-y-1 text-xs">
              <span class="text-slate-400 font-semibold">Defensive Shell</span>
              <select onchange="GM.actions.setTactic('defense', this.value)" class="w-full p-2.5 rounded-xl bg-obs-card border border-obs-border text-white">
                ${DEF_SHELLS.map(s => `<option value="${s}" ${ut.tactics.defense === s ? 'selected' : ''}>${s}</option>`).join('')}
              </select>
            </label>
            <label class="space-y-1 text-xs">
              <span id="tactics-pace-label" class="text-slate-400 font-semibold">Tempo / Pace (${ut.tactics.pace})</span>
              <input type="range" min="90" max="112" value="${ut.tactics.pace}" oninput="GM.actions.setPace(this.value, false)" onchange="GM.actions.setPace(this.value, true)" class="w-full accent-emerald-400 mt-2" />
            </label>
          </div>
        </div>

        <div class="grid grid-cols-1 lg:grid-cols-2 gap-4">
          <div class="p-4 rounded-2xl bg-obs-panel border border-obs-border space-y-2">
            <h3 class="font-lexend font-bold text-sm text-white">Projected Starting 5 & Matchup Height</h3>
            ${starters.map(p => `
              <div class="flex items-center justify-between p-3 rounded-xl bg-obs-card border border-obs-border text-xs">
                <div><span class="font-bold text-white">${p.name}</span> <span class="text-slate-400">(${p.pos}) • ${formatHeight(p.heightCm)}</span></div>
                <span class="font-bold text-emerald-300">OVR ${Math.round(p.overall)}</span>
              </div>
            `).join('')}
          </div>

          <div class="p-4 rounded-2xl bg-obs-panel border border-obs-border space-y-2">
            <h3 class="font-lexend font-bold text-sm text-white">2K Badge Coachability Rules</h3>
            <p class="text-xs text-slate-400">Badges unlock and upgrade based on attribute thresholds, height eligibility, and Badge Tokens earned from training & performance.</p>
            <div class="grid grid-cols-1 sm:grid-cols-2 gap-2">
              ${BADGE_CATALOG.map(b => `
                <div class="p-2.5 rounded-xl bg-obs-card border border-obs-border text-xs flex items-center justify-between">
                  <div><div class="font-semibold text-white">${b.label}</div><div class="text-[10px] text-slate-400">${b.cat} • Min ${b.minAttr}</div></div>
                  <span class="text-[10px] text-amber-300 font-semibold">${b.minHeightCm ? `${formatHeight(b.minHeightCm)}+` : 'Any Ht'}</span>
                </div>
              `).join('')}
            </div>
          </div>
        </div>
      </div>
    `;
  }

  GM.views.tactics = viewTactics;
})(window.GM = window.GM || {});
