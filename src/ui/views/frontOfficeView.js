(function (GM) {
  'use strict';

  GM.views = GM.views || {};

  function roster(team, league, picked, side) {
    const { ovr, face } = GM.ui;
    const mine = side === 'out';
    return GM.core.getTeamPlayers(team.id, league).sort((a, b) => b.overall - a.overall).map(p => {
      const on = picked.includes(p.id);
      return `<button class="pick ${on ? 'on' : ''}" aria-pressed="${on}" onclick="GM.actions.toggleTradePick('${side}', '${p.id}')">
        ${ovr(GM.ui.knownRating(p))}${face(p)}<span><u onclick="event.stopPropagation(); GM.actions.openPlayerModal('${p.id}')" title="Open the player's page">${p.name}</u><small>${GM.core.posLabel(p)}, age ${Math.floor(p.age)}</small><small>${GM.ui.potentialLine(p)}</small></span><b>$${p.salary}M<small>${p.contractYears || 0} year${p.contractYears === 1 ? '' : 's'}</small></b>
      </button>`;
    }).join('');
  }

  function basket(state, title, ids, empty) {
    const players = ids.map(id => GM.core.findPlayerById(id)).filter(Boolean);
    const picks = ids.map(id => GM.sim.findPick(state, id)).filter(Boolean);
    const money = players.reduce((s, p) => s + (p.salary || 0), 0);
    return `<div class="basket"><header><h4>${title}</h4><span>$${money.toFixed(1)}M</span></header><div>${players.map(p => GM.ui.playerCard(p, { rating: GM.ui.knownRating(p) })).join('')}${picks.map(p => GM.ui.pickCard(state, p)).join('')}${players.length || picks.length ? '' : GM.ui.empty(empty)}</div></div>`;
  }

  function tradePane(state, ut, partner) {
    const { select, crest } = GM.ui;
    const { outIds, inIds } = state.trade;
    return `
      <div class="trade">
        <section class="card" style="${GM.ui.clubVars(ut.id)}">
          <header class="trade-club">${crest(ut.id)}<h3>${ut.name} Outgoing</h3></header>
          <div class="picks" data-keep>${roster(ut, 'NBA', outIds, 'out')}</div>
          ${GM.ui.pickButtons(state, ut.id, 'out')}
        </section>
        <div class="trade-table">
          ${basket(state, 'You send', outIds, 'Pick players or draft picks of yours.')}
          ${basket(state, 'You get', inIds, 'Pick players or draft picks of theirs.')}
          ${tradeVerdict(state, partner)}
        </div>
        <section class="card" style="${GM.ui.clubVars(partner.id)}">
          <header class="trade-club">${crest(partner.id)}<h3>${partner.name} Incoming</h3></header>
          <div class="trade-partner">${select(state.teams.filter(t => t.id !== ut.id).map(t => [t.id, `Trade with ${t.name}`]), partner.id, 'GM.actions.setTradePartner(this.value)', 'aria-label="Trade partner"')}</div>
          <div class="picks" data-keep>${roster(partner, 'NBA', inIds, 'in')}</div>
          ${GM.ui.pickButtons(state, partner.id, 'in')}
        </section>
      </div>
    `;
  }

  function tradeVerdict(state, partner) {
    const { card, button, tag, empty } = GM.ui;
    const { outIds, inIds } = state.trade;
    if (!outIds.length || !inIds.length) return card('Their view', empty('Pick at least one player or draft pick on each side to hear what they think.'));
    const v = GM.sim.evaluateTrade(partner.id, outIds, inIds);
    const tone = v.ok ? 'good' : v.interest === 'Close' ? 'warn' : 'bad';
    return card(`${partner.short}'s view`, `
      ${v.problems.map(p => `<p class="text-rose-300">${p}</p>`).join('')}
      ${v.problems.length ? '' : `<p class="text-slate-300">${partner.name} are ${partner.windowState.toLowerCase()} and judge players by talent, age, contract and need.</p>`}
      <div class="form-line">
        ${button('Propose & Execute Trade', 'GM.actions.executeTrade()', 'primary', v.problems.length > 0)}
        ${v.ok || v.problems.length ? '' : button('What would it take?', 'GM.actions.askWhatItTakes()')}
      </div>
    `, tag(v.interest, tone));
  }

  function financePane(ut) {
    const { statBand, card, table, money, field, input, tag } = GM.ui;
    const { CBA, TEST_WAGE_BUDGET } = GM.data;
    const testing = !!GM.core.getState().testWages;
    const fin = ut.finances || { cash: 0, wageBudget: 0, incomeYtd: 0, expenseYtd: 0, ledger: [] };
    const softCap = CBA.SOFT_CAP || 141;
    const taxLine = CBA.LUXURY_TAX || 165;
    const apron = taxLine + 13;
    const payroll = GM.core.getTeamPayroll(ut.id);
    const room = GM.sim.getWageRoom(ut.id);
    const capSpace = softCap - payroll;
    const taxOver = Math.max(0, payroll - taxLine);
    const taxBill = taxOver > 0 ? taxOver * 1.5 : 0;
    const roster = GM.core.getTeamPlayers(ut.id, 'NBA').sort((a, b) => (b.salary || 0) - (a.salary || 0));
    const expiring = roster.filter(p => (p.contractYears || 0) <= 1).reduce((s, p) => s + (p.salary || 0), 0);
    const scaleMax = Math.max(apron + 22, payroll + 15, 200);
    const pct = v => `${Math.min(100, Math.max(0, (v / scaleMax) * 100)).toFixed(1)}%`;
    const statusLabel = payroll > apron ? tag('Over Apron', 'bad') : payroll > taxLine ? tag('Luxury Tax', 'warn') : payroll > softCap ? tag('Over Soft Cap', 'info') : tag(`$${capSpace.toFixed(1)}M Cap Space`, 'good');
    const yrs = y => roster.reduce((s, p) => s + ((p.contractYears || 0) >= y ? (p.salary || 0) : 0), 0);
    const cell = (p, y) => ((p.contractYears || 0) >= y ? `$${p.salary}M` : '<span class="pf-muted">–</span>');
    const testCard = card('Wage budget', `
      <div class="form-line">${field('Budget for the season ($M)', input('wage-budget', fin.wageBudget, 'type="number" min="50" max="999" step="1" onchange="GM.actions.setWageBudget(this.value)"'))}</div>
      <label class="switch"><input type="checkbox" ${testing ? 'checked' : ''} onchange="GM.actions.setTestBudget(this.checked)" /><i></i><span><b>Testing budget, $${TEST_WAGE_BUDGET}M</b><small>The owner covers wages above $${taxLine}M, so there is no tax.</small></span></label>
    `);

    return `
      ${statBand([
        [`$${payroll}M`, capSpace >= 0 ? `$${capSpace.toFixed(1)}M cap space` : `$${Math.abs(capSpace).toFixed(1)}M over cap`],
        [`$${softCap}M`, 'NBA Soft Cap'],
        [`$${taxLine}M`, taxOver > 0 ? `Est. tax $${taxBill.toFixed(1)}M` : 'Below luxury tax'],
        [`$${apron}M`, payroll > apron ? 'Hard apron triggered' : `$${(apron - payroll).toFixed(1)}M below apron`],
        [`$${expiring.toFixed(1)}M`, 'Expiring deals'],
        [money(fin.cash), `Budget room $${room}M`]
      ])}
      ${card('Salary Cap & Apron Sheet', `
        <div class="cap-meter-wrap">
          <div class="cap-meter">
            <div class="cap-fill ${payroll > apron ? 'over-apron' : payroll > taxLine ? 'over-tax' : payroll > softCap ? 'over-cap' : 'under-cap'}" style="width:${pct(payroll)}"></div>
            <i class="cap-mark" style="left:${pct(softCap)}" title="Soft Cap $${softCap}M"><span>Cap $${softCap}M</span></i>
            <i class="cap-mark tax" style="left:${pct(taxLine)}" title="Luxury Tax $${taxLine}M"><span>Tax $${taxLine}M</span></i>
            <i class="cap-mark apron" style="left:${pct(apron)}" title="Apron $${apron}M"><span>Apron $${apron}M</span></i>
          </div>
          <div class="cap-totals">
            <span><b>This Yr:</b> $${yrs(1).toFixed(1)}M</span>
            <span><b>Yr +1:</b> $${yrs(2).toFixed(1)}M</span>
            <span><b>Yr +2:</b> $${yrs(3).toFixed(1)}M</span>
            <span><b>Yr +3:</b> $${yrs(4).toFixed(1)}M</span>
          </div>
        </div>
        ${table(['Player', 'Pos', 'This Yr', 'Yr +1', 'Yr +2', 'Yr +3', 'Clauses'], roster.map(p => [
          GM.ui.playerCell(p, `Age ${Math.floor(p.age)}`),
          GM.core.posLabel(p),
          `<b>${cell(p, 1)}</b>`,
          cell(p, 2),
          cell(p, 3),
          cell(p, 4),
          `${p.option ? tag(`${p.option[0].toUpperCase()}${p.option.slice(1)} opt`, 'info') : ''}${p.noTrade ? tag('NTC', 'warn') : (!p.option ? '<span class="pf-muted">Standard</span>' : '')}`
        ]))}
      `, statusLabel)}
      ${testCard}
      ${card('Club Ledger', `<p class="empty">Operating cash ${money(fin.cash)} · Income ${money(fin.incomeYtd)} · Costs ${money(fin.expenseYtd)}. Home dates pay the gate; wages and tax come out after games.</p>${table(['Day', 'Item', '$M'], (fin.ledger || []).map(r => [r.day, r.label, `<b class="${r.amount >= 0 ? 'text-emerald-300' : 'text-rose-300'}">${r.amount >= 0 ? '+' : ''}${r.amount}</b>`]), 'The ledger fills after the first game day.')}`)}
    `;
  }

  function contractPane(state, ut) {
    const { card, table, ovr, playerCell, moodTag, button } = GM.ui;
    const list = GM.core.getTeamPlayers(ut.id, 'NBA').sort((a, b) => (a.contractYears || 0) - (b.contractYears || 0));
    const fas = GM.core.getFreeAgents();
    const talk = (p, label) => button(label, `GM.actions.openContractTalks('${p.id}')`, 'primary');
    return `
      ${card('Roster Deals', `<p class="empty">Offers must fit the wage budget. Players weigh money, playing time, clauses, trust in you and the club's record.</p>${table(['Rating', 'Player', 'Age', 'Salary', 'Years left', 'Market value', 'Morale', ''], list.map(p => [
        ovr(GM.ui.knownRating(p)), playerCell(p), Math.floor(p.age), `$${p.salary}M`, p.contractYears || 0, `$${GM.sim.marketSalary(p)}M`, `<span data-sort="${p.morale}">${moodTag(p)}</span>`, talk(p, 'Talk Deal')
      ]))}`)}
      ${card('Free Agents', table(['Rating', 'Player', 'Age', 'Potential', 'Market value', ''], fas.map(p => [ovr(GM.ui.knownRating(p)), playerCell(p), Math.floor(p.age), GM.ui.potential(p), `$${GM.sim.marketSalary(p)}M`, talk(p, 'Offer Deal')]), 'No free agents right now. Expired deals appear here in the offseason.'))}
    `;
  }

  /** The inside of the trade window (src/ui/tradeDesk.js) and inline Trade Machine tab. */
  function viewTradeDesk(state) {
    const ut = GM.core.getUserTeam();
    const picked = GM.core.getTeam(state.trade.partnerId);
    return tradePane(state, ut, picked && picked.id !== ut.id ? picked : state.teams.find(t => t.id !== ut.id));
  }

  function viewFrontOffice() {
    const { getState, getUserTeam } = GM.core;
    const state = getState();
    const ut = getUserTeam();
    const bodies = {
      trades: () => viewTradeDesk(state),
      contracts: () => contractPane(state, ut),
      finance: () => financePane(ut),
      pitch: () => GM.tabs.pitchPlayers(state),
      moves: () => GM.tabs.leagueMoves(state)
    };
    const tab = bodies[state.ui.foTab] ? state.ui.foTab : 'trades';
    return GM.ui.page('Trade & Cap Desk', GM.tabs.tradeWindowNote(state),
      GM.ui.button('Pop-out Trade Desk', 'GM.actions.openTradeDesk()', 'plain') + GM.ui.tabs('foTab', tab, [
        ['trades', 'Trade Machine'],
        ['contracts', 'Contracts & FA'],
        ['finance', 'Cap & Apron Sheet'],
        ['pitch', 'Recruiting Pitches'],
        ['moves', 'League Wire']
      ]), bodies[tab]());
  }

  GM.views.tradeDesk = viewTradeDesk;
  GM.views.frontoffice = viewFrontOffice;
})(window.GM = window.GM || {});
