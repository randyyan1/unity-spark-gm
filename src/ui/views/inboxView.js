(function (GM) {
  'use strict';

  GM.views = GM.views || {};

  const NAMES = {
    result: 'Result', squad: 'Player', injury: 'Medical', board: 'Board',
    offer: 'Trade Offer', scout: 'Scouting', contract: 'Contract', finance: 'Finance',
    awards: 'Awards', draft: 'Draft', media: 'Media', training: 'Training'
  };

  // Custom color-matched SVG symbols per message category.
  const CATEGORY_ICONS = {
    result: {
      tone: 'accent',
      svg: '<svg viewBox="0 0 24 24" width="17" height="17" fill="none" stroke="currentColor" stroke-width="1.9"><circle cx="12" cy="12" r="9"/><path d="M3.6 9h16.8M3.6 15h16.8M12 3a14 14 0 0 0 0 18M12 3a14 14 0 0 1 0 18"/></svg>'
    },
    scout: {
      tone: 'info',
      svg: '<svg viewBox="0 0 24 24" width="17" height="17" fill="none" stroke="currentColor" stroke-width="1.9"><rect width="20" height="14" x="2" y="7" rx="2"/><path d="M16 21V5a2 2 0 0 0-2-2h-4a2 2 0 0 0-2 2v16"/></svg>'
    },
    offer: {
      tone: 'warn',
      svg: '<svg viewBox="0 0 24 24" width="17" height="17" fill="none" stroke="currentColor" stroke-width="1.9"><path d="m17 2 4 4-4 4"/><path d="M3 11v-1a4 4 0 0 1 4-4h14"/><path d="m7 22-4-4 4-4"/><path d="M21 13v1a4 4 0 0 1-4 4H3"/></svg>'
    },
    squad: {
      tone: 'accent',
      svg: '<svg viewBox="0 0 24 24" width="17" height="17" fill="none" stroke="currentColor" stroke-width="1.9"><path d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2"/><circle cx="9" cy="7" r="4"/><path d="M22 21v-2a4 4 0 0 0-3-3.87"/><path d="M16 3.13a4 4 0 0 1 0 7.75"/></svg>'
    },
    injury: {
      tone: 'bad',
      svg: '<svg viewBox="0 0 24 24" width="17" height="17" fill="none" stroke="currentColor" stroke-width="2.1"><path d="M12 5v14M5 12h14"/></svg>'
    },
    training: {
      tone: 'good',
      svg: '<svg viewBox="0 0 24 24" width="17" height="17" fill="none" stroke="currentColor" stroke-width="1.9"><path d="M22 12h-4l-3 9L9 3l-3 9H2"/></svg>'
    },
    media: {
      tone: 'info',
      svg: '<svg viewBox="0 0 24 24" width="17" height="17" fill="none" stroke="currentColor" stroke-width="1.9"><path d="m3 11 18-5v12L3 13v-2Z"/><path d="M11.6 16.8a3 3 0 1 1-5.8-1.6"/></svg>'
    },
    awards: {
      tone: 'warn',
      svg: '<svg viewBox="0 0 24 24" width="17" height="17" fill="none" stroke="currentColor" stroke-width="1.9"><path d="M6 9H4.5a2.5 2.5 0 0 1 0-5H6M18 9h1.5a2.5 2.5 0 0 0 0-5H18M4 22h16M18 2H6v7a6 6 0 0 0 12 0V2Z"/><path d="M12 15v7"/></svg>'
    },
    draft: {
      tone: 'good',
      svg: '<svg viewBox="0 0 24 24" width="17" height="17" fill="none" stroke="currentColor" stroke-width="1.9"><path d="m12 2 3.1 6.3 6.9 1-5 4.9 1.2 6.8L12 17.8 5.8 21 7 14.2 2 9.3l6.9-1L12 2Z"/></svg>'
    },
    contract: {
      tone: 'good',
      svg: '<svg viewBox="0 0 24 24" width="17" height="17" fill="none" stroke="currentColor" stroke-width="1.9"><path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8Z"/><path d="M14 2v6h6M8 13h8M8 17h5"/></svg>'
    },
    finance: {
      tone: 'warn',
      svg: '<svg viewBox="0 0 24 24" width="17" height="17" fill="none" stroke="currentColor" stroke-width="1.9"><path d="M12 2v20M17 5H9.5a3.5 3.5 0 0 0 0 7h5a3.5 3.5 0 0 1 0 7H6"/></svg>'
    },
    board: {
      tone: 'slate',
      svg: '<svg viewBox="0 0 24 24" width="17" height="17" fill="none" stroke="currentColor" stroke-width="1.9"><rect width="16" height="18" x="4" y="3" rx="1"/><path d="M9 8h1M14 8h1M9 12h1M14 12h1M10 21v-4h4v4"/></svg>'
    }
  };

  // Messages representing public/news events (not private internal club admin) link fan reactions underneath.
  const PUBLIC_CATEGORIES = new Set(['result', 'media', 'awards', 'draft', 'injury', 'offer', 'contract']);

  function iconBadge(cat) {
    const meta = CATEGORY_ICONS[cat] || CATEGORY_ICONS.board;
    return `<span class="mail-icon tone-${meta.tone}" aria-hidden="true">${meta.svg}</span>`;
  }

  function senderOf(state, item) {
    if (item.from) return item.from;
    if (item.highlight?.reporterName) return item.highlight.reporterName;
    const team = GM.core.getUserTeam();
    const staffName = post => GM.staff?.voice?.(team, post)?.name;
    const map = {
      result: 'League Match Centre',
      scout: staffName('scout') || 'Scouting Desk',
      training: staffName('assistant') || 'Coaching Staff',
      injury: staffName('trainer') || 'Medical Staff',
      squad: staffName('assistant') || 'Dressing Room',
      offer: 'Front Office Desk',
      contract: 'Player Representation',
      finance: 'Club Finance',
      board: GM.bonds?.owner?.(team)?.name || 'Club Board',
      awards: 'League Office',
      draft: 'Draft Room',
      media: 'League Media Desk'
    };
    return map[item.category] || 'Front Office';
  }

  function isTask(state, item) {
    if (item.category === 'offer' && item.status === 'open' && item.offerId) return true;
    if (item.category === 'result' && state.press?.pending && item === (state.inbox || []).find(m => m.category === 'result')) return true;
    if (item.category === 'squad' && (state.concerns || []).some(c => c.status === 'open' && (!item.entityId || c.playerId === item.entityId))) return true;
    return false;
  }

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

  /** Pulls relevant fan reactions for public/news inbox items so you can read supporter buzz right under the message. */
  function renderAttachment(item, state) {
    const att = item && item.attachment;
    if (!att) return '';
    const esc = GM.core.escapeHtml;
    if (att.type === 'scoutReport') {
      const p = GM.core.findPlayerById(att.playerId);
      const country = p && GM.ui.nationLabel ? GM.ui.nationLabel(p.nationality) : '';
      return `
        <div class="mail-attach">
          <div class="mail-attach-kicker">Scouting Report · Filed by ${esc(att.scoutName || 'Scouting Staff')}</div>
          <div class="mail-scout-grid">
            <div class="mail-scout-main">
              <div class="mail-scout-head">
                <div class="mail-scout-who">
                  ${p ? GM.ui.face(p) : ''}
                  <div>
                    ${p ? `<button class="link" onclick="GM.actions.openPlayerModal('${p.id}')"><b>${esc(p.name)}</b></button>` : ''}
                    <small>${p ? `${GM.core.posLabel(p)} · ${esc(country)}` : ''}</small>
                  </div>
                </div>
                <div class="mail-grade-box">
                  <span class="mail-grade">${esc(att.grade)}</span>
                  <div><b>Recommendation</b><small>${esc(att.verdict)}</small></div>
                </div>
              </div>
              <div class="mail-scout-ratings">
                <div><small>Overall</small><b>${esc(att.ovrText)}</b></div>
                <div><small>Potential</small><b>${esc(att.potText)}</b></div>
                <div><small>Knowledge</small><b>${att.knowledge}%</b></div>
              </div>
              <div class="mail-procon">
                <div>
                  <h6 class="good">Pros (${(att.pros || []).length})</h6>
                  <ul>${(att.pros || []).map(x => `<li>${esc(x)}</li>`).join('')}</ul>
                </div>
                <div>
                  <h6 class="bad">Cons (${(att.cons || []).length})</h6>
                  <ul>${(att.cons || []).map(x => `<li>${esc(x)}</li>`).join('')}</ul>
                </div>
              </div>
            </div>
            <div class="mail-scout-side">
              <div><small>Market Value</small><b>$${att.marketValue}M / yr</b></div>
              <div><small>Current Deal</small><b>${att.salary ? `$${att.salary}M (${att.yearsLeft}y)` : 'Free Agent / Draft'}</b></div>
              ${p ? `<button class="btn btn-primary" onclick="GM.actions.openPlayerModal('${p.id}')"><span>Open Player</span></button>` : ''}
            </div>
          </div>
        </div>`;
    }
    if (att.type === 'dealConfirm') {
      const p = att.playerId ? GM.core.findPlayerById(att.playerId) : null;
      const t = att.teamId ? GM.core.getTeam(att.teamId) : GM.core.getUserTeam();
      return `
        <div class="mail-attach">
          <div class="mail-attach-kicker">${att.kind === 'trade' ? 'Trade Confirmation' : 'Signing Confirmation'}</div>
          ${p ? `<div class="mail-deal-hero" ${t ? `style="${GM.ui.clubVars(t.id)}"` : ''}>
            ${GM.ui.face(p)}
            <div>
              <button class="link" onclick="GM.actions.openPlayerModal('${p.id}')"><b>${esc(p.name)}</b></button>
              <small>${Math.floor(p.age)}-year-old ${GM.core.posLabel(p)} · ${esc(t ? t.name : '')}</small>
            </div>
            <div class="mail-deal-ovr"><small>Overall</small>${GM.ui.ovr(Math.round(p.overall))}</div>
            <div class="mail-deal-ovr"><small>Potential</small>${GM.ui.potential(p)}</div>
          </div>` : ''}
          <div class="mail-deal-terms"><small>Terms</small><b>${esc(att.terms)}</b></div>
          <div class="mail-reactions">
            <div><h6>Board Reaction</h6><p>${esc(att.boardReaction)}</p></div>
            <div><h6>Fan Reaction</h6><p>${esc(att.fanReaction)}</p></div>
          </div>
          <div class="mail-deal-acts">
            ${p ? `<button class="btn btn-primary" onclick="GM.actions.openPlayerModal('${p.id}')"><span>View Player</span></button>` : ''}
            <button class="btn btn-plain" onclick="GM.actions.setNav('rotation')"><span>Open Rotation</span></button>
          </div>
        </div>`;
    }
    return '';
  }

  function fanReactionsPanel(state, item) {
    if (!item || !PUBLIC_CATEGORIES.has(item.category) || !GM.fans) return '';
    const talk = GM.fans.ensure(state);
    const chats = talk?.chats || [];
    if (!chats.length) return '';

    const kindHints = {
      result: ['win', 'loss'],
      media: ['talk', 'buzz'],
      awards: ['award'],
      draft: ['draft'],
      injury: ['hurt'],
      offer: ['trade', 'rumor'],
      contract: ['sign', 'left']
    };
    const hints = kindHints[item.category] || [];
    const matched = chats.find(c => hints.includes(c.k) && Math.abs((c.d || state.dayOfYear) - (item.day || state.dayOfYear)) <= 3)
      || chats.find(c => hints.includes(c.k))
      || chats[0];
    if (!matched) return '';

    const lines = GM.fans.messages(matched).slice(0, 3);
    if (!lines.length) return '';
    const esc = GM.core.escapeHtml;
    const approval = Math.round(state.fanApproval ?? 65);
    return `
      <section class="fan-reacts">
        <header>
          <div>
            <h4>Fan Reactions</h4>
            <small>${esc(matched.title || 'Supporter chat')} · Fan mood ${approval}%</small>
          </div>
          <button class="link" onclick="GM.actions.openFanChat('${matched.id}')">Open Fan Chat &rarr;</button>
        </header>
        <div class="fan-react-list">
          ${lines.map(l => `
            <div class="fan-react-item">
              <b>${esc(l.name)}</b>
              <p>${esc(l.text)}</p>
            </div>`).join('')}
        </div>
      </section>`;
  }

  function reader(state, item) {
    const { button, tag } = GM.ui;
    if (!item) return `<article class="letter">${GM.ui.empty('No messages match this filter.')}</article>`;
    const offer = item.category === 'offer' && item.status === 'open' && item.offerId;
    const sender = senderOf(state, item);
    return `
      <article class="letter">
        <header class="letter-top">
          ${iconBadge(item.category)}
          <div class="letter-meta">
            <div class="letter-from"><b>${GM.core.escapeHtml(sender)}</b>${tag(NAMES[item.category] || 'Board', item.category === 'media' ? 'good' : 'info')}</div>
            <small>${GM.core.seasonName(item.season)} · Day ${item.day || state.dayOfYear}${item.status ? ` · ${item.status}` : ''}</small>
          </div>
        </header>
        <h3>${item.title || 'Update'}</h3>
        <p>${item.body || ''}</p>
        ${item.attachment ? '' : subject(item)}
        ${item.category === 'result' ? GM.ui.gameSummary(state, item) : ''}
        <div class="letter-actions">
          ${item.category === 'result' && item.season === state.season && GM.sim.bookedGame(state, item.day) ? button('Box score', `GM.actions.openBoxScore(${item.day})`, 'primary') : ''}
          ${item.category === 'result' && state.press?.pending && item === state.inbox.find(m => m.category === 'result') ? button('Press conference', 'GM.ui.openPressConference({ direct: true })') : ''}
          ${item.category === 'squad' ? button('Open Dynamics', "GM.actions.setTab('dynamicsTab', 'room', 'dynamics')", 'primary') : ''}
          ${offer ? button('Accept Offer', `GM.actions.respondToOffer('${item.offerId}', true)`, 'primary') + button('Negotiate', `GM.actions.negotiateOffer('${item.offerId}')`) + button('Decline', `GM.actions.respondToOffer('${item.offerId}', false)`, 'danger') : ''}
        </div>
        ${item.expiresDay && item.status === 'open' ? `<p class="mail-expiry">Expires in <b>${Math.max(0, item.expiresDay - (state.dayOfYear || 1))}</b> day(s) (Day ${item.expiresDay})</p>` : ''}${renderAttachment(item, state)}
        ${fanReactionsPanel(state, item)}
      </article>`;
  }

  function renderDayGroups(state, list, open) {
    if (!list.length) return GM.ui.empty('No messages here.');
    let lastDay = null;
    return list.map(m => {
      const dayKey = `${m.season || state.season}:${m.day || state.dayOfYear}`;
      const divider = lastDay && dayKey !== lastDay
        ? `<div class="mail-day">Day ${m.day || state.dayOfYear}</div>`
        : '';
      lastDay = dayKey;
      const sender = senderOf(state, m);
      return `${divider}
        <button class="mail-row ${m.unread ? 'unread' : ''} ${m === open ? 'on' : ''}" onclick="GM.actions.openInboxItem('${m.id}')">
          <span class="mail-dot" aria-hidden="true"></span>
          ${iconBadge(m.category)}
          <span class="mail-copy">
            <span class="mail-sender">${GM.core.escapeHtml(sender)}</span>
            <b class="mail-subject">${GM.core.escapeHtml(m.title || 'Update')}</b>
          </span>
          <span class="mail-time">D${m.day || state.dayOfYear}</span>
        </button>`;
    }).join('');
  }

  GM.views.inbox = function viewInbox() {
    const state = GM.core.getState();
    const { page } = GM.ui;
    const all = state.inbox || [];
    const filter = ['all', 'new', 'tasks', 'unread'].includes(state.ui.inboxFilter) ? state.ui.inboxFilter : 'all';
    const taskCount = all.filter(m => isTask(state, m)).length;
    const unreadCount = all.filter(m => m.unread).length;

    const filtered = all.filter(m => {
      if (filter === 'new') return (m.day || state.dayOfYear) === state.dayOfYear;
      if (filter === 'tasks') return isTask(state, m);
      if (filter === 'unread') return m.unread;
      return true;
    });

    const open = filtered.find(m => m.id === state.ui.inboxOpen) || filtered[0] || all.find(m => m.id === state.ui.inboxOpen);
    if (open && open.unread) open.unread = false;

    const pill = (id, label) => `<button class="inbox-pill ${filter === id ? 'on' : ''}" onclick="GM.actions.setInboxFilter('${id}')">${label}</button>`;
    const checkIcon = '<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2.2"><path d="M18 6 7 17l-5-5"/><path d="m22 10-7.5 7.5L13 16"/></svg>';

    return page('Inbox', unreadCount ? `${unreadCount} unread · ${all.length} messages` : `${all.length} messages`, '', `
      <div class="inbox fm-inbox">
        <div class="inbox-list-pane">
          <div class="inbox-toolbar">
            <div class="inbox-pills">
              ${pill('all', 'All')}
              ${pill('new', 'New')}
              ${pill('tasks', taskCount ? `Tasks (${taskCount})` : 'Tasks')}
              ${pill('unread', unreadCount ? `Unread (${unreadCount})` : 'Unread')}
            </div>
            <div class="inbox-tools">
              <button class="icon-btn" title="Mark all read" aria-label="Mark all read" onclick="GM.actions.markAllInboxRead()">${checkIcon}</button>
            </div>
          </div>
          <div class="mail-list">${renderDayGroups(state, filtered, open)}</div>
        </div>
        ${reader(state, open)}
      </div>`);
  };
  GM.ui.replayHighlight = replayHighlight;
})(window.GM = window.GM || {});
