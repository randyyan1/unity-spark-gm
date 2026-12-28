(function (GM) {
  'use strict';

  GM.views = GM.views || {};

  /** Sharing across devices: one code to paste, or a repository and access key on the first device. */
  function acrossDevices() {
    const { button, field, input } = GM.ui;
    const cloud = GM.githubLink.status();
    if (cloud.connected) {
      const line = cloud.error || (cloud.syncedAt ? `Last shared ${new Date(cloud.syncedAt).toLocaleString()}.` : 'Sharing for the first time.');
      return `
        <h4>Across devices</h4>
        <p>Through ${cloud.repo}. ${line}</p>
        <div class="tools">${button('Share now', 'GM.actions.syncGithubLink()')}${button('Copy code', 'GM.actions.copyGithubCode()')}${button('Stop', 'GM.actions.leaveGithubLink()')}</div>
        <p class="note">Paste the code in Study Forge or on another device. It opens the repository, so keep it to yourself.</p>`;
    }
    const box = (id, hint, hide) => input(id, '', `${hide ? 'type="password" ' : ''}placeholder="${hint}" autocomplete="off" autocapitalize="off" spellcheck="false"`);
    return `
      <h4>Across devices</h4>
      ${field('Code from Study Forge or another device', box('github-link-code', 'BMLINK-…', true))}
      <div class="tools">${button('Join', 'GM.actions.joinGithubLink()')}</div>
      <details>
        <summary>First device: set up a private GitHub repository</summary>
        ${field('Private repository', box('github-link-repo', 'owner/name'))}
        ${field('Access key for that repository', box('github-link-key', 'github_pat_…', true))}
        <div class="tools">${button('Start sharing', 'GM.actions.startGithubLink()')}</div>
      </details>`;
  }

  function linkCard() {
    const { card, button } = GM.ui;
    const link = GM.bridge.status();
    const human = GM.bridge.humanModel();
    const when = link.exportedAt ? new Date(link.exportedAt).toLocaleDateString() : '';
    const line = link.origin === 'live' ? `Connected. Study Forge last shared data on ${when}.`
      : link.origin === 'imported' ? `Using Study Forge data from ${when}.`
        : 'Not connected yet. Open Study Forge on this computer, share across devices, or load its link file.';
    return card('Study Forge link', `
      <p>${line}</p>
      <p class="note">Shaping prospects from ${human.playSamples} of your decisions here and ${human.studySamples} study reviews.</p>
      <div class="tools">
        ${button('Save file for Study Forge', 'GM.actions.exportLinkFile()')}
        <label class="btn btn-plain file"><span>Load Study Forge file</span><input type="file" accept="application/json,.json" onchange="GM.actions.importLinkFile(this)" /></label>
      </div>
      <div class="across">${acrossDevices()}</div>`);
  }

  function classCard(state) {
    const preview = GM.newgen.classPreview(state);
    if (!preview) return '';
    return GM.ui.card(preview.grade, `<p>${preview.scout} rates ${preview.standout.name} highest and sees the most depth at ${preview.deep}.</p><p class="note">${GM.newgen.interviewBudget(state)} prospect interview questions left this season.</p>`);
  }

  function targetTable(state, list, showLeague) {
    const { table, playerCell, button, meter, tag, ovr } = GM.ui;
    const { formatHeight } = GM.core;
    return table(['Scout view', 'Player', 'Age', 'Height', 'Style', 'Potential', 'Scouted', ''], list.map(p => {
      const known = Math.floor(GM.potential.knowledge(state, p));
      const scout = state.scouts.find(s => s.targetId === p.id);
      const take = p.league === 'DRAFT' && GM.draftClass?.scoutTake ? GM.draftClass.scoutTake(state, p) : '';
      return [
        ovr(GM.ui.knownRating(p)),
        playerCell(p, `${GM.core.posLabel(p)}, ${showLeague ? p.league : p.nationality}`),
        Math.floor(p.age),
        `<span class="nowrap" data-sort="${p.heightCm}">${formatHeight(p.heightCm)}</span>`,
        p.archetype,
        `${GM.ui.potential(p)}${take ? `<small class="under" title="${take}">${take}</small>` : ''}`,
        `${known}%${meter(known, 'known')}`,
        `<div class="acts">${scout ? tag(`${scout.name} watching`, 'info') : known >= 100 ? '' : button('Send a scout', `GM.actions.sendScoutTo('${p.id}')`)}${p.league === 'DRAFT' ? button('Interview', `GM.actions.openProspectInterview('${p.id}')`) : ''}${button(state.shortlist.includes(p.id) ? 'Remove' : 'Shortlist', `GM.actions.toggleShortlist('${p.id}')`)}</div>`
      ];
    }));
  }

  function assignmentsTab(state) {
    const { card, select, field, meter, statBand, empty, face, ovr } = GM.ui;
    const targets = GM.sim.scoutTargets(state);
    const done = targets.filter(p => (p.scoutKnowledge || 0) >= 88).length;
    return `
      ${statBand([
        [`${done} of ${targets.length}`, 'Players fully scouted'],
        [(state.scoutReports || []).length, 'Reports filed'],
        [state.shortlist.length, 'Players on your shortlist']
      ])}
      <div class="split thirds whole">
        ${state.scouts.map(sc => {
          const target = sc.targetId && GM.core.findPlayerById(sc.targetId);
          const progress = target ? Math.floor(GM.potential.knowledge(state, target)) : 0;
          return card(sc.name, `
            ${target ? `<div class="person">${face(target, 'lg')}<div><b>${target.name}</b><small>${GM.core.posLabel(target)}, ${target.archetype}</small><small>${GM.ui.potentialLine(target)}, ${progress}% scouted</small></div></div>` : `<div class="person">${GM.ui.noFace()}<div><b>Nobody left to scout</b></div></div>`}
            ${meter(progress, 'known')}
            <div class="scout-job">${Object.entries(GM.data.SCOUT_JOBS).map(([key, j]) => field(j.label, select(j.options, sc.job?.[key] || '', `GM.actions.setScoutJob('${sc.id}', '${key}', this.value)`))).join('')}</div>
            ${GM.sim.jobIsDone(state, sc) ? '<small class="note">Nobody left for this assignment. Helping out elsewhere.</small>' : ''}
            ${field('Watching', select([['', sc.auto && target ? `Scout's choice: ${target.name}` : 'Let the scout choose'], ...(target && !targets.includes(target) && !sc.auto ? [target] : []).concat(targets, GM.targets.list(state).map(([, p]) => p).filter(p => p !== target && !targets.includes(p))).map(p => [p.id, `${p.name} (${p.teamId ? GM.core.getTeam(p.teamId).short : p.league})`])], sc.auto ? '' : sc.targetId || '', `GM.actions.assignScout('${sc.id}', this.value)`, `aria-label="Player for ${sc.name}"`))}
          `, `<span>${sc.region}, ${sc.accuracy}%</span>`);
        }).join('')}
      </div>
      <div class="split wide-left top whole">
        ${card('Filed Reports', (state.scoutReports || []).slice(0, 8).map(r => {
          const p = GM.core.findPlayerById(r.playerId);
          return `<div class="report">${p ? `${ovr(GM.ui.knownRating(p))}${GM.ui.playerCell(p, '')}` : ''}<small>Day ${r.day}</small><p>${r.notes}</p></div>`;
        }).join('') || empty('No reports yet.'))}
        <div class="stack">${classCard(state)}${linkCard()}</div>
      </div>
    `;
  }

  function viewScouting() {
    const { card, tabs, page, button } = GM.ui;
    const state = GM.core.getState();
    const bodies = {
      assignments: () => assignmentsTab(state),
      prospects: () => classCard(state) + card(`Draft Prospects (${state.draftClass.length})`, targetTable(state, state.draftClass, false)),
      world: () => card('Global Pros', targetTable(state, state.worldProPlayers || [], true)),
      targets: () => GM.tabs.targets(state),
      search: () => GM.tabs.playerSearch(state),
      shortlist: () => GM.tabs.shortlist(state),
      requirements: () => GM.tabs.requirements(state)
    };
    const tab = bodies[state.ui.scoutTab] ? state.ui.scoutTab : 'assignments';
    const ran = GM.sim.scoutTickUsed(state);
    return page('Scouting Assignments & Reports', '', button(ran ? 'Scouts sent out today' : 'Send Scouts Out Again', 'GM.actions.runScoutTick()', 'primary', ran) +
      tabs('scoutTab', tab, [['assignments', 'Assignments & Reports'], ['targets', 'Main Targets'], ['prospects', 'Draft Prospects'], ['world', 'Global Pros'], ['search', 'Player Search'], ['shortlist', 'Shortlist'], ['requirements', 'Requirements']]), bodies[tab]());
  }

  GM.views.scouting = viewScouting;
})(window.GM = window.GM || {});
