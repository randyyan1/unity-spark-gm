(function (GM) {
  'use strict';

  GM.ui = GM.ui || {};

  /** Exact ratings for players you know. Others show a letter grade, like an early scouting read. */
  function attributeGrid(p, exact) {
    const { ATTRIBUTES, ATTRIBUTE_GROUPS } = GM.data;
    const { attr, meter } = GM.ui;
    const attrs = GM.core.attributesFor(p);
    const groups = GM.core.groupRatings(p);
    const show = v => attr(exact ? v : GM.core.letterGrade(v));
    return `
      <div class="ratings">
        ${Object.entries(ATTRIBUTE_GROUPS).map(([group, label]) => `
          <section>
            <header><h4>${label}</h4><span>${GM.core.letterGrade(groups[group])}</span></header>
            ${exact ? meter(groups[group]) : ''}
            <dl>${Object.entries(ATTRIBUTES).filter(([, d]) => d.group === group).map(([key, d]) => `<div><dt>${d.label}</dt><dd>${show(attrs[key])}</dd></div>`).join('')}</dl>
          </section>`).join('')}
      </div>
    `;
  }

  function takeoverPanel(p) {
    const { INTANGIBLES } = GM.data;
    const { card, meter, tag, attr } = GM.ui;
    const t = GM.core.takeoverOf(p);
    const x = GM.core.intangiblesFor(p);
    return card(`Takeover: ${t.name}`, `
      ${meter(t.heat, t.active ? 'bg-sky-400' : 'bg-amber-400')}
      <p class="text-slate-300">${t.active ? `Plays ${t.boost} rating points better until the next loss.` : `Lights up after ${t.needed} wins in a row (${p.hotStreak || 0} so far) and adds ${t.boost} rating points.`}</p>
      <div class="split thirds">
        ${Object.entries(INTANGIBLES).map(([key, d]) => `<div><b>${d.label}</b> ${attr(x[key])}<div class="text-slate-400">${d.note}</div></div>`).join('')}
      </div>
    `, t.active ? tag('Active', 'info') : '');
  }

  function talkPanel(p) {
    const { TALK_TOPICS, TALK_TONES } = GM.data;
    const { select, button, card, field } = GM.ui;
    return card(`Talk to ${p.name.split(' ')[0]}`, `
      <div class="form-line">
        ${field('Topic', select(Object.entries(TALK_TOPICS).map(([id, t]) => [id, t.label]), 'praise_form', '', 'id="talk-topic"'))}
        ${field('Tone', select(Object.entries(TALK_TONES), 'calm', '', 'id="talk-tone"'))}
        ${button('Start chat', `GM.actions.talkToPlayer('${p.id}')`, 'primary')}
      </div>
      ${field('Expected playing time', select(Object.entries(GM.data.SQUAD_ROLES).map(([id, r]) => [id, r.label]), p.squadRole, `GM.actions.setSquadRole('${p.id}', this.value)`))}
    `);
  }

  /** Whether you may see real ratings. Draft prospects stay a scouts' opinion until they are picked. */
  function isExact(p, enough = 92) {
    const state = GM.core.getState();
    return p.teamId === state.userTeamId || state.fogMode === false || (p.league !== 'DRAFT' && (p.scoutKnowledge || 0) >= enough);
  }

  /** Overall as far as you know it: exact for your own players, a range or "??" for others. */
  function knownRating(p) {
    if (isExact(p)) return Math.round(p.overall);
    const label = GM.sim.scoutingViewLabel(p);
    return label.startsWith('OVR') ? label.split(' / ')[0].replace('OVR ', '') : '??';
  }

  function openPlayerModal(playerId) {
    const { SQUAD_ROLES } = GM.data;
    const { findPlayerById, getTeam, formatHeight, getState, personalityLabel } = GM.core;
    const { button, tag, moodTag, table, card, statBand, meter, ovr, gem, empty } = GM.ui;
    const p = findPlayerById(playerId);
    if (!p) return;
    const state = getState();
    const team = p.teamId ? getTeam(p.teamId) : null;
    const mine = p.teamId === state.userTeamId;
    const exact = isExact(p);
    const prospect = p.league === 'DRAFT';
    const seen = mine || state.fogMode === false || (p.scoutKnowledge || 0) >= 40;
    const rating = knownRating(p);
    const s = GM.sim.perGame(p);
    const post = GM.sim.playoffAverages(p);
    const onRoster = state.players.includes(p);
    const [first, ...rest] = p.name.split(' ');

    GM.ui.showModal(`
      <header class="hero" ${team ? `style="${GM.ui.clubVars(team.id)}"` : ''}>
        <button onclick="GM.actions.closeModal()" class="close" aria-label="Close">✕</button>
        <div class="hero-face">${GM.figure.stage(p)}</div>
        <div class="hero-main">
          <h3><small>${first}</small>${rest.join(' ') || first}</h3>
          <p>${p.pos}, ${formatHeight(p.heightCm)}, age ${Math.floor(p.age)}. ${p.archetype}, ${team ? team.name : p.league === 'FA' ? 'free agent' : prospect ? 'draft prospect' : p.league}</p>
          <div class="hero-tags">
            ${seen ? tag(personalityLabel(p), 'info') : ''}
            ${mine ? moodTag(p) : ''}
            ${mine && p.squadRole ? tag(SQUAD_ROLES[p.squadRole].label) : ''}
            ${team && team.captainId === p.id ? tag('Captain', 'warn') : ''}
            ${p.tradeListed ? tag('On the trade block', 'warn') : ''}
            ${p.wantsOut ? tag('Wants out', 'bad') : ''}
            ${p.injury ? tag(`${p.injury.name}, ${p.injury.daysLeft} days`, 'bad') : ''}
          </div>
          <div class="hero-actions">
            ${mine || (!p.teamId && p.league !== 'DRAFT') ? button(mine ? 'New contract' : 'Offer contract', `GM.actions.openContractTalks('${p.id}')`, 'primary') : ''}
            ${mine ? button(p.tradeListed ? 'Take off trade block' : 'Put on trade block', `GM.actions.toggleTradeListed('${p.id}')`) : ''}
            ${!mine && team && onRoster ? button('Start a trade', `GM.actions.startTradeFor('${p.id}')`, 'primary') : ''}
            ${button(state.shortlist.includes(p.id) ? 'Remove from shortlist' : 'Add to shortlist', `GM.actions.toggleShortlist('${p.id}')`)}
            ${button('Compare', `GM.actions.comparePlayer('${p.id}')`)}
          </div>
          ${GM.figure.controls(p)}
        </div>
        <div class="hero-ovr">${ovr(rating, 'big')}<span>${exact ? gem(rating).label : 'Scouts\' view'}</span><span>${prospect ? 'Possible ceiling' : 'Potential'} <b>${exact ? p.pa : prospect ? GM.sim.scoutingViewLabel(p).split(' / PA ')[1] || '??' : '??'}</b></span></div>
      </header>
      ${prospect ? GM.ui.draftFile(p) : statBand([
        [s.gp ? s.pts.toFixed(1) : '0', 'Points'],
        [s.gp ? s.reb.toFixed(1) : '0', 'Rebounds'],
        [s.gp ? s.ast.toFixed(1) : '0', 'Assists'],
        [s.gp ? s.min.toFixed(0) : '0', s.gp ? `Minutes, ${s.gp} games` : 'Minutes, no games yet'],
        [`$${p.salary}M`, `${p.contractYears || 0} year${p.contractYears === 1 ? '' : 's'}${p.option ? `, ${p.option} option` : ''}${p.noTrade ? ', no-trade' : ''}`]
      ])}
      ${post.gp ? `<p class="note">In these playoffs: ${post.pts.toFixed(1)} points, ${post.reb.toFixed(1)} rebounds and ${post.ast.toFixed(1)} assists over ${GM.core.plural(post.gp, 'game')}.</p>` : ''}
      ${mine ? statBand([['Morale', p.morale], ['Form', p.form], ['Fitness', p.fitness], ['Training', (p.trainRating || 6.6) * 10]].map(([l, v]) => [l === 'Training' ? (v / 10).toFixed(1) : Math.round(v), l, '', meter(v)])) : ''}
      ${seen ? attributeGrid(p, exact) : card('Ratings', empty('Not scouted yet. Assign a scout to learn about this player.'))}
      <div class="split">
        ${exact ? takeoverPanel(p) : ''}
        ${card('Badges', seen ? GM.ui.badgeList(p) : empty('Not scouted yet.'), mine && p.badgeTokens ? `${GM.core.plural(p.badgeTokens, 'token')} to spend in Training` : '')}
      </div>
      ${prospect ? '' : GM.ui.draftFile(p)}
      ${mine ? talkPanel(p) : ''}
      ${(p.history || []).length ? card('Career', table(['Season', 'Team', 'Games', 'Points', 'Rebounds', 'Assists', 'Rating'], p.history.map(h => [GM.core.seasonName(h.season), h.team, h.gp, h.pts, h.reb, h.ast, exact ? ovr(h.ovr) : '??']))) : ''}
      ${(p.honours || []).length ? card('Honours', `<p>${p.honours.slice(0, 8).join(', ')}</p>`) : ''}
    `);
  }

  function openCompareModal(ids) {
    const { ATTRIBUTES, INTANGIBLES } = GM.data;
    const players = ids.map(id => GM.core.findPlayerById(id)).filter(Boolean);
    if (players.length < 2) return;
    const known = p => isExact(p, 70);
    const attrs = players.map(p => GM.core.attributesFor(p));
    const best = (vals, i) => (known(players[0]) && known(players[1]) && vals[i] > vals[1 - i] ? 'text-emerald-300 font-bold' : '');
    const line = (label, vals) => [label, ...vals.map((v, i) => `<span class="${best(vals, i)}">${known(players[i]) ? v : '??'}</span>`)];
    GM.ui.showModal(`
      ${GM.ui.modalHead(`${players[0].name} and ${players[1].name}`)}
      <div class="compare">${players.map(p => GM.ui.playerCard(p, { rating: known(p) ? Math.round(p.overall) : knownRating(p) })).join('<b>vs</b>')}</div>
      ${GM.ui.table(['', players[0].name, players[1].name], [
        ['Position and age', ...players.map(p => `${p.pos}, ${Math.floor(p.age)}`)],
        ['Contract', ...players.map(p => `$${p.salary}M, ${p.contractYears || 0} year${p.contractYears === 1 ? '' : 's'}`)],
        line('Overall', players.map(p => Math.round(p.overall))),
        line('Potential', players.map(p => p.pa)),
        ...Object.entries(ATTRIBUTES).map(([key, d]) => line(d.label, attrs.map(a => a[key]))),
        ...Object.entries(INTANGIBLES).map(([key, d]) => line(d.label, players.map(p => GM.core.intangiblesFor(p)[key])))
      ])}
    `);
  }

  Object.assign(GM.ui, { knownRating, openPlayerModal, openCompareModal });
})(window.GM = window.GM || {});
