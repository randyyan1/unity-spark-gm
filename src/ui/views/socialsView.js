(function (GM) {
  'use strict';

  GM.views = GM.views || {};

  const TABS = [['fans', 'Fans'], ['mail', 'Mail']];

  const sentence = text => (text.length > 3 ? text[0] + text.slice(1).toLowerCase() : text);

  function mailFeed(state) {
    const items = state.socials;
    const html = `<div class="feed">${items.map(s => `
      <article class="post ${s.unread ? 'unread' : ''}">
        <span class="post-mark">${(s.author || '?').slice(0, 1)}</span>
        <div>
          <header><b>${s.author}</b>${GM.ui.tag(sentence(s.tag || 'MAIL'), 'warn')}</header>
          ${s.title ? `<h4>${s.title}</h4>` : ''}
          <p>${s.body}</p>
        </div>
      </article>`).join('') || GM.ui.empty('Nothing here yet.')}</div>`;
    // Every post shows in full here, so seeing the page counts as reading it.
    items.forEach(s => { s.unread = false; });
    return html;
  }

  const texts = list => `<ol class="texts">${list.map(m => `<li><small>${m.name}</small><span class="post-mark" aria-hidden="true">${m.name[0]}</span><p>${m.text}</p></li>`).join('')}</ol>`;

  function when(state, chat) {
    if (chat.season !== state.season) return GM.core.seasonName(chat.season);
    return chat.day === state.dayOfYear ? 'Today' : `Day ${chat.day}`;
  }

  /** The whole chat, with how the fans took it. */
  function reader(state, chat) {
    const mood = GM.data.FAN_MOODS[chat.tone + 2];
    const lift = chat.lift ? `<span>Fan approval ${chat.lift > 0 ? 'up' : 'down'} ${Math.abs(chat.lift)}</span>` : '';
    return `<article class="letter chat">
      <header>${GM.ui.tag(mood[0], mood[1])}<span>${when(state, chat)}</span>${chat.note ? `<span>${chat.note}</span>` : ''}${lift}</header>
      <h3>${chat.title}</h3>
      ${texts(GM.fans.messages(chat))}
    </article>`;
  }

  function fanChats(state) {
    const { chats } = GM.fans.ensure(state);
    if (!chats.length) return GM.ui.empty('Quiet out there.');
    const open = chats.find(c => c.id === state.ui.fanChat) || chats[0];
    open.unread = false;
    return `<div class="inbox">
      <div class="mail-list no-links">${chats.map((c, i) => {
        const [first] = GM.fans.messages(c);
        const day = i && when(state, chats[i - 1]) === when(state, c) ? '' : `<h4>${when(state, c)}</h4>`;
        return `${day}<button class="mail ${c.unread ? 'unread' : ''} ${c === open ? 'on' : ''}" onclick="GM.actions.openFanChat('${c.id}')">
          <b>${c.title}</b><span>${first ? `${first.name}: ${first.text}` : ''}</span>
        </button>`;
      }).join('')}</div>
      ${reader(state, open)}
    </div>`;
  }

  /** The top chat in short and the next few by name, for the Home screen. */
  GM.ui.fanGlimpse = function fanGlimpse(state) {
    const [chat, ...rest] = GM.fans.ensure(state).chats;
    if (!chat) return '';
    const more = rest.slice(0, 3).map(c => `<button class="link" onclick="GM.actions.openFanChat('${c.id}')">${c.title}</button>`).join('');
    return `<button class="glimpse" onclick="GM.actions.openFanChat('${chat.id}')"><b>${chat.title}</b>${texts(GM.fans.messages(chat).slice(0, 3))}</button><div class="glimpse-more no-links">${more}</div>`;
  };

  GM.views.socials = function viewSocials() {
    const state = GM.core.getState();
    const { page, tabBar } = GM.ui;
    const tab = state.ui.socialFilter === 'mail' ? 'mail' : 'fans';
    return page('Social', `${state.fanApproval}% fan approval`,
      tabBar(tab, TABS, id => `GM.actions.setSocialFilter('${id}')`),
      tab === 'mail' ? mailFeed(state) : fanChats(state));
  };
})(window.GM = window.GM || {});
