(function (GM) {
  'use strict';

  GM.views = GM.views || {};

  const POSITIONS = ['PG', 'SG', 'SF', 'PF', 'C'];

  function clubOf(p) {
    return p.teamId ? GM.core.getTeam(p.teamId).short : p.league === 'FA' ? 'Free agent' : p.league;
  }

  function playerRow(state, p) {
    const { chipPlayer, tag, button } = GM.ui;
    const label = p.teamId === state.userTeamId ? `OVR ${p.overall}` : GM.sim.scoutingViewLabel(p).split(' / ')[0];
    const s = GM.sim.perGame(p);
    return [
      chipPlayer(p),
      clubOf(p),
      Math.floor(p.age),
      label,
      `$${p.salary}M, ${p.contractYears || 0}y`,
      s.gp ? s.pts.toFixed(1) : '',
      [p.wantsOut ? tag('Wants out', 'bad') : p.tradeListed ? tag('Available', 'warn') : '', p.injury ? tag('Injured', 'bad') : ''].join(' '),
      button(state.shortlist.includes(p.id) ? 'Remove' : 'Shortlist', `GM.actions.toggleShortlist('${p.id}')`)
    ];
  }

  const HEAD = ['Player', 'Club', 'Age', 'Rating', 'Contract', 'Points', 'Status', ''];

  function searchTab(state) {
    const { card, field, input, select, table, button } = GM.ui;
    const f = state.ui.search || {};
    const rows = GM.sim.searchPlayers(f);
    const roles = [['', 'Any role'], ...Object.entries(GM.data.ROLES_ON).map(([id, r]) => [id, r.label]), ...Object.entries(GM.data.ROLES_OFF).map(([id, r]) => [id, `${r.label} (D)`])];
    return `
      ${card('Filters', `
        <div class="grid grid-cols-2 md:grid-cols-4 gap-3">
          ${field('Name', input('search-text', f.text || '', 'type="text"'))}
          ${field('Position', select([['', 'Any'], ...POSITIONS.map(p => [p, p])], f.pos, '', 'id="search-pos"'))}
          ${field('Role that suits them', select(roles, f.role, '', 'id="search-role"'))}
          ${field('Status', select([['', 'Anyone'], ['free', 'Free agents'], ['listed', 'Available for trade'], ['expiring', 'Expiring deals'], ['world', 'Overseas']], f.status, '', 'id="search-status"'))}
          ${field('Minimum rating', input('search-ovr', f.minOvr || '', 'type="number" min="60" max="99"'))}
          ${field('Maximum age', input('search-age', f.maxAge || '', 'type="number" min="18" max="42"'))}
          ${field('Maximum salary ($M)', input('search-salary', f.maxSalary || '', 'type="number" min="1" max="60"'))}
          ${field('Sort by', select([['overall', 'Rating'], ['points', 'Points per game'], ['age', 'Age'], ['salary', 'Salary']], f.sort || 'overall', '', 'id="search-sort"'))}
        </div>
        <div class="flex gap-2">${button('Search', 'GM.actions.runSearch()', 'primary')}${button('Clear', 'GM.actions.clearSearch()')}</div>
      `)}
      ${card(`${rows.length} player(s)`, table(HEAD, rows.slice(0, 40).map(p => playerRow(state, p)), 'Nobody matches these filters.') + (rows.length > 40 ? '<p class="text-xs text-slate-400">Showing the first 40. Narrow the filters to see the rest.</p>' : ''))}
    `;
  }

  function requirementsTab(state) {
    const { card, field, input, select, button, chipPlayer, row, empty } = GM.ui;
    const { ROLES_ON } = GM.data;
    return `
      ${card('Advertise a requirement', `
        <p class="text-xs text-slate-400">Every club sees it and tells you who they would move. Scouts also look overseas for a match.</p>
        <div class="grid grid-cols-2 md:grid-cols-5 gap-3">
          ${field('Position', select(POSITIONS.map(p => [p, p]), 'SF', '', 'id="req-pos"'))}
          ${field('Role with the ball', select([['', 'Any'], ...Object.entries(ROLES_ON).map(([id, r]) => [id, r.label])], '', '', 'id="req-role"'))}
          ${field('Minimum rating', input('req-ovr', 76, 'type="number" min="60" max="99"'))}
          ${field('Maximum age', input('req-age', 29, 'type="number" min="18" max="42"'))}
          ${field('Maximum salary ($M)', input('req-salary', 25, 'type="number" min="1" max="60"'))}
        </div>
        ${button('Send to all clubs', 'GM.actions.addRequirement()', 'primary')}
      `)}
      <div class="grid grid-cols-1 lg:grid-cols-2 gap-4">
        ${state.requirements.map(r => card(
          `${r.pos}${r.roleOn ? `, ${ROLES_ON[r.roleOn].label}` : ''}`,
          `<p class="text-xs text-slate-400">Rated ${r.minOvr} or better, ${r.maxAge} or younger, up to $${r.maxSalary}M.</p>` +
          (r.suggestions.map(s => {
            const p = GM.core.findPlayerById(s.playerId);
            return p ? row(`${chipPlayer(p)} <span class="text-slate-400">${Math.floor(p.age)}, ${GM.sim.scoutingViewLabel(p).split(' / ')[0]}, $${p.salary}M. ${s.via}</span>`,
              p.teamId ? button('Trade', `GM.actions.startTradeFor('${p.id}')`, 'primary') : button('Offer deal', `GM.actions.openContractTalks('${p.id}')`, 'primary')) : '';
          }).join('') || empty('No replies yet. Clubs answer every week, or you can loosen the limits.')),
          button('Withdraw', `GM.actions.removeRequirement('${r.id}')`, 'danger')
        )).join('')}
      </div>
    `;
  }

  function pitchTab(state) {
    const { card, row, select, button, tag } = GM.ui;
    const mine = GM.core.getTeamPlayers(state.userTeamId, 'NBA').sort((a, b) => a.overall - b.overall);
    return card('What other clubs need', GM.sim.rivalRequirements(state).map(r => {
      const sorted = [...mine].sort((a, b) => (b.pos === r.pos) - (a.pos === r.pos));
      return row(
        `<span class="font-bold text-white">${r.team.name}</span> <span class="text-slate-400">want a ${r.pos} rated ${r.minOvr}+, ${r.maxAge} or younger</span> ${tag(r.team.windowState)}`,
        select(sorted.map(p => [p.id, `${p.name} (${p.pos}, ${p.overall})`]), sorted[0]?.id, '', `id="pitch-${r.team.id}" aria-label="Player to pitch to ${r.team.short}"`) + button('Pitch player', `GM.actions.pitchPlayer('${r.team.id}')`, 'primary')
      );
    }).join(''));
  }

  function plannerTab(state) {
    const { card, chipPlayer, tag } = GM.ui;
    const offset = Number(state.ui.planYear || 0);
    const plan = GM.sim.squadPlan(offset);
    const labels = ['This season', 'Next season', 'In two seasons'];
    const roster = GM.core.getTeamPlayers(state.userTeamId, 'NBA');
    const ages = [['Under 23', p => p.age < 23], ['23 to 26', p => p.age >= 23 && p.age <= 26], ['27 to 30', p => p.age >= 27 && p.age <= 30], ['Over 30', p => p.age > 30]];
    return `
      <div class="flex flex-wrap gap-2">${labels.map((l, i) => GM.ui.button(l, `GM.actions.setTab('planYear', ${i})`, offset === i ? 'primary' : 'plain')).join('')}</div>
      <div class="grid grid-cols-1 md:grid-cols-5 gap-3">
        ${plan.map(slot => card(slot.pos, (slot.depth.map(d => `<div class="p-2 rounded-xl bg-obs-card border border-obs-border text-xs space-y-1">${chipPlayer(d.p)}<div class="flex justify-between text-slate-400"><span>${offset ? 'Projected' : 'Rated'} ${d.ovr}</span>${d.last ? tag('Last year', 'warn') : ''}</div></div>`).join('') || GM.ui.empty('Nobody under contract')), slot.gap ? tag('Needs work', 'bad') : tag('Covered', 'good'))).join('')}
      </div>
      ${card('Age profile', `<div class="grid grid-cols-2 md:grid-cols-4 gap-3">${ages.map(([label, test]) => {
        const group = roster.filter(test);
        const mins = group.reduce((s, p) => s + (p.avgMin || 0), 0);
        return `<div class="p-3 rounded-xl bg-obs-card border border-obs-border text-xs"><div class="font-bold text-white">${label}: ${group.length}</div><div class="text-slate-400">${Math.round((mins / 240) * 100)}% of minutes</div></div>`;
      }).join('')}</div>`)}
    `;
  }

  GM.views.recruitment = function viewRecruitment() {
    const state = GM.core.getState();
    const { card, table, tabs, page, row, empty } = GM.ui;
    const tab = state.ui.recTab || 'requirements';
    const open = GM.sim.tradeWindowOpen(state);
    const left = GM.sim.DEADLINE_GAME - state.gamesPlayed;
    const note = state.phaseIndex === 6 ? 'Offseason: trades and signings are open.' : open ? `Trades are open. ${left} game(s) until the deadline.` : 'The trade deadline has passed. Free agents can still sign.';
    const views = {
      requirements: () => requirementsTab(state),
      search: () => searchTab(state),
      shortlist: () => card('Shortlist', table(HEAD, GM.sim.searchPlayers({ status: 'shortlist' }).map(p => playerRow(state, p)), 'Add players from search or from their profile.')),
      planner: () => plannerTab(state),
      pitch: () => pitchTab(state),
      news: () => card('League moves', state.leagueNews.map(n => row(n.text, `<span class="text-slate-400">Season ${n.season}, day ${n.day}</span>`)).join('') || empty('No trades between other clubs yet.'))
    };
    return page('Recruitment', note, tabs('recTab', tab, [['requirements', 'Requirements'], ['search', 'Player Search'], ['shortlist', 'Shortlist'], ['planner', 'Squad Planner'], ['pitch', 'Pitch Players'], ['news', 'League Moves']]), (views[tab] || views.requirements)());
  };
})(window.GM = window.GM || {});
