(function (GM) {
  'use strict';

  GM.views = GM.views || {};

  function viewHome() {
    const { OWNER_ARCHETYPES, CBA } = GM.data;
    const { getState, getUserTeam, getTeamPlayers, getTeamPayroll, computeTeamChemistry, avg } = GM.core;
    const { chipGLeague, chipComp, chipPromise } = GM.ui;

    const state = getState();
    const sub = state.ui.homeSub || 'overview';
    const ut = getUserTeam();
    const players = getTeamPlayers(ut.id, 'NBA');
    const chem = computeTeamChemistry(ut, players);
    const next = GM.sim.nextUserFixture ? GM.sim.nextUserFixture(state) : null;
    const outlook = GM.neural && GM.neural.userOutlook ? GM.neural.userOutlook() : null;
    const cash = ut.finances?.cash;
    const room = GM.sim.getWageRoom ? GM.sim.getWageRoom(ut.id) : 0;
    const owner = OWNER_ARCHETYPES[ut.ownerType] || OWNER_ARCHETYPES.balanced;
    const teamOvr = avg(
      players
        .sort((a, b) => b.overall - a.overall)
        .slice(0, 8)
        .map(p => p.overall)
    );

    const subBar = `
      <div class="flex flex-wrap gap-2 mb-4">
        ${[['overview', 'Overview'], ['mail', 'Mail'], ['socials', 'Socials']].map(([k, lbl]) => `
          <button onclick="GM.actions.setHomeSub('${k}')" class="px-3.5 py-1.5 rounded-xl text-xs font-bold border transition ${sub === k ? 'bg-emerald-500 text-slate-950 border-emerald-400' : 'bg-obs-panel text-slate-300 border-obs-border hover:bg-obs-card'}">${lbl}</button>
        `).join('')}
      </div>
    `;

    if (sub === 'mail') {
      state.ui.socialFilter = 'mail';
      return subBar + GM.views.socials();
    }
    if (sub === 'socials') {
      state.ui.socialFilter = 'fan';
      return subBar + GM.views.socials();
    }

    return subBar + `
      <div class="space-y-5">
        <div class="p-5 rounded-2xl bg-gradient-to-r from-obs-panel via-obs-card to-obs-panel border border-obs-border flex flex-wrap items-center justify-between gap-4">
          <div>
            <div class="text-xs uppercase tracking-wider text-emerald-400 font-semibold">${owner.label} • Prestige ${ut.prestige}</div>
            <h2 class="text-2xl font-lexend font-bold text-white">${ut.name} Front Office</h2>
            <div class="text-xs text-slate-400 mt-1 flex flex-wrap items-center gap-2">
              <span>Affiliate: ${chipGLeague(ut)}</span>
              <span>• ${chipComp('NBA Standings', 'nba')}</span>
              <span>• ${chipComp('FIBA 2027', 'international')}</span>
            </div>
          </div>
          <div class="flex flex-wrap gap-2">
            <button onclick="GM.actions.openLiveMatchModal()" class="px-3.5 py-2 rounded-xl bg-sky-500 hover:bg-sky-400 text-slate-950 font-bold text-xs">Play Live 2D Match</button>
            <button onclick="GM.actions.advanceDay()" class="px-3.5 py-2 rounded-xl bg-emerald-500 hover:bg-emerald-400 text-slate-950 font-bold text-xs">Advance 1 Day</button>
            <button onclick="GM.actions.openPressConference()" class="px-3.5 py-2 rounded-xl bg-obs-bg hover:bg-obs-border border border-obs-border text-white font-semibold text-xs">${state.press && state.press.pending ? 'Press Room (media waiting)' : 'Press Room'}</button>
          </div>
        </div>

        <div class="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-3">
          <div class="p-4 rounded-2xl bg-obs-panel border border-obs-border">
            <div class="text-2xl font-extrabold text-white">${(teamOvr + chem.courtOvrBonus).toFixed(1)}</div>
            <div class="text-[11px] text-slate-400">EFFECTIVE OVR (${chem.courtOvrBonus >= 0 ? '+' : ''}${chem.courtOvrBonus})</div>
          </div>
          <div class="p-4 rounded-2xl bg-obs-panel border border-obs-border">
            <div class="text-2xl font-extrabold text-amber-300">${ut.ownerPatience}%</div>
            <div class="text-[11px] text-slate-400">Owner Patience</div>
          </div>
          <div class="p-4 rounded-2xl bg-obs-panel border border-obs-border">
            <div class="text-2xl font-extrabold text-emerald-400">${chem.chemistry}%</div>
            <div class="text-[11px] text-slate-400">Chemistry (${chem.devSpeedMult}x)</div>
          </div>
          <div class="p-4 rounded-2xl bg-obs-panel border border-obs-border">
            <div class="text-2xl font-extrabold text-sky-300">${state.fanApproval}%</div>
            <div class="text-[11px] text-slate-400">Fan Approval</div>
          </div>
          <div class="p-4 rounded-2xl bg-obs-panel border border-obs-border">
            <div class="text-2xl font-extrabold text-white">$${getTeamPayroll(ut.id)}M</div>
            <div class="text-[11px] text-slate-400">Payroll / $${CBA.LUXURY_TAX}M</div>
          </div>
        </div>

        <div class="grid grid-cols-1 md:grid-cols-3 gap-3">
          <div class="p-4 rounded-2xl bg-obs-panel border border-obs-border">
            <div class="text-xs text-slate-400">Job Security</div>
            <div class="text-lg font-bold text-amber-300">${ut.ownerPatience}%</div>
            <div class="text-[11px] text-slate-400">${(state.board?.objectives || []).map(o => o.title).slice(0, 2).join(' • ')}</div>
          </div>
          <div class="p-4 rounded-2xl bg-obs-panel border border-obs-border">
            <div class="text-xs text-slate-400">Next Fixture</div>
            <div class="text-lg font-bold text-white">${next ? `${GM.core.getTeam(next.homeId).short} vs ${GM.core.getTeam(next.awayId).short}` : 'See calendar'}</div>
            ${outlook ? `<div class="text-[11px] text-slate-400">${outlook.source === 'neural'
              ? `Win chance ${Math.round(outlook.win * 100)}% • learned from ${outlook.games} games`
              : `Win chance ${Math.round(outlook.win * 100)}% • home-court average, still learning`}</div>` : ''}
            <button onclick="GM.actions.setNav('calendar')" class="text-[11px] text-sky-400 font-semibold">Open Calendar →</button>
          </div>
          <div class="p-4 rounded-2xl bg-obs-panel border border-obs-border">
            <div class="text-xs text-slate-400">Cash / Wage Room</div>
            <div class="text-lg font-bold text-emerald-300">$${cash == null ? '—' : cash}M • $${room}M</div>
            <button onclick="GM.actions.setFoTab('finance'); GM.actions.setNav('frontoffice')" class="text-[11px] text-sky-400 font-semibold">Open Finances →</button>
          </div>
        </div>

        <div class="grid grid-cols-1 lg:grid-cols-2 gap-4">
          <div class="p-4 rounded-2xl bg-obs-panel border border-obs-border space-y-3">
            <div class="flex items-center justify-between">
              <h3 class="font-lexend font-bold text-sm text-white">Active Promises</h3>
              ${chipPromise('Open Hub →')}
            </div>
            ${state.promises.slice(0, 3).map(pr => `
              <div class="p-3 rounded-xl bg-obs-card border border-obs-border flex items-center justify-between text-xs">
                <span class="font-semibold text-white">${pr.title} (${pr.current}/${pr.target})</span>
                <span class="px-2 py-0.5 rounded bg-emerald-500/15 text-emerald-300 font-bold">${pr.status}</span>
              </div>
            `).join('') || '<div class="text-xs text-slate-400">No active promises.</div>'}
          </div>

          <div class="p-4 rounded-2xl bg-obs-panel border border-obs-border space-y-3">
            <div class="flex items-center justify-between">
              <h3 class="font-lexend font-bold text-sm text-white">Recent Social Buzz & Mail</h3>
              <button onclick="GM.actions.setNav('inbox')" class="text-xs font-semibold text-sky-400 hover:text-sky-300">Open Inbox →</button>
            </div>
            ${(state.inbox || []).slice(0, 2).map(s => `
              <div class="p-3 rounded-xl bg-obs-card border border-obs-border text-xs space-y-1">
                <div class="flex items-center justify-between">
                  <span class="font-bold text-white">${s.title || 'Inbox'}</span>
                  <span class="px-2 py-0.5 rounded bg-obs-bg text-amber-300 text-[10px] font-bold">${s.category || 'board'}</span>
                </div>
                <div class="text-slate-300">${s.body}</div>
              </div>
            `).join('')}
            ${state.socials.slice(0, 2).map(s => `
              <div class="p-3 rounded-xl bg-obs-card border border-obs-border text-xs space-y-1">
                <div class="flex items-center justify-between">
                  <span class="font-bold text-white">${s.author}</span>
                  <span class="px-2 py-0.5 rounded bg-obs-bg text-amber-300 text-[10px] font-bold">${s.tag || 'INFO'}</span>
                </div>
                <div class="text-slate-300">${s.body}</div>
              </div>
            `).join('')}
          </div>
        </div>
      </div>
    `;
  }

  GM.views.home = viewHome;
})(window.GM = window.GM || {});
