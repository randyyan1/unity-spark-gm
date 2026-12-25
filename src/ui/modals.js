(function (GM) {
  'use strict';

  GM.ui = GM.ui || {};

  function showModal(html) {
    const modal = document.getElementById('generic-modal');
    const backdrop = document.getElementById('generic-modal-backdrop');
    if (!modal || !backdrop) return;
    // The same pop-up drawn again keeps its place; a different one starts at the top.
    const title = () => modal.querySelector('.modal-head h3')?.textContent;
    const before = backdrop.classList.contains('hidden') ? null : title();
    modal.innerHTML = html;
    backdrop.classList.remove('hidden');
    // Messages about the day before would cover the buttons at the bottom.
    document.getElementById('toast-container')?.replaceChildren();
    if (title() !== before) modal.scrollTop = 0;
  }

  /** Title strip every pop-up opens with. */
  function modalHead(title, note = '') {
    return `<header class="modal-head"><div><h3>${title}</h3>${note ? `<p>${note}</p>` : ''}</div><button onclick="GM.actions.closeModal()" class="close" aria-label="Close">✕</button></header>`;
  }

  function closeModal() {
    const backdrop = document.getElementById('generic-modal-backdrop');
    if (backdrop) backdrop.classList.add('hidden');
  }

  function handleModalBackdropClick(e) {
    if (e.target && e.target.id === 'generic-modal-backdrop') {
      closeModal();
    }
  }

  function openTeamPage(teamId) {
    const { OWNER_ARCHETYPES } = GM.data;
    const { getTeam, getUserTeam, getTeamPlayers, getTeamPayroll, formatHeight } = GM.core;
    const { card, table, ovr, playerCell, playerCard, statBand, button, knownRating } = GM.ui;
    const t = getTeam(teamId) || getUserTeam();
    const me = GM.core.coachPerson();
    const mine = t.id === getUserTeam().id;
    const nba = getTeamPlayers(t.id, 'NBA').sort((a, b) => b.overall - a.overall);
    const gl = getTeamPlayers(t.id, 'GLEAGUE').sort((a, b) => b.overall - a.overall);
    const owner = OWNER_ARCHETYPES[t.ownerType] || OWNER_ARCHETYPES.balanced;
    const roster = list => table(['Rating', 'Player', 'Age', 'Height'], list.map(p => [
      ovr(knownRating(p)), playerCell(p), Math.floor(p.age), `<span class="nowrap" data-sort="${p.heightCm}">${formatHeight(p.heightCm)}</span>`
    ]), 'Nobody on this roster.');

    showModal(`
      <header class="club-hero" style="${GM.ui.clubVars(t.id)}">
        <button onclick="GM.actions.closeModal()" class="close" aria-label="Close">✕</button>
        <span class="club-ghost">${t.short}</span>
        <div>
          <h3>${t.name}</h3>
          <p>${t.w}-${t.l} this season. ${owner.label}. ${mine ? `Coached by ${me.name === 'You' ? 'you' : GM.core.escapeHtml(me.name)}` : `GM: ${GM.core.escapeHtml(t.gm.name)} (${t.gm.competency})`}.</p>
          <div class="hero-actions">${mine ? button('Open Squad', "GM.actions.closeModal(); GM.actions.setNav('squad')", 'primary') : button('Talk trade', `GM.actions.closeModal(); GM.actions.setTradePartner('${t.id}'); GM.actions.setTab('foTab', 'trade', 'frontoffice')`, 'primary')}</div>
        </div>
        <div class="versus-cards">${nba.slice(0, 3).map(p => playerCard(p, { rating: knownRating(p) })).join('')}</div>
      </header>
      ${statBand([
        [t.prestige, 'Prestige'],
        [`$${getTeamPayroll(t.id)}M`, 'Payroll'],
        [t.windowState, 'Window'],
        [t.staff.headCoach.name, 'Head Coach']
      ])}
      <div class="split top">
        ${card('NBA Roster', roster(nba))}
        ${card('G League Affiliate', roster(gl), `<span>${t.gName}, ${t.gw}-${t.gl}</span>`)}
      </div>
    `);
  }

  function openQuickSimModal() {
    const { card, button } = GM.ui;
    showModal(`
      ${modalHead('Continue to...', 'Continue stops when a player wants to talk or a trade offer arrives. On holiday, your staff handle everything until the date you pick.')}
      <div class="tools">
        ${GM.sim.nextUserMatch(GM.core.getState()) ? button('Coach Next Match', 'GM.actions.closeModal(); GM.actions.openMatch()', 'primary btn-big') : ''}
        ${button('Advance 1 Day', 'GM.actions.closeModal(); GM.actions.advanceDay()', 'plain btn-big')}
      </div>
      <div class="split">
        ${[[false, 'Continue until'], [true, 'Go on holiday until']].map(([holiday, title]) => card(title, `<div class="tools">${Object.entries(GM.sim.STOPS).map(([id, stop]) => button(stop.label, `GM.actions.advanceUntil('${id}', ${holiday})`)).join('')}</div>`)).join('')}
      </div>
    `);
  }

  function openFibaResultsModal({ tournament, isU19, gold, silver, bronze, mvp }) {
    const { chipPlayer, card, row, button } = GM.ui;
    const step = (kind, team, note) => `<div class="medal ${kind}"><span>${team.flag}</span><b>${team.name}</b><small>${note}</small></div>`;
    showModal(`
      ${modalHead(tournament.title, isU19 ? 'Players aged 19 or younger' : 'Senior national teams')}
      <div class="podium">
        ${step('silver', silver, 'Silver medal')}
        ${step('gold', gold, 'Gold medal')}
        ${step('bronze', bronze, 'Bronze medal')}
      </div>
      ${card('', row(`Tournament MVP (${isU19 ? '19 or younger' : 'senior'})`, mvp ? chipPlayer(mvp) : 'A player outside the NBA'))}
      <div class="modal-foot">${button('Close Results', 'GM.actions.closeModal()', 'primary')}</div>
    `);
  }

  function openContractTalks(playerId) {
    const p = GM.core.findPlayerById(playerId);
    if (!p) return;
    const { SQUAD_ROLES } = GM.data;
    const { field, input, select, button, playerCard, statBand, knownRating } = GM.ui;
    const ask = GM.sim.contractDemand(p);
    const rounds = p.talkRounds == null ? 3 : p.talkRounds;
    // A new deal replaces the current wage, so that money counts as room too.
    const { userTeamId } = GM.core.getState();
    const extending = p.teamId === userTeamId && p.league === 'NBA';
    const room = GM.sim.getWageRoom(userTeamId) + (extending ? p.salary || 0 : 0);
    const extras = [ask.playerOption ? 'would like a player option' : '', ask.noTrade ? 'wants a no-trade clause' : ''].filter(Boolean).join(' and ');
    showModal(`
      ${modalHead(`Contract Talks: ${p.name}`, `${GM.core.personalityLabel(p)}. ${rounds} round${rounds === 1 ? '' : 's'} of talks left.`)}
      <div class="talks">
        ${playerCard(p, { rating: knownRating(p), line: `${p.archetype}, age ${Math.floor(p.age)}` })}
        <div class="stack">
          ${statBand([
            [`$${ask.salary}M`, `Asking price, ${GM.core.plural(ask.years, 'year')}`],
            [`$${GM.sim.marketSalary(p)}M`, 'Market value'],
            [`$${Math.max(0, room).toFixed(1)}M`, extending ? `Most you can offer. The current $${p.salary}M wage frees up` : 'Your wage room']
          ])}
          <p>The agent asks for about <b>$${ask.salary}M over ${ask.years} year${ask.years === 1 ? '' : 's'}</b> as a ${SQUAD_ROLES[ask.squadRole].label.toLowerCase()}${extras ? `, and ${extras}` : ''}.</p>
          <div class="fields">
            ${field('Years', input('contract-years', ask.years, 'type="number" min="1" max="4"'))}
            ${field('Yearly wage ($M)', input('contract-salary', ask.salary, 'type="number" min="1" step="0.1"'))}
            ${field('Signing bonus ($M)', input('contract-bonus', 0, 'type="number" min="0" step="0.5"'))}
            ${field('Expected playing time', select(Object.entries(SQUAD_ROLES).map(([id, r]) => [id, `${r.label} (${r.minutes} min)`]), ask.squadRole, '', 'id="contract-role"'))}
            ${field('Option year', select([['none', 'None'], ['player', 'Player option'], ['team', 'Team option']], 'none', '', 'id="contract-option"'))}
            ${field('No-trade clause', select([['no', 'No'], ['yes', 'Yes']], 'no', '', 'id="contract-ntc"'))}
          </div>
          <div class="modal-foot">${button('Submit offer', `GM.actions.submitContractOffer('${p.id}')`, 'primary btn-big')}</div>
        </div>
      </div>
    `);
  }

  Object.assign(GM.ui, {
    showModal,
    modalHead,
    closeModal,
    handleModalBackdropClick,
    openTeamPage,
    openQuickSimModal,
    openFibaResultsModal,
    openContractTalks
  });
})(window.GM = window.GM || {});
