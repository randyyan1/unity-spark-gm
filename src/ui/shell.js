(function (GM) {
  'use strict';

  GM.ui = GM.ui || {};

  function toggleSidebar(open) {
    const sb = document.getElementById('sidebar');
    const bd = document.getElementById('sidebar-backdrop');
    if (!sb || !bd) return;

    if (open) {
      sb.classList.remove('-translate-x-full');
      bd.classList.remove('hidden');
    } else {
      sb.classList.add('-translate-x-full');
      bd.classList.add('hidden');
    }
  }

  function renderSidebar() {
    const { NAV_ITEMS } = GM.data;
    const state = GM.core.getState();

    const seasonLabel = document.getElementById('sidebar-season-label');
    if (seasonLabel) {
      seasonLabel.textContent = `Season ${state.season} • Day ${state.dayOfYear}`;
    }

    const unreadCount = state.socials.filter(s => s.unread).length;
    const unreadInbox = (state.inbox || []).filter(s => s.unread).length;
    const activePromises = state.promises.filter(p => p.status === 'Active').length;

    const navEl = document.getElementById('nav-container');
    if (!navEl) return;

    const openConcerns = (state.concerns || []).filter(c => c.status === 'open').length;
    navEl.innerHTML = NAV_ITEMS.map((item, i) => {
      const active = state.ui.view === item.id;
      let badgeHtml = '';
      if (item.badge === 'unread' && unreadCount > 0) {
        badgeHtml = `<span class="px-1.5 py-0.5 rounded-full bg-emerald-500 text-slate-950 text-[10px] font-extrabold">${unreadCount}</span>`;
      }
      if (item.badge === 'inbox' && unreadInbox > 0) {
        badgeHtml = `<span class="px-1.5 py-0.5 rounded-full bg-emerald-500 text-slate-950 text-[10px] font-extrabold">${unreadInbox}</span>`;
      }
      if (item.badge === 'promises' && activePromises > 0) {
        badgeHtml = `<span class="px-1.5 py-0.5 rounded-full bg-amber-400 text-slate-950 text-[10px] font-extrabold">${activePromises}</span>`;
      }
      if (item.badge === 'draft' && state.phaseIndex === 6 && state.draft.stage !== 'done') {
        badgeHtml = '<span class="px-1.5 py-0.5 rounded-full bg-emerald-500 text-slate-950 text-[10px] font-extrabold">Open</span>';
      }
      if (item.badge === 'concerns' && openConcerns > 0) {
        badgeHtml = `<span class="px-1.5 py-0.5 rounded-full bg-rose-400 text-slate-950 text-[10px] font-extrabold">${openConcerns}</span>`;
      }
      const heading = i === 0 || NAV_ITEMS[i - 1].group !== item.group
        ? `<div class="px-3 pt-3 pb-1 text-[10px] uppercase tracking-wider font-bold text-slate-500">${item.group}</div>`
        : '';
      return `
        ${heading}<button onclick="GM.actions.setNav('${item.id}')" class="w-full flex items-center justify-between px-3 py-2.5 rounded-xl text-xs font-semibold transition ${active ? 'bg-emerald-500/15 text-emerald-300 border border-emerald-500/30' : 'text-slate-300 hover:bg-obs-card border border-transparent'}">
          <span class="flex items-center gap-2.5">${item.icon}<span>${item.label}</span></span>
          ${badgeHtml}
        </button>
      `;
    }).join('');
  }

  function renderTopHeader() {
    const { PHASES, CBA } = GM.data;
    const { getState, getUserTeam } = GM.core;
    const state = getState();
    const ut = getUserTeam();
    const header = document.getElementById('top-header');
    if (!header) return;

    header.innerHTML = `
      <div class="flex items-center gap-3">
        <button class="lg:hidden p-2 rounded-xl bg-obs-card border border-obs-border text-slate-200" onclick="GM.actions.toggleSidebar(true)" aria-label="Open menu">☰</button>
        <select onchange="GM.actions.setUserTeam(this.value)" class="px-3 py-1.5 rounded-xl bg-obs-card border border-obs-border text-xs font-bold text-white">
          ${state.teams.map(t => `<option value="${t.id}" ${t.id === ut.id ? 'selected' : ''}>${t.name} (${t.w}-${t.l})</option>`).join('')}
        </select>
        <span class="hidden sm:inline text-xs text-slate-400">${PHASES[state.phaseIndex]} • Gm ${state.gamesPlayed}/${CBA.REG_GAMES}</span>
      </div>
      <div class="flex items-center gap-2">
        <button onclick="GM.actions.openMatch()" class="px-3 py-1.5 rounded-xl bg-obs-card hover:bg-obs-border border border-obs-border text-xs font-semibold text-sky-300">Coach Match</button>
        <button onclick="GM.actions.openQuickSimModal()" class="px-3 py-1.5 rounded-xl bg-obs-card hover:bg-obs-border border border-obs-border text-xs font-semibold text-slate-200">Continue to...</button>
        <button onclick="GM.actions.advanceDay()" class="px-3.5 py-1.5 rounded-xl bg-emerald-500 hover:bg-emerald-400 text-slate-950 font-bold text-xs">
          ${state.phaseIndex === 6 ? `${GM.data.DRAFT_STAGES[state.draft.stage].next} →` : 'Next Day →'}
        </button>
      </div>
    `;
  }

  Object.assign(GM.ui, {
    toggleSidebar,
    renderSidebar,
    renderTopHeader
  });
})(window.GM = window.GM || {});
