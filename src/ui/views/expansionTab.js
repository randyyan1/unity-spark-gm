(function (GM) {
  'use strict';

  GM.tabs = GM.tabs || {};

  // Competitions, Expansion: adding clubs beyond the NBA's 30. Always the user's choice.

  const fullName = club => `${club.city} ${club.nickname}`;

  /** Custom properties for a club that is not in the league yet. */
  const colorVars = club => GM.ui.clubVars(club.id, club.colors);

  function cityTile(club, at) {
    const real = club.real ? `<small>${club.real}</small>` : `<small>${club.conf}, ${club.div} Division</small>`;
    return `
      <button class="club-tile city ${at >= 0 ? 'on' : ''}" style="${colorVars(club)}" aria-pressed="${at >= 0}" onclick="GM.actions.toggleNewClub('${club.id}')">
        <b>${club.id}</b><span>${fullName(club)}</span>${real}
      </button>`;
  }

  /** Nothing planned: choose two cities, or leave the league as it is. */
  function chooser(state) {
    const { card, button, empty } = GM.ui;
    const { PROTECTED, MOST_CLUBS } = GM.data.EXPANSION;
    const status = GM.sim.expansionStatus(state);
    if (!status.ok) return card('Add new clubs', empty(status.message));
    const cities = GM.sim.expansionCities(state);
    const chosen = GM.ui.chosenCities(state);
    const when = GM.sim.beforeOpeningNight(state) ? 'You can hold the expansion draft right away, before the first game.' : 'They would join before next season.';
    return card(`The league has ${state.teams.length} clubs`, `
      <p class="note">You never have to add any. If you want a bigger league, choose two cities. They fill their squads in an expansion draft, where every club protects ${PROTECTED} players and loses one at most. ${when} The league can grow to ${MOST_CLUBS} clubs.</p>
      <div class="clubs">${cities.map(c => cityTile(c, chosen.indexOf(c.id))).join('')}</div>
      <div class="tools">${button(chosen.length === 2 ? `Add ${GM.core.listOf(chosen.map(id => cities.find(c => c.id === id).city))}` : `Choose ${2 - chosen.length} ${chosen.length ? 'more city' : 'cities'}`, 'GM.actions.openExpansionPlan()', 'primary btn-big', chosen.length !== 2)}</div>
    `);
  }

  function planned(state) {
    const { card, button, table, ovr, playerCell, tag } = GM.ui;
    const { clubs } = state.expansion;
    const now = GM.sim.beforeOpeningNight(state);
    const safe = GM.sim.protectedIds(state);
    const most = GM.data.EXPANSION.PROTECTED;
    const squad = GM.sim.exposedTo(state, GM.core.getUserTeam()).sort((a, b) => b.overall - a.overall);
    const open = most - safe.length;
    return `
      ${card('Two clubs are joining', `
        <div class="joining">${clubs.map(c => `<div class="club-tile" style="${colorVars(c)}"><b>${c.id}</b><span>${fullName(c)}</span><small>${c.city}</small></div>`).join('')}
          <div class="joining-copy">
            <p>${now ? 'Hold the expansion draft now and they play this season. If you start the season first, they join next summer.' : `They join before the ${GM.core.seasonName(state.season + 1)} season. The expansion draft is held in the summer, once contracts have run out and before clubs sign free agents.`}</p>
            <div class="tools">${now ? button('Hold the expansion draft', 'GM.actions.openExpansionDraft()', 'primary') : ''}${button('Call it off', 'GM.actions.openCancelExpansion()')}</div>
          </div>
        </div>
      `)}
      ${card('Your protected players', `
        <p class="note">New clubs can take one player from you at most, and only one you leave unprotected. G League players are safe.${open > 0 ? ` You have ${GM.core.plural(open, 'place')} left. Staff fill them on the day.` : ''}</p>
        ${table(['Rating', 'Player', 'Age', 'Salary', 'Contract', 'Expansion draft', ''], squad.map(p => {
          const on = safe.includes(p.id);
          return [ovr(p.overall), playerCell(p), Math.floor(p.age), `$${p.salary}M`, GM.core.plural(p.contractYears, 'year'), tag(on ? 'Protected' : 'Can be picked', on ? 'good' : 'warn'), `<div class="acts">${button(on ? 'Unprotect' : 'Protect', `GM.actions.toggleProtected('${p.id}')`, 'plain', !on && open <= 0)}</div>`];
        }), 'Nobody on your main roster is under contract for next season.')}
      `, `${safe.length} of ${most}`)}
    `;
  }

  function pastDrafts(state) {
    const { card, table, crest, playerCell, ovr, clubCell } = GM.ui;
    return (state.expansionLog || []).map(log => {
      const names = GM.core.listOf(log.clubs.map(id => GM.core.getTeam(id).name));
      const moved = log.moved.map(m => ` The ${GM.core.getTeam(m.id).name} moved to the ${m.conf} to keep the conferences level.`).join('');
      return card(`Expansion draft, ${GM.core.seasonName(log.season)}`, `
        <p class="note">The ${names} joined the league.${moved}</p>
        ${table(['Pick', 'New club', 'Player', 'Rating then', 'Taken from'], log.picks.map(x => {
          const p = state.players.find(q => q.id === x.playerId);
          return [x.no, crest(x.teamId), p ? playerCell(p) : `${x.name}, ${x.pos}`, ovr(x.ovr), clubCell(GM.core.getTeam(x.from))];
        }), '', log.picks.map(x => (x.from === state.userTeamId ? 'class="mine"' : '')))}
      `);
    }).join('');
  }

  GM.tabs.expansion = state => `${state.expansion ? planned(state) : chooser(state)}${pastDrafts(state)}`;
})(window.GM = window.GM || {});
