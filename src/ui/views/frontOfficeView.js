(function (GM) {
  'use strict';

  GM.views = GM.views || {};

  function tradePane(state, ut, partner) {
    const { getTeamPlayers } = GM.core;
    const myRoster = getTeamPlayers(ut.id, 'NBA');
    const theirRoster = getTeamPlayers(partner.id, 'NBA');
    return `
      <div class="flex flex-wrap items-center justify-between gap-3">
        <h3 class="font-lexend font-bold text-sm text-white">Trade Desk</h3>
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
          ${GM.ui.pickButtons(state, ut.id, 'out')}
        </div>
        <div class="p-4 rounded-2xl bg-obs-panel border border-obs-border space-y-2">
          <h3 class="font-bold text-sm text-sky-300">${partner.name} Incoming</h3>
          ${theirRoster.map(p => {
            const active = state.trade.inIds.includes(p.id);
            return `<button onclick="GM.actions.toggleTradePick('in', '${p.id}')" class="w-full flex items-center justify-between p-2.5 rounded-xl border text-xs ${active ? 'bg-sky-500/20 border-sky-400 text-white' : 'bg-obs-card border-obs-border text-slate-300'}"><span>${p.name} (${p.pos})</span><span>OVR ${p.overall} • $${p.salary}M</span></button>`;
          }).join('')}
          ${GM.ui.pickButtons(state, partner.id, 'in')}
        </div>
      </div>
      ${tradeVerdict(state, partner)}
    `;
  }

  function tradeVerdict(state, partner) {
    const { card, button, tag } = GM.ui;
    const { outIds, inIds } = state.trade;
    if (!outIds.length || !inIds.length) return card('Their view', '<p class="text-xs text-slate-400">Pick at least one player or draft pick on each side to hear what they think.</p>');
    const v = GM.sim.evaluateTrade(partner.id, outIds, inIds);
    const tone = v.ok ? 'good' : v.interest === 'Close' ? 'warn' : 'bad';
    return card(`${partner.short}'s view`, `
      ${v.problems.map(p => `<p class="text-xs text-rose-300">${p}</p>`).join('')}
      ${v.problems.length ? '' : `<p class="text-xs text-slate-400">${partner.name} are ${partner.windowState.toLowerCase()} and judge players by talent, age, contract and need.</p>`}
      <div class="flex flex-wrap justify-end gap-2">
        ${v.ok || v.problems.length ? '' : button('What would it take?', 'GM.actions.askWhatItTakes()')}
        ${button('Propose trade', 'GM.actions.executeTrade()', 'primary', v.problems.length > 0)}
      </div>
    `, tag(v.interest, tone));
  }

  function financePane(ut) {
    const { getTeamPayroll } = GM.core;
    const fin = ut.finances || { cash: 0, wageBudget: 0, incomeYtd: 0, expenseYtd: 0, ledger: [] };
    const room = GM.sim.getWageRoom ? GM.sim.getWageRoom(ut.id) : 0;
    return `
      <div class="grid grid-cols-2 lg:grid-cols-4 gap-3">
        <div class="p-4 rounded-2xl bg-obs-panel border border-obs-border"><div class="text-2xl font-extrabold text-white">$${fin.cash}M</div><div class="text-[11px] text-slate-400">Operating cash</div></div>
        <div class="p-4 rounded-2xl bg-obs-panel border border-obs-border"><div class="text-2xl font-extrabold text-emerald-300">$${getTeamPayroll(ut.id)}M</div><div class="text-[11px] text-slate-400">NBA payroll</div></div>
        <div class="p-4 rounded-2xl bg-obs-panel border border-obs-border"><div class="text-2xl font-extrabold text-sky-300">$${fin.wageBudget}M</div><div class="text-[11px] text-slate-400">Wage budget</div></div>
        <div class="p-4 rounded-2xl bg-obs-panel border border-obs-border"><div class="text-2xl font-extrabold text-amber-300">$${room}M</div><div class="text-[11px] text-slate-400">Wage room</div></div>
      </div>
      <div class="p-4 rounded-2xl bg-obs-panel border border-obs-border text-xs text-slate-300">Season income $${fin.incomeYtd}M • Season costs $${fin.expenseYtd}M. Home dates pay the gate. Wages and tax come out after games.</div>
      <div class="p-4 rounded-2xl bg-obs-panel border border-obs-border space-y-2">
        <h3 class="font-lexend font-bold text-sm text-white">Recent Ledger</h3>
        ${(fin.ledger || []).map(row => `
          <div class="flex items-center justify-between text-xs p-2.5 rounded-xl bg-obs-card border border-obs-border">
            <span class="text-slate-300">Day ${row.day} • ${row.label}</span>
            <span class="${row.amount >= 0 ? 'text-emerald-300' : 'text-rose-300'} font-bold">${row.amount >= 0 ? '+' : ''}${row.amount}</span>
          </div>
        `).join('') || '<div class="text-xs text-slate-400">Ledger fills after the first game day.</div>'}
      </div>
    `;
  }

  function contractPane(state, ut) {
    const { getTeamPlayers, getFreeAgents } = GM.core;
    const roster = getTeamPlayers(ut.id, 'NBA').sort((a, b) => (a.contractYears || 0) - (b.contractYears || 0));
    const fas = getFreeAgents();
    return `
      <div class="p-4 rounded-2xl bg-obs-panel border border-obs-border space-y-2">
        <h3 class="font-lexend font-bold text-sm text-white">Roster Deals</h3>
        <p class="text-xs text-slate-400">Offers must fit the wage budget. Players weigh money, squad role, clauses, trust in you and the club's record.</p>
        ${roster.map(p => `
          <div class="p-3 rounded-xl bg-obs-card border border-obs-border flex flex-wrap items-center justify-between gap-2 text-xs">
            <div>
              <div class="font-bold text-white">${p.name} <span class="text-slate-400">${p.pos}</span></div>
              <div class="text-slate-400">$${p.salary}M • ${p.contractYears || 0} year(s) left • Market ~$${GM.sim.marketSalary(p)}M • Morale ${Math.round(p.morale || 75)}</div>
            </div>
            <button onclick="GM.actions.openContractTalks('${p.id}')" class="px-3 py-1.5 rounded-xl bg-emerald-500 text-slate-950 font-bold">Talk Deal</button>
          </div>
        `).join('')}
      </div>
      <div class="p-4 rounded-2xl bg-obs-panel border border-obs-border space-y-2">
        <h3 class="font-lexend font-bold text-sm text-white">Free Agents</h3>
        ${fas.map(p => `
          <div class="p-3 rounded-xl bg-obs-card border border-obs-border flex flex-wrap items-center justify-between gap-2 text-xs">
            <div>
              <div class="font-bold text-white">${p.name}</div>
              <div class="text-slate-400">${p.pos} • Market ~$${GM.sim.marketSalary(p)}M</div>
            </div>
            <button onclick="GM.actions.openContractTalks('${p.id}')" class="px-3 py-1.5 rounded-xl bg-sky-500 text-slate-950 font-bold">Offer Deal</button>
          </div>
        `).join('') || '<div class="text-xs text-slate-400">No free agents right now. Expired deals appear here in the offseason.</div>'}
      </div>
    `;
  }

  function viewFrontOffice() {
    const { getState, getUserTeam, getTeam } = GM.core;
    const state = getState();
    const ut = getUserTeam();
    const tab = state.ui.foTab || 'trade';
    const rawPartner = getTeam(state.trade.partnerId);
    const partner = (rawPartner && rawPartner.id !== ut.id) ? rawPartner : state.teams.find(t => t.id !== ut.id);

    return `
      <div class="space-y-4">
        <div class="flex flex-wrap items-center justify-between gap-3">
          <h2 class="text-xl font-lexend font-bold text-white">Trades, Finances & Contracts</h2>
          <div class="flex gap-2">
            ${[['trade', 'Trades'], ['finance', 'Finances'], ['contracts', 'Contracts']].map(([k, lbl]) => `
              <button onclick="GM.actions.setFoTab('${k}')" class="px-3.5 py-1.5 rounded-xl text-xs font-bold ${tab === k ? 'bg-emerald-500 text-slate-950' : 'bg-obs-panel border border-obs-border text-slate-300'}">${lbl}</button>
            `).join('')}
          </div>
        </div>
        ${tab === 'finance' ? financePane(ut) : tab === 'contracts' ? contractPane(state, ut) : tradePane(state, ut, partner)}
      </div>
    `;
  }

  GM.views.frontoffice = viewFrontOffice;
})(window.GM = window.GM || {});
