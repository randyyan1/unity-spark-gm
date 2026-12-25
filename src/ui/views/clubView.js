(function (GM) {
  'use strict';

  GM.views = GM.views || {};

  function visionTab(state, team) {
    const { card, row, tag, meter } = GM.ui;
    const fans = GM.sim.supporterConfidence(state);
    const chem = GM.core.computeTeamChemistry(team).chemistry;
    const now = { wins: team.w, payroll: GM.core.getTeamPayroll(team.id), chemistry: chem, cash: Math.round(team.finances.cash) };
    const met = o => (o.metric === 'payroll' ? now.payroll <= o.target : o.metric === 'wins' ? now.wins >= (o.target * state.gamesPlayed) / 82 : now[o.metric] >= o.target);
    return `
      <div class="grid grid-cols-1 lg:grid-cols-2 gap-4">
        ${card('This season', state.board.objectives.map(o => row(`<span class="font-semibold text-white">${o.title}</span> <span class="text-slate-400">now ${now[o.metric]}</span>`, tag(met(o) ? 'On track' : 'Behind', met(o) ? 'good' : 'bad'))).join(''), `<span class="text-xs font-bold text-amber-300">Job security ${team.ownerPatience}%</span>`)}
        ${card('Club culture', state.vision.culture.map(c => {
          const ok = GM.sim.cultureMet(state, c.id);
          return row(`<span class="font-semibold text-white">${c.label}</span> <span class="text-slate-400">${c.weight}</span>`, tag(ok ? 'Met' : 'Not met', ok ? 'good' : 'warn'));
        }).join(''))}
        ${card('Three-year plan', state.vision.plan.map(p => row(`<span class="font-semibold text-white">Season ${p.season}</span> <span class="text-slate-400">win ${p.wins} games</span>`, p.result == null ? tag(p.season === state.season ? 'Current' : 'Upcoming', 'info') : tag(`${p.result} wins`, p.result >= p.wins ? 'good' : 'bad'))).join(''))}
        ${card('Supporter confidence', fans.parts.map(p => `<div class="space-y-1 text-xs"><div class="flex justify-between"><span class="text-slate-300">${p.label}</span><span class="font-bold">${p.value}</span></div>${meter(p.value)}</div>`).join(''), `<span class="text-xs font-bold text-sky-300">Overall ${state.fanApproval}%</span>`)}
      </div>
    `;
  }

  function facilitiesTab(state, team) {
    const { card, row, tag, meter } = GM.ui;
    return card('Facilities', Object.entries(GM.data.FACILITIES).map(([key, f]) => {
      const job = team.projects.find(p => p.key === key);
      return `<div class="space-y-1.5">${row(`<span class="font-bold text-white">${f.label}</span> <span class="text-slate-400">${f.effect}</span>`, `${job ? tag(`Upgrade ready in ${job.daysLeft} days`, 'info') : ''}<span class="font-bold text-white">Level ${team.facilities[key]} of 10</span>`)}${meter(team.facilities[key] * 10)}</div>`;
    }).join('') + '<p class="text-xs text-slate-400">Ask for upgrades under Board Requests.</p>');
  }

  function requestsTab(state, team) {
    const { card, row, select, button, field } = GM.ui;
    const wait = 15 - (GM.sim.clock(state) - (state.lastRequestAt || 0));
    return card('Ask the board', `
      ${field('Your argument', select([['results', 'Our results have earned it'], ['ambition', 'It shows ambition'], ['finances', 'We can afford it'], ['ultimatum', 'Agree, or I may walk']], state.ui.boardArg || 'results', "GM.actions.setTab('boardArg', this.value)", 'id="board-arg"'))}
      <p class="text-xs text-slate-400">${wait > 0 ? `The board will hear another request in ${wait} day(s).` : 'The board will hear one request now. An ultimatum works best with a strong reputation, and costs you if it fails.'} The club has $${team.finances.cash}M in cash.</p>
      ${GM.sim.requestCatalog(team).map(r => row(`<span class="font-semibold text-white">${r.label}</span> <span class="text-slate-400">${r.note}${r.cost ? `, $${r.cost}M` : ''}</span>`, button('Request', `GM.actions.makeBoardRequest('${r.id}')`, 'primary', wait > 0 || r.blocked))).join('')}
    `);
  }

  function commercialTab(state, team) {
    const { card, row, button, tag, empty } = GM.ui;
    const gate = GM.sim.gateFor(team, state);
    return `
      <div class="grid grid-cols-1 lg:grid-cols-2 gap-4">
        ${card('Sponsors', Object.entries(GM.data.SPONSOR_SLOTS).map(([slot, s]) => {
          const deal = team.sponsors[slot];
          if (deal) return row(`<span class="font-bold text-white">${s.label}</span> <span class="text-slate-400">${deal.brand}, $${deal.annual}M a year${deal.bonus ? `, $${deal.bonus}M more for ${deal.bonusWins} wins` : ''}</span>`, tag(`${deal.years} season(s) left`, 'good'));
          const offers = state.sponsorOffers.filter(o => o.slot === slot);
          return `<div class="space-y-2"><div class="text-xs font-bold text-slate-300">${s.label}</div>${offers.map(o => row(`<span class="font-semibold text-white">${o.brand}</span> <span class="text-slate-400">$${o.annual}M a year, ${o.years} season(s)${o.bonus ? `, plus $${o.bonus}M for ${o.bonusWins} wins` : ''}</span>`, button('Sign', `GM.actions.signSponsor('${o.id}')`, 'primary'))).join('') || empty('New offers arrive next season.')}</div>`;
        }).join(''))}
        ${card('Tickets', `
          <label class="text-xs block space-y-2">
            <span class="text-slate-400">Average ticket price: <span class="font-bold text-white">$${team.ticketPrice}</span></span>
            <input type="range" min="50" max="180" step="5" value="${team.ticketPrice}" onchange="GM.actions.setTicketPrice(this.value)" class="w-full accent-emerald-400" />
          </label>
          ${row('<span class="text-slate-400">Expected crowd</span>', `${gate.crowd.toLocaleString('en-US')} of ${gate.capacity.toLocaleString('en-US')}`)}
          ${row('<span class="text-slate-400">Gate income compared with a normal night</span>', `${Math.round(gate.factor * 100)}%`)}
          <p class="text-xs text-slate-400">Higher prices bring in more per seat but empty the building and annoy supporters.</p>
        `)}
      </div>
    `;
  }

  GM.views.club = function viewClub() {
    const state = GM.core.getState();
    const team = GM.core.getUserTeam();
    const bodies = { vision: visionTab, requests: requestsTab, facilities: facilitiesTab, commercial: commercialTab, profile: GM.tabs.gmProfile, jobs: GM.tabs.jobCenter };
    const tab = bodies[state.ui.clubTab] ? state.ui.clubTab : 'vision';
    const tabBar = GM.ui.tabs('clubTab', tab, [['vision', 'Club Vision'], ['requests', 'Board Requests'], ['facilities', 'Facilities'], ['commercial', 'Sponsors & Tickets'], ['profile', 'GM Profile'], ['jobs', 'Job Center']]);
    return GM.ui.page('Club & Career', '', tabBar, bodies[tab](state, team));
  };
})(window.GM = window.GM || {});
