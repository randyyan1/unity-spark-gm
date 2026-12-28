(function (GM) {
  'use strict';

  // Tab bodies used by the main screens.
  GM.tabs = GM.tabs || {};

  const KIND = { minutes: 'Playing time', contract: 'Contract', winning: 'Team ambition', treatment: 'Treatment' };

  function overview(state, team) {
    const { card, statBand, button, tag, playerCell, meter, empty } = GM.ui;
    const chem = GM.core.computeTeamChemistry(team);
    const open = state.concerns.filter(c => c.status === 'open');
    const roster = GM.core.getTeamPlayers(team.id, 'NBA');
    const mood = GM.core.avg(roster.map(p => p.morale));
    const level = v => (v >= 75 ? 'Excellent' : v >= 60 ? 'Good' : v >= 45 ? 'Fair' : 'Poor');
    return `
      ${statBand([
        [level(team.dynamics.cohesion), `Team cohesion (${Math.round(team.dynamics.cohesion)})`, '', meter(team.dynamics.cohesion)],
        [level(mood), `Dressing room mood (${Math.round(mood)})`, '', meter(mood)],
        [level(team.dynamics.support), `Support for you (${team.dynamics.support})`, '', meter(team.dynamics.support)],
        [`${chem.courtOvrBonus >= 0 ? '+' : ''}${chem.courtOvrBonus}`, 'Effect on team rating']
      ])}
      <div class="split wide-left top">
        ${card('Players who want to talk', open.map(c => {
          const p = GM.core.findPlayerById(c.playerId);
          if (!p) return '';
          return `<div class="concern"><div>${playerCell(p, `${GM.core.personalityLabel(p)}, ${GM.sim.happinessLabel(p).toLowerCase()}`)}${tag(KIND[c.kind], 'warn')}</div><div class="tools">${[
              ['promise', c.kind === 'minutes' ? 'Promise minutes' : c.kind === 'contract' ? 'Promise new deal' : 'Promise results', 'primary'],
              ['explain', 'Explain'],
              ['reassure', 'Reassure'],
              ['challenge', 'Challenge'],
              ['tactical_role', 'Map role'],
              ['list', 'Trade block'],
              ['dismiss', 'Dismiss', 'danger']
            ].map(([id, label, kind]) => button(label, `GM.actions.answerConcern('${c.id}', '${id}')`, kind || 'plain')).join('')}</div></div>`;
        }).join('') || empty('Nobody has a complaint right now.'))}
        ${card('Team meeting', `
          <p class="note">Pick a message that fits your recent results. The leaders' support decides how it lands.</p>
          <div class="tools">
            ${button('Demand more', "GM.actions.holdTeamMeeting('demand')")}
            ${button('Praise the group', "GM.actions.holdTeamMeeting('praise')")}
            ${button('Take the pressure off', "GM.actions.holdTeamMeeting('relax')")}
            ${button('Lock in details', "GM.actions.holdTeamMeeting('focus')")}
            ${button('Defense first', "GM.actions.holdTeamMeeting('defense')")}
            ${button('Trust the pass', "GM.actions.holdTeamMeeting('unselfish')")}
            ${button('Turn the page', "GM.actions.holdTeamMeeting('reset')")}
            ${button('Title standard', "GM.actions.holdTeamMeeting('championship')")}
          </div>
        `)}
      </div>
    `;
  }

  function hierarchy(team) {
    const { card, table, playerCell, button, tag, moodTag, attr } = GM.ui;
    const rows = GM.sim.getHierarchy(team.id);
    const state = GM.core.getState();
    return card('Hierarchy', table(['Standing', 'Player', 'Personality', 'Leadership', 'Seasons here', 'Mood', ''], rows.map((r, i) => {
      const p = r.player;
      return [
        `<span data-sort="${rows.length - i}">${tag(r.tier, r.tier === 'Team Leaders' ? 'warn' : r.tier === 'Highly Influential' ? 'info' : 'slate')}</span>`,
        playerCell(p),
        GM.core.personalityLabel(p),
        attr(GM.core.traitRating(p.personality.leadership)),
        Math.max(0, state.season - (p.joinedSeason || state.season)),
        `<span data-sort="${p.morale}">${moodTag(p)}</span>`,
        team.captainId === p.id ? tag('Captain', 'good') : button('Make captain', `GM.actions.setCaptain('${p.id}')`)
      ];
    })));
  }

  function groups(team) {
    const { card, playerCell } = GM.ui;
    return `<div class="split">${GM.sim.getSocialGroups(team.id).map(g => card(`${g.label} (${g.members.length})`, `<div class="people">${g.members.map(p => playerCell(p, `${GM.core.posLabel(p)}, ${GM.core.personalityLabel(p)}`)).join('')}</div>`)).join('')}</div>`;
  }

  function happiness(state, team) {
    const { card, table, playerCell, moodTag } = GM.ui;
    const cell = v => `<b class="fig ${v > 0 ? 'text-emerald-300' : v < 0 ? 'text-rose-300' : 'text-slate-400'}" data-sort="${v}">${v > 0 ? '+' : ''}${v}</b>`;
    const roster = GM.core.getTeamPlayers(team.id, 'NBA').sort((a, b) => a.morale - b.morale);
    return card('What drives each player', table(['Player', 'Expected playing time', 'Mood', 'Minutes', 'Winning', 'Contract', 'Training', 'Treatment'], roster.map(p => {
      const f = GM.sim.happinessFactors(state, p, team);
      return [playerCell(p), `${GM.data.SQUAD_ROLES[p.squadRole || 'rotation'].label} (plays ${Math.round(p.avgMin || 0)} min)`, `<span data-sort="${p.morale}">${moodTag(p)}</span>`, cell(f.minutes), cell(f.winning), cell(f.contract), cell(f.training), cell(f.treatment)];
    })));
  }

  Object.assign(GM.tabs, { dressingRoom: overview, hierarchy, socialGroups: groups, happiness });
})(window.GM = window.GM || {});
