(function (GM) {
  'use strict';

  GM.views = GM.views || {};

  const FILTERS = [['all', 'All'], ['mail', 'Mail'], ['fan', 'Fan Buzz']];

  const sentence = text => (text.length > 3 ? text[0] + text.slice(1).toLowerCase() : text);

  function socialFeed(state) {
    const filter = state.ui.socialFilter || 'all';
    const items = state.socials.filter(s => filter === 'all' || s.type === filter);
    return `<div class="feed">${items.map(s => `
      <article class="post ${s.unread ? 'unread' : ''}">
        <span class="post-mark">${(s.author || '?').replace('@', '').slice(0, 1)}</span>
        <div>
          <header><b>${s.author}</b><span>${s.handle || ''}</span>${GM.ui.tag(sentence(s.tag || 'MAIL'), s.type === 'fan' ? 'info' : 'warn')}</header>
          ${s.title ? `<h4>${s.title}</h4>` : ''}
          <p>${s.body}</p>
        </div>
      </article>`).join('') || GM.ui.empty('Nothing here yet.')}</div>`;
  }

  GM.views.socials = function viewSocials() {
    const state = GM.core.getState();
    const { page, tabBar, button } = GM.ui;
    return page('Socials & Mail', 'What the owner, the media and the fans are saying.',
      button('Mark All Read', 'GM.actions.markAllSocialsRead()') + tabBar(state.ui.socialFilter || 'all', FILTERS, id => `GM.actions.setSocialFilter('${id}')`),
      socialFeed(state));
  };

  GM.ui.socialFeed = socialFeed;
})(window.GM = window.GM || {});
