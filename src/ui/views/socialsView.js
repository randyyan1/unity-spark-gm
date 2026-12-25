(function (GM) {
  'use strict';

  GM.views = GM.views || {};

  const FILTERS = [['all', 'All'], ['mail', 'Mail'], ['fan', 'Fan Buzz']];

  const sentence = text => (text.length > 3 ? text[0] + text.slice(1).toLowerCase() : text);

  function socialFeed(state) {
    const filter = state.ui.socialFilter || 'all';
    const items = state.socials.filter(s => filter === 'all' || s.type === filter);
    const html = `<div class="feed">${items.map(s => `
      <article class="post ${s.unread ? 'unread' : ''}">
        <span class="post-mark">${(s.author || '?').replace('@', '').slice(0, 1)}</span>
        <div>
          <header><b>${s.author}</b><span>${s.handle || ''}</span>${GM.ui.tag(sentence(s.tag || 'MAIL'), s.type === 'fan' ? 'info' : 'warn')}</header>
          ${s.title ? `<h4>${s.title}</h4>` : ''}
          <p>${s.body}</p>
        </div>
      </article>`).join('') || GM.ui.empty('Nothing here yet.')}</div>`;
    // Every post shows in full here, so seeing the page counts as reading it.
    items.forEach(s => { s.unread = false; });
    return html;
  }

  GM.views.socials = function viewSocials() {
    const state = GM.core.getState();
    const { page, tabBar } = GM.ui;
    return page('Socials & Mail', 'What the owner, the media and the fans are saying.',
      tabBar(state.ui.socialFilter || 'all', FILTERS, id => `GM.actions.setSocialFilter('${id}')`),
      socialFeed(state));
  };

  GM.ui.socialFeed = socialFeed;
})(window.GM = window.GM || {});
