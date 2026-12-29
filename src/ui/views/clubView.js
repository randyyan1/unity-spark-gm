(function (GM) {
  'use strict';

  GM.views = GM.views || {};
  GM.actions = GM.actions || {};

  const esc = s => GM.core.escapeHtml(s == null ? '' : String(s));

  // ---- SVG jersey kits & League History chart -------------------------------

  function jerseySvg(primary, secondary, label) {
    return `
      <div class="cs-kit">
        <svg viewBox="0 0 64 72" width="54" height="62" aria-label="${esc(label)} jersey">
          <path d="M18 6 L24 6 Q32 16 40 6 L46 6 L56 18 L49 26 L46 23 L46 66 L18 66 L18 23 L15 26 L8 18 Z"
            fill="${primary}" stroke="${secondary}" stroke-width="2.2" stroke-linejoin="round"/>
          <path d="M24 6 Q32 17 40 6" fill="none" stroke="${secondary}" stroke-width="2.4"/>
          <rect x="24" y="28" width="16" height="4" rx="2" fill="${secondary}" opacity="0.85"/>
          <rect x="27" y="36" width="10" height="14" rx="2" fill="${secondary}" opacity="0.9"/>
        </svg>
        <small>${esc(label)}</small>
      </div>`;
  }

  function leagueHistoryChart(state, team, series, compareId) {
    const compareTeam = compareId ? GM.core.getTeam(compareId) : null;
    const compareSeries = compareTeam ? GM.clubSite.seasonSeries(state, compareTeam.id) : null;
    const W = 540, H = 175, padL = 34, padR = 16, padT = 16, padB = 28;
    const innerW = W - padL - padR;
    const innerH = H - padT - padB;
    const n = Math.max(2, series.length);
    const xOf = i => padL + (i / (n - 1)) * innerW;
    const yOf = pos => padT + ((GM.core.clamp(pos, 1, 15) - 1) / 14) * innerH;

    const colors = (GM.data.TEAM_COLORS && GM.data.TEAM_COLORS[team.id]) || ['#6ec88f', '#ffffff'];
    const lineColor = colors[0] === '#1c1c1f' ? '#94a3b8' : colors[0];
    const cmpColors = compareTeam && GM.data.TEAM_COLORS?.[compareTeam.id] ? GM.data.TEAM_COLORS[compareTeam.id] : ['#a855f7', '#ffffff'];
    const cmpColor = cmpColors[0] === lineColor ? '#f59e0b' : cmpColors[0] === '#1c1c1f' ? '#cbd5e1' : cmpColors[0];

    const pts = series.map((s, i) => [xOf(i), yOf(s.pos), s]);
    const pathD = pts.map(([x, y], i) => `${i ? 'L' : 'M'}${x.toFixed(1)},${y.toFixed(1)}`).join(' ');

    const cmpPts = compareSeries ? compareSeries.slice(-series.length).map((s, i) => [xOf(i), yOf(s.pos), s]) : [];
    const cmpD = cmpPts.length ? cmpPts.map(([x, y], i) => `${i ? 'L' : 'M'}${x.toFixed(1)},${y.toFixed(1)}`).join(' ') : '';

    const gridLines = [1, 4, 8, 12, 15].map(rank => {
      const y = yOf(rank).toFixed(1);
      return `<line x1="${padL}" y1="${y}" x2="${W - padR}" y2="${y}" class="cs-chart-grid" />
        <text x="${padL - 8}" y="${Number(y) + 3.5}" text-anchor="end" class="cs-chart-axis">${rank}</text>`;
    }).join('');

    const xLabels = pts.filter((_, i) => i % 2 === 0 || i === pts.length - 1).map(([x, , s]) =>
      `<text x="${x.toFixed(1)}" y="${H - 8}" text-anchor="middle" class="cs-chart-axis">${esc(s.label)}</text>`
    ).join('');

    const dots = pts.map(([x, y, s]) =>
      `<circle cx="${x.toFixed(1)}" cy="${y.toFixed(1)}" r="${s.current ? 4.5 : 3.2}" fill="${s.current ? '#fff' : lineColor}" stroke="${lineColor}" stroke-width="2">
        <title>${esc(team.name)} (${s.label}): ${GM.core.ordinal(s.pos)} in ${team.conf}</title>
      </circle>`
    ).join('');

    const cmpDots = cmpPts.map(([x, y, s]) =>
      `<circle cx="${x.toFixed(1)}" cy="${y.toFixed(1)}" r="2.8" fill="${cmpColor}">
        <title>${esc(compareTeam.name)} (${s.label}): ${GM.core.ordinal(s.pos)} in ${compareTeam.conf}</title>
      </circle>`
    ).join('');

    const compareOpts = [`<option value="">None</option>`,
      ...state.teams.filter(t => t.id !== team.id).sort((a, b) => a.name.localeCompare(b.name))
        .map(t => `<option value="${t.id}" ${t.id === compareId ? 'selected' : ''}>${esc(t.name)}</option>`)
    ].join('');

    return `
      <div class="cs-chart-head">
        <h4>League History <small>(${team.conf}ern Conference Finish)</small></h4>
        <label class="cs-compare-wrap"><span>Compare With</span>
          <select onchange="GM.actions.setClubCompare(this.value)">${compareOpts}</select>
        </label>
      </div>
      <svg class="cs-chart" viewBox="0 0 ${W} ${H}" aria-label="League finish history">
        ${gridLines}
        <line x1="${padL}" y1="${padT}" x2="${padL}" y2="${H - padB}" class="cs-chart-axis-line" />
        <line x1="${padL}" y1="${H - padB}" x2="${W - padR}" y2="${H - padB}" class="cs-chart-axis-line" />
        ${cmpD ? `<path d="${cmpD}" fill="none" stroke="${cmpColor}" stroke-width="2" stroke-dasharray="4 3" opacity="0.85" />${cmpDots}` : ''}
        <path d="${pathD}" fill="none" stroke="${lineColor}" stroke-width="2.4" />
        ${dots}
        ${xLabels}
      </svg>
      <div class="cs-chart-legend">
        <span><i style="background:${lineColor}"></i><b>${esc(team.name)}</b> (${GM.core.ordinal(series[series.length - 1]?.pos || 8)} in ${team.conf})</span>
        ${compareTeam ? `<span><i style="background:${cmpColor}"></i><b>${esc(compareTeam.name)}</b> (${GM.core.ordinal(compareSeries[compareSeries.length - 1]?.pos || 8)} in ${compareTeam.conf})</span>` : ''}
      </div>`;
  }

  // ---- Club Site: Overview tab (FM-inspired layout) -------------------------

  function overviewTab(state, team) {
    const prof = GM.clubSite.profile(state, team.id);
    const { meta: m, rival, series, totalTitles, totalHonours, honours, bestSeason, background, coachHistory, landmarks, facilityLabel } = prof;
    const colors = (GM.data.TEAM_COLORS && GM.data.TEAM_COLORS[team.id]) || ['#0b7a43', '#f4f4f0'];
    const fac = team.facilities || {};
    const facKeys = [
      ['Arena', m.arena, fac.training || 7],
      ['Training', facilityLabel(fac.training || 6).text, fac.training || 6],
      ['Youth / G League', facilityLabel(fac.gleague || 6).text, fac.gleague || 6],
      ['Scouting', facilityLabel(fac.scouting || 6).text, fac.scouting || 6],
      ['Medical', facilityLabel(fac.medical || 6).text, fac.medical || 6]
    ];

    return `
      <div class="cs-layout">
        <aside class="cs-side">
          <section class="pf-panel">
            <header class="pf-panel-head"><h4>About Club</h4></header>
            <div class="cs-kits">
              ${jerseySvg(colors[0], colors[1], 'Home')}
              ${jerseySvg('#f1f5f9', colors[0], 'Away')}
              ${jerseySvg('#171c24', colors[0], 'Statement')}
            </div>
            <dl class="cs-about-grid">
              <div><dt>Founded</dt><dd>${m.founded}</dd></div>
              <div><dt>Status</dt><dd>NBA Franchise</dd></div>
              <div><dt>Nickname</dt><dd>${esc(m.nickname)}</dd></div>
              <div><dt>Division</dt><dd>${esc(team.div)} (${esc(team.conf)})</dd></div>
              <div class="cs-span2"><dt>Arena</dt><dd>${esc(m.arena)}</dd></div>
              <div class="cs-span2"><dt>G League Affiliate</dt><dd>${esc(team.gName)} (${team.gw}-${team.gl})</dd></div>
              ${rival ? `<div class="cs-span2"><dt>Fierce Rival</dt><dd><button class="link" data-ctx-team="${rival.id}" onclick="GM.actions.openTeamPage('${rival.id}')">${esc(rival.name)}</button></dd></div>` : ''}
            </dl>
          </section>

          <section class="pf-panel">
            <header class="pf-panel-head"><h4>Franchise History</h4></header>
            <div class="cs-hist-summary">
              <div class="cs-hist-item">
                <span class="cs-trophy" aria-hidden="true">&#127942;</span>
                <div><b>${GM.core.plural(totalTitles, 'NBA Championship')}</b><small>${GM.core.plural(totalHonours, 'major honour')}</small></div>
              </div>
              <div class="cs-hist-item">
                <span class="cs-medal" aria-hidden="true">&#9733;</span>
                <div><b>${GM.core.ordinal(bestSeason.pos)} in ${team.conf} (${esc(bestSeason.label)})</b><small>Highest recent conference finish</small></div>
              </div>
            </div>
          </section>

          <section class="pf-panel">
            <header class="pf-panel-head"><h4>Facilities</h4></header>
            <div class="cs-fac-list">
              ${facKeys.map(([label, text, lvl]) => {
                const fl = facilityLabel(lvl);
                return `<div class="cs-fac-row"><span>${esc(label)}</span><b class="cs-fac-${fl.cls}">${esc(text)}</b></div>`;
              }).join('')}
            </div>
          </section>
        </aside>

        <div class="cs-main">
          <div class="cs-main-grid">
            <div class="cs-main-left">
              <section class="pf-panel">
                <header class="pf-panel-head"><h4>Franchise Overview</h4></header>
                <div class="cs-bg-copy">
                  ${background.map(para => `<p>${esc(para)}</p>`).join('')}
                </div>
              </section>

              <section class="pf-panel">
                ${leagueHistoryChart(state, team, series, state.ui.clubCompareId || '')}
              </section>
            </div>

            <div class="cs-main-right">
              <section class="pf-panel">
                <header class="pf-panel-head"><h4>Banners & Hardware</h4><span class="pf-muted">${GM.core.plural(totalHonours, 'Honour')}</span></header>
                <div class="cs-honours">
                  ${honours.map(h => `<div class="cs-honour-row"><span class="cs-trophy" aria-hidden="true">&#127942;</span><b>${h.count}</b><span>${esc(h.label)}</span></div>`).join('')}
                </div>
              </section>

              <div class="cs-sub-two">
                <section class="pf-panel">
                  <header class="pf-panel-head"><h4>Franchise Records</h4></header>
                  <div class="cs-rec-block">
                    <b>${GM.core.ordinal(bestSeason.pos)} in ${team.conf}</b>
                    <small>${esc(bestSeason.label)} · Best finish</small>
                    <b style="margin-top:8px">Prestige ${team.prestige}</b>
                    <small>Payroll $${GM.core.getTeamPayroll(team.id)}M</small>
                  </div>
                </section>
                <section class="pf-panel">
                  <header class="pf-panel-head"><h4>Landmarks</h4></header>
                  <div class="cs-land-list">
                    ${landmarks.map(l => `<div><b>${esc(l.title)}</b><small>${esc(l.sub)}</small></div>`).join('') || '<p class="pf-muted">Season underway.</p>'}
                  </div>
                </section>
              </div>

              <section class="pf-panel">
                <header class="pf-panel-head"><h4>Coach &amp; Front Office History</h4><span class="pf-muted">${coachHistory.length === 1 ? '1 entry' : `${coachHistory.length} entries`}</span></header>
                <div class="cs-mgr-list">
                  ${coachHistory.map(c => `<div class="cs-mgr-row"><div><b>${esc(c.name)}</b><small>${esc(c.role)}</small></div><span>${esc(c.span)}</span></div>`).join('')}
                </div>
              </section>
            </div>
          </div>
        </div>
      </div>`;
  }

  // ---- Club Site: Legacy tab (Legends, Icons & Fan Favorites) ----------

  function legacyCard(entry) {
    const nameHtml = entry.id
      ? `<button class="link cs-leg-name" data-ctx-player="${entry.id}" onclick="GM.actions.openPlayerModal('${entry.id}')">${esc(entry.name)}</button>`
      : `<span class="cs-leg-name">${esc(entry.name)}</span>`;
    const statLine = entry.gp > 0
      ? `${entry.gp} GP · ${entry.ppg} PPG · ${entry.rpg} RPG · ${entry.apg} APG`
      : `${entry.seasons} ${entry.seasons === 1 ? 'season' : 'seasons'}`;
    return `
      <div class="cs-leg-row">
        <div class="cs-leg-top">
          ${nameHtml}
          <span class="pf-muted">${esc(entry.pos)} · ${esc(entry.years)}</span>
        </div>
        <div class="cs-leg-meta">
          <span>${esc(entry.awards.length ? entry.awards.slice(0, 2).join(' · ') : entry.reason)}</span>
          <small>${esc(statLine)}</small>
        </div>
      </div>`;
  }

  function legacyTab(state, team) {
    const leg = GM.clubSite.legacy(state, team.id);
    const rafters = GM.clubSite.retiredJerseysOf ? GM.clubSite.retiredJerseysOf(state, team.id) : [];
    const retiredNames = new Set(rafters.map(r => r.name));
    const isMine = team.id === state.userTeamId;
    const withRetire = (e, allowRetire) => {
      const cardHtml = legacyCard(e);
      if (!isMine || !allowRetire || retiredNames.has(e.name) || e.onClub) return cardHtml;
      const safeName = esc(e.name).replace(/'/g, "\'");
      const safeYrs = esc(e.years || '').replace(/'/g, "\'");
      const safePos = esc(e.pos || '').replace(/'/g, "\'");
      return `<div class="cs-leg-wrap">${cardHtml}<button class="cs-retire-btn" onclick="GM.actions.retireJersey('${safeName}','${safeYrs}','${safePos}')">Retire Jersey</button></div>`;
    };
    return `
      ${rafters.length ? `
      <section class="pf-panel cs-rafters-panel">
        <header class="pf-panel-head">
          <h4>Retired Numbers · Arena Rafters</h4>
          <span class="pf-muted">${rafters.length} retired</span>
        </header>
        <div class="cs-rafters-row">
          ${rafters.map(r => `
            <div class="cs-rafter-banner">
              <strong>#${r.number}</strong>
              <b>${esc(r.name)}</b>
              <small>${esc(r.years)}</small>
            </div>`).join('')}
        </div>
      </section>` : ''}
      <p class="cs-leg-intro">Ranked by performance, longevity, peak impact, and awards won with the <b>${esc(team.name)}</b> compared against every player in club history. Active players climb tiers as they build their resume.</p>
      <div class="cs-leg-grid">
        <section class="pf-panel cs-leg-col">
          <header class="pf-panel-head">
            <h4>Legends</h4>
            <span class="pf-muted">${leg.legends.length}</span>
          </header>
          <div class="cs-leg-list">
            ${leg.legends.map(e => withRetire(e, true)).join('') || GM.ui.empty('No club legends yet.')}
          </div>
        </section>

        <section class="pf-panel cs-leg-col">
          <header class="pf-panel-head">
            <h4>Icons</h4>
            <span class="pf-muted">${leg.icons.length}</span>
          </header>
          <div class="cs-leg-list">
            ${leg.icons.map(e => withRetire(e, true)).join('') || GM.ui.empty('No club icons yet.')}
          </div>
        </section>

        <section class="pf-panel cs-leg-col">
          <header class="pf-panel-head">
            <h4>Fan Favorites</h4>
            <span class="pf-muted">${leg.favoured.length}</span>
          </header>
          <div class="cs-leg-list">
            ${leg.favoured.map(e => legacyCard(e)).join('') || GM.ui.empty('No favoured personnel yet.')}
          </div>
        </section>
      </div>`;
  }

  // ---- Club Site: Roster tab (works for all 30+ teams) ----------------------

  function rosterTab(state, team) {
    const { card, table, ovr, playerCell, knownRating } = GM.ui;
    const { getTeamPlayers, formatHeight } = GM.core;
    const nba = getTeamPlayers(team.id, 'NBA').sort((a, b) => b.overall - a.overall);
    const gl = getTeamPlayers(team.id, 'GLEAGUE').sort((a, b) => b.overall - a.overall);
    const makeTable = list => table(['OVR', 'Player', 'Age', 'Height', 'Potential', 'Salary'], list.map(p => [
      ovr(knownRating(p)),
      playerCell(p),
      Math.floor(p.age),
      `<span class="nowrap" data-sort="${p.heightCm}">${formatHeight(p.heightCm).split(' (')[0]}</span>`,
      GM.ui.potential(p),
      `$${p.salary}M`
    ]), 'Nobody on this roster.');

    return `
      <div class="split top">
        ${card('NBA Roster', makeTable(nba), `<span>${nba.length} players · $${GM.core.getTeamPayroll(team.id)}M payroll</span>`)}
        ${card('G League Affiliate', makeTable(gl), `<span>${esc(team.gName)} (${team.gw}-${team.gl})</span>`)}
      </div>`;
  }

  // ---- Your Club management tabs (NO exact job security %) ------------------

  function visionTab(state, team) {
    const { card, row, tag, meter } = GM.ui;
    const fans = GM.sim.supporterConfidence(state);
    const chem = GM.core.computeTeamChemistry(team).chemistry;
    const now = { wins: team.w, payroll: GM.core.getTeamPayroll(team.id), chemistry: chem, cash: Math.round(team.finances.cash) };
    const met = o => (o.metric === 'payroll' ? now.payroll <= o.target : o.metric === 'wins' ? now.wins >= (o.target * state.gamesPlayed) / 82 : now[o.metric] >= o.target);
    const onTrackCount = state.board.objectives.filter(met).length;
    return `
      <div class="split">
        ${card('This season', state.board.objectives.map(o => row(`<b>${o.title}</b> <small>now ${now[o.metric]}</small>`, tag(met(o) ? 'On track' : 'Behind', met(o) ? 'good' : 'bad'))).join(''), `<span>${onTrackCount} of ${state.board.objectives.length} on track</span>`)}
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

  // ---- Actions for navigating the unified Club Site -------------------------

  function setClubCompare(teamId) {
    GM.core.getState().ui.clubCompareId = teamId || '';
    GM.ui.renderAll();
  }

  function viewMyClub() {
    const state = GM.core.getState();
    state.ui.clubTeamId = state.userTeamId;
    state.ui.clubCompareId = '';
    GM.ui.renderAll();
  }

  GM.views.club = function viewClub() {
    const state = GM.core.getState();
    const userTeam = GM.core.getUserTeam();
    const team = (state.ui.clubTeamId && GM.core.getTeam(state.ui.clubTeamId)) || userTeam;
    const mine = team.id === userTeam.id;
    const owner = GM.data.OWNER_ARCHETYPES[team.ownerType] || GM.data.OWNER_ARCHETYPES.balanced;
    const seed = GM.clubSite.currentSeed(state, team);
    const me = GM.core.coachPerson();

    const commonBodies = { overview: overviewTab, legacy: legacyTab, roster: rosterTab };
    const mineBodies = { vision: visionTab, media: mediaTab, requests: requestsTab, facilities: facilitiesTab, commercial: commercialTab, profile: GM.tabs.gmProfile, jobs: GM.tabs.jobCenter };
    const bodies = mine ? { ...commonBodies, ...mineBodies } : commonBodies;
    const tab = bodies[state.ui.clubTab] ? state.ui.clubTab : 'overview';

    const tabList = mine
      ? [['overview', 'Franchise'], ['legacy', 'Legacy'], ['roster', 'Roster'], ['vision', 'Front Office'], ['facilities', 'Facilities'], ['media', 'Media'], ['requests', 'Board Requests'], ['commercial', 'Sponsors & Tickets'], ['profile', 'Your Coach'], ['jobs', 'Job Center']]
      : [['overview', 'Franchise'], ['legacy', 'Legacy'], ['roster', 'Roster']];

    const heroActions = mine
      ? `${GM.ui.button('Squad', "GM.actions.setNav('squad')", 'primary')}${GM.ui.button('Rotation', "GM.actions.setNav('rotation')")}`
      : `${GM.ui.button('Start Trade', `GM.actions.setTradePartner('${team.id}'); GM.actions.setTab('foTab', 'trade', 'frontoffice')`, 'primary')}${GM.ui.button('Back to My Club', 'GM.actions.viewMyClub()')}`;

    const hero = `
      <header class="cs-hero" style="${GM.ui.clubVars(team.id)}">
        <div class="cs-hero-id">
          <div class="cs-crest-lg">${GM.ui.crest(team.id)}</div>
          <div>
            <h2>${esc(team.name)}</h2>
            <p>${esc(team.city)} · ${esc(team.conf)}ern Conference (${esc(team.div)}) · ${esc(owner.label)}</p>
          </div>
        </div>
        <div class="cs-hero-meta">
          <div><small>Record</small><b>${team.w}-${team.l} (${GM.core.ordinal(seed)})</b></div>
          <div><small>${mine ? 'Head Coach / GM' : 'Head Coach'}</small><b>${mine ? esc(me.name === 'You' ? 'You' : me.name) : `<button class="link" onclick="GM.ui.openStaffModal('${team.staff?.headCoach?.id || `${team.id}:headCoach`}')">${esc(team.staff?.headCoach?.name || 'Head Coach')}</button>`}</b></div>
          <div class="cs-hero-btns">${heroActions}</div>
        </div>
      </header>`;

    const tabBar = GM.ui.tabs('clubTab', tab, tabList);
    return `<div class="cs-page">${hero}<div class="cs-tabs">${tabBar}</div>${bodies[tab](state, team)}</div>`;
  };

  Object.assign(GM.actions, { setClubCompare, viewMyClub });
})(window.GM = window.GM || {});
