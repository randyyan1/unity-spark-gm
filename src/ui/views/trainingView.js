(function (GM) {
  'use strict';

  GM.views = GM.views || {};

  function viewTraining() {
    const { BADGE_TIERS } = GM.data;
    const { getUserTeam, getTeamPlayers, formatHeight } = GM.core;

    const ut = getUserTeam();
    const roster = getTeamPlayers(ut.id);
    const injured = roster.filter(p => p.injury);
    const focuses = ['Balanced', 'Shooting', 'Playmaking', 'Defense', 'Conditioning'];

    return `
      <div class="space-y-5">
        <div class="p-4 rounded-2xl bg-obs-panel border border-obs-border space-y-3">
          <h2 class="text-xl font-lexend font-bold text-white">Weekly Training & Coachable 2K Badges</h2>
          <div class="overflow-x-auto">
            <table class="w-full text-left text-xs">
              <thead>
                <tr class="border-b border-obs-border text-slate-400">
                  <th class="py-2 pr-3">Player</th>
                  <th class="py-2 pr-3">Height</th>
                  <th class="py-2 pr-3">Focus</th>
                  <th class="py-2 pr-3">Badges</th>
                  <th class="py-2">Tokens</th>
                </tr>
              </thead>
              <tbody class="divide-y divide-obs-border/60">
                ${roster.map(p => `
                  <tr>
                    <td class="py-2.5 pr-3 font-semibold text-white">${p.name} <span class="text-slate-400">(${p.league})</span></td>
                    <td class="py-2.5 pr-3 text-slate-300">${formatHeight(p.heightCm)}</td>
                    <td class="py-2.5 pr-3">
                      <select onchange="GM.actions.setTrainingFocus('${p.id}', this.value)" class="px-2 py-1 rounded-lg bg-obs-card border border-obs-border text-white">
                        ${focuses.map(f => `<option value="${f}" ${p.trainingFocus === f ? 'selected' : ''}>${f}</option>`).join('')}
                      </select>
                    </td>
                    <td class="py-2.5 pr-3 text-amber-300">${(p.badges || []).map(b => `${b.id.split('_')[0]}:${BADGE_TIERS[b.tier]}`).join(', ')}</td>
                    <td class="py-2.5">
                      <button onclick="GM.actions.upgradePlayerBadge('${p.id}')" ${(p.badgeTokens || 0) > 0 ? '' : 'disabled'} class="px-2.5 py-1 rounded text-[10px] font-bold ${(p.badgeTokens || 0) > 0 ? 'bg-emerald-500 text-slate-950' : 'bg-obs-bg text-slate-600'}">Upgrade (${p.badgeTokens || 0})</button>
                    </td>
                  </tr>
                `).join('')}
              </tbody>
            </table>
          </div>
        </div>

        <div class="p-4 rounded-2xl bg-obs-panel border border-obs-border space-y-2">
          <h3 class="font-lexend font-bold text-sm text-white">Active Injury & Load Ledger (${injured.length})</h3>
          ${injured.map(p => `
            <div class="p-3 rounded-xl bg-obs-card border border-obs-border flex items-center justify-between text-xs">
              <div><span class="font-bold text-white">${p.name}</span> <span class="text-slate-400">• ${formatHeight(p.heightCm)}</span></div>
              <span class="text-rose-300 font-semibold">${p.injury.name} — ${p.injury.daysLeft} days left</span>
            </div>
          `).join('') || '<div class="text-xs text-slate-400">No active injuries on your NBA or G League roster.</div>'}
        </div>
      </div>
    `;
  }

  GM.views.training = viewTraining;
})(window.GM = window.GM || {});
