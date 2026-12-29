(function (GM) {
  'use strict';

  GM.views = GM.views || {};

  GM.views.dynamics = function viewLocker Room() {
    const state = GM.core.getState();
    const team = GM.core.getUserTeam();
    const chem = GM.core.computeTeamChemistry(team);
    const openConcerns = (state.concerns || []).filter(c => c.status === 'open').length;

    const bodies = {
      room: () => GM.tabs.dressingRoom(state, team),
      leaders: () => GM.tabs.hierarchy(team) + GM.tabs.socialGroups(team),
      happiness: () => GM.tabs.happiness(state, team),
      bonds: () => GM.tabs.bonds(state, team)
    };
    const tab = bodies[state.ui.dynamicsTab] ? state.ui.dynamicsTab : 'room';
    const subtitle = `Team chemistry ${chem.chemistry}% · Cohesion ${Math.round(team.dynamics.cohesion)} · Support ${team.dynamics.support}${openConcerns ? ` · ${GM.core.plural(openConcerns, 'open concern')}` : ''}`;

    return GM.ui.page(
      'Locker Room',
      subtitle,
      GM.ui.tabs('dynamicsTab', tab, [
        ['room', 'Locker Room'],
        ['leaders', 'Hierarchy & Groups'],
        ['happiness', 'Happiness'],
        ['bonds', 'Relationships']
      ]),
      bodies[tab]()
    );
  };
})(window.GM = window.GM || {});
