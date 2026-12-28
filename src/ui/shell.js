(function (GM) {
  'use strict';

  GM.ui = GM.ui || {};

  const ARROW = d => `<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2.5" aria-hidden="true"><path d="${d}"/></svg>`;

  function toggleSidebar(open) {
    const sb = document.getElementById('sidebar');
    const bd = document.getElementById('sidebar-backdrop');
    if (!sb || !bd) return;
    sb.classList.toggle('open', !!open);
    bd.classList.toggle('hidden', !open);
  }

  // ---- back and forward -----------------------------------------------------

  const trail = [];
  let at = -1;

  // The screen last open in each side menu group, so the menu brings you back to it.
  const lastIn = {};

  const groupOf = view => GM.data.NAV_GROUPS.find(g => g.screens.includes(view)) || GM.data.NAV_GROUPS[0];

  function trackView(view) {
    lastIn[groupOf(view).id] = view;
    if (trail[at] === view) return;
    trail.length = at + 1;
    trail.push(view);
    if (trail.length > 50) trail.shift();
    at = trail.length - 1;
  }

  function step(by) {
    const next = at + by;
    if (next < 0 || next >= trail.length) return;
    at = next;
    GM.actions.setNav(trail[at]);
  }

  /** Opens a side menu group where you left it. Choosing the group you are in goes to its first screen. */
  function openGroup(id) {
    const group = GM.data.NAV_GROUPS.find(g => g.id === id);
    const here = group.screens.includes(GM.core.getState().ui.view);
    GM.actions.setNav(here ? group.screens[0] : lastIn[id] || group.screens[0]);
  }

  // ---- sidebar --------------------------------------------------------------

  function badgeCounts(state) {
    return {
      draft: state.phaseIndex === 6 && state.draft.stage !== 'done' ? 'Open' : 0,
      unread: state.socials.filter(s => s.unread).length + GM.fans.unread(state),
      inbox: (state.inbox || []).filter(s => s.unread).length,
      promises: state.promises.filter(p => p.status === 'Active').length,
      concerns: (state.concerns || []).filter(c => c.status === 'open').length
    };
  }

  const count = value => (value ? `<em class="count">${value}</em>` : '');

  /** One mark for a whole group: a word such as "Open" wins over the number of things waiting. */
  function groupCount(group, counts) {
    const values = GM.data.NAV_ITEMS.filter(n => n.badge && group.screens.includes(n.id)).map(n => counts[n.badge] || 0);
    return values.find(v => typeof v === 'string') || values.reduce((s, v) => s + v, 0);
  }

  /** The page title. Where a group has several screens, the others sit beside it. */
  function screenSwitch(title) {
    const state = GM.core.getState();
    const group = groupOf(state.ui.view);
    if (group.screens.length < 2) return `<h2>${title}</h2>`;
    const counts = badgeCounts(state);
    return `<nav class="screens" aria-label="${group.label} screens">${group.screens.map(id => {
      const item = GM.data.NAV_ITEMS.find(n => n.id === id);
      return id === state.ui.view ? `<h2>${item.label}</h2>` : `<button onclick="GM.actions.setNav('${id}')">${item.label}${count(counts[item.badge])}</button>`;
    }).join('')}</nav>`;
  }

  function renderSidebar() {
    const state = GM.core.getState();
    const team = GM.core.getUserTeam();
    trackView(state.ui.view);

    const club = document.getElementById('sidebar-club');
    if (club) {
      club.innerHTML = `
        <span class="club-ghost" aria-hidden="true">${team.short}</span>
        <button class="club-mark" onclick="GM.actions.openTeamPage('${team.id}')" aria-label="Open ${team.name}">${team.short}</button>
        <div class="club-record"><b>${team.w}-${team.l}</b><span id="sidebar-season-label">${GM.core.seasonName()}, day ${state.dayOfYear}</span></div>
        <button class="club-pick" onclick="GM.ui.openClubPicker()" aria-label="${team.name}, change club">${team.name}${ARROW('m8 10 4 4 4-4')}</button>
      `;
    }

    const mine = document.getElementById('sidebar-coach');
    if (mine) {
      const me = GM.core.coachPerson(state);
      mine.innerHTML = `${GM.ui.face(me)}<span><b>${me.name === 'You' ? 'Your coach' : GM.core.escapeHtml(me.name)}</b><small>${me.teamId ? 'Your coach' : 'Between jobs'}</small></span>`;
    }

    const navEl = document.getElementById('nav-container');
    if (!navEl) return;
    const counts = badgeCounts(state);
    const here = groupOf(state.ui.view);
    navEl.innerHTML = GM.data.NAV_GROUPS.map(g => {
      const sub = g === here && g.screens.length > 1
        ? `<div class="nav-sub">${g.screens.map(id => {
          const item = GM.data.NAV_ITEMS.find(n => n.id === id);
          if (!item) return '';
          return `<a href="#" onclick="event.preventDefault(); GM.actions.setNav('${id}')" class="${id === state.ui.view ? 'on' : ''}">${item.label}${count(counts[item.badge])}</a>`;
        }).join('')}</div>`
        : '';
      return `<button onclick="GM.ui.openGroup('${g.id}')" class="nav-item ${g === here ? 'on' : ''}" ${g === here ? 'aria-current="true"' : ''}>${g.icon}<b>${g.label}</b><small>${g.note}</small>${count(groupCount(g, counts))}</button>${sub}`;
    }).join('');
  }

  // ---- top bar --------------------------------------------------------------

  function nextGame(state, next) {
    if (!next) return '';
    const home = next.homeId === state.userTeamId;
    return `<button class="next-game" onclick="GM.actions.setNav('calendar')"><small>Next game</small><span>${home ? 'vs' : 'at'} ${GM.core.getTeam(home ? next.awayId : next.homeId).name}</span></button>`;
  }

  function renderTopHeader() {
    const { PHASES, CBA } = GM.data;
    const state = GM.core.getState();
    const header = document.getElementById('top-header');
    if (!header) return;
    const next = GM.sim.nextUserMatch(state);
    const go = GM.ui.nextUp(state);
    const games = state.phaseIndex === 6 ? `${GM.core.seasonName()} is over`
      : next ? next.label
        : state.phaseIndex >= 4 && state.playoffs ? state.playoffs.name : `Game ${state.gamesPlayed} of ${CBA.REG_GAMES}`;

    header.innerHTML = `
      <button class="icon-btn menu-btn" onclick="GM.actions.toggleSidebar(true)" aria-label="Open menu">${ARROW('M4 7h16M4 12h16M4 17h16')}</button>
      <div class="history">
        <button class="icon-btn" onclick="GM.ui.goBack()" ${at <= 0 ? 'disabled' : ''} aria-label="Back">${ARROW('m15 5-7 7 7 7')}</button>
        <button class="icon-btn" onclick="GM.ui.goForward()" ${at >= trail.length - 1 ? 'disabled' : ''} aria-label="Forward">${ARROW('m9 5 7 7-7 7')}</button>
      </div>
      <div class="finder">
        <input id="finder-input" type="search" autocomplete="off" placeholder="Find a player, club or screen" aria-label="Find a player, club or screen" oninput="GM.ui.find(this.value)" onkeydown="GM.ui.findKey(event)" onblur="GM.ui.findClose()" />
        <div id="finder-results" class="finder-results hidden"></div>
      </div>
      <div class="season-now"><b>${PHASES[state.phaseIndex]}</b><span>${games}</span></div>
      ${nextGame(state, next)}
      <div class="go">
        <button class="btn btn-go" onclick="${go.call}"><span>${go.label}${ARROW('m9 5 7 7-7 7')}</span></button>
      </div>
    `;
  }

  // ---- finder ---------------------------------------------------------------

  function matches(query) {
    const state = GM.core.getState();
    const q = query.trim().toLowerCase();
    if (q.length < 2) return [];
    const hit = text => text.toLowerCase().includes(q);
    const screens = GM.data.NAV_ITEMS.filter(n => hit(n.label)).map(n => ({ label: n.label, note: 'Screen', call: `GM.actions.setNav('${n.id}')` }));
    const clubs = state.teams.filter(t => hit(t.name) || hit(t.short)).map(t => ({ label: t.name, note: `${t.w}-${t.l}`, call: `GM.actions.openTeamPage('${t.id}')` }));
    const players = [...state.players, ...(state.worldProPlayers || []), ...(state.draftClass || [])].filter(p => hit(p.name)).map(p => ({
      label: p.name,
      note: `${GM.core.posLabel(p)}, ${p.teamId ? GM.core.getTeam(p.teamId).short : p.league === 'FA' ? 'free agent' : p.league === 'DRAFT' ? 'draft prospect' : p.league}`,
      call: `GM.actions.openPlayerModal('${p.id}')`
    }));
    return [...screens, ...clubs, ...players].slice(0, 9);
  }

  function find(query) {
    const box = document.getElementById('finder-results');
    if (!box) return;
    const found = matches(query);
    box.classList.toggle('hidden', query.trim().length < 2);
    // mousedown runs before the field loses focus and closes the list.
    box.innerHTML = found.map((f, i) => `<button class="${i ? '' : 'on'}" onmousedown="event.preventDefault(); GM.ui.findClose(true); ${f.call}"><span>${GM.core.escapeHtml(f.label)}</span><small>${f.note}</small></button>`).join('') || '<p class="empty">Nothing matches that.</p>';
  }

  function findKey(event) {
    const box = document.getElementById('finder-results');
    const items = [...box.querySelectorAll('button')];
    const now = items.findIndex(b => b.classList.contains('on'));
    if (event.key === 'Escape') findClose(true);
    if (!items.length) return;
    if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
      event.preventDefault();
      const next = (now + (event.key === 'ArrowDown' ? 1 : -1) + items.length) % items.length;
      items.forEach((b, i) => b.classList.toggle('on', i === next));
    }
    if (event.key === 'Enter') items[Math.max(0, now)].dispatchEvent(new MouseEvent('mousedown', { bubbles: true, cancelable: true }));
  }

  function findClose(clear) {
    const box = document.getElementById('finder-results');
    const field = document.getElementById('finder-input');
    if (box) box.classList.add('hidden');
    if (clear && field) {
      field.value = '';
      field.blur();
    }
  }

  // ---- game menu ------------------------------------------------------------

  function openGameMenu() {
    const { button, card, showModal, modalHead } = GM.ui;
    showModal(`
      ${modalHead('Game menu', 'Your career saves itself after everything you do.')}
      <div class="game-menu">
        ${button('Main menu', 'GM.front.openMenu()', 'primary')}
        ${button('Your coach', 'GM.front.openCoach(true)')}
        ${button('Load career', 'GM.front.openCareers()')}
        ${button('New career', 'GM.front.openNew()')}
        ${window.desktopAPI?.quit ? button('Exit game', 'GM.front.exit()') : ''}
      </div>
      ${GM.front.settingCards('GM.ui.openGameMenu()')}
    `);
  }

  /**
   * Every club as a tile, by conference and division. Also used to pick a club for a new career, so the clubs may be plain seeds without results.
   * `callFor(id)` returns the onclick, `note(team)` the small line, and `current` is a club that cannot be picked.
   */
  function clubGrid(teams, callFor, { note = t => t.city, current = null } = {}) {
    const tile = t => `
      <button class="club-tile" style="${GM.ui.clubVars(t.id, t.colors)}" onclick="${callFor(t.id)}" ${t.id === current ? 'disabled' : ''} title="${t.name}">
        <b>${t.short}</b><span>${GM.core.nickname(t)}</span><small>${note(t)}</small>
      </button>`;
    if (teams.some(t => !t.div)) return `<div class="clubs">${teams.map(tile).join('')}</div>`;
    return `<div class="club-grid">${GM.core.CONFERENCES.map(conf => `
      <section><h4>${conf}</h4>${GM.data.DIVISIONS[conf].map(div => `<div class="club-row"><small>${div}</small><div>${teams.filter(t => t.conf === conf && t.div === div).map(tile).join('')}</div></div>`).join('')}</section>`).join('')}</div>`;
  }

  /** Every club you could run. Picking one asks first (see asks.js). */
  function openClubPicker() {
    const state = GM.core.getState();
    GM.ui.showModal(`
      ${GM.ui.modalHead('Choose your club', 'You take over the club you pick straight away, with its squad, money and results so far.')}
      ${clubGrid(GM.core.hasConferences(state) ? state.teams : state.teams.map(t => ({ ...t, div: '' })), id => `GM.actions.setUserTeam('${id}')`, { note: t => (t.id === state.userTeamId ? 'Your club now' : `${t.w}-${t.l}`), current: state.userTeamId })}
    `);
  }

  Object.assign(GM.ui, {
    clubGrid,
    openClubPicker,
    toggleSidebar,
    renderSidebar,
    openGroup,
    screenSwitch,
    renderTopHeader,
    goBack: () => step(-1),
    goForward: () => step(1),
    find,
    findKey,
    findClose,
    openGameMenu,
    dropFromTrail(viewId) {
      for (let i = trail.length - 1; i >= 0; i--) {
        if (trail[i] === viewId) {
          trail.splice(i, 1);
          if (at >= i) at = Math.max(-1, at - 1);
        }
      }
      if (at >= trail.length) at = trail.length - 1;
      if (lastIn[groupOf(viewId).id] === viewId) delete lastIn[groupOf(viewId).id];
    }
  });
})(window.GM = window.GM || {});
