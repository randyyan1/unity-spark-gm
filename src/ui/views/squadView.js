(function (GM) {
  'use strict';

  GM.views = GM.views || {};

  function viewSquad() {
    const { getState, getUserTeam, getTeamPlayers, formatHeight } = GM.core;
    const { chipPlayer, chipGLeague } = GM.ui;

    const state = getState();
    const ut = getUserTeam();
    const tab = state.ui.squadTab || 'nba';
    const roster = getTeamPlayers(ut.id, tab === 'nba' ? 'NBA' : 'GLEAGUE').sort((a, b) => b.overall - a.overall);

    return `
      <div class="space-y-4">
        <div class="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 class="text-xl font-lexend font-bold text-white">Squad & G League</h2>
            <p class="text-xs text-slate-400">${ut.name} • Affiliate: ${chipGLeague(ut)}</p>
          </div>
          <div class="flex gap-2">
            <button onclick="GM.actions.setSquadTab('nba')" class="px-3.5 py-1.5 rounded-xl text-xs font-bold ${tab === 'nba' ? 'bg-emerald-500 text-slate-950' : 'bg-obs-panel border border-obs-border text-slate-300'}">NBA Roster</button>
            <button onclick="GM.actions.setSquadTab('gleague')" class="px-3.5 py-1.5 rounded-xl text-xs font-bold ${tab === 'gleague' ? 'bg-emerald-500 text-slate-950' : 'bg-obs-panel border border-obs-border text-slate-300'}">G League (${ut.gw}-${ut.gl})</button>
          </div>
        </div>
        <div class="grid grid-cols-1 md:grid-cols-2 gap-3">
          ${roster.map(p => `
            <div class="p-4 rounded-2xl bg-obs-panel border border-obs-border flex items-center justify-between gap-3">
              <div class="space-y-1">
                <div class="flex items-center gap-2">${chipPlayer(p)} <span class="text-xs text-slate-400">${formatHeight(p.heightCm)}</span></div>
                <div class="text-[11px] text-slate-400">Age ${Math.floor(p.age)} • ${p.archetype} • $${p.salary}M • ${p.contractYears || 0}y • ${GM.sim.perGame(p).pts.toFixed(1)} pts, ${GM.sim.perGame(p).reb.toFixed(1)} reb, ${GM.sim.perGame(p).ast.toFixed(1)} ast</div>
                <div class="flex flex-wrap gap-1.5">${p.squadRole ? GM.ui.tag(GM.data.SQUAD_ROLES[p.squadRole].label) : ''}${GM.ui.moodTag(p)}${p.tradeListed ? GM.ui.tag('Trade block', 'warn') : ''}</div>
                <div class="text-[11px] text-slate-400">Morale ${Math.round(p.morale || 75)} • Form ${Math.round(p.form || 74)} • Fitness ${Math.round(p.fitness || 90)}</div>
                ${p.injury ? `<div class="text-[11px] text-rose-400 font-semibold">Injured: ${p.injury.name} (${p.injury.daysLeft}d)</div>` : ''}
              </div>
              <div class="flex flex-col items-end gap-2">
                <span class="px-2.5 py-1 rounded-lg bg-emerald-500/15 text-emerald-300 font-extrabold text-sm">${Math.round(p.overall)}</span>
                <button onclick="GM.actions.toggleLeagueAssign('${p.id}')" class="px-2.5 py-1 rounded-lg bg-obs-card hover:bg-obs-border border border-obs-border text-[11px] font-semibold text-slate-200">
                  ${p.league === 'NBA' ? 'Assign G League' : 'Call Up NBA'}
                </button>
              </div>
            </div>
          `).join('')}
        </div>
      </div>
    `;
  }

  GM.views.squad = viewSquad;
})(window.GM = window.GM || {});
