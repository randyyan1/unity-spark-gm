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
    const { statBand, card, table, money, field, input } = GM.ui;
    const fin = ut.finances || { cash: 0, wageBudget: 0, incomeYtd: 0, expenseYtd: 0, ledger: [] };
    const room = GM.sim.getWageRoom(ut.id);
    return `
      ${statBand([
        [money(fin.cash), 'Operating cash'],
        [`$${GM.core.getTeamPayroll(ut.id)}M`, 'NBA payroll'],
        [`$${fin.wageBudget}M`, 'Wage budget'],
        [`$${room}M`, 'Wage room'],
        [money(fin.incomeYtd), 'Season income'],
        [money(fin.expenseYtd), 'Season costs']
      ])}
      ${card('Wage budget', `
        <div class="form-line">${field('Budget for the season ($M)', input('wage-budget', fin.wageBudget, 'type="number" min="50" max="999" step="1" onchange="GM.actions.setWageBudget(this.value)"'))}</div>
        <p class="note">For testing. The owner pays wages above $${GM.data.CBA.LUXURY_TAX}M.</p>
      `)}
      ${card('Recent Ledger', `<p class="empty">Home dates pay the gate. Wages and tax come out after games.</p>${table(['Day', 'Item', '$M'], (fin.ledger || []).map(r => [r.day, r.label, `<b class="${r.amount >= 0 ? 'text-emerald-300' : 'text-rose-300'}">${r.amount >= 0 ? '+' : ''}${r.amount}</b>`]), 'The ledger fills after the first game day.')}`)}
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

  /** The inside of the trade window (src/ui/tradeDesk.js). */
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
      finance: () => financePane(ut),
      contracts: () => contractPane(state, ut),
      pitch: () => GM.tabs.pitchPlayers(state),
      moves: () => GM.tabs.leagueMoves(state)
    };
    const tab = bodies[state.ui.foTab] ? state.ui.foTab : 'finance';
    return GM.ui.page('Front Office, Trades & Contracts', GM.tabs.tradeWindowNote(state),
      GM.ui.button('Open trades', 'GM.actions.openTradeDesk()', 'primary') + GM.ui.tabs('foTab', tab, [['finance', 'Finances'], ['contracts', 'Contracts'], ['pitch', 'Pitch Players'], ['moves', 'League Moves']]), bodies[tab]());
  }

  GM.views.tradeDesk = viewTradeDesk;
  GM.views.frontoffice = viewFrontOffice;
})(window.GM = window.GM || {});
