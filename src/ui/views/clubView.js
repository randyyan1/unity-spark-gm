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
      <div class="split">
        ${card('This season', state.board.objectives.map(o => row(`<b>${o.title}</b> <small>now ${now[o.metric]}</small>`, tag(met(o) ? 'On track' : 'Behind', met(o) ? 'good' : 'bad'))).join(''), `<span>Job security <b>${team.ownerPatience}%</b></span>`)}
        ${card('Club culture', state.vision.culture.map(c => {
          const ok = GM.sim.cultureMet(state, c.id);
          return row(`<b>${c.label}</b> <small>${c.weight}</small>`, tag(ok ? 'Met' : 'Not met', ok ? 'good' : 'warn'));
        }).join(''))}
        ${card('Three-year plan', state.vision.plan.map(p => row(`<b>${GM.core.seasonName(p.season)}</b> <small>win ${p.wins} games</small>`, p.result == null ? tag(p.season === state.season ? 'Current' : 'Upcoming', 'info') : tag(`${p.result} wins`, p.result >= p.wins ? 'good' : 'bad'))).join(''))}
        ${card('Supporter confidence', fans.parts.map(p => `<div class="gauge"><span>${p.label}</span>${GM.ui.attr(p.value)}${meter(p.value)}</div>`).join(''), `<span>Overall <b>${state.fanApproval}%</b></span>`)}
      </div>
    `;
  }

  function facilitiesTab(state, team) {
    const { card, tag } = GM.ui;
    const pips = n => `<div class="pips">${Array.from({ length: 10 }, (_, i) => `<i class="${i < n ? 'on' : ''}"></i>`).join('')}</div>`;
    return card('Facilities', Object.entries(GM.data.FACILITIES).map(([key, f]) => {
      const job = team.projects.find(p => p.key === key);
      return `<div class="gauge"><span><b>${f.label}</b><small class="under">${f.effect}</small></span><span>${job ? tag(`Upgrade ready in ${job.daysLeft} days`, 'info') : ''} Level <b class="fig">${team.facilities[key]}</b> of 10</span>${pips(team.facilities[key])}</div>`;
    }).join('') + '<p class="note">Ask for upgrades under Board Requests.</p>');
  }

  function requestsTab(state, team) {
    const { card, row, select, button, field } = GM.ui;
    const wait = 15 - (GM.sim.clock(state) - (state.lastRequestAt || 0));
    return card('Ask the board', `
      ${field('Your argument', select([['results', 'Our results have earned it'], ['ambition', 'It shows ambition'], ['finances', 'We can afford it'], ['ultimatum', 'Agree, or I may walk']], state.ui.boardArg || 'results', "GM.actions.setTab('boardArg', this.value)", 'id="board-arg"'))}
      <p class="note">${wait > 0 ? `The board will hear another request in ${wait} day${wait === 1 ? '' : 's'}.` : 'The board will hear one request now. An ultimatum works best with a strong reputation, and costs you if it fails.'} The club has ${GM.ui.money(team.finances.cash)} in cash.</p>
      ${GM.sim.requestCatalog(team).map(r => row(`<b>${r.label}</b><small class="under">${r.note}${r.cost ? `, $${r.cost}M` : ''}</small>`, button('Request', `GM.actions.makeBoardRequest('${r.id}')`, 'primary', wait > 0 || r.blocked))).join('')}
    `);
  }

  function commercialTab(state, team) {
    const { card, row, button, tag, empty } = GM.ui;
    const gate = GM.sim.gateFor(team, state);
    return `
      <div class="split">
        ${card('Sponsors', Object.entries(GM.data.SPONSOR_SLOTS).map(([slot, s]) => {
          const deal = team.sponsors[slot];
          if (deal) return row(`<b>${s.label}</b><small class="under">${deal.brand}, $${deal.annual}M a year${deal.bonus ? `, $${deal.bonus}M more for ${deal.bonusWins} wins` : ''}</small>`, tag(`${deal.years} season${deal.years === 1 ? '' : 's'} left`, 'good'));
          const offers = state.sponsorOffers.filter(o => o.slot === slot);
          return `<div class="offers"><h4>${s.label}</h4>${offers.map(o => row(`<b>${o.brand}</b><small class="under">$${o.annual}M a year, ${o.years} season${o.years === 1 ? '' : 's'}${o.bonus ? `, plus $${o.bonus}M for ${o.bonusWins} wins` : ''}</small>`, button('Sign', `GM.actions.signSponsor('${o.id}')`, 'primary'))).join('') || empty('New offers arrive next season.')}</div>`;
        }).join(''))}
        ${card('Tickets', `
          <div class="security"><b id="ticket-price">$${team.ticketPrice}</b><span>Average ticket price</span></div>
          <input type="range" min="50" max="180" step="5" value="${team.ticketPrice}" aria-label="Average ticket price" oninput="document.getElementById('ticket-price').textContent = '$' + this.value" onchange="GM.actions.setTicketPrice(this.value)" />
          ${row('Expected crowd', `<b>${gate.crowd.toLocaleString('en-US')} </b> of ${gate.capacity.toLocaleString('en-US')}`)}
          ${row('Gate income compared with a normal night', `<b>${Math.round(gate.factor * 100)}%</b>`)}
          <p class="note">Higher prices bring in more per seat but empty the building and annoy supporters.</p>
        `)}
      </div>
    `;
  }

  function mediaTab(state) {
    const { card, table, row, tag, empty } = GM.ui;
    const press = GM.interviews.ensurePress(state);
    const stories = GM.interviews.board ? GM.interviews.board(state).slice(0, 5) : [];
    const recent = (press.history || []).slice(0, 6);
    const esc = GM.core.escapeHtml;
    return `
      <div class="split">
        ${card('Beat reporters', table(['Reporter', 'Outlet', 'Style', 'Relation'], (press.journalists || []).map(j => [
          `<b>${esc(j.name)}</b>`,
          esc(j.outlet),
          (GM.data.PRESS.JOURNALIST_STYLES[j.style]?.label || j.style),
          GM.ui.bondWord ? GM.ui.bondWord('reporter', j) : `<b class="fig">${j.relation}</b>`
        ]), 'No beat reporters yet.'), `<span>Media Rep <b>${state.mediaRep ?? 60}%</b></span>`)}
        <div class="stack">
          ${card('Active storylines', stories.map(r => row(`<b>${esc(r.label)}</b>${r.about ? ` <small>(${esc(r.about)})</small>` : ''}`, tag(r.asked ? 'Asked' : 'Hot', r.asked ? 'info' : 'warn'))).join('') || empty('No major media storylines today.'))}
          ${card('Recent headlines', recent.map(h => row(`<b>"${esc((h.text || '').slice(0, 72))}"</b><small class="under">${h.player ? 'Player quote' : h.delegated ? 'Assistant' : 'You'} • Day ${h.day || state.dayOfYear}</small>`, tag(h.answer || 'note', 'info'))).join('') || empty('No press conferences recorded yet.'))}
        </div>
      </div>
    `;
  }

  GM.views.club = function viewClub() {
    const state = GM.core.getState();
    const team = GM.core.getUserTeam();
    const bodies = { vision: visionTab, media: mediaTab, requests: requestsTab, facilities: facilitiesTab, commercial: commercialTab, profile: GM.tabs.gmProfile, jobs: GM.tabs.jobCenter };
    const tab = bodies[state.ui.clubTab] ? state.ui.clubTab : 'vision';
    const tabBar = GM.ui.tabs('clubTab', tab, [['vision', 'Club Vision'], ['media', 'Media & Press'], ['requests', 'Board Requests'], ['facilities', 'Facilities'], ['commercial', 'Sponsors & Tickets'], ['profile', 'Your Coach'], ['jobs', 'Job Center']]);
    return GM.ui.page('Club & Career', '', tabBar, bodies[tab](state, team));
  };
})(window.GM = window.GM || {});
