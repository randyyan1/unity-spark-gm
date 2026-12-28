(function (GM) {
  'use strict';

  GM.views = GM.views || {};

  const NAMES = {
    result: 'Result', squad: 'Player', injury: 'Injury', board: 'Board',
    offer: 'Trade Offer', scout: 'Scouting', contract: 'Contract', finance: 'Finance', awards: 'Awards', draft: 'Draft', media: 'Media', training: 'Training'
  };

  /** Who the message is about, as a card. */
  function subject(item) {
    if (item.highlight) return highlightCard(item.highlight);
    const p = item.entityType === 'player' ? GM.core.findPlayerById(item.entityId) : null;
    return p ? `<div class="letter-cards">${GM.ui.playerCard(p, { rating: GM.ui.knownRating(p) })}</div>` : '';
  }

  /** Embedded broadcast highlight clip card for standalone player interviews in the inbox. */
  function highlightCard(h) {
    const p = GM.core.findPlayerById(h.playerId);
    const team = GM.core.getTeam(h.teamId || p?.teamId);
    const esc = GM.core.escapeHtml;
    const faceHtml = p && GM.figure && GM.figure.stage ? GM.figure.stage(p, { pregame: true }) : (p ? GM.ui.portrait(p) : '');
    const effects = h.effect ? Object.entries({ fan: 'Fans', media: 'Media', squad: 'Squad', board: 'Board' })
      .filter(([k]) => h.effect[k])
      .map(([k, lbl]) => GM.ui.tag(`${lbl} ${h.effect[k] > 0 ? '+' : ''}${h.effect[k]}`, h.effect[k] > 0 ? 'good' : 'warn')).join('') : '';
    return `
      <div class="hl-video" style="${team ? GM.ui.clubVars(team.id) : ''}" data-hl-q="${esc(h.question)}" data-hl-a="${esc(h.answer)}" data-hl-r="${esc(h.reporterName)}" data-hl-p="${esc(p ? p.name : 'Player')}">
        <div class="hl-stage">
          <span class="hl-bug">BM Sports • Postgame Interview</span>
          <div class="hl-player">${faceHtml}</div>
          <div class="hl-lower">
            <b class="hl-speaker">${esc(p ? p.name : 'Player')} — ${esc(h.toneLabel || 'Postgame')}</b>
            <p class="hl-caption">"${esc(h.answer)}"</p>
          </div>
        </div>
        <div class="hl-bar">
          <div class="tools">${GM.ui.button('Replay Clip', 'GM.ui.replayHighlight(this)', 'primary')}<small>${esc(h.reporterName)}, ${esc(h.outlet || 'Beat')}</small></div>
          <div class="tools">${effects}</div>
        </div>
      </div>`;
  }

  function replayHighlight(btn) {
    const box = btn.closest('.hl-video');
    if (!box) return;
    const sp = box.querySelector('.hl-speaker');
    const cap = box.querySelector('.hl-caption');
    sp.textContent = `${box.dataset.hlR} (Question)`;
    cap.textContent = `"${box.dataset.hlQ}"`;
    clearTimeout(box._hlTimer);
    box._hlTimer = setTimeout(() => {
      sp.textContent = `${box.dataset.hlP} (Answer)`;
      cap.textContent = `"${box.dataset.hlA}"`;
    }, 2400);
  }

  function reader(state, item) {
    const { button, tag } = GM.ui;
    if (!item) return `<article class="letter">${GM.ui.empty('No inbox messages yet.')}</article>`;
    const offer = item.category === 'offer' && item.status === 'open' && item.offerId;
    return `
      <article class="letter">
        <header>${tag(NAMES[item.category] || 'Board', item.category === 'media' ? 'good' : 'info')}<span>${GM.core.seasonName(item.season)}, day ${item.day || state.dayOfYear}${item.status ? `, ${item.status}` : ''}</span></header>
        <h3>${item.title || 'Update'}</h3>
        <p>${item.body || ''}</p>
        ${subject(item)}
        ${item.category === 'result' ? GM.ui.gameSummary(state, item) : ''}
        <div class="letter-actions">
          ${item.category === 'result' && item.season === state.season && GM.sim.bookedGame(state, item.day) ? button('Box score', `GM.actions.openBoxScore(${item.day})`, 'primary') : ''}
          ${item.category === 'result' && state.press?.pending && item === state.inbox.find(m => m.category === 'result') ? button('Press conference', 'GM.ui.openPressConference({ direct: true })') : ''}
          ${item.category === 'squad' ? button('Open Dressing Room', "GM.actions.setTab('staffTab', 'room', 'staff')", 'primary') : ''}
          ${offer ? button('Accept Offer', `GM.actions.respondToOffer('${item.offerId}', true)`, 'primary') + button('Negotiate', `GM.actions.negotiateOffer('${item.offerId}')`) + button('Decline', `GM.actions.respondToOffer('${item.offerId}', false)`, 'danger') : ''}
        </div>
      </article>`;
  }

  GM.views.inbox = function viewInbox() {
    const state = GM.core.getState();
    const { page, button } = GM.ui;
    // Unified chronological inbox feed (all categories merged, no filter tabs).
    const items = state.inbox || [];
    const open = items.find(m => m.id === state.ui.inboxOpen) || items[0];
    if (open) open.unread = false;
    const unread = items.filter(m => m.unread).length;
    return page('Front Office Inbox', unread ? `${unread} unread • ${items.length} total` : `${items.length} messages`,
      button('Mark All Read', 'GM.actions.markAllInboxRead()'), `
      <div class="inbox">
        <div class="mail-list">${items.map(m => `
          <button class="mail ${m.unread ? 'unread' : ''} ${m === open ? 'on' : ''}" onclick="GM.actions.openInboxItem('${m.id}')">
            <b>${m.title || 'Update'}</b><span>${m.body || ''}</span><small>${NAMES[m.category] || 'Board'}, day ${m.day || state.dayOfYear}</small>
          </button>`).join('') || GM.ui.empty('Inbox is empty.')}</div>
        ${reader(state, open)}
      </div>`);
  };
  GM.ui.replayHighlight = replayHighlight;
})(window.GM = window.GM || {});
