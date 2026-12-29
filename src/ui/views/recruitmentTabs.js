(function (GM) {
  'use strict';

  // Tab bodies used by the main screens.
  GM.tabs = GM.tabs || {};

  const POSITIONS = ['PG', 'SG', 'SF', 'PF', 'C'];

  function clubOf(p) {
    return p.teamId ? GM.core.getTeam(p.teamId).short : p.league === 'FA' ? 'Free agent' : p.league;
  }

  function playerRow(state, p) {
    const { playerCell, tag, button, ovr } = GM.ui;
    const s = GM.sim.perGame(p);
    const target = p.teamId === state.userTeamId ? '' : GM.targets.of(state, p.id) ? button('Target', `GM.actions.openTarget('${p.id}')`, 'primary') : button('Make target', `GM.actions.addTarget('${p.id}')`);
    return [
      ovr(GM.ui.knownRating(p)),
      playerCell(p),
      clubOf(p),
      Math.floor(p.age),
      GM.ui.potential(p),
      `<span class="nowrap">$${p.salary}M, ${p.contractYears || 0} year${p.contractYears === 1 ? '' : 's'}</span>`,
      s.gp ? s.pts.toFixed(1) : '',
      [p.wantsOut ? tag('Wants out', 'bad') : p.tradeListed ? tag('Available', 'warn') : '', p.injury ? tag('Injured', 'bad') : ''].join(' '),
      `<div class="acts">${target}${button(state.shortlist.includes(p.id) ? 'Remove' : 'Shortlist', `GM.actions.toggleShortlist('${p.id}')`)}</div>`
    ];
  }

  const HEAD = ['Rating', 'Player', 'Club', 'Age', 'Potential', 'Contract', 'Points', 'Status', ''];

  function searchTab(state) {
    const { card, field, input, select, table, button } = GM.ui;
    const f = state.ui.search || {};
    const rows = GM.sim.searchPlayers(f);
    const shown = f.shown || 40;
    const styles = [['', 'Any'], ...Object.keys(GM.data.ARCHETYPES).map(a => [a, a])];
    const skills = [['', 'Anything'], ...Object.entries(GM.data.ATTRIBUTES).map(([id, a]) => [id, a.label])];
    return `
      ${card('Filters', `
        <div class="fields">
          ${field('Name', input('search-text', f.text || '', 'type="text"'))}
          ${field('Position', select([['', 'Any'], ...POSITIONS.map(p => [p, p])], f.pos, '', 'id="search-pos"'))}
          ${field('Play style', select(styles, f.style, '', 'id="search-style"'))}
          ${field('Rated 80+ in', select(skills, f.skill, '', 'id="search-skill"'))}
          ${field('Potential', select([['', 'Any'], ...GM.data.POTENTIAL_CLASSES.slice(0, 5).map((c, i) => [i, i ? `${c.label} or better` : c.label])], f.potential, '', 'id="search-potential"'))}
          ${field('Status', select([['', 'Anyone'], ['free', 'Free agents'], ['listed', 'Available for trade'], ['expiring', 'Expiring deals'], ['world', 'Overseas']], f.status, '', 'id="search-status"'))}
          ${field('Minimum rating', input('search-ovr', f.minOvr || '', 'type="number" min="60" max="99"'))}
          ${field('Maximum age', input('search-age', f.maxAge || '', 'type="number" min="18" max="42"'))}
          ${field('Maximum salary ($M)', input('search-salary', f.maxSalary || '', 'type="number" min="1" max="60"'))}
          ${field('Sort by', select([['overall', 'Rating'], ['potential', 'Potential'], ['points', 'Points per game'], ['age', 'Age'], ['salary', 'Salary']], f.sort || 'overall', '', 'id="search-sort"'))}
        </div>
        <div class="tools">${button('Search', 'GM.actions.runSearch()', 'primary')}${button('Clear', 'GM.actions.clearSearch()')}</div>
      `)}
      ${card(`${rows.length} player${rows.length === 1 ? '' : 's'}`, table(HEAD, rows.slice(0, shown).map(p => playerRow(state, p)), 'Nobody matches these filters.') + (rows.length > shown ? `<div class="tools">${button(`Show more (${rows.length - shown} left)`, 'GM.actions.showMoreResults()')}</div>` : ''))}
    `;
  }

  function requirementsTab(state) {
    const { card, field, input, select, button, playerCell, row, empty } = GM.ui;
    return `
      ${card('Advertise a requirement', `
        <p class="note">Every club sees it and tells you who they would move. Scouts also look overseas for a match.</p>
        <div class="fields">
          ${field('Position', select(POSITIONS.map(p => [p, p]), 'SF', '', 'id="req-pos"'))}
          ${field('Play style', select([['', 'Any'], ...Object.keys(GM.data.ARCHETYPES).map(a => [a, a])], '', '', 'id="req-style"'))}
          ${field('Minimum rating', input('req-ovr', 76, 'type="number" min="60" max="99"'))}
          ${field('Maximum age', input('req-age', 29, 'type="number" min="18" max="42"'))}
          ${field('Maximum salary ($M)', input('req-salary', 25, 'type="number" min="1" max="60"'))}
        </div>
        ${button('Send to all clubs', 'GM.actions.addRequirement()', 'primary')}
      `)}
      <div class="split">
        ${state.requirements.map(r => card(
          `${r.pos}${r.style ? `, ${r.style}` : ''}`,
          `<p class="note">Rated ${r.minOvr} or better, ${r.maxAge} or younger, up to $${r.maxSalary}M.</p>` +
          (r.suggestions.map(s => {
            const p = GM.core.findPlayerById(s.playerId);
            return p ? row(`<div class="person">${GM.ui.ovr(GM.ui.knownRating(p))}${playerCell(p, `Age ${Math.floor(p.age)}, $${p.salary}M. ${s.via}`)}</div>`,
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
        `<div class="person">${GM.ui.clubCell(r.team, `Want a ${r.pos} rated ${r.minOvr}+, ${r.maxAge} or younger`)}${tag(r.team.windowState)}</div>`,
        select(sorted.map(p => [p.id, `${p.name} (${GM.core.posLabel(p)}, ${GM.ui.knownRating(p)})`]), sorted[0]?.id, '', `id="pitch-${r.team.id}" aria-label="Player to pitch to ${r.team.short}"`) + button('Pitch player', `GM.actions.pitchPlayer('${r.team.id}')`, 'primary')
      );
    }).join(''));
  }

  function plannerTab(state) {
    const { card, playerCell, tag, tabBar, statBand, ovr } = GM.ui;
    const offset = Number(state.ui.planYear || 0);
    const plan = GM.sim.squadPlan(offset);
    const labels = ['This season', 'Next season', 'In two seasons', 'In three seasons', 'In four seasons'];
    const roster = GM.core.getTeamPlayers(state.userTeamId, 'NBA');
    const ages = [['Under 23', p => p.age < 23], ['23 to 26', p => p.age >= 23 && p.age <= 26], ['27 to 30', p => p.age >= 27 && p.age <= 30], ['Over 30', p => p.age > 30]];
    const posToggle = p => {
      const allowed = GM.core.eligiblePositions(p);
      return `<div class="plan-pills">${(GM.core.POSITIONS || ['PG', 'SG', 'SF', 'PF', 'C']).map(pos => {
        const on = allowed.includes(pos);
        const nat = pos === p.pos;
        return `<button type="button" class="rot-pos-pill ${on ? 'on' : ''} ${nat ? 'nat' : ''}" onclick="event.stopPropagation(); GM.actions.toggleRotationPos('${p.id}', '${pos}')" aria-pressed="${on}">${pos}</button>`;
      }).join('')}</div>`;
    };
    return `
      ${tabBar(offset, labels.map((l, i) => [i, l]), i => `GM.actions.setTab('planYear', ${i})`)}
      <p class="note">Toggle positions on any player below (or on Rotation) to allow multi-position coverage and non-1-for-1 auto-subs.</p>
      <div class="split fifths">
        ${plan.map(slot => card(slot.pos, (slot.depth.map(d => `<div class="depth depth-flex"><div class="depth-top">${playerCell(d.p, `${d.primary ? '' : 'Flex · '}${d.last ? 'Last year of deal' : `Age ${Math.floor(d.p.age) + offset}`}`)}${ovr(d.ovr)}</div>${offset === 0 ? posToggle(d.p) : ''}</div>`).join('') || GM.ui.empty('Nobody under contract')), slot.gap ? tag('Needs work', 'bad') : tag('Covered', 'good'))).join('')}
      </div>
      ${card('Age profile', statBand(ages.map(([label, test]) => {
        const group = roster.filter(test);
        const mins = group.reduce((s, p) => s + (p.avgMin || 0), 0);
        return [group.length, `${label}, ${Math.round((mins / 240) * 100)}% of minutes`];
      })))}
    `;
  }

  function shortlistTab(state) {
    return GM.ui.card('Shortlist', GM.ui.table(HEAD, GM.sim.searchPlayers({ status: 'shortlist' }).map(p => playerRow(state, p)), 'Add players from search or from their profile.'));
  }

  function leagueMovesTab(state) {
    return GM.ui.card('League moves', state.leagueNews.map(n => GM.ui.row(n.text, `<small>${GM.core.seasonName(n.season)}, day ${n.day}</small>`)).join('') || GM.ui.empty('No trades between other clubs yet.'));
  }

  function tradeWindowNote(state) {
    if (state.phaseIndex === 6) return 'Offseason: trades and signings are open.';
    if (!GM.sim.tradeWindowOpen(state)) return 'The trade deadline has passed. Free agents can still sign.';
    const left = GM.sim.DEADLINE_GAME - state.gamesPlayed;
    return `Trades are open. ${left} game${left === 1 ? '' : 's'} until the deadline.`;
  }

  Object.assign(GM.tabs, { playerSearch: searchTab, shortlist: shortlistTab, requirements: requirementsTab, pitchPlayers: pitchTab, squadPlanner: plannerTab, leagueMoves: leagueMovesTab, tradeWindowNote });
})(window.GM = window.GM || {});
