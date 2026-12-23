(function (GM) {
  'use strict';

  GM.views = GM.views || {};

  function viewCompetitions() {
    const { FIBA_TOURNAMENTS } = GM.data;
    const { getState } = GM.core;
    const { chipGLeague } = GM.ui;

    const state = getState();
    const tab = state.ui.compTab || 'nba';
    const standings = [...state.teams].sort(
      (a, b) => (b.w - a.w) || ((b.ptsFor - b.ptsAgainst) - (a.ptsFor - a.ptsAgainst))
    );

    return `
      <div class="space-y-5">
        <div class="flex flex-wrap items-center justify-between gap-3">
          <h2 class="text-xl font-lexend font-bold text-white">Competitions & FIBA</h2>
          <div class="flex gap-2">
            <button onclick="GM.actions.setCompTab('nba')" class="px-3.5 py-1.5 rounded-xl text-xs font-bold ${tab === 'nba' ? 'bg-emerald-500 text-slate-950' : 'bg-obs-panel border border-obs-border text-slate-300'}">NBA Standings</button>
            <button onclick="GM.actions.setCompTab('international')" class="px-3.5 py-1.5 rounded-xl text-xs font-bold ${tab === 'international' ? 'bg-emerald-500 text-slate-950' : 'bg-obs-panel border border-obs-border text-slate-300'}">FIBA & U19</button>
          </div>
        </div>

        ${tab === 'nba' ? `
          <div class="rounded-2xl bg-obs-panel border border-obs-border overflow-hidden">
            <table class="w-full text-left text-xs">
              <thead class="bg-obs-card text-slate-400">
                <tr><th class="p-3">#</th><th class="p-3">Team</th><th class="p-3">W</th><th class="p-3">L</th><th class="p-3">Affiliate</th></tr>
              </thead>
              <tbody class="divide-y divide-obs-border/60">
                ${standings.map((t, i) => `
                  <tr>
                    <td class="p-3 text-slate-400">${i + 1}</td>
                    <td class="p-3 font-bold text-white"><button onclick="GM.actions.openTeamPage('${t.id}')" class="hover:text-emerald-300">${t.name}</button></td>
                    <td class="p-3 text-emerald-300 font-bold">${t.w}</td>
                    <td class="p-3 text-rose-300">${t.l}</td>
                    <td class="p-3">${chipGLeague(t)}</td>
                  </tr>
                `).join('')}
              </tbody>
            </table>
          </div>
        ` : `
          <div class="grid grid-cols-1 md:grid-cols-2 gap-3">
            ${FIBA_TOURNAMENTS.map(tr => {
              const done = !!state.tournamentAwards[`${state.season}:${tr.id}`];
              return `
                <div class="p-4 rounded-2xl bg-obs-panel border border-obs-border flex items-center justify-between gap-3">
                  <div><div class="font-bold text-white">${tr.name}</div><div class="text-xs text-slate-400">Host: ${tr.host} • Bracket: ${tr.id.includes('u19') ? 'U19' : 'Senior'}</div></div>
                  <button onclick="GM.actions.simulateFIBA('${tr.id}')" class="px-3.5 py-2 rounded-xl text-xs font-bold ${done ? 'bg-obs-card text-slate-400' : 'bg-amber-400 hover:bg-amber-300 text-slate-950'}">${done ? 'Completed' : 'Simulate'}</button>
                </div>
              `;
            }).join('')}
          </div>
          <div class="p-4 rounded-2xl bg-obs-panel border border-obs-border space-y-2">
            <h3 class="font-lexend font-bold text-sm text-white">Tournament History</h3>
            ${state.fibaHistory.map(h => `<div class="text-xs text-slate-300 p-2.5 rounded-xl bg-obs-card border border-obs-border">${h.name}: Gold ${h.gold} • Silver ${h.silver} • Bronze ${h.bronze} • MVP ${h.mvp}</div>`).join('') || '<div class="text-xs text-slate-400">No tournaments simulated yet.</div>'}
          </div>
        `}
      </div>
    `;
  }

  GM.views.competitions = viewCompetitions;
})(window.GM = window.GM || {});
