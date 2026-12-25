(function (GM) {
  'use strict';

  GM.views = GM.views || {};

  function teamTab(team) {
    const { STAFF_ROLES } = GM.data;
    const { card, table, button, tag, attr } = GM.ui;
    return card('Backroom staff', table(['Job', 'Name', 'Rating', 'Specialty', 'Helps with', 'Contract', ''], Object.entries(STAFF_ROLES).map(([role, def]) => {
      const p = team.staff[role];
      return [
        `<b>${def.label}</b>`,
        p.name,
        attr(p.rating),
        p.specialty,
        `<span class="text-slate-400">${def.effect}</span>`,
        `<span class="nowrap">$${p.wage}M, ${p.years} year${p.years === 1 ? '' : 's'}</span>`,
        p.courseDays ? tag(`Course, ${p.courseDays} days`, 'info') : button('Course ($1M)', `GM.actions.sendStaffOnCourse('${role}')`)
      ];
    })), `<span>Staff wages: $${GM.sim.staffBill(team)}M a year</span>`);
  }

  function marketTab(state, team) {
    const { STAFF_ROLES } = GM.data;
    const { card, table, button, attr } = GM.ui;
    const list = [...state.staffMarket].sort((a, b) => a.role.localeCompare(b.role) || b.rating - a.rating);
    return card('Available staff', table(['Name', 'Job', 'Rating', 'Compared with yours', 'Specialty', 'Wage', ''], list.map(c => {
      const diff = c.rating - (team.staff[c.role]?.rating || 0);
      return [`<b>${c.name}</b>`, STAFF_ROLES[c.role].label, attr(c.rating), `<b class="${diff > 0 ? 'text-emerald-300' : diff < 0 ? 'text-rose-300' : ''}">${diff > 0 ? '+' : ''}${diff}</b>`, c.specialty, `$${c.wage}M`, button('Hire', `GM.actions.hireStaff('${c.id}')`, 'primary')];
    }), 'The market refreshes every four weeks.') + '<p class="note">Hiring replaces the person in that job, and you pay half of what is left on their contract.</p>');
  }

  function dutiesTab(state, team) {
    const { DUTIES } = GM.data;
    const { card, row, button } = GM.ui;
    return card('Who does what', Object.entries(DUTIES).map(([key, d]) => {
      const on = state.duties[key];
      return row(`<b>${d.label}</b><small class="under">${d.note}</small>`, `<span class="text-slate-300">${on ? team.staff[d.by].name : 'You'}</span>${button(on ? 'Take over' : 'Delegate', `GM.actions.toggleDuty('${key}')`, on ? 'plain' : 'primary')}`);
    }).join('') + '<p class="note">Staff take over every duty while you are on holiday.</p>');
  }

  function staffTab(team) {
    const { card, row, button, empty } = GM.ui;
    const lead = role => {
      const p = team.staff[role];
      return `<section class="lead">${GM.ui.ovr(p.rating)}<div><h3>${p.name}</h3><p>${GM.data.STAFF_ROLES[role].label}, ${p.specialty.toLowerCase()}</p></div></section>`;
    };
    return `
      <div class="split thirds">${lead('headCoach')}${lead('trainer')}${lead('scoutLead')}</div>
      ${card('Staff meeting', GM.sim.backroomAdvice().map(t => row(`<b>${t.from}</b><div class="text-slate-300">${t.text}</div>`, button(t.label, t.call, 'primary'))).join('') || empty('Nobody has anything to raise today.'))}
      ${teamTab(team)}
    `;
  }

  GM.views.staff = function viewStaff() {
    const state = GM.core.getState();
    const team = GM.core.getUserTeam();
    const chem = GM.core.computeTeamChemistry(team);
    const bodies = {
      staff: () => staffTab(team),
      room: () => GM.tabs.dressingRoom(state, team),
      leaders: () => GM.tabs.hierarchy(team) + GM.tabs.socialGroups(team),
      market: () => marketTab(state, team),
      duties: () => dutiesTab(state, team)
    };
    const tab = bodies[state.ui.staffTab] ? state.ui.staffTab : 'staff';
    return GM.ui.page('Staff & Chemistry', `Team chemistry is ${chem.chemistry}%.`, GM.ui.tabs('staffTab', tab, [['staff', 'Staff'], ['room', 'Dressing Room'], ['leaders', 'Leaders & Groups'], ['market', 'Hire Staff'], ['duties', 'Responsibilities']]), bodies[tab]());
  };
})(window.GM = window.GM || {});
