(function (GM) {
  'use strict';

  GM.views = GM.views || {};

  const years = n => GM.core.plural(n, 'year');
  const post = id => GM.data.STAFF_POSTS[id];
  const face = (p, team) => `<span class="face" style="${GM.ui.clubVars(team?.id)}">${GM.ui.portrait(GM.staff.person(p, team))}</span>`;
  const cell = (p, team, note) => `<div class="person">${face(p, team)}<div><b>${p.name}</b><small>${note}</small></div></div>`;

  function staffTable(team, posts) {
    const { table, attr, button, tag } = GM.ui;
    const rows = posts.flatMap(id => {
      const list = GM.staff.people(team, id);
      if (!list.length) {
        return [[`<b>${post(id).label}</b>`, tag('Nobody', 'warn'), '', '', post(id).effect, button('Find one', `GM.actions.openStaffMarket('${id}')`)]];
      }
      return list.map(p => [
        cell(p, team, post(id).label),
        attr(p.rating),
        p.strength,
        `<span class="nowrap">$${p.wage}M, ${years(p.years)}</span>`,
        post(id).effect,
        `<span class="staff-acts">${p.courseDays ? tag(`On a course, ${GM.core.plural(p.courseDays, 'day')}`, 'info') : button('Course', `GM.actions.sendStaffOnCourse('${p.id}')`)}${button('Let go', `GM.actions.letStaffGo('${p.id}')`)}</span>`
      ]);
    });
    return table(['Name', 'Rating', 'Best at', 'Contract', 'Helps with', ''], rows);
  }

  const countLine = team => `You have ${GM.staff.coaches(team).length} of ${GM.data.MAX_COACHES} coaches. Analysts and scouts are not counted.`;

  function marketTab(state, team) {
    const { card, table, button, attr, select } = GM.ui;
    const posts = Object.keys(GM.data.STAFF_POSTS).filter(id => id !== 'headCoach');
    const only = posts.includes(state.ui.staffPost) ? state.ui.staffPost : '';
    const list = state.staffMarket.filter(c => !only || c.post === only).sort((a, b) => posts.indexOf(a.post) - posts.indexOf(b.post) || b.rating - a.rating);
    const filter = select([['', 'Every job'], ...posts.map(id => [id, post(id).label])], only, "GM.actions.setTab('staffPost', this.value)", 'aria-label="Job"');
    return card('Available staff', table(['Name', 'Rating', 'You have', 'Best at', 'Wage', ''], list.map(c => {
      const { replaces, problem } = GM.sim.hiringCheck(team, c);
      const have = GM.staff.people(team, c.post).map(p => p.rating).join(', ');
      return [
        cell(c, null, post(c.post).label),
        attr(c.rating),
        have || 'Nobody',
        c.strength,
        `$${c.wage}M`,
        `${button(replaces ? 'Replace yours' : 'Hire', `GM.actions.hireStaff('${c.id}')`, 'primary', !!problem)}${problem ? `<small class="under">${problem}</small>` : ''}`
      ];
    }), 'Nobody is free for this job right now.'), filter) + `<p class="note">${countLine(team)} New people come every four weeks.</p>`;
  }

  function dutiesTab(state, team) {
    const { DUTIES } = GM.data;
    const { card, row, button } = GM.ui;
    return card('Who does what', Object.entries(DUTIES).map(([key, d]) => {
      const on = state.duties[key];
      return row(`<b>${d.label}</b><small class="under">${d.note}</small>`, `<span class="text-slate-300">${on ? GM.staff.voice(team, d.by).name : 'You'}</span>${button(on ? 'Take over' : 'Delegate', `GM.actions.toggleDuty('${key}')`, on ? 'plain' : 'primary')}`);
    }).join('') + '<p class="note">Staff take over every duty while you are on holiday.</p>');
  }

  function staffTab(team) {
    const { card, row, button, empty } = GM.ui;
    const all = Object.keys(GM.data.STAFF_POSTS).filter(id => id !== 'headCoach');
    return `
      ${card('Staff meeting', GM.sim.backroomAdvice().map(t => row(`<b>${t.from}</b><div class="text-slate-300">${t.text}</div>`, button(t.label, t.call, 'primary'))).join('') || empty('Nobody has anything to raise today.'))}
      ${card('Coaching staff', staffTable(team, all.filter(id => !post(id).office)), `<span>${GM.staff.coaches(team).length} of ${GM.data.MAX_COACHES}</span>${button('Hire', "GM.actions.openStaffMarket('')")}`)}
      ${card('Analysts and scouts', staffTable(team, all.filter(id => post(id).office)), `<span>All staff wages: $${GM.sim.staffBill(team)}M a year</span>`)}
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
