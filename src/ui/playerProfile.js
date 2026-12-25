(function (GM) {
  'use strict';

  GM.ui = GM.ui || {};

  const tone = v => (v >= 90 ? 'text-violet-300' : v >= 80 ? 'text-emerald-300' : v >= 70 ? 'text-white' : v >= 60 ? 'text-amber-300' : 'text-rose-300');

  /** Exact ratings for players you know. Others show a letter grade, like an early scouting read. */
  function attributeGrid(p, exact) {
    const { ATTRIBUTES, ATTRIBUTE_GROUPS } = GM.data;
    const { card, meter } = GM.ui;
    const attrs = GM.core.attributesFor(p);
    const groups = GM.core.groupRatings(p);
    const show = v => `<span class="font-bold ${tone(v)}">${exact ? v : GM.core.letterGrade(v)}</span>`;
    return `
      <div class="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
        ${Object.entries(ATTRIBUTE_GROUPS).map(([group, label]) => card(label, `
          <div class="space-y-1 text-xs">
            ${Object.entries(ATTRIBUTES).filter(([, d]) => d.group === group).map(([key, d]) => `<div class="flex justify-between gap-2"><span class="text-slate-400">${d.label}</span>${show(attrs[key])}</div>`).join('')}
          </div>
          ${exact ? meter(groups[group]) : ''}
        `, `<span class="text-sm">${show(groups[group])}</span>`)).join('')}
      </div>
    `;
  }

  function takeoverPanel(p) {
    const { INTANGIBLES } = GM.data;
    const { card, meter, tag } = GM.ui;
    const t = GM.core.takeoverOf(p);
    const x = GM.core.intangiblesFor(p);
    return card(`Takeover: ${t.name}`, `
      ${meter(t.heat, t.active ? 'bg-violet-400' : 'bg-amber-400')}
      <p class="text-xs text-slate-400">${t.active ? `Plays ${t.boost} rating points better until the next loss.` : `Lights up after ${t.needed} wins in a row (${p.hotStreak || 0} so far) and adds ${t.boost} rating points.`}</p>
      <div class="grid grid-cols-1 sm:grid-cols-3 gap-3 text-xs">
        ${Object.entries(INTANGIBLES).map(([key, d]) => `<div><div class="flex justify-between"><span class="font-semibold text-white">${d.label}</span><span class="font-bold ${tone(x[key])}">${x[key]}</span></div><div class="text-slate-400">${d.note}</div></div>`).join('')}
      </div>
    `, t.active ? tag('Active', 'warn') : '');
  }

  function talkPanel(p) {
    const { TALK_TOPICS, TALK_TONES } = GM.data;
    const { select, button } = GM.ui;
    return `
      <div class="p-3 rounded-xl bg-obs-bg border border-obs-border space-y-2">
        <div class="text-xs font-bold text-slate-300">Talk to ${p.name}</div>
        <div class="flex flex-wrap gap-2 items-center">
          ${select(Object.entries(TALK_TOPICS).map(([id, t]) => [id, t.label]), 'praise_form', '', 'id="talk-topic" aria-label="Topic"')}
          ${select(Object.entries(TALK_TONES), 'calm', '', 'id="talk-tone" aria-label="Tone"')}
          ${button('Start chat', `GM.actions.talkToPlayer('${p.id}')`, 'primary')}
        </div>
      </div>
    `;
  }

  function openPlayerModal(playerId) {
    const { BADGE_TIERS, BADGE_CATALOG, SQUAD_ROLES } = GM.data;
    const { findPlayerById, getTeam, formatHeight, getState, personalityLabel } = GM.core;
    const { button, tag, moodTag, select, table } = GM.ui;
    const p = findPlayerById(playerId);
    if (!p) return;
    const state = getState();
    const team = p.teamId ? getTeam(p.teamId) : null;
    const mine = p.teamId === state.userTeamId;
    const exact = mine || state.fogMode === false || (p.league !== 'DRAFT' && (p.scoutKnowledge || 0) >= 92);
    const seen = mine || state.fogMode === false || (p.scoutKnowledge || 0) >= 40;
    const label = GM.sim.scoutingViewLabel(p);
    const rating = exact ? Math.round(p.overall) : label.startsWith('OVR') ? label.split(' / ')[0].replace('OVR ', '') : '??';
    const s = GM.sim.perGame(p);
    const badgeName = id => (BADGE_CATALOG.find(b => b.id === id) || { label: id }).label;
    const box = (value, text, tone = 'text-white') => `<div class="p-3 rounded-xl bg-obs-card border border-obs-border"><div class="text-xl font-extrabold ${tone}">${value}</div><div class="text-[11px] text-slate-400">${text}</div></div>`;
    const onRoster = state.players.includes(p);

    GM.ui.showModal(`
      <div class="flex items-start justify-between gap-4 border-b border-obs-border pb-3">
        <div>
          <div class="text-xs text-emerald-400 font-semibold">${p.pos} • ${formatHeight(p.heightCm)} • Age ${Math.floor(p.age)} • ${p.archetype} • ${team ? team.name : p.league === 'FA' ? 'Free agent' : p.league}</div>
          <h3 class="text-2xl font-lexend font-bold text-white">${p.name}</h3>
          <div class="flex flex-wrap gap-1.5 mt-1">
            ${seen ? tag(personalityLabel(p), 'info') : ''}
            ${mine ? moodTag(p) : ''}
            ${mine && p.squadRole ? tag(SQUAD_ROLES[p.squadRole].label) : ''}
            ${team && team.captainId === p.id ? tag('Captain', 'warn') : ''}
            ${p.tradeListed ? tag('On the trade block', 'warn') : ''}
            ${p.wantsOut ? tag('Wants out', 'bad') : ''}
            ${p.injury ? tag(`${p.injury.name}, ${p.injury.daysLeft} days`, 'bad') : ''}
          </div>
        </div>
        <button onclick="GM.actions.closeModal()" class="p-2 rounded-lg bg-obs-card hover:bg-obs-border text-slate-300" aria-label="Close">✕</button>
      </div>
      <div class="grid grid-cols-2 sm:grid-cols-4 gap-3">
        ${box(rating, 'Overall', 'text-emerald-400')}
        ${box(exact ? p.pa : p.league === 'DRAFT' ? label.split(' / PA ')[1] : '??', p.league === 'DRAFT' ? 'Possible ceiling' : 'Potential', 'text-sky-300')}
        ${box(`$${p.salary}M`, `${p.contractYears || 0} year(s)${p.option ? `, ${p.option} option` : ''}${p.noTrade ? ', no-trade' : ''}`, 'text-amber-300')}
        ${box(s.gp ? `${s.pts.toFixed(1)} / ${s.reb.toFixed(1)} / ${s.ast.toFixed(1)}` : 'No games', `Points, rebounds, assists${s.gp ? ` in ${s.min.toFixed(0)} min` : ''}`)}
      </div>
      ${mine ? `<div class="grid grid-cols-2 sm:grid-cols-4 gap-2 text-xs">
        ${[['Morale', p.morale], ['Form', p.form], ['Fitness', p.fitness], ['Training', (p.trainRating || 6.6) * 10]].map(([l, v]) => `<div class="p-2.5 rounded-xl bg-obs-bg border border-obs-border space-y-1"><div class="flex justify-between"><span class="text-slate-400">${l}</span><span class="font-bold">${l === 'Training' ? (v / 10).toFixed(1) : Math.round(v)}</span></div>${GM.ui.meter(v)}</div>`).join('')}
      </div>` : ''}
      ${seen ? attributeGrid(p, exact) : '<div class="p-3 rounded-xl bg-obs-bg border border-obs-border text-xs text-slate-400">Not scouted yet. Assign a scout to learn about this player.</div>'}
      ${exact ? takeoverPanel(p) : ''}
      <div class="flex flex-wrap gap-2">
        ${(p.badges || []).map(b => tag(`${badgeName(b.id)}: ${BADGE_TIERS[b.tier] || 'Bronze'}`, 'warn')).join('')}
      </div>
      ${GM.ui.draftFile(p)}
      ${mine ? talkPanel(p) : ''}
      <div class="flex flex-wrap items-center gap-2">
        ${mine ? `<span class="text-xs text-slate-400">Expected playing time</span>${select(Object.entries(SQUAD_ROLES).map(([id, r]) => [id, r.label]), p.squadRole, `GM.actions.setSquadRole('${p.id}', this.value)`, 'aria-label="Expected playing time"')}` : ''}
        ${mine || (!p.teamId && p.league !== 'DRAFT') ? button(mine ? 'New contract' : 'Offer contract', `GM.actions.openContractTalks('${p.id}')`, 'primary') : ''}
        ${mine ? button(p.tradeListed ? 'Take off trade block' : 'Put on trade block', `GM.actions.toggleTradeListed('${p.id}')`) : ''}
        ${!mine && team && onRoster ? button('Start a trade', `GM.actions.startTradeFor('${p.id}')`, 'primary') : ''}
        ${button(state.shortlist.includes(p.id) ? 'Remove from shortlist' : 'Add to shortlist', `GM.actions.toggleShortlist('${p.id}')`)}
        ${button('Compare', `GM.actions.comparePlayer('${p.id}')`)}
      </div>
      ${(p.history || []).length ? `<div class="space-y-1"><div class="text-xs font-bold text-slate-300">Career</div>${table(['Season', 'Team', 'Games', 'Points', 'Rebounds', 'Assists', 'Rating'], p.history.map(h => [h.season, h.team, h.gp, h.pts, h.reb, h.ast, exact ? h.ovr : '??']))}</div>` : ''}
      ${(p.honours || []).length ? `<div class="text-xs text-amber-300">${p.honours.slice(0, 8).join(' • ')}</div>` : ''}
    `);
  }

  function openCompareModal(ids) {
    const { ATTRIBUTES, INTANGIBLES } = GM.data;
    const players = ids.map(id => GM.core.findPlayerById(id)).filter(Boolean);
    if (players.length < 2) return;
    const state = GM.core.getState();
    const known = p => p.teamId === state.userTeamId || state.fogMode === false || (p.scoutKnowledge || 0) >= 70;
    const attrs = players.map(p => GM.core.attributesFor(p));
    const best = (vals, i) => (known(players[0]) && known(players[1]) && vals[i] > vals[1 - i] ? 'text-emerald-300 font-bold' : '');
    const line = (label, vals) => [label, ...vals.map((v, i) => `<span class="${best(vals, i)}">${known(players[i]) ? v : '??'}</span>`)];
    GM.ui.showModal(`
      <div class="flex items-start justify-between gap-4 border-b border-obs-border pb-3">
        <h3 class="text-xl font-lexend font-bold text-white">${players[0].name} and ${players[1].name}</h3>
        <button onclick="GM.actions.closeModal()" class="p-2 rounded-lg bg-obs-card hover:bg-obs-border text-slate-300" aria-label="Close">✕</button>
      </div>
      ${GM.ui.table(['', players[0].name, players[1].name], [
        ['Position and age', ...players.map(p => `${p.pos}, ${Math.floor(p.age)}`)],
        ['Contract', ...players.map(p => `$${p.salary}M, ${p.contractYears || 0} year(s)`)],
        line('Overall', players.map(p => p.overall)),
        line('Potential', players.map(p => p.pa)),
        ...Object.entries(ATTRIBUTES).map(([key, d]) => line(d.label, attrs.map(a => a[key]))),
        ...Object.entries(INTANGIBLES).map(([key, d]) => line(d.label, players.map(p => GM.core.intangiblesFor(p)[key])))
      ])}
    `);
  }

  Object.assign(GM.ui, { openPlayerModal, openCompareModal });
})(window.GM = window.GM || {});
