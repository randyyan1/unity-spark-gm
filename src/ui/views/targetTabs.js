(function (GM) {
  'use strict';

  GM.ui = GM.ui || {};
  GM.tabs = GM.tabs || {};

  // Main targets: the list on the scouting screen, a target's pop-up, and what your own players say about them.

  // The last thing each of your players said, for as long as the game is open: { said, id: who it is about, suggests }.
  const said = {};

  const clubOf = p => (p.teamId ? GM.core.getTeam(p.teamId).name : p.league === 'FA' ? 'Free agent' : p.league === 'DRAFT' ? 'Draft prospect' : p.league);
  const seenBy = (t, step) => t.seen >= GM.data.MAIN_TARGETS.LEARN[step];

  function interestTag(state, p) {
    if (!GM.targets.canCourt(p)) return '';
    const { label, tone } = GM.targets.interestWord(state, p);
    return GM.ui.tag(label, tone);
  }

  /** Who watches: nobody, a scout, one of your staff, or you once your people have seen enough. */
  function watchPicker(state, t, p) {
    const now = GM.targets.watchers(state, t.id)[0];
    const job = x => GM.data.STAFF_POSTS[x.post].label;
    const staff = GM.staff.everyone(GM.core.getUserTeam()).filter(x => !x.you && !x.courseDays);
    const bar = GM.targets.tripBar(state, t.id);
    const busy = id => (id && id !== t.id ? ', watching someone else' : '');
    const option = (value, label, off) => `<option value="${value}" ${now && now.id === value ? 'selected' : ''} ${off ? 'disabled' : ''}>${label}</option>`;
    const people = t.seen < 100 ? `
      <optgroup label="Scouts">${state.scouts.map(s => option(s.id, `${s.name}${busy(s.targetId)}`)).join('')}</optgroup>
      <optgroup label="Staff">${staff.map(x => option(x.id, `${x.name}, ${job(x).toLowerCase()}${busy(x.watching)}`)).join('')}</optgroup>` : '';
    return `<select class="control" aria-label="Who watches ${p.name}" onchange="GM.actions.watchTarget('${t.id}', this.value)">
      ${option('', 'Nobody')}
      ${option('you', now?.id === 'you' || !bar ? 'You' : `You (${bar[0].toLowerCase()}${bar.slice(1)})`, bar && now?.id !== 'you')}
      ${people}
    </select>`;
  }

  const watched = t => `${Math.floor(t.seen)}%${GM.ui.meter(t.seen, 'known')}`;

  function targetsTab(state) {
    const { card, table, playerCell, ovr, button } = GM.ui;
    const list = GM.targets.list(state);
    return card(`Main targets (${list.length} of ${GM.data.MAIN_TARGETS.MAX})`, table(['Rating', 'Player', 'Potential', 'Contract', 'Watched', 'Interest', 'Watching', ''], list.map(([t, p]) => [
      ovr(GM.ui.knownRating(p)),
      playerCell(p, `${GM.core.posLabel(p)}, ${clubOf(p)}`),
      GM.ui.potential(p),
      p.teamId ? `<span class="nowrap">$${p.salary}M, ${GM.core.plural(p.contractYears || 0, 'year')}</span>` : '',
      watched(t),
      interestTag(state, p),
      watchPicker(state, t, p),
      `<div class="acts">${button('Open', `GM.actions.openTarget('${p.id}')`, 'primary')}${button('Drop', `GM.actions.dropTarget('${p.id}')`)}</div>`
    ]), 'No targets yet. Pick one in Player Search or on a player\'s page.'));
  }

  // ---- one target -------------------------------------------------------------------------------------

  function factsOf(state, t, p) {
    const court = GM.targets.canCourt(p);
    const ask = court && seenBy(t, 'ask') ? GM.sim.contractDemand(p) : null;
    const saved = GM.targets.discount(state, p) * GM.sim.marketSalary(p);
    const cares = GM.story.cares(p);
    return [
      ['Watched', `${Math.floor(t.seen)}%`],
      court ? ['Interest', interestTag(state, p)] : null,
      cares.length ? ['Cares about', seenBy(t, 'cares') ? GM.core.listOf(cares) : 'Watch them to find out'] : null,
      court ? ['Would ask for', ask ? `$${ask.salary}M a year${saved >= 0.1 ? `, $${saved.toFixed(1)}M of it can go thanks to you` : ''}` : 'Watch them to find out'] : null
    ].filter(Boolean);
  }

  /** Those who know the target first, then those who trust you most. */
  function matesCard(state, p) {
    const { card, table, playerCell, button, bondWord } = GM.ui;
    const court = GM.targets.canCourt(p);
    const rows = GM.core.getTeamPlayers(state.userTeamId, 'NBA').map(m => ({ m, link: GM.targets.linkOf(m, p) }))
      .sort((a, b) => !!b.link - !!a.link || (b.m.trust || 60) - (a.m.trust || 60));
    return card('Ask your players', table(['Player', 'Trust', 'Says', ''], rows.map(({ m, link }) => {
      const bar = GM.targets.vouchBar(state, m);
      const heard = said[m.id]?.id === p.id ? `"${said[m.id].said}"` : link || (GM.targets.threat(m, p) ? 'Plays the same position' : '');
      return [
        playerCell(m),
        bondWord('player', m),
        heard,
        `<div class="acts">${button('Ask', `GM.actions.askTeammate('${m.id}', 'about', '${p.id}')`)}${court ? `<span title="${bar}">${button('Talk up in media', `GM.actions.askTeammate('${m.id}', 'vouch', '${p.id}')`, 'plain', !!bar)}</span>` : ''}</div>`
      ];
    })));
  }

  function openTarget(id) {
    const state = GM.core.getState();
    const t = GM.targets.of(state, id);
    const p = GM.core.findPlayerById(id);
    if (!t) return;
    const { card, button, field, playerCell, modalHead } = GM.ui;
    const wait = GM.targets.mediaWait(state);
    GM.ui.showModal(`
      ${modalHead(`Main target: ${p.name}`)}
      <div class="split">
        ${card('Player', `
          ${playerCell(p, `${GM.core.posLabel(p)}, ${clubOf(p)}, rated ${GM.ui.knownRating(p)}`)}
          <dl class="facts">${factsOf(state, t, p).map(([k, v]) => `<div><dt>${k}</dt><dd>${v}</dd></div>`).join('')}</dl>
        `)}
        ${card('Next step', `
          ${field('Who watches', watchPicker(state, t, p))}
          ${GM.targets.canCourt(p) ? `<div class="field"><span>Talk to the media</span><div class="tools">${Object.entries(GM.data.MAIN_TARGETS.MEDIA).map(([how, m]) => button(m.label, `GM.actions.talkAboutTarget('${id}', '${how}')`, 'plain', wait > 0)).join('')}</div>${wait ? `<small class="note">Again in ${GM.core.plural(wait, 'day')}.</small>` : ''}</div>` : ''}
          <div class="tools">
            ${p.teamId ? button('Start a trade', `GM.actions.startTradeFor('${id}')`, 'primary') : GM.targets.canCourt(p) ? button('Offer contract', `GM.actions.openContractTalks('${id}')`, 'primary') : ''}
            ${button('Drop target', `GM.actions.dropTarget('${id}')`)}
          </div>
        `)}
      </div>
      ${matesCard(state, p)}
    `, { key: `target:${id}`, label: p.name, draw: () => openTarget(id) });
  }

  // ---- your players --------------------------------------------------------------------------------------

  /** On your own player's page: what they think of your targets, and who they would sign. */
  function teammatePanel(p) {
    const { card, select, button, field } = GM.ui;
    const state = GM.core.getState();
    const list = GM.targets.list(state).filter(([, x]) => GM.targets.canCourt(x));
    const last = said[p.id];
    const chosen = last && list.some(([t]) => t.id === last.id) ? last.id : list[0]?.[0].id;
    const id = 'document.getElementById(\'talk-target\').value';
    const bar = GM.targets.vouchBar(state, p);
    return card('Talk about other players', `
      ${last ? `<div class="quote"><b>"${last.said}"</b></div>` : ''}
      ${last?.suggests && !GM.targets.of(state, last.suggests) ? `<div class="tools">${button(`Make ${GM.core.findPlayerById(last.suggests).name} a target`, `GM.actions.addTarget('${last.suggests}')`)}</div>` : ''}
      ${list.length ? `<div class="form-line">
        ${field('Target', select(list.map(([, x]) => [x.id, `${x.name} (${GM.core.posLabel(x)})`]), chosen, '', 'id="talk-target"'))}
        ${button('What do you think?', `GM.actions.askTeammate('${p.id}', 'about', ${id})`)}
        ${button(bar ? `Talk up in media (${bar.toLowerCase()})` : 'Talk up in media', `GM.actions.askTeammate('${p.id}', 'vouch', ${id})`, 'plain', !!bar)}
      </div>` : ''}
      <div class="tools">${button('Who should we sign?', `GM.actions.askTeammate('${p.id}', 'name')`)}</div>`);
  }

  const ASK = { about: (m, id) => GM.targets.askAbout(m, id), vouch: (m, id) => GM.targets.askToVouch(m, id), name: m => GM.targets.askForName(m) };

  function askTeammate(mateId, what, id) {
    const fromTarget = !!document.querySelector('#generic-modal .modal-head');
    const result = ASK[what](mateId, id);
    if (result.said) said[mateId] = { said: result.said, id, suggests: result.suggests };
    GM.ui.renderAll();
    if (result.message) GM.ui.showToast(result.message);
    if (fromTarget) openTarget(id);
    else GM.ui.showPlayerTab(mateId, 'talk');
  }

  GM.tabs.targets = targetsTab;
  Object.assign(GM.ui, { openTarget, teammatePanel, askTeammate });
})(window.GM = window.GM || {});
