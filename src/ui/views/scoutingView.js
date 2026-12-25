(function (GM) {
  'use strict';

  GM.views = GM.views || {};

  function githubRow() {
    const cloud = GM.githubLink.status();
    const button = 'px-3 py-2 rounded-xl bg-obs-card hover:bg-obs-border border border-obs-border text-white';
    if (cloud.connected) {
      const line = cloud.error || (cloud.syncedAt ? `Last synced ${new Date(cloud.syncedAt).toLocaleString()}.` : 'Waiting for the first sync.');
      return `
          <div class="w-full flex flex-wrap items-center justify-between gap-3 text-xs">
            <div class="text-slate-300">Through GitHub: ${cloud.repo}. ${line}</div>
            <div class="flex flex-wrap gap-2 font-semibold">
              <button onclick="GM.actions.syncGithubLink()" class="${button}">Sync now</button>
              <button onclick="GM.actions.disconnectGithubLink()" class="${button}">Disconnect</button>
            </div>
          </div>`;
    }
    const input = 'px-3 py-2 rounded-xl bg-obs-card border border-obs-border text-white';
    return `
          <div class="w-full flex flex-wrap items-center gap-2 text-xs">
            <div class="w-full text-slate-300">Connect through GitHub with the same private repository and token as in Study Forge. The token stays on this computer.</div>
            <input id="github-link-repo" aria-label="Private repository" placeholder="owner/repository" autocomplete="off" spellcheck="false" class="${input}" />
            <input id="github-link-token" aria-label="GitHub token" type="password" placeholder="github_pat_…" autocomplete="off" class="${input}" />
            <button onclick="GM.actions.connectGithubLink()" class="${button} font-semibold">Connect</button>
          </div>`;
  }

  function linkCard() {
    const link = GM.bridge.status();
    const human = GM.bridge.humanModel();
    const when = link.exportedAt ? new Date(link.exportedAt).toLocaleDateString() : '';
    const line = link.origin === 'live' ? `Connected. Study Forge last shared data on ${when}.`
      : link.origin === 'imported' ? `Using Study Forge data from ${when}.`
        : 'Not connected yet. Open Study Forge on this computer, connect through GitHub, or load its link file.';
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
          </div>${githubRow()}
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

  function viewScouting() {
    const { getState, formatHeight } = GM.core;
    const { chipPlayer } = GM.ui;
    const state = getState();
    const label = GM.sim.scoutingViewLabel || (p => (p.scouted ? `OVR ${p.overall} / PA ${p.pa}` : 'Unscouted'));
    const targets = [...state.draftClass, ...(state.worldProPlayers || [])];

    return `
      <div class="space-y-4">
        <div class="flex items-center justify-between">
          <h2 class="text-xl font-lexend font-bold text-white">Scouting Assignments & Reports</h2>
          <button onclick="GM.actions.runScoutTick()" class="px-3.5 py-2 rounded-xl bg-emerald-500 text-slate-950 font-bold text-xs">Run Scout Tick</button>
        </div>
        <div class="grid grid-cols-1 md:grid-cols-3 gap-3">
          ${state.scouts.map(sc => {
            const target = targets.find(p => p.id === sc.targetId);
            return `
            <div class="p-4 rounded-2xl bg-obs-panel border border-obs-border space-y-2">
              <div class="font-bold text-white text-sm">${sc.name}</div>
              <div class="text-xs text-slate-400">${sc.region} • Acc ${sc.accuracy}%</div>
              <div class="text-xs text-slate-300">${target ? `Watching ${target.name}` : 'No assignment'}</div>
              <div class="mt-2 h-2 rounded-full bg-obs-bg overflow-hidden"><div class="h-full bg-emerald-400" style="width:${sc.assignmentProgress || sc.progress || 0}%"></div></div>
              <select onchange="GM.actions.assignScout('${sc.id}', this.value)" class="w-full p-2 rounded-xl bg-obs-card border border-obs-border text-xs text-white">
                <option value="">Assign a prospect</option>
                ${targets.map(p => `<option value="${p.id}" ${sc.targetId === p.id ? 'selected' : ''}>${p.name} (${p.league})</option>`).join('')}
              </select>
            </div>
          `;
          }).join('')}
        </div>
        ${classCard(state)}
        <div class="grid grid-cols-1 md:grid-cols-2 gap-3">
          ${state.draftClass.map(p => `
            <div class="p-3.5 rounded-2xl bg-obs-panel border border-obs-border flex items-center justify-between text-xs">
              <div>${chipPlayer(p)} <span class="text-slate-400 ml-1">${formatHeight(p.heightCm)} • Age ${p.age}</span></div>
              <div class="flex items-center gap-2">
                <span class="font-bold text-sky-300">${label(p)}</span>
                <button onclick="GM.actions.openProspectInterview('${p.id}')" class="px-2.5 py-1 rounded-lg bg-obs-card hover:bg-obs-border border border-obs-border text-white font-semibold">Interview</button>
              </div>
            </div>
          `).join('')}
        </div>
        <div class="p-4 rounded-2xl bg-obs-panel border border-obs-border space-y-2">
          <h3 class="font-lexend font-bold text-sm text-white">Global Pros</h3>
          ${(state.worldProPlayers || []).map(p => `
            <div class="p-2.5 rounded-xl bg-obs-card border border-obs-border flex items-center justify-between text-xs">
              <div>${chipPlayer(p)} <span class="text-slate-400">${p.league}</span></div>
              <span class="font-bold text-sky-300">${label(p)}</span>
            </div>
          `).join('')}
        </div>
        <div class="p-4 rounded-2xl bg-obs-panel border border-obs-border space-y-2">
          <h3 class="font-lexend font-bold text-sm text-white">Filed Reports</h3>
          ${(state.scoutReports || []).slice(0, 8).map(r => `
            <div class="p-3 rounded-xl bg-obs-card border border-obs-border text-xs text-slate-300">${r.notes}</div>
          `).join('') || '<div class="text-xs text-slate-400">No reports yet. Assign a scout and advance the clock.</div>'}
        </div>
        ${linkCard()}
      </div>
    `;
  }

  GM.views.scouting = viewScouting;
})(window.GM = window.GM || {});
