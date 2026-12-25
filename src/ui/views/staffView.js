(function (GM) {
  'use strict';

  GM.views = GM.views || {};

  function teamTab(team) {
    const { STAFF_ROLES } = GM.data;
    const { card, table, button, tag } = GM.ui;
    return card('Backroom staff', table(['Job', 'Name', 'Rating', 'Specialty', 'Helps with', 'Contract', ''], Object.entries(STAFF_ROLES).map(([role, def]) => {
      const p = team.staff[role];
      return [
        `<span class="font-semibold text-white">${def.label}</span>`,
        p.name,
        `<span class="font-bold text-emerald-300">${p.rating}</span>`,
        p.specialty,
        `<span class="text-slate-400">${def.effect}</span>`,
        `$${p.wage}M, ${p.years}y`,
        p.courseDays ? tag(`Course, ${p.courseDays} days`, 'info') : button('Course ($1M)', `GM.actions.sendStaffOnCourse('${role}')`)
      ];
    })), `<span class="text-xs text-slate-400">Staff wages: $${GM.sim.staffBill(team)}M a year</span>`);
  }

  function marketTab(state, team) {
    const { STAFF_ROLES } = GM.data;
    const { card, table, button } = GM.ui;
    const list = [...state.staffMarket].sort((a, b) => a.role.localeCompare(b.role) || b.rating - a.rating);
    return card('Available staff', table(['Name', 'Job', 'Rating', 'Compared with yours', 'Specialty', 'Wage', ''], list.map(c => {
      const diff = c.rating - (team.staff[c.role]?.rating || 0);
      return [c.name, STAFF_ROLES[c.role].label, `<span class="font-bold text-white">${c.rating}</span>`, `<span class="${diff > 0 ? 'text-emerald-300' : 'text-rose-300'} font-bold">${diff > 0 ? '+' : ''}${diff}</span>`, c.specialty, `$${c.wage}M`, button('Hire', `GM.actions.hireStaff('${c.id}')`, 'primary')];
    }), 'The market refreshes every four weeks.') + '<p class="text-xs text-slate-400">Hiring replaces the person in that job, and you pay half of what is left on their contract.</p>');
  }

  function dutiesTab(state, team) {
    const { DUTIES } = GM.data;
    const { card, row, button } = GM.ui;
    return card('Who does what', Object.entries(DUTIES).map(([key, d]) => {
      const on = state.duties[key];
      return row(`<span class="font-semibold text-white">${d.label}</span> <span class="text-slate-400">${d.note}</span>`, `<span class="text-slate-300">${on ? team.staff[d.by].name : 'You'}</span>${button(on ? 'Take over' : 'Delegate', `GM.actions.toggleDuty('${key}')`, on ? 'plain' : 'primary')}`);
    }).join('') + '<p class="text-xs text-slate-400">Staff take over every duty while you are on holiday.</p>');
  }

  function staffTab(team) {
    const { card, row, button, empty } = GM.ui;
    const lead = (role, tone) => {
      const p = team.staff[role];
      return card('', `<div class="text-xs text-slate-400">${GM.data.STAFF_ROLES[role].label}</div><div class="font-bold text-white">${p.name}</div><div class="text-xs ${tone}">Rating ${p.rating}</div>`);
    };
    return `
      <div class="grid grid-cols-1 md:grid-cols-3 gap-3">${lead('headCoach', 'text-emerald-300')}${lead('trainer', 'text-sky-300')}${lead('scoutLead', 'text-amber-300')}</div>
      ${card('Staff meeting', GM.sim.backroomAdvice().map(t => row(`<span class="font-bold text-white">${t.from}</span><div class="text-slate-300">${t.text}</div>`, button(t.label, t.call, 'primary'))).join('') || empty('Nobody has anything to raise today.'))}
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
    return GM.ui.page(`Staff & Chemistry (${chem.chemistry}%)`, '', GM.ui.tabs('staffTab', tab, [['staff', 'Staff'], ['room', 'Dressing Room'], ['leaders', 'Leaders & Groups'], ['market', 'Hire Staff'], ['duties', 'Responsibilities']]), bodies[tab]());
  };
})(window.GM = window.GM || {});
