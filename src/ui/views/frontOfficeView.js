(function (GM) {
  'use strict';

  GM.views = GM.views || {};

  function viewFrontOffice() {
    const { getState, getUserTeam, getTeam, getTeamPlayers } = GM.core;

    const state = getState();
    const ut = getUserTeam();
    const rawPartner = getTeam(state.trade.partnerId);
    const partner = (rawPartner && rawPartner.id !== ut.id) ? rawPartner : state.teams.find(t => t.id !== ut.id);
    const myRoster = getTeamPlayers(ut.id, 'NBA');
    const theirRoster = getTeamPlayers(partner.id, 'NBA');

    return `
      <div class="space-y-4">
        <div class="flex flex-wrap items-center justify-between gap-3">
          <h2 class="text-xl font-lexend font-bold text-white">Front Office & Trades</h2>
          <select onchange="GM.actions.setTradePartner(this.value)" class="px-3 py-2 rounded-xl bg-obs-panel border border-obs-border text-xs text-white">
            ${state.teams.filter(t => t.id !== ut.id).map(t => `<option value="${t.id}" ${t.id === partner.id ? 'selected' : ''}>Trade with ${t.name}</option>`).join('')}
          </select>
        </div>

        <div class="grid grid-cols-1 md:grid-cols-2 gap-4">
          <div class="p-4 rounded-2xl bg-obs-panel border border-obs-border space-y-2">
            <h3 class="font-bold text-sm text-emerald-300">${ut.name} Outgoing</h3>
            ${myRoster.map(p => {
              const active = state.trade.outIds.includes(p.id);
              return `<button onclick="GM.actions.toggleTradePick('out', '${p.id}')" class="w-full flex items-center justify-between p-2.5 rounded-xl border text-xs ${active ? 'bg-emerald-500/20 border-emerald-400 text-white' : 'bg-obs-card border-obs-border text-slate-300'}"><span>${p.name} (${p.pos})</span><span>OVR ${p.overall} • $${p.salary}M</span></button>`;
            }).join('')}
          </div>
          <div class="p-4 rounded-2xl bg-obs-panel border border-obs-border space-y-2">
            <h3 class="font-bold text-sm text-sky-300">${partner.name} Incoming</h3>
            ${theirRoster.map(p => {
              const active = state.trade.inIds.includes(p.id);
              return `<button onclick="GM.actions.toggleTradePick('in', '${p.id}')" class="w-full flex items-center justify-between p-2.5 rounded-xl border text-xs ${active ? 'bg-sky-500/20 border-sky-400 text-white' : 'bg-obs-card border-obs-border text-slate-300'}"><span>${p.name} (${p.pos})</span><span>OVR ${p.overall} • $${p.salary}M</span></button>`;
            }).join('')}
          </div>
        </div>

        <div class="flex justify-end">
          <button onclick="GM.actions.executeTrade()" class="px-5 py-2.5 rounded-xl bg-emerald-500 hover:bg-emerald-400 text-slate-950 font-bold text-sm">Propose & Execute Trade</button>
        </div>
      </div>
    `;
  }

  GM.views.frontoffice = viewFrontOffice;
})(window.GM = window.GM || {});
