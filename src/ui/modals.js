(function (GM) {
  'use strict';

  GM.ui = GM.ui || {};

  // Pop-ups opened from other pop-ups, oldest first, so Back returns to the one before.
  const trail = [];
  let current = null;
  let goingBack = false;

  /**
   * Opens the pop-up. `page` is for pop-ups that lead to each other: { key, label, draw } says what it shows and how to
   * draw it again, and `turn` swaps it for the one that is open without adding a step back.
   */
  function showModal(html, page = null) {
    const modal = document.getElementById('generic-modal');
    const backdrop = document.getElementById('generic-modal-backdrop');
    if (!modal || !backdrop) return;
    const wasOpen = !backdrop.classList.contains('hidden');
    const scrolled = modal.scrollTop;
    const heading = () => modal.querySelector('.modal-head h3')?.textContent;
    const before = wasOpen ? { key: current?.key, heading: heading() } : null;
    modal.innerHTML = html;
    backdrop.classList.remove('hidden');
    // Messages about the day before would cover the buttons at the bottom.
    document.getElementById('toast-container')?.replaceChildren();

    const next = page ? { ...page, linked: true } : { key: `heading:${heading()}`, label: 'the last window', draw: () => showModal(html) };
    // Drawing the same pop-up again keeps its place; a different one starts at the top.
    const same = !!before && before.key === next.key;
    const known = trail.findIndex(x => x.key === next.key);
    if (!wasOpen) trail.length = 0;
    else if (known >= 0) trail.length = known;
    else if (!same && !goingBack && !next.turn && (page || current?.linked)) trail.push({ ...current, scrolled });
    if (!same && !next.turn) modal.scrollTop = 0;
    current = next;
    const last = trail[trail.length - 1];
    if (last) modal.querySelector('.hero-top, .club-hero, .modal-head')?.insertAdjacentHTML('afterbegin', `<button class="pop-back" onclick="GM.ui.modalBack()" aria-label="Back to ${GM.core.escapeHtml(last.label)}"><svg viewBox="0 0 16 16" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2.4" aria-hidden="true"><path d="m10 3-5 5 5 5"/></svg>Back</button>`);
    GM.ui.linkPlayers(modal);
  }

  function modalBack() {
    const last = trail.pop();
    if (!last) return closeModal();
    goingBack = true;
    try {
      last.draw();
    } finally {
      goingBack = false;
    }
    document.getElementById('generic-modal').scrollTop = last.scrolled;
    return undefined;
  }

  /** Title strip every pop-up opens with. */
  function modalHead(title, note = '') {
    return `<header class="modal-head"><div><h3>${title}</h3>${note ? `<p>${note}</p>` : ''}</div><button onclick="GM.actions.closeModal()" class="close" aria-label="Close">✕</button></header>`;
  }

  function closeModal() {
    const backdrop = document.getElementById('generic-modal-backdrop');
    if (backdrop) backdrop.classList.add('hidden');
    trail.length = 0;
    current = null;
  }

  function handleModalBackdropClick(e) {
    if (e.target && e.target.id === 'generic-modal-backdrop') {
      closeModal();
    }
  }

  // Escape closes a pop-up, unless a question or something bigger is open on top of it.
  window.addEventListener('keydown', e => {
    const backdrop = document.getElementById('generic-modal-backdrop');
    if (e.key !== 'Escape' || e.defaultPrevented || !backdrop || backdrop.classList.contains('hidden')) return;
    if (GM.ui.confirmOpen() || GM.ui.dayScreenOpen() || document.querySelector('#practice-view, #press-room, #office, #broadcast')) return;
    e.preventDefault();
    closeModal();
  });

  /** Navigates straight to the unified Club Site for any team (yours or any opponent). */
  function openTeamPage(teamId) {
    const state = GM.core.getState();
    const t = GM.core.getTeam(teamId) || GM.core.getUserTeam();
    if (!t) return;
    closeModal();
    state.ui.clubTeamId = t.id;
    state.ui.clubTab = 'overview';
    state.ui.clubCompareId = '';
    GM.actions.setNav('club');
  }

  function openQuickSimModal() {
    const { card, button } = GM.ui;
    const gap = GM.sim.squadGap(GM.core.getState());
    showModal(`
      ${modalHead('Skip ahead', 'Your assistant coaches the games and simulation runs uninterrupted until your chosen date. On holiday, your staff also handle front-office decisions.')}
      ${gap ? `<p class="note">Squad too small. Staff sign ${GM.core.plural(gap, 'fill-in')}.</p>` : ''}
      <div class="split">
        ${[[false, 'Play on until'], [true, 'Go on holiday until']].map(([holiday, title]) => card(title, `<div class="tools">${Object.entries(GM.sim.STOPS).map(([id, stop]) => button(stop.label, `GM.actions.advanceUntil('${id}', ${holiday})`)).join('')}</div>`)).join('')}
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

  /** Closes the pop-up for something that fills the screen. Call what this returns to bring it back as it was. */
  function parkModal() {
    const backdrop = document.getElementById('generic-modal-backdrop');
    if (!current || backdrop.classList.contains('hidden')) return () => {};
    const [page, steps] = [current, trail.slice()];
    closeModal();
    return () => {
      page.draw();
      trail.push(...steps);
      if (steps.length) page.draw();
    };
  }


  let negDraft = null; // { offerId, partnerId, outIds, inIds }

  function renderNegotiateModal() {
    if (!negDraft) return;
    const state = GM.core.getState();
    const offer = (state.tradeOffers || []).find(o => o.id === negDraft.offerId);
    const partner = GM.core.getTeam(negDraft.partnerId);
    const userTeam = GM.core.getUserTeam();
    if (!offer || !partner) return closeModal();
    const esc = GM.core.escapeHtml;
    const evalRes = GM.sim.evaluateTrade ? GM.sim.evaluateTrade(partner.id, negDraft.outIds, negDraft.inIds) : { ok: false, verdict: 'Evaluating...', score: 0 };
    const daysLeft = offer.expiresDay ? Math.max(0, offer.expiresDay - (state.dayOfYear || 1)) : 7;

    const myPicks = (state.picks || []).filter(pk => pk.ownerId === userTeam.id && pk.year <= state.year + 2).slice(0, 4);
    const theirPicks = (state.picks || []).filter(pk => pk.ownerId === partner.id && pk.year <= state.year + 2).slice(0, 4);
    const myBench = GM.core.getTeamPlayers(userTeam.id, 'NBA').filter(pl => !negDraft.outIds.includes(pl.id)).sort((a, b) => a.overall - b.overall).slice(0, 5);
    const theirBench = GM.core.getTeamPlayers(partner.id, 'NBA').filter(pl => !negDraft.inIds.includes(pl.id)).sort((a, b) => b.overall - a.overall).slice(0, 5);

    const labelAsset = id => {
      const pl = GM.core.findPlayerById(id);
      if (pl) return `${esc(pl.name)} (${pl.pos}, ${Math.round(pl.overall)} OVR · $${(pl.salary ?? pl.contract?.salary ?? 0).toFixed(1)}M)`;
      const pk = (state.picks || []).find(x => x.id === id);
      if (pk) return `${pk.year} Round ${pk.round} Pick (${GM.core.getTeam(pk.origTeamId)?.short || pk.origTeamId})`;
      return esc(id);
    };

    const stance = evalRes.ok
      ? `${partner.short} GM is ready to shake hands on these terms.`
      : (evalRes.reason || `${partner.short} wants more value — try adding a pick or adjusting the secondary piece.`);

    showModal(`
      ${modalHead(`Trade Negotiation · ${partner.name}`, `Offer expires in ${daysLeft} day(s) · Adjust picks or players and send a counter-offer`)}
      <div class="neg-stance ${evalRes.ok ? 'good' : ''}">
        <b>${esc(partner.short)} Front Office Stance</b>
        <p>${esc(stance)}</p>
      </div>
      <div class="split neg-cols">
        <div class="card">
          <header class="card-head"><h3>You Send (${negDraft.outIds.length})</h3></header>
          <div class="card-body">
            <div class="neg-list">
              ${negDraft.outIds.map(id => `<div class="neg-item"><span>${labelAsset(id)}</span><button class="link" onclick="GM.actions.toggleCounterAsset('out','${id}')">Remove</button></div>`).join('') || '<p class="note">Nothing selected.</p>'}
            </div>
            <div class="neg-add">
              <small>Sweeten with pick or player:</small>
              <div class="neg-chips">
                ${myPicks.filter(pk => !negDraft.outIds.includes(pk.id)).map(pk => `<button class="btn small plain" onclick="GM.actions.toggleCounterAsset('out','${pk.id}')">+ ${pk.year} R${pk.round}</button>`).join('')}
                ${myBench.map(pl => `<button class="btn small plain" onclick="GM.actions.toggleCounterAsset('out','${pl.id}')">+ ${esc(pl.name.split(' ').pop())} (${Math.round(pl.overall)})</button>`).join('')}
              </div>
            </div>
          </div>
        </div>
        <div class="card">
          <header class="card-head"><h3>You Receive (${negDraft.inIds.length})</h3></header>
          <div class="card-body">
            <div class="neg-list">
              ${negDraft.inIds.map(id => `<div class="neg-item"><span>${labelAsset(id)}</span><button class="link" onclick="GM.actions.toggleCounterAsset('in','${id}')">Remove</button></div>`).join('') || '<p class="note">Nothing selected.</p>'}
            </div>
            <div class="neg-add">
              <small>Ask for extra pick or player:</small>
              <div class="neg-chips">
                ${theirPicks.filter(pk => !negDraft.inIds.includes(pk.id)).map(pk => `<button class="btn small plain" onclick="GM.actions.toggleCounterAsset('in','${pk.id}')">+ ${pk.year} R${pk.round}</button>`).join('')}
                ${theirBench.map(pl => `<button class="btn small plain" onclick="GM.actions.toggleCounterAsset('in','${pl.id}')">+ ${esc(pl.name.split(' ').pop())} (${Math.round(pl.overall)})</button>`).join('')}
              </div>
            </div>
          </div>
        </div>
      </div>
      <div class="modal-foot">
        <button class="btn plain" onclick="GM.actions.openFullTradeFromCounter()">Open Full Trade Machine</button>
        <button class="btn plain" onclick="GM.actions.closeModal()">Cancel</button>
        <button class="btn primary" onclick="GM.actions.submitCounterOffer()">Send Counter-Offer</button>
      </div>
    `, { wide: true });
  }

  function openNegotiateOfferModal(offerId) {
    const state = GM.core.getState();
    const offer = (state.tradeOffers || []).find(o => o.id === offerId && o.status === 'open');
    if (!offer) return;
    negDraft = {
      offerId: offer.id,
      partnerId: offer.partnerId,
      outIds: (offer.outIds || []).slice(),
      inIds: (offer.inIds || []).slice()
    };
    renderNegotiateModal();
  }

  function toggleCounterAsset(side, id) {
    if (!negDraft) return;
    const arr = side === 'out' ? negDraft.outIds : negDraft.inIds;
    const idx = arr.indexOf(id);
    if (idx >= 0) arr.splice(idx, 1);
    else arr.push(id);
    renderNegotiateModal();
  }

  function openFullTradeFromCounter() {
    if (!negDraft) return;
    const state = GM.core.getState();
    state.trade = { partnerId: negDraft.partnerId, outIds: negDraft.outIds.slice(), inIds: negDraft.inIds.slice() };
    closeModal();
    GM.actions.setTab('foTab', 'trade', 'frontoffice');
  }

  function submitCounterOffer() {
    if (!negDraft) return;
    const state = GM.core.getState();
    const offer = (state.tradeOffers || []).find(o => o.id === negDraft.offerId);
    const partner = GM.core.getTeam(negDraft.partnerId);
    if (!offer || !partner) return closeModal();
    if (!negDraft.outIds.length || !negDraft.inIds.length) {
      if (GM.ui.showToast) GM.ui.showToast('Both sides must include at least one asset.');
      return;
    }
    const res = GM.sim.executeTrade ? GM.sim.executeTrade(partner.id, negDraft.outIds, negDraft.inIds) : { ok: false, message: 'Trade engine unavailable.' };
    if (res.ok) {
      offer.status = 'accepted';
      (state.inbox || []).forEach(m => { if (m.offerId === offer.id) m.status = 'accepted'; });
      closeModal();
      if (GM.ui.showToast) GM.ui.showToast(res.message || `Counter-offer accepted by ${partner.name}!`);
      GM.core.saveState();
      GM.ui.renderAll();
      return;
    }
    // Partner pushed back — log counter feedback in Inbox so the negotiation feels alive
    if (GM.core.pushInbox) {
      GM.core.pushInbox({
        category: 'offer',
        title: `${partner.short} GM responds to your counter-offer`,
        body: `${partner.name} reviewed your counter-offer: "${res.message || 'The value is still short for us.'}" Their original offer remains open until Day ${offer.expiresDay || (state.dayOfYear + 5)} if you want to revise.`,
        offerId: offer.id,
        status: 'open',
        expiresDay: offer.expiresDay
      });
    }
    if (GM.ui.showToast) GM.ui.showToast(`${partner.short} declined counter: ${res.message || 'Needs more value.'}`);
    GM.core.saveState();
    GM.ui.renderAll();
    renderNegotiateModal();
  }

  GM.actions = GM.actions || {};
  Object.assign(GM.actions, { toggleCounterAsset, openFullTradeFromCounter, submitCounterOffer });

  Object.assign(GM.ui, {
    showModal,
    modalBack,
    modalHead,
    closeModal,
    handleModalBackdropClick,
    openTeamPage,
    openQuickSimModal,
    openFibaResultsModal,
    parkModal,
    openNegotiateOfferModal
  });
})(window.GM = window.GM || {});
