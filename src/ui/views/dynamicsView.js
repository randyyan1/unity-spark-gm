(function (GM) {
  'use strict';

  GM.views = GM.views || {};

  const KIND = { minutes: 'Playing time', contract: 'Contract', winning: 'Team ambition', treatment: 'Treatment' };

  function overview(state, team) {
    const { card, row, stat, button, tag, chipPlayer, empty } = GM.ui;
    const chem = GM.core.computeTeamChemistry(team);
    const open = state.concerns.filter(c => c.status === 'open');
    const roster = GM.core.getTeamPlayers(team.id, 'NBA');
    const mood = GM.core.avg(roster.map(p => p.morale));
    const level = v => (v >= 75 ? 'Excellent' : v >= 60 ? 'Good' : v >= 45 ? 'Fair' : 'Poor');
    return `
      <div class="grid grid-cols-2 lg:grid-cols-4 gap-3">
        ${stat(level(team.dynamics.cohesion), `Team cohesion (${Math.round(team.dynamics.cohesion)})`, 'text-emerald-300')}
        ${stat(level(mood), `Dressing room mood (${Math.round(mood)})`, 'text-sky-300')}
        ${stat(level(team.dynamics.support), `Support for you (${team.dynamics.support})`, 'text-amber-300')}
        ${stat(`${chem.courtOvrBonus >= 0 ? '+' : ''}${chem.courtOvrBonus}`, 'Effect on team rating')}
      </div>
      <div class="grid grid-cols-1 lg:grid-cols-2 gap-4">
        ${card('Players who want to talk', open.map(c => {
          const p = GM.core.findPlayerById(c.playerId);
          if (!p) return '';
          return row(
            `<div class="space-y-1">${chipPlayer(p)} ${tag(KIND[c.kind], 'warn')}<div class="text-slate-400">${GM.core.personalityLabel(p)}, ${GM.sim.happinessLabel(p).toLowerCase()}</div></div>`,
            [['promise', c.kind === 'minutes' ? 'Promise minutes' : c.kind === 'contract' ? 'Promise new deal' : 'Promise results', 'primary'], ['explain', 'Explain'], ['list', 'Trade block'], ['dismiss', 'Dismiss', 'danger']]
              .map(([id, label, kind]) => button(label, `GM.actions.answerConcern('${c.id}', '${id}')`, kind || 'plain')).join('')
          );
        }).join('') || empty('Nobody has a complaint right now.'))}
        ${card('Team meeting', `
          <p class="text-xs text-slate-400">Pick a message that fits your recent results. The leaders' support decides how it lands.</p>
          <div class="flex flex-wrap gap-2">
            ${button('Demand more', "GM.actions.holdTeamMeeting('demand')")}
            ${button('Praise the group', "GM.actions.holdTeamMeeting('praise')")}
            ${button('Take the pressure off', "GM.actions.holdTeamMeeting('relax')")}
          </div>
        `)}
      </div>
      ${card('Promises to players', state.promises.filter(pr => pr.playerId).slice(0, 8).map(pr => row(
        `<span class="font-semibold text-white">${pr.title}</span> <span class="text-slate-400">${pr.current} of ${pr.target}</span>`,
        tag(pr.status, pr.status === 'Fulfilled' ? 'good' : pr.status === 'Broken' ? 'bad' : 'info')
      )).join('') || empty('You have not promised any player anything.'))}
    `;
  }

  function hierarchy(team) {
    const { card, table, chipPlayer, button, tag, moodTag } = GM.ui;
    const rows = GM.sim.getHierarchy(team.id);
    const state = GM.core.getState();
    return card('Hierarchy', table(['Standing', 'Player', 'Personality', 'Leadership', 'Seasons here', 'Mood', ''], rows.map(r => {
      const p = r.player;
      return [
        tag(r.tier, r.tier === 'Team Leaders' ? 'warn' : r.tier === 'Highly Influential' ? 'info' : 'slate'),
        chipPlayer(p),
        GM.core.personalityLabel(p),
        p.personality.leadership,
        Math.max(0, state.season - (p.joinedSeason || state.season)),
        moodTag(p),
        team.captainId === p.id ? tag('Captain', 'good') : button('Make captain', `GM.actions.setCaptain('${p.id}')`)
      ];
    })));
  }

  function groups(team) {
    const { card, chipPlayer } = GM.ui;
    return `<div class="grid grid-cols-1 md:grid-cols-2 gap-4">${GM.sim.getSocialGroups(team.id).map(g => card(`${g.label} (${g.members.length})`, `<div class="flex flex-wrap gap-2">${g.members.map(chipPlayer).join('')}</div>`)).join('')}</div>`;
  }

  function happiness(state, team) {
    const { card, table, chipPlayer, moodTag } = GM.ui;
    const cell = v => `<span class="${v > 0 ? 'text-emerald-300' : v < 0 ? 'text-rose-300' : 'text-slate-400'} font-bold">${v > 0 ? '+' : ''}${v}</span>`;
    const roster = GM.core.getTeamPlayers(team.id, 'NBA').sort((a, b) => a.morale - b.morale);
    return card('What drives each player', table(['Player', 'Squad role', 'Mood', 'Minutes', 'Winning', 'Contract', 'Training', 'Treatment'], roster.map(p => {
      const f = GM.sim.happinessFactors(state, p, team);
      return [chipPlayer(p), `${GM.data.SQUAD_ROLES[p.squadRole || 'rotation'].label} (${Math.round(p.avgMin || 0)} min)`, moodTag(p), cell(f.minutes), cell(f.winning), cell(f.contract), cell(f.training), cell(f.treatment)];
    })));
  }

  GM.views.dynamics = function viewDynamics() {
    const state = GM.core.getState();
    const team = GM.core.getUserTeam();
    const tab = state.ui.dynTab || 'overview';
    const body = tab === 'hierarchy' ? hierarchy(team) : tab === 'groups' ? groups(team) : tab === 'happiness' ? happiness(state, team) : overview(state, team);
    return GM.ui.page('Squad Dynamics', 'Who leads the room, who is happy, and who wants a word.', GM.ui.tabs('dynTab', tab, [['overview', 'Overview'], ['hierarchy', 'Hierarchy'], ['groups', 'Social Groups'], ['happiness', 'Happiness']]), body);
  };
})(window.GM = window.GM || {});
