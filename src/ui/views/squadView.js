(function (GM) {
  'use strict';

  GM.views = GM.views || {};

  /** The chosen player as a big card beside the list, with the actions used most. */
  function spotlight(p) {
    const { playerCard, attr, meter, button, tag } = GM.ui;
    const { ATTRIBUTE_GROUPS } = GM.data;
    const groups = GM.core.groupRatings(p);
    const heat = GM.core.takeoverOf(p);
    const s = GM.sim.perGame(p);
    const exact = GM.potential.overallExact(GM.core.getState(), p);
    return `
      <aside class="spotlight">
        ${playerCard(p, { rating: GM.ui.knownRating(p), line: s.gp ? `${s.pts.toFixed(1)} pts, ${s.reb.toFixed(1)} reb, ${s.ast.toFixed(1)} ast` : '' })}
        <div class="spot-actions">
          ${button('Player page', `GM.actions.openPlayerModal('${p.id}')`, 'primary')}
          ${p.league === 'NBA' && p.overall >= 80 ? '' : button(p.league === 'NBA' ? 'Assign G League' : 'Call Up NBA', `GM.actions.toggleLeagueAssign('${p.id}')`)}
          ${button('New contract', `GM.actions.openContractTalks('${p.id}')`)}
        </div>
        <div class="spot-groups">
          ${Object.entries(ATTRIBUTE_GROUPS).map(([id, label]) => `<div><span>${label}</span>${attr(exact ? groups[id] : GM.core.letterGrade(groups[id]))}${exact ? meter(groups[id]) : ''}</div>`).join('')}
        </div>
        ${heat.active ? tag(`Takeover: ${heat.name}`, 'info') : ''}
      </aside>`;
  }

  function rosterTable(state, roster, picked) {
    const { table, ovr, face, moodTag, attr } = GM.ui;
    const num = v => Math.round(v);
    return table(['Rating', 'Player', 'Pos', 'Age', 'Potential', 'Playing time', 'Mood', 'Form', 'Fitness', 'Pts', 'Reb', 'Ast', 'Contract'], roster.map(p => {
      const s = GM.sim.perGame(p);
      const note = p.injury ? `<em class="bad">Out ${p.injury.daysLeft} days</em>`
        : p.tradeListed ? '<em class="warn">Trade block</em>'
          : '';
      const heat = GM.core.takeoverOf(p);
      return [
        ovr(GM.ui.knownRating(p)),
        `<div class="person">${face(p)}<div><button class="chip" onclick="event.stopPropagation(); GM.actions.openPlayerModal('${p.id}')">${p.name}</button>${heat.active ? `<svg class="flame" viewBox="0 0 20 24" role="img" aria-label="Takeover"><title>Takeover: ${heat.name}</title><path d="M11 1 C18 8 20 12 18 17 C16 22.500 5 23 2 17 C.4 13 3 10 5 8 C5.500 11 8 11.500 8.500 9 C9 6 8 4 11 1 Z"/></svg>` : ''}<small>${p.archetype}${note ? `, ${note}` : ''}</small></div></div>`,
        `<span class="stacked nowrap" data-sort="${GM.draftClass.POSITIONS.indexOf(p.pos) * 1000 + p.heightCm}">${GM.core.posLabel(p)}<small>${GM.core.formatHeight(p.heightCm).split(' (')[0]}</small></span>`,
        Math.floor(p.age),
        GM.ui.potential(p),
        `<span>${p.squadRole ? GM.data.SQUAD_ROLES[p.squadRole].label : ''}</span>`,
        `<span data-sort="${p.morale}">${moodTag(p)}</span>`,
        attr(num(p.form || 74)),
        attr(num(p.fitness || 90)),
        s.pts.toFixed(1),
        s.reb.toFixed(1),
        s.ast.toFixed(1),
        `<span class="stacked nowrap" data-sort="${p.salary}">$${p.salary}M<small>${GM.core.plural(p.contractYears || 0, 'year')}</small></span>`
      ];
    }), 'Nobody here yet.', roster.map(p => `class="pickable ${p === picked ? 'picked' : ''}" onclick="GM.actions.setTab('squadPick', '${p.id}')"`));
  }

  function viewSquad() {
    const state = GM.core.getState();
    const ut = GM.core.getUserTeam();
    const tab = state.ui.squadTab || 'nba';
    const league = tab === 'gleague' ? 'GLEAGUE' : 'NBA';
    const roster = GM.core.getTeamPlayers(ut.id, league).sort((a, b) => b.overall - a.overall);
    const picked = roster.find(p => p.id === state.ui.squadPick) || roster[0];
    const bodies = {
      planner: () => GM.tabs.squadPlanner(state),
      happiness: () => GM.tabs.happiness(state, ut)
    };
    const list = () => `
      <div class="squad-layout">
        ${GM.ui.card('', rosterTable(state, roster, picked))}
        ${picked ? spotlight(picked) : ''}
      </div>`;
    return GM.ui.page(
      'Squad & G League',
      `${roster.length} players. Affiliate: ${GM.ui.chipGLeague(ut)}`,
      GM.ui.tabs('squadTab', tab, [['nba', 'NBA Roster'], ['gleague', `G League (${ut.gw}-${ut.gl})`], ['planner', 'Squad Planner'], ['happiness', 'Happiness']]),
      (bodies[tab] || list)()
    );
  }

  GM.views.squad = viewSquad;
})(window.GM = window.GM || {});
