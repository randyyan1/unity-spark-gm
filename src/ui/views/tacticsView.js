(function (GM) {
  'use strict';

  GM.views = GM.views || {};

  function viewTactics() {
    const { OFFENSE_SETS, DEF_SHELLS, BADGE_CATALOG, CRASH_BOARDS, THREE_VOLUME, DEF_INTENSITY } = GM.data;
    const { getUserTeam, getTeamPlayers, formatHeight } = GM.core;

    const ut = getUserTeam();
    const roster = getTeamPlayers(ut.id, 'NBA').sort((a, b) => b.overall - a.overall);
    const starters = roster.slice(0, 5);
    const tab = GM.core.getState().ui.tacTab || 'plan';
    const tabBar = GM.ui.tabs('tacTab', tab, [['plan', 'Tactics & Rotation'], ['opponent', 'Next Opponent']]);
    if (tab === 'opponent') return GM.ui.page('Tactics & 2K', '', tabBar, GM.tabs.nextOpponent(GM.core.getState()));
    const plan = ut.tactics.matchPlan || GM.core.defaultMatchPlan();
    const rotation = (ut.tactics.rotation && ut.tactics.rotation.length)
      ? ut.tactics.rotation
      : roster.map((p, idx) => ({ playerId: p.id, minutes: idx < 5 ? 32 : idx < 9 ? 20 : 0 }));
    const minuteTotal = rotation.reduce((sum, row) => sum + (Number(row.minutes) || 0), 0);

    const known = side => Math.round(ut.tactics.familiarity[side][ut.tactics[side]]);
    const knownBar = side => `<span class="block space-y-1 pt-1"><span class="text-slate-400">Squad knows it ${known(side)}%</span>${GM.ui.meter(known(side))}</span>`;

    return `
      <div class="space-y-5">
        <div class="p-5 rounded-2xl bg-obs-panel border border-obs-border space-y-4">
          <div class="flex flex-wrap items-center justify-between gap-3"><h2 class="text-xl font-lexend font-bold text-white">Tactics, Rotation & Match Plan</h2>${tabBar}</div>
          <div class="grid grid-cols-1 md:grid-cols-3 gap-4">
            <label class="space-y-1 text-xs">
              <span class="text-slate-400 font-semibold">Freelance / Offense</span>
              <select onchange="GM.actions.setTactic('offense', this.value)" class="w-full p-2.5 rounded-xl bg-obs-card border border-obs-border text-white">
                ${OFFENSE_SETS.map(s => `<option value="${s}" ${ut.tactics.offense === s ? 'selected' : ''}>${s}</option>`).join('')}
              </select>
              ${knownBar('offense')}
            </label>
            <label class="space-y-1 text-xs">
              <span class="text-slate-400 font-semibold">Defensive Shell</span>
              <select onchange="GM.actions.setTactic('defense', this.value)" class="w-full p-2.5 rounded-xl bg-obs-card border border-obs-border text-white">
                ${DEF_SHELLS.map(s => `<option value="${s}" ${ut.tactics.defense === s ? 'selected' : ''}>${s}</option>`).join('')}
              </select>
              ${knownBar('defense')}
            </label>
            <label class="space-y-1 text-xs">
              <span id="tactics-pace-label" class="text-slate-400 font-semibold">Tempo / Pace (${ut.tactics.pace})</span>
              <input type="range" min="90" max="112" value="${ut.tactics.pace}" oninput="GM.actions.setPace(this.value, false)" onchange="GM.actions.setPace(this.value, true)" class="w-full accent-emerald-400 mt-2" />
            </label>
          </div>
        </div>

        <div class="p-4 rounded-2xl bg-obs-panel border border-obs-border space-y-3">
          <h3 class="font-lexend font-bold text-sm text-white">Match Plan</h3>
          <div class="grid grid-cols-1 md:grid-cols-4 gap-3">
            <label class="space-y-1 text-xs">
              <span class="text-slate-400 font-semibold">Crash Boards</span>
              <select onchange="GM.actions.setMatchPlan('crashBoards', this.value)" class="w-full p-2.5 rounded-xl bg-obs-card border border-obs-border text-white">
                ${CRASH_BOARDS.map(s => `<option value="${s}" ${plan.crashBoards === s ? 'selected' : ''}>${s}</option>`).join('')}
              </select>
            </label>
            <label class="space-y-1 text-xs">
              <span class="text-slate-400 font-semibold">Three-Point Volume</span>
              <select onchange="GM.actions.setMatchPlan('threeVolume', this.value)" class="w-full p-2.5 rounded-xl bg-obs-card border border-obs-border text-white">
                ${THREE_VOLUME.map(s => `<option value="${s}" ${plan.threeVolume === s ? 'selected' : ''}>${s}</option>`).join('')}
              </select>
            </label>
            <label class="space-y-1 text-xs">
              <span class="text-slate-400 font-semibold">Defensive Intensity</span>
              <select onchange="GM.actions.setMatchPlan('defIntensity', this.value)" class="w-full p-2.5 rounded-xl bg-obs-card border border-obs-border text-white">
                ${DEF_INTENSITY.map(s => `<option value="${s}" ${plan.defIntensity === s ? 'selected' : ''}>${s}</option>`).join('')}
              </select>
            </label>
            <label class="space-y-1 text-xs flex flex-col justify-end">
              <span class="text-slate-400 font-semibold">Rest Stars</span>
              <button onclick="GM.actions.setMatchPlan('restStars', ${plan.restStars ? 'false' : 'true'})" class="px-3 py-2 rounded-xl text-xs font-bold ${plan.restStars ? 'bg-emerald-500 text-slate-950' : 'bg-obs-card border border-obs-border text-slate-200'}">${plan.restStars ? 'Resting stars' : 'Full star minutes'}</button>
            </label>
          </div>
        </div>

        <div class="p-4 rounded-2xl bg-obs-panel border border-obs-border space-y-2">
          <div class="flex items-center justify-between">
            <h3 class="font-lexend font-bold text-sm text-white">Rotation Minutes</h3>
            <span class="text-xs ${minuteTotal === 240 ? 'text-emerald-300' : 'text-amber-300'} font-bold">${minuteTotal} / 240</span>
          </div>
          <p class="text-xs text-slate-400">The sim weights team strength and box scores by these minutes. Injured players sit automatically.</p>
          ${roster.map(p => {
            const row = rotation.find(r => r.playerId === p.id) || { minutes: 0 };
            return `
              <div class="flex items-center justify-between gap-3 p-2.5 rounded-xl bg-obs-card border border-obs-border text-xs">
                <div><span class="font-bold text-white">${p.name}</span> <span class="text-slate-400">${p.pos} • Fit ${Math.round(p.fitness || 90)} • Form ${Math.round(p.form || 74)}</span></div>
                <input type="number" min="0" max="42" value="${row.minutes || 0}" onchange="GM.actions.setRotationMinutes('${p.id}', this.value)" class="w-20 px-2 py-1 rounded-lg bg-obs-bg border border-obs-border text-white" />
              </div>
            `;
          }).join('')}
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
