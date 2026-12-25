(function (GM) {
  'use strict';

  GM.views = GM.views || {};

  function linkCard() {
    const link = GM.bridge.status();
    const human = GM.bridge.humanModel();
    const when = link.exportedAt ? new Date(link.exportedAt).toLocaleDateString() : '';
    const line = link.origin === 'live' ? `Connected. Study Forge last shared data on ${when}.`
      : link.origin === 'imported' ? `Using the file you loaded from ${when}.`
        : 'Not connected yet. Open Study Forge on this computer, or load its link file.';
    return `
        <div class="p-4 rounded-2xl bg-obs-panel border border-obs-border flex flex-wrap items-center justify-between gap-3">
          <div>
            <h3 class="font-lexend font-bold text-sm text-white">Study Forge link</h3>
            <div class="text-xs text-slate-300 mt-1">${line}</div>
            <div class="text-xs text-slate-400 mt-1">Shaping prospects from ${human.playSamples} of your decisions here and ${human.studySamples} study reviews.</div>
          </div>
          <div class="flex flex-wrap gap-2 text-xs font-semibold">
            <button onclick="GM.actions.exportLinkFile()" class="px-3 py-2 rounded-xl bg-obs-card hover:bg-obs-border border border-obs-border text-white">Save file for Study Forge</button>
            <label class="px-3 py-2 rounded-xl bg-obs-card hover:bg-obs-border border border-obs-border text-white cursor-pointer">Load Study Forge file<input type="file" accept="application/json,.json" class="hidden" onchange="GM.actions.importLinkFile(this)" /></label>
          </div>
        </div>`;
  }

  function classCard(state) {
    const preview = GM.newgen.classPreview(state);
    if (!preview) return '';
    return `
        <div class="p-4 rounded-2xl bg-obs-panel border border-obs-border">
          <h3 class="font-lexend font-bold text-sm text-white">${preview.grade}</h3>
          <div class="text-xs text-slate-300 mt-1">${preview.scout} rates ${preview.standout.name} highest and sees the most depth at ${preview.deep}. ${GM.newgen.interviewBudget(state)} prospect interview questions left this season.</div>
        </div>`;
  }

  function targetTable(state, list, showLeague) {
    const { table, chipPlayer, button, meter, tag } = GM.ui;
    const { formatHeight } = GM.core;
    return table(['Player', showLeague ? 'League' : 'From', 'Pos', 'Height', 'Age', 'Style', 'Scouted', 'Scout view', ''], list.map(p => {
      const known = Math.round(p.scoutKnowledge || 0);
      const scout = state.scouts.find(s => s.targetId === p.id);
      const take = p.league === 'DRAFT' && GM.draftClass?.scoutTake ? GM.draftClass.scoutTake(state, p) : '';
      return [
        chipPlayer(p),
        showLeague ? p.league : p.nationality,
        p.pos,
        `<span class="whitespace-nowrap">${formatHeight(p.heightCm)}</span>`,
        Math.floor(p.age),
        p.archetype,
        `<div class="w-20 space-y-1"><span>${known}%</span>${meter(known)}</div>`,
        `<span class="font-bold text-sky-300">${GM.sim.scoutingViewLabel(p)}</span>${take ? `<div class="text-slate-400">${take}</div>` : ''}`,
        `<div class="flex flex-wrap items-center gap-2">${scout ? tag(`${scout.name} watching`, 'info') : known >= 100 ? '' : button('Send a scout', `GM.actions.sendScoutTo('${p.id}')`)}${p.league === 'DRAFT' ? button('Interview', `GM.actions.openProspectInterview('${p.id}')`) : ''}${button(state.shortlist.includes(p.id) ? 'Remove' : 'Shortlist', `GM.actions.toggleShortlist('${p.id}')`)}</div>`
      ];
    }));
  }

  function assignmentsTab(state) {
    const { card, select, meter, stat, empty, row } = GM.ui;
    const targets = GM.sim.scoutTargets(state);
    const done = targets.filter(p => (p.scoutKnowledge || 0) >= 88).length;
    return `
      <div class="grid grid-cols-2 lg:grid-cols-4 gap-3">
        ${stat(`${done} of ${targets.length}`, 'Players fully scouted', 'text-emerald-300')}
        ${stat(state.scouts.filter(s => s.targetId).length, 'Scouts on assignment', 'text-sky-300')}
        ${stat((state.scoutReports || []).length, 'Reports filed')}
        ${stat(state.shortlist.length, 'Players on your shortlist', 'text-amber-300')}
      </div>
      <div class="grid grid-cols-1 md:grid-cols-3 gap-3">
        ${state.scouts.map(sc => {
          const target = targets.find(p => p.id === sc.targetId);
          const progress = target ? Math.round(target.scoutKnowledge || 0) : 0;
          return card(sc.name, `
            <div class="text-xs text-slate-400">${sc.region} • Acc ${sc.accuracy}%</div>
            <div class="text-xs text-slate-300">${target ? `Watching ${target.name} (${progress}%)` : 'No assignment'}</div>
            ${meter(progress)}
            ${select([['', 'Assign a prospect'], ...targets.map(p => [p.id, `${p.name} (${p.league})`])], sc.targetId || '', `GM.actions.assignScout('${sc.id}', this.value)`, `aria-label="Assignment for ${sc.name}" style="width:100%"`)}
          `);
        }).join('')}
      </div>
      ${classCard(state)}
      ${card('Filed Reports', (state.scoutReports || []).slice(0, 8).map(r => {
        const p = GM.core.findPlayerById(r.playerId);
        return row(`${p ? GM.ui.chipPlayer(p) : ''} <span class="text-slate-300">${r.notes}</span>`, `<span class="text-slate-400">Day ${r.day}</span>`);
      }).join('') || empty('No reports yet. Assign a scout and advance the clock.'))}
      ${linkCard()}
    `;
  }

  function viewScouting() {
    const { card, tabs, page, button } = GM.ui;
    const state = GM.core.getState();
    const bodies = {
      assignments: () => assignmentsTab(state),
      prospects: () => classCard(state) + card(`Draft Prospects (${state.draftClass.length})`, targetTable(state, state.draftClass, false)),
      world: () => card('Global Pros', targetTable(state, state.worldProPlayers || [], true)),
      search: () => GM.tabs.playerSearch(state),
      shortlist: () => GM.tabs.shortlist(state),
      requirements: () => GM.tabs.requirements(state)
    };
    const tab = bodies[state.ui.scoutTab] ? state.ui.scoutTab : 'assignments';
    const ran = GM.sim.scoutTickUsed(state);
    return page('Scouting Assignments & Reports', '', button(ran ? 'Scout tick used today' : 'Run Scout Tick', 'GM.actions.runScoutTick()', 'primary', ran),
      tabs('scoutTab', tab, [['assignments', 'Assignments & Reports'], ['prospects', 'Draft Prospects'], ['world', 'Global Pros'], ['search', 'Player Search'], ['shortlist', 'Shortlist'], ['requirements', 'Requirements']]) + bodies[tab]());
  }

  GM.views.scouting = viewScouting;
})(window.GM = window.GM || {});
