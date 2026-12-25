(function (GM) {
  'use strict';

  GM.views = GM.views || {};

  const FILTERS = [
    ['all', 'All'], ['result', 'Results'], ['squad', 'Players'], ['injury', 'Injuries'], ['board', 'Board'],
    ['offer', 'Offers'], ['scout', 'Scouting'], ['contract', 'Contracts'], ['finance', 'Finance'], ['awards', 'Awards'], ['draft', 'Draft']
  ];
  const NAMES = Object.fromEntries(FILTERS);

  /** Who the message is about, as a card. */
  function subject(item) {
    const p = item.entityType === 'player' ? GM.core.findPlayerById(item.entityId) : null;
    return p ? `<div class="letter-cards">${GM.ui.playerCard(p, { rating: GM.ui.knownRating(p) })}</div>` : '';
  }

  function reader(state, item) {
    const { button, tag } = GM.ui;
    if (!item) return `<article class="letter">${GM.ui.empty('No inbox items in this filter.')}</article>`;
    const offer = item.category === 'offer' && item.status === 'open' && item.offerId;
    return `
      <article class="letter">
        <header>${tag(NAMES[item.category] || 'Board', 'info')}<span>Season ${item.season || state.season}, day ${item.day || state.dayOfYear}${item.status ? `, ${item.status}` : ''}</span></header>
        <h3>${item.title || 'Update'}</h3>
        <p>${item.body || ''}</p>
        ${subject(item)}
        <div class="letter-actions">
          ${item.category === 'squad' ? button('Open Dressing Room', "GM.actions.setTab('staffTab', 'room', 'staff')", 'primary') : ''}
          ${offer ? button('Accept Offer', `GM.actions.respondToOffer('${item.offerId}', true)`, 'primary') + button('Negotiate', `GM.actions.negotiateOffer('${item.offerId}')`) + button('Decline', `GM.actions.respondToOffer('${item.offerId}', false)`, 'danger') : ''}
        </div>
      </article>`;
  }

  GM.views.inbox = function viewInbox() {
    const state = GM.core.getState();
    const { page, tabBar, button } = GM.ui;
    const filter = state.ui.inboxFilter || 'all';
    const items = (state.inbox || []).filter(item => filter === 'all' || item.category === filter);
    const open = items.find(m => m.id === state.ui.inboxOpen) || items[0];
    // The message on screen has been read, whether you clicked it or it opened by itself.
    if (open) open.unread = false;
    const unread = (state.inbox || []).filter(m => m.unread).length;
    return page('Front Office Inbox', unread ? `${unread} unread` : 'All read',
      button('Mark All Read', 'GM.actions.markAllInboxRead()') + tabBar(filter, FILTERS, id => `GM.actions.setInboxFilter('${id}')`), `
      <div class="inbox">
        <div class="mail-list">${items.map(m => `
          <button class="mail ${m.unread ? 'unread' : ''} ${m === open ? 'on' : ''}" onclick="GM.actions.openInboxItem('${m.id}')">
            <b>${m.title || 'Update'}</b><span>${m.body || ''}</span><small>${NAMES[m.category] || 'Board'}, day ${m.day || state.dayOfYear}</small>
          </button>`).join('')}</div>
        ${reader(state, open)}
      </div>`);
  };
})(window.GM = window.GM || {});
