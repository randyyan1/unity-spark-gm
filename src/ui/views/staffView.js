(function (GM) {
  'use strict';

  GM.views = GM.views || {};

  function viewStaff() {
    const { getUserTeam, computeTeamChemistry } = GM.core;
    const ut = getUserTeam();
    const chem = computeTeamChemistry(ut);

    return `
      <div class="space-y-4">
        <h2 class="text-xl font-lexend font-bold text-white">Staff & Chemistry (${chem.chemistry}%)</h2>
        <div class="grid grid-cols-1 md:grid-cols-3 gap-3">
          <div class="p-4 rounded-2xl bg-obs-panel border border-obs-border"><div class="text-xs text-slate-400">Head Coach</div><div class="font-bold text-white mt-1">${ut.staff.headCoach.name}</div><div class="text-xs text-emerald-300">Rating ${ut.staff.headCoach.rating}</div></div>
          <div class="p-4 rounded-2xl bg-obs-panel border border-obs-border"><div class="text-xs text-slate-400">Head Trainer</div><div class="font-bold text-white mt-1">${ut.staff.trainer.name}</div><div class="text-xs text-sky-300">Rating ${ut.staff.trainer.rating}</div></div>
          <div class="p-4 rounded-2xl bg-obs-panel border border-obs-border"><div class="text-xs text-slate-400">Lead Scout</div><div class="font-bold text-white mt-1">${ut.staff.scoutLead.name}</div><div class="text-xs text-amber-300">Rating ${ut.staff.scoutLead.rating}</div></div>
        </div>
      </div>
    `;
  }

  GM.views.staff = viewStaff;
})(window.GM = window.GM || {});
