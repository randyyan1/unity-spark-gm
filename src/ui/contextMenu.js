(function (GM) {
  'use strict';

  GM.ui = GM.ui || {};

  // Right-click context menu for players, staff and clubs anywhere in the game.

  let menuEl = null;
  let activeItems = [];

  function ensureMenu() {
    if (menuEl && document.body.contains(menuEl)) return menuEl;
    menuEl = document.createElement('div');
    menuEl.id = 'ctx-menu';
    menuEl.className = 'ctx-menu hidden';
    menuEl.setAttribute('role', 'menu');
    document.body.appendChild(menuEl);
    return menuEl;
  }

  function closeContextMenu() {
    if (!menuEl) return;
    menuEl.classList.add('hidden');
    menuEl.innerHTML = '';
    activeItems = [];
  }

  // ---- target resolution ----------------------------------------------------

  const CALL_PATTERNS = [
    ['player', /openPlayerModal\(\s*'([^']+)'/],
    ['player', /pickRotation\(\s*'([^']+)'/],
    ['player', /pickSpot\(\s*'([^']+)'/],
    ['staff', /openStaffMember\(\s*'([^']+)'/],
    ['staffMarket', /hireStaff\(\s*'([^']+)'/],
    ['team', /openTeamPage\(\s*'([^']+)'/]
  ];

  function fromOnclick(el) {
    const raw = el?.getAttribute?.('onclick');
    if (!raw) return null;
    for (const [kind, re] of CALL_PATTERNS) {
      const m = raw.match(re);
      if (m) return { kind, id: m[1] };
    }
    return null;
  }

  function verifyTarget(cand) {
    if (!cand || !cand.id) return null;
    const state = GM.core.peekState?.() || GM.core.getState();
    if (!state) return null;
    if (cand.kind === 'player') {
      const p = GM.core.findPlayerById(cand.id);
      return p ? { kind: 'player', id: p.id, entity: p } : null;
    }
    if (cand.kind === 'staff') {
      const team = GM.core.getUserTeam();
      const s = team && GM.staff.find(team, cand.id);
      return s ? { kind: 'staff', id: s.id, entity: s } : null;
    }
    if (cand.kind === 'staffMarket') {
      const c = (state.staffMarket || []).find(x => x.id === cand.id);
      return c ? { kind: 'staffMarket', id: c.id, entity: c } : null;
    }
    if (cand.kind === 'team') {
      const t = GM.core.getTeam(cand.id);
      return t ? { kind: 'team', id: t.id, entity: t } : null;
    }
    return null;
  }

  function directTarget(el) {
    if (!el || el.nodeType !== 1) return null;
    if (el.dataset?.ctxPlayer) return verifyTarget({ kind: 'player', id: el.dataset.ctxPlayer });
    if (el.dataset?.man) return verifyTarget({ kind: 'player', id: el.dataset.man });
    if (el.dataset?.ctxStaff) return verifyTarget({ kind: 'staff', id: el.dataset.ctxStaff });
    if (el.dataset?.ctxStaffMarket) return verifyTarget({ kind: 'staffMarket', id: el.dataset.ctxStaffMarket });
    if (el.dataset?.ctxTeam) return verifyTarget({ kind: 'team', id: el.dataset.ctxTeam });
    return verifyTarget(fromOnclick(el));
  }

  const ROW_SELECTOR = 'tr, li.rot-man, .row, .depth, .concern, .report, .pcard';
  const INNER_SELECTOR = [
    '[data-ctx-player]',
    '[data-man]',
    '[data-ctx-staff]',
    '[data-ctx-staff-market]',
    '[data-ctx-team]',
    '[onclick*="openPlayerModal("]',
    '[onclick*="pickRotation("]',
    '[onclick*="pickSpot("]',
    '[onclick*="openStaffMember("]',
    '[onclick*="hireStaff("]',
    '[onclick*="openTeamPage("]'
  ].join(', ');

  function resolveContextTarget(node) {
    if (!node) return null;
    const start = node.nodeType === 1 ? node : node.parentElement;
    if (!start) return null;

    // 1. Walk up for a direct entity hit before hitting a row or page boundary.
    let cur = start;
    while (cur && cur !== document.body) {
      const hit = directTarget(cur);
      if (hit) return hit;
      if (cur.matches?.('table, ul, #main-content, #generic-modal, #sidebar')) break;
      cur = cur.parentElement;
    }

    // 2. If the click landed on another cell of a list/table row, resolve that row's primary entity.
    const row = start.closest?.(ROW_SELECTOR);
    if (!row || row.closest?.('thead')) return null;

    const rowHit = directTarget(row);
    if (rowHit) return rowHit;

    const inner = row.querySelectorAll(INNER_SELECTOR);
    let fallback = null;
    for (const el of inner) {
      const hit = directTarget(el);
      if (!hit) continue;
      if (hit.kind === 'player' || hit.kind === 'staff' || hit.kind === 'staffMarket') return hit;
      if (!fallback) fallback = hit;
    }
    return fallback;
  }

  // ---- menu builders --------------------------------------------------------

  function toggleTradeBlockInPlace(playerId) {
    const backdrop = document.getElementById('generic-modal-backdrop');
    const wasOpen = backdrop && !backdrop.classList.contains('hidden');
    const result = GM.sim.toggleTradeListed(playerId);
    GM.ui.renderAll();
    if (result?.message) GM.ui.showToast(result.message);
    if (wasOpen) GM.ui.openPlayerModal(playerId);
  }

  function playerItems(p) {
    const state = GM.core.getState();
    const userTeam = GM.core.getUserTeam();
    const mine = p.teamId === state.userTeamId;
    const team = p.teamId ? GM.core.getTeam(p.teamId) : null;
    const onRoster = state.players.includes(p);
    const prospect = p.league === 'DRAFT';
    const items = [];

    const rating = GM.ui.knownRating(p);
    const where = team ? team.short : p.league === 'FA' ? 'Free agent' : prospect ? 'Draft prospect' : p.league;
    const head = {
      title: p.name,
      sub: `${GM.core.posLabel(p)} · ${rating} OVR · ${where}`
    };

    items.push({ label: 'View player page', run: () => GM.actions.openPlayerModal(p.id) });

    const cmpId = state.ui.compareId;
    const cmpOther = cmpId && cmpId !== p.id ? GM.core.findPlayerById(cmpId) : null;
    items.push({
      label: cmpOther ? `Compare with ${cmpOther.name}` : 'Compare',
      run: () => GM.actions.comparePlayer(p.id)
    });

    if (mine && state.ui.view === 'rotation' && p.league === 'NBA') {
      const depth = GM.core.depthOf(userTeam);
      const entry = [...depth.five, ...depth.bench].find(r => r.p.id === p.id);
      items.push({ sep: true });
      items.push({ label: 'Swap places', run: () => GM.actions.pickRotation(p.id) });
      if (entry) {
        if (entry.minutes < 42) items.push({ label: 'Minutes +2', run: () => GM.actions.stepRotation(p.id, 2) });
        if (entry.minutes > 0) items.push({ label: 'Minutes -2', run: () => GM.actions.stepRotation(p.id, -2) });
        if (entry.minutes > 0) items.push({ label: 'Rest (0 min)', run: () => GM.actions.typeRotation(p.id, 0) });
      }
    }

    if (mine) {
      items.push({ sep: true });
      items.push({
        label: 'Talk to player',
        run: () => {
          GM.actions.openPlayerModal(p.id);
          GM.ui.showPlayerTab(p.id, 'talk');
        }
      });
      items.push({ label: 'Offer new contract', run: () => GM.actions.openContractTalks(p.id) });
      items.push({
        label: p.tradeListed ? 'Take off trade block' : 'Put on trade block',
        run: () => toggleTradeBlockInPlace(p.id)
      });
      if (p.league === 'GLEAGUE' || p.overall < 80) {
        items.push({
          label: p.league === 'NBA' ? 'Assign to G League' : 'Call up to NBA',
          run: () => GM.actions.toggleLeagueAssign(p.id)
        });
      }
      if (p.league === 'NBA' && userTeam.captainId !== p.id) {
        items.push({ label: 'Make captain', run: () => GM.actions.setCaptain(p.id) });
      }
    } else {
      items.push({ sep: true });
      if (!p.teamId && !prospect) {
        items.push({ label: 'Offer contract', run: () => GM.actions.openContractTalks(p.id) });
      }
      if (team && onRoster) {
        items.push({ label: 'Start a trade', run: () => GM.actions.startTradeFor(p.id) });
      }
      const inShortlist = (state.shortlist || []).includes(p.id);
      items.push({
        label: inShortlist ? 'Remove from shortlist' : 'Add to shortlist',
        run: () => GM.actions.toggleShortlist(p.id)
      });
      if (GM.targets.of(state, p.id)) {
        items.push({ label: 'Open target file', run: () => GM.actions.openTarget(p.id) });
      } else {
        items.push({ label: 'Make a target', run: () => GM.actions.addTarget(p.id) });
      }
      const watched = (state.scouts || []).some(s => s.targetId === p.id);
      if (!watched && state.fogMode !== false && (p.scoutKnowledge || 0) < 92) {
        items.push({ label: 'Send scout', run: () => GM.actions.sendScoutTo(p.id) });
      }
      if (team) {
        items.push({ sep: true });
        items.push({ label: `View ${team.name}`, run: () => GM.actions.openTeamPage(team.id) });
      }
    }

    return { head, items };
  }

  function staffItems(s) {
    const post = GM.data.STAFF_POSTS[s.post];
    const head = {
      title: s.name,
      sub: `${post ? post.label : s.post} · ${s.rating} rating`
    };
    const items = [
      { label: 'View staff profile', run: () => GM.actions.openStaffMember(s.id) }
    ];
    if (!s.courseDays) {
      items.push({ label: 'Send on a course', run: () => GM.actions.sendStaffOnCourse(s.id) });
    }
    items.push({ label: 'Find replacement', run: () => GM.actions.openStaffMarket(s.post) });
    items.push({ sep: true });
    items.push({ label: 'Let go', tone: 'danger', run: () => GM.actions.letStaffGo(s.id) });
    return { head, items };
  }

  function staffMarketItems(c) {
    const team = GM.core.getUserTeam();
    const post = GM.data.STAFF_POSTS[c.post];
    const { replaces, problem } = GM.sim.hiringCheck(team, c);
    const head = {
      title: c.name,
      sub: `${post ? post.label : c.post} · ${c.rating} rating · $${c.wage}M`
    };
    const items = [
      {
        label: problem ? `Cannot hire (${problem})` : replaces ? 'Replace current staff' : 'Hire staff',
        disabled: !!problem,
        run: () => GM.actions.hireStaff(c.id)
      },
      { label: `Filter by ${post ? post.label : c.post}`, run: () => GM.actions.openStaffMarket(c.post) }
    ];
    return { head, items };
  }

  function teamItems(t) {
    const state = GM.core.getState();
    const head = {
      title: t.name,
      sub: `${t.w}-${t.l}`
    };
    const items = [
      { label: 'View club page', run: () => GM.actions.openTeamPage(t.id) }
    ];
    if (t.id !== state.userTeamId) {
      items.push({
        label: 'Start a trade',
        run: () => {
          GM.ui.closeModal();
          GM.actions.setTradePartner(t.id);
          GM.actions.setTab('foTab', 'trade', 'frontoffice');
        }
      });
    }
    return { head, items };
  }

  function buildMenu(target) {
    if (target.kind === 'player') return playerItems(target.entity);
    if (target.kind === 'staff') return staffItems(target.entity);
    if (target.kind === 'staffMarket') return staffMarketItems(target.entity);
    if (target.kind === 'team') return teamItems(target.entity);
    return null;
  }

  // ---- rendering & positioning ----------------------------------------------

  function openContextMenu(target, x, y) {
    const built = buildMenu(target);
    if (!built || !built.items.length) return false;
    const el = ensureMenu();
    activeItems = built.items;

    const headHtml = `<div class="ctx-head"><b>${GM.core.escapeHtml(built.head.title)}</b><small>${GM.core.escapeHtml(built.head.sub)}</small></div>`;
    const bodyHtml = built.items.map((item, idx) => {
      if (item.sep) return '<div class="ctx-sep" role="separator"></div>';
      const cls = `ctx-item${item.tone ? ` ctx-${item.tone}` : ''}`;
      return `<button type="button" role="menuitem" class="${cls}" data-ctx-idx="${idx}" ${item.disabled ? 'disabled' : ''}>${GM.core.escapeHtml(item.label)}</button>`;
    }).join('');

    el.innerHTML = headHtml + bodyHtml;
    el.classList.remove('hidden');

    // Measure and keep within the viewport.
    const pad = 8;
    const rect = el.getBoundingClientRect();
    const vw = window.innerWidth;
    const vh = window.innerHeight;
    const left = Math.max(pad, Math.min(x, vw - rect.width - pad));
    const top = Math.max(pad, Math.min(y, vh - rect.height - pad));
    el.style.left = `${left}px`;
    el.style.top = `${top}px`;
    return true;
  }

  function onContextMenu(e) {
    // Allow native browser menu inside editable text inputs.
    const tag = e.target?.tagName;
    if (tag === 'TEXTAREA' || (tag === 'INPUT' && !['button', 'checkbox', 'radio', 'range'].includes(e.target.type))) return;
    const target = resolveContextTarget(e.target);
    if (!target) {
      closeContextMenu();
      return;
    }
    e.preventDefault();
    openContextMenu(target, e.clientX, e.clientY);
  }

  function onMenuClick(e) {
    const btn = e.target?.closest?.('[data-ctx-idx]');
    if (!btn || btn.disabled) return;
    const item = activeItems[Number(btn.dataset.ctxIdx)];
    closeContextMenu();
    if (item && typeof item.run === 'function') item.run();
  }

  function onKeyDown(e) {
    if (!menuEl || menuEl.classList.contains('hidden')) return;
    if (e.key === 'Escape') {
      e.preventDefault();
      closeContextMenu();
      return;
    }
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault();
      const buttons = [...menuEl.querySelectorAll('.ctx-item:not(:disabled)')];
      if (!buttons.length) return;
      const cur = buttons.indexOf(document.activeElement);
      const next = cur < 0 ? (e.key === 'ArrowDown' ? 0 : buttons.length - 1)
        : (cur + (e.key === 'ArrowDown' ? 1 : -1) + buttons.length) % buttons.length;
      buttons[next].focus();
    }
  }

  function onDocPointerDown(e) {
    if (!menuEl || menuEl.classList.contains('hidden')) return;
    if (menuEl.contains(e.target)) return;
    closeContextMenu();
  }

  if (typeof document !== 'undefined') {
    document.addEventListener('contextmenu', onContextMenu);
    document.addEventListener('mousedown', onDocPointerDown, true);
    document.addEventListener('click', e => {
      if (menuEl && menuEl.contains(e.target)) onMenuClick(e);
    });
    document.addEventListener('keydown', onKeyDown);
    document.addEventListener('scroll', closeContextMenu, true);
    window.addEventListener('resize', closeContextMenu);
    window.addEventListener('blur', closeContextMenu);
  }

  Object.assign(GM.ui, {
    openContextMenu,
    closeContextMenu,
    resolveContextTarget
  });
})(window.GM = window.GM || {});
