(function (GM) {
  'use strict';

  GM.views = GM.views || {};

  const post = id => GM.data.STAFF_POSTS[id];
  const face = (p, team) => `<span class="face" style="${GM.ui.clubVars(team?.id)}">${GM.ui.portrait(GM.staff.person(p, team))}</span>`;
  const named = (p, team) => `${face(p, team)}<div><b>${p.name}</b><small>${post(p.post).label}</small></div>`;
  const count = team => `${GM.staff.coaches(team).length} of ${GM.data.MAX_COACHES} coaches`;

  /** One line per person. What the job does, the contract and the buttons are in the pop-up a click away. */
  function staffTable(team, posts) {
    const { table, attr, button } = GM.ui;
    const lines = posts.flatMap(id => {
      const list = GM.staff.people(team, id);
      if (!list.length) return [{ cells: [`<b>${post(id).label}</b>`, '', button('Find one', `GM.actions.openStaffMarket('${id}')`)] }];
      return list.map(p => ({
        cells: [`<button class="person" onclick="event.stopPropagation(); GM.actions.openStaffMember('${p.id}')">${named(p, team)}</button>`, attr(p.rating), p.courseDays ? 'On a course' : p.strength],
        call: `class="opens" onclick="GM.actions.openStaffMember('${p.id}')"`
      }));
    });
    return table(['Name', 'Rating', 'Best at'], lines.map(l => l.cells), '', lines.map(l => l.call));
  }

  function openStaffMember(id) {
    const team = GM.core.getUserTeam();
    const p = GM.staff.find(team, id);
    if (!p) return;
    const { row, button } = GM.ui;
    const line = (label, value) => (value ? row(label, `<b>${value}</b>`) : '');
    GM.ui.showModal(`
      ${GM.ui.modalHead(p.name, post(p.post).label)}
      ${GM.ui.card('', `
        ${line('Helps with', post(p.post).effect)}
        ${line('Contract', `$${p.wage}M a year, ${GM.core.plural(p.years, 'year')}`)}
        ${line('On a course', p.courseDays && `${GM.core.plural(p.courseDays, 'day')} left`)}
      `)}
      <footer class="modal-foot">
        ${button('Let go', `GM.actions.letStaffGo('${p.id}')`)}
        ${p.courseDays ? '' : button('Send on a course', `GM.actions.sendStaffOnCourse('${p.id}')`)}
      </footer>
    `, { key: `staff:${p.id}`, label: p.name, draw: () => openStaffMember(id) });
  }

  function marketTab(state, team) {
    const { card, table, button, attr, select } = GM.ui;
    const posts = Object.keys(GM.data.STAFF_POSTS).filter(id => id !== 'headCoach');
    const only = posts.includes(state.ui.staffPost) ? state.ui.staffPost : '';
    const list = state.staffMarket.filter(c => !only || c.post === only).sort((a, b) => posts.indexOf(a.post) - posts.indexOf(b.post) || b.rating - a.rating);
    const filter = select([['', 'Every job'], ...posts.map(id => [id, post(id).label])], only, "GM.actions.setTab('staffPost', this.value)", 'aria-label="Job"');
    return card(count(team), table(['Name', 'Rating', 'Yours', 'Best at', 'Wage', ''], list.map(c => {
      const { replaces, problem } = GM.sim.hiringCheck(team, c);
      return [
        `<div class="person">${named(c, null)}</div>`,
        attr(c.rating),
        GM.staff.people(team, c.post).map(p => p.rating).join(', ') || 'None',
        c.strength,
        `$${c.wage}M`,
        problem ? `<span title="${problem}">Full</span>` : button(replaces ? 'Replace' : 'Hire', `GM.actions.hireStaff('${c.id}')`, 'primary')
      ];
    }), 'Nobody is free right now.'), filter);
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
    const { card, row, button } = GM.ui;
    const posts = Object.keys(GM.data.STAFF_POSTS).filter(id => id !== 'headCoach');
    const advice = GM.sim.backroomAdvice();
    return `
      <div class="split top">
        ${card(count(team), staffTable(team, posts.filter(id => !post(id).office)), button('Hire', "GM.actions.openStaffMarket('')"))}
        <div class="stack">
          ${card('Analysts and scouts', staffTable(team, posts.filter(id => post(id).office)))}
          ${advice.length ? card('Advice', advice.slice(0, 3).map(t => row(`<b>${t.from}</b><div class="text-slate-300">${t.text}</div>`, button(t.label, t.call))).join('')) : ''}
        </div>
      </div>
    `;
  }

  /** How everyone feels about you, and the last thing that changed it. */
  function bondsTab(state, team) {
    const { card, row, playerCell, bondWord } = GM.ui;
    const { bonds } = GM;
    const why = (kind, who) => { const e = bonds.last(kind, who); return e ? `<small class="${e.up ? 'up' : 'down'}">${GM.core.escapeHtml(e.why)}</small>` : ''; };
    const line = (kind, who, name) => row(name, `<span class="bond">${bondWord(kind, who)}${why(kind, who)}</span>`);
    const list = (kind, people, name) => people.slice().sort((a, b) => bonds.of(kind, b) - bonds.of(kind, a)).map(p => line(kind, p, name(p))).join('');
    const boss = bonds.owner(team);
    return `
      <div class="split top">
        <div class="stack">
          ${card('Owner', line('owner', team, `<div><b>${boss.name}</b><small class="under">${boss.type.label}</small></div>`))}
          ${card('Reporters', list('reporter', GM.interviews.ensurePress(state).journalists, j => `<div><b>${j.name}</b><small class="under">${j.outlet}, ${GM.data.PRESS.JOURNALIST_STYLES[j.style].label.toLowerCase()}</small></div>`))}
          ${card('Staff', list('staff', bonds.staffOf(team), p => `<button class="person" onclick="GM.actions.openStaffMember('${p.id}')">${named(p, team)}</button>`))}
        </div>
        ${card('Players', list('player', GM.core.getTeamPlayers(team.id, 'NBA'), p => playerCell(p)))}
      </div>`;
  }

  GM.actions = GM.actions || {};
  GM.actions.openStaffMember = openStaffMember;

  GM.views.staff = function viewStaff() {
    const state = GM.core.getState();
    const team = GM.core.getUserTeam();
    const chem = GM.core.computeTeamChemistry(team);
    const bodies = {
      staff: () => staffTab(team),
      room: () => GM.tabs.dressingRoom(state, team),
      leaders: () => GM.tabs.hierarchy(team) + GM.tabs.socialGroups(team),
      bonds: () => bondsTab(state, team),
      market: () => marketTab(state, team),
      duties: () => dutiesTab(state, team)
    };
    const tab = bodies[state.ui.staffTab] ? state.ui.staffTab : 'staff';
    return GM.ui.page('Staff & Chemistry', `Team chemistry is ${chem.chemistry}%.`, GM.ui.tabs('staffTab', tab, [['staff', 'Staff'], ['room', 'Dressing Room'], ['leaders', 'Leaders & Groups'], ['bonds', 'Relationships'], ['market', 'Hire Staff'], ['duties', 'Responsibilities']]), bodies[tab]());
  };
})(window.GM = window.GM || {});
