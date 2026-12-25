(function (GM) {
  'use strict';

  GM.core = GM.core || {};

  function pushInbox(entry) {
    const s = GM.core.getState();
    s.inbox = s.inbox || [];
    // Yesterday's score is old news once a new one is in, so it stops counting as unread.
    if (entry.category === 'result') s.inbox.forEach(x => { if (x.category === 'result') x.unread = false; });
    s.inbox.unshift({
      id: GM.core.nextId(),
      unread: true,
      day: s.dayOfYear,
      season: s.season,
      year: s.year,
      category: 'board',
      ...entry
    });
    if (s.inbox.length > 80) s.inbox.pop();
  }

  function unreadInboxCount() {
    const s = GM.core.getState();
    return (s.inbox || []).filter(x => x.unread).length;
  }

  Object.assign(GM.core, {
    pushInbox,
    unreadInboxCount
  });
})(window.GM = window.GM || {});
