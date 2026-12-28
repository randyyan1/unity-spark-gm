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
    if (state.fogMode !== false && p.unseen) return false;
    return p.teamId === state.userTeamId || state.fogMode === false || (p.league !== 'DRAFT' && (p.scoutKnowledge || 0) >= enough);
  }

  /** Overall as far as you know it: exact once your staff know the player, a range or "??" before that. */
  function knownRating(p) {
    if (p.unseen && p.league !== 'DRAFT') return GM.potential.span(GM.potential.rating(GM.core.getState(), p));
    if (isExact(p)) return Math.round(p.overall);
    const label = GM.sim.scoutingViewLabel(p);
    return label.startsWith('OVR') ? label.split(' / ')[0].replace('OVR ', '') : '??';
  }

  // ---- the player's page ----------------------------------------------------

  const TABS = [['overview', 'Overview'], ['ratings', 'Ratings and badges'], ['talk', 'Talk'], ['contract', 'Contract'], ['career', 'Career']];
  // The tab stays put while you go from player to player.
  let tab = 'overview';

  /** Everyone in the same list, so the arrows go through the squad, the draft board or the free agents. */
  function neighbours(state, p) {
    if (p.league === 'DRAFT') return GM.draftClass.boardOrder(state);
    const pool = state.players.includes(p) ? state.players : state.worldProPlayers || [];
    return pool.filter(x => x.teamId === p.teamId && (x.league === p.league || !state.players.includes(p))).sort((a, b) => b.overall - a.overall);
  }

  function pager(state, p) {
    const list = neighbours(state, p);
    const at = list.indexOf(p);
    if (list.length < 2 || at < 0) return '';
    const arrow = (by, label, path) => {
      const to = list[(at + by + list.length) % list.length];
      return `<button onclick="GM.ui.openPlayerModal('${to.id}', true)" aria-label="${label}: ${to.name}" title="${to.name}"><svg viewBox="0 0 16 16" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2.2" aria-hidden="true"><path d="${path}"/></svg></button>`;
    };
    return `<div class="pager">${arrow(-1, 'Previous player', 'm10 3-5 5 5 5')}<span>${at + 1} of ${list.length}</span>${arrow(1, 'Next player', 'm6 3 5 5-5 5')}</div>`;
  }

  /** Everything the tabs need to know about how much of this player you may see. */
  function viewOf(p) {
    const state = GM.core.getState();
    const mine = p.teamId === state.userTeamId;
    const exact = isExact(p);
    const prospect = p.league === 'DRAFT';
    return {
      p, state, mine, exact, prospect,
      team: p.teamId ? GM.core.getTeam(p.teamId) : null,
      seen: mine || state.fogMode === false || (p.scoutKnowledge || 0) >= 40,
      onRoster: state.players.includes(p)
    };
  }

  const factList = facts => `<dl class="facts">${facts.map(([k, v]) => `<div><dt>${k}</dt><dd>${v}</dd></div>`).join('')}</dl>`;
  const cap = words => words[0].toUpperCase() + words.slice(1);

  /** What made this player, in as few words as it takes. The rest of the past is on the Career tab. */
  function storyCard(state, p) {
    const story = GM.story.of(p);
    const { text, hint } = GM.story.tell(p);
    const heard = GM.story.known(state, p);
    const cares = GM.story.cares(p);
    const fan = state.teams.find(t => t.id === story.fan);
    return GM.ui.card('Backstory', `
      ${heard ? `<p>${text}${hint ? ` ${hint}` : ''}</p>` : GM.ui.empty('Scout or interview this player to hear it.')}
      ${factList([
        ['From', story.town],
        ['Played for', story.school.replace(/^the /, '')],
        ...(fan ? [['Grew up supporting', fan.name]] : []),
        ...(heard && cares.length ? [['Cares about', cap(GM.core.listOf(cares))]] : [])
      ])}`);
  }

  function overviewTab({ p, state, mine, exact, prospect, seen }) {
    const { card } = GM.ui;
    const condition = [['Morale', Math.round(p.morale)], ['Form', Math.round(p.form)], ['Fitness', Math.round(p.fitness)], ['Training', (p.trainRating || 6.6).toFixed(1)]];
    return `
      ${prospect ? GM.ui.draftFile(p) : ''}
      ${GM.ui.numbersCard(state, p)}
      ${storyCard(state, p)}
      ${seen ? `<div class="split web-row">
        ${card('Skills', GM.ui.skillWeb(p, exact))}
        <div class="stack">${GM.ui.reportCard(state, p, exact)}${mine ? card('Condition', factList(condition)) : ''}</div>
      </div>` : ''}
    `;
  }

  /** The moves a player goes to, which the player works out alone from what comes off in games. */
  function styleCard(p) {
    const { card } = GM.ui;
    const { MOVES } = GM.data;
    const label = (kind, id) => MOVES[kind].find(m => m.id === id).label;
    const most = (kind, moves) => {
      const shares = GM.moves.odds(p, kind);
      const all = moves.reduce((sum, m) => sum + shares[m.id], 0);
      return moves.filter(m => shares[m.id] >= 0.08 * all).sort((a, b) => shares[b.id] - shares[a.id]).slice(0, 3).map(m => `${m.label} ${Math.round((shares[m.id] / all) * 100)}%`).join(', ');
    };
    const rows = [
      ['Dribble style', label('handle', GM.moves.favourite(p, 'handle'))],
      ['Jump shot', label('form', GM.moves.favourite(p, 'form'))],
      ['Dribble moves', most('dribble', MOVES.dribble)],
      ['Shots', most('shot', MOVES.shot)],
      ['At the rim', most('finish', MOVES.finish.filter(m => !m.dunk))],
      ['Dunks', most('finish', MOVES.finish.filter(m => m.dunk))],
      ['Passes', most('pass', MOVES.pass)],
      ['Shoes', GM.shoes.of(p).model.label]
    ].filter(([, text]) => text);
    const log = (GM.records.openMoves(p)?.log || []).map(([season, kind, id]) => `<li>${GM.core.seasonName(season)}: ${GM.moves.say(kind, id).replace('now ', '')}.</li>`).join('');
    return card('Playing style', `
      ${factList(rows)}
      ${log ? `<ul class="note">${log}</ul>` : ''}`);
  }

  function ratingsTab({ p, mine, exact, seen }) {
    const { card, empty } = GM.ui;
    return `
      ${seen ? attributeGrid(p, exact) : card('Ratings', empty('Not scouted yet. Send a scout to learn about this player.'))}
      <div class="split">
        ${exact ? takeoverPanel(p) : ''}
        ${card('Badges', seen ? GM.ui.badgeList(p) : empty('Not scouted yet.'), mine && p.badgeTokens ? `${GM.core.plural(p.badgeTokens, 'token')} to spend in Training` : '')}
      </div>
      ${seen ? styleCard(p) : ''}`;
  }

  function contractTab({ p, mine, team, onRoster }) {
    const { card } = GM.ui;
    const market = GM.sim.marketSalary(p);
    const held = onRoster && team;
    const facts = [
      ...(held ? [
        ['Club', team.name],
        ['Salary', `$${p.salary}M a year`],
        ['Years left', p.contractYears || 0],
        ['Option', p.option ? `${p.option[0].toUpperCase()}${p.option.slice(1)} option` : 'None'],
        ['No-trade clause', p.noTrade ? 'Yes' : 'No']
      ] : [['Club', 'None']]),
      ['Market value', `$${market}M a year`],
      ...(mine && p.squadRole ? [['Expected playing time', GM.data.SQUAD_ROLES[p.squadRole].label]] : [])
    ];
    return `
      ${card('Contract', factList(facts))}`;
  }

  /** This season and its playoffs so far, above the seasons that are over. */
  function seasonRows(p, exact) {
    const { ovr } = GM.ui;
    const { seasonName } = GM.core;
    const { season } = GM.core.getState();
    const club = p.teamId ? GM.core.getTeam(p.teamId).short : '';
    const line = (label, s) => (s.gp ? [[label, club, s.gp, s.pts.toFixed(1), s.reb.toFixed(1), s.ast.toFixed(1), exact ? ovr(Math.round(p.overall)) : '??']] : []);
    return [
      ...line(`${seasonName(season)} playoffs`, GM.sim.playoffAverages(p)),
      ...line(seasonName(season), GM.sim.perGame(p)),
      ...GM.records.seasonsOf(p).map(h => [seasonName(h.season), h.team, h.gp, h.pts, h.reb, h.ast, exact ? ovr(h.ovr) : '??'])
    ];
  }

  /** Every club so far, the newest first. */
  function clubsCard(state, p) {
    const spans = GM.clubs.spans(p).reverse();
    const years = s => (s.to === null ? `Since ${s.from}` : s.to - s.from <= 1 ? `${s.from}` : `${s.from} to ${s.to}`);
    return GM.ui.card('Clubs', spans.map(s => GM.ui.row(s.id ? GM.ui.clubCell(GM.core.getTeam(s.id)) : 'Without a club', years(s))).join('') || GM.ui.empty('No NBA club yet.'));
  }

  /** The years before the first season on record: who believed in the player, the draft and old teammates. */
  function beginnings(state, p) {
    const story = GM.story.of(p);
    const friends = GM.story.friends(state, p).slice(0, 2);
    return [
      [story.school.replace(/^the /, ''), GM.story.schoolYears(p)],
      ...(GM.story.known(state, p) ? [['First believer', cap(GM.story.believer(p))]] : []),
      ...(friends.length ? [['Old teammates', friends.map(f => `${f.name} (${GM.core.getTeam(f.teamId).short})`).join(', ')]] : [])
    ];
  }

  function careerTab({ p, state, exact }) {
    const { card, table, empty } = GM.ui;
    const seasons = seasonRows(p, exact);
    return `
      ${clubsCard(state, p)}
      ${card('Seasons', seasons.length ? table(['Season', 'Team', 'Games', 'Points', 'Rebounds', 'Assists', 'Rating'], seasons) : empty('No games yet.'))}
      ${(p.honours || []).length ? card('Honours', `<p>${p.honours.slice(0, 8).join(', ')}</p>`) : ''}
      ${GM.ui.draftFile(p)}
      ${card('Early years', factList(beginnings(state, p)))}`;
  }

  const BODIES = { overview: overviewTab, ratings: ratingsTab, talk: ({ p }) => talkPanel(p) + GM.ui.teammatePanel(p), contract: contractTab, career: careerTab };

  /** Prospects have no contract or past seasons, so those tabs stay away. */
  const tabsFor = p => (p.league === 'DRAFT' ? TABS.slice(0, 2) : TABS.filter(([id]) => id !== 'talk' || p.teamId === GM.core.getState().userTeamId));

  function pageBody(p) {
    const list = tabsFor(p);
    const open = list.some(([id]) => id === tab) ? tab : 'overview';
    return `${GM.ui.tabBar(open, list, id => `GM.ui.showPlayerTab('${p.id}', '${id}')`)}<div class="player-body">${BODIES[open](viewOf(p))}</div>`;
  }

  /** Changes the tab without touching the 3D model at the top. */
  function showPlayerTab(playerId, id) {
    tab = id;
    const p = GM.core.findPlayerById(playerId);
    const box = document.querySelector('#generic-modal .player-page');
    if (!p || !box) return;
    box.innerHTML = pageBody(p);
    GM.ui.linkPlayers(box);
  }

  function gearPanel(p) {
    const g = p.customGear || {};
    const opt = (key, label, items, cur) => `<div class="gear-row"><span>${label}</span><div>${items.map(([v, t]) => `<button class="${(cur || 'auto') === v ? 'on' : ''}" onclick="GM.ui.setPlayerGear('${p.id}','${key}','${v}')">${t}</button>`).join('')}</div></div>`;
    return `<details class="gear-box"><summary>Gear &amp; shoes</summary><div class="gear-grid">
      ${opt('band', 'Headband', [['auto', 'Auto'], ['none', 'None'], ['terry', 'Terry'], ['slim', 'Slim'], ['tied', 'Tied']], g.band)}
      ${opt('arms', 'Arm sleeves', [['auto', 'Auto'], ['none', 'None'], ['left', 'Left'], ['right', 'Right'], ['both', 'Both']], g.arms)}
      ${opt('legs', 'Leg gear', [['auto', 'Auto'], ['none', 'None'], ['tights', 'Tights'], ['knee', 'Knee']], g.legs)}
      ${opt('wrist', 'Wristbands', [['auto', 'Auto'], ['none', 'None'], ['left', 'Left'], ['right', 'Right'], ['both', 'Both']], g.wrist)}
      ${opt('tint', 'Gear color', [['auto', 'Auto'], ['white', 'White'], ['black', 'Black'], ['team', 'Team']], g.tint)}
      ${opt('shoe', 'Shoes', [['auto', 'Auto'], ['white', 'White'], ['black', 'Black'], ['team', 'Team'], ['gold', 'Gold']], g.shoe)}
    </div></details>`;
  }

  function setPlayerGear(playerId, key, value) {
    const p = GM.core.findPlayerById(playerId);
    if (!p) return;
    p.customGear = p.customGear || {};
    if (value === 'auto') delete p.customGear[key];
    else p.customGear[key] = value;
    if (!Object.keys(p.customGear).length) delete p.customGear;
    GM.core.saveState();
    openPlayerModal(playerId, true);
  }

  /** The player's page, as a pop-up from anywhere. `turn` swaps the player in place, for the arrows. */
  function openPlayerModal(playerId, turn = false) {
    const { SQUAD_ROLES } = GM.data;
    const { findPlayerById, formatHeight, formatWeight, lookOf, personalityLabel } = GM.core;
    const { button, tag, moodTag, ovr } = GM.ui;
    const p = findPlayerById(playerId);
    if (!p) return;
    const view = viewOf(p);
    const { state, mine, exact, prospect, seen, team, onRoster } = view;
    const rating = knownRating(p);
    const [first, ...rest] = p.name.split(' ');

    GM.ui.showModal(`
      <header class="hero" ${team ? `style="${GM.ui.clubVars(team.id)}"` : ''}>
        <div class="hero-top">${pager(state, p)}<button onclick="GM.actions.closeModal()" class="close" aria-label="Close">✕</button></div>
        <div class="hero-face">${GM.figure.stage(p)}</div>
        <div class="hero-main">
          <h3><small>${first}</small>${rest.join(' ') || first}</h3>
          <p>${GM.core.posLabel(p)}, ${formatHeight(p.heightCm)}, ${formatWeight(lookOf(p).weightKg)}, age ${Math.floor(p.age)}. ${p.archetype}, ${team ? team.name : p.league === 'FA' ? 'free agent' : prospect ? 'draft prospect' : p.league}</p>
          <div class="hero-tags">
            ${seen ? tag(personalityLabel(p), 'info') : ''}
            ${GM.core.archetypeRarity(p.archetype) === 'unicorn' ? tag('Unicorn', 'warn') : GM.core.archetypeRarity(p.archetype) === 'rare' ? tag('Rare archetype', 'good') : ''}
            ${p.wasArchetype ? tag(`Evolved from ${p.wasArchetype}`, 'slate') : ''}
            ${GM.potential.read(state, p).bloomer ? tag('Late bloomer', 'good') : ''}
            ${mine ? moodTag(p) + GM.ui.bondWord('player', p) : ''}
            ${mine && p.squadRole ? tag(SQUAD_ROLES[p.squadRole].label) : ''}
            ${team && team.captainId === p.id ? tag('Captain', 'warn') : ''}
            ${p.tradeListed ? tag('On the trade block', 'warn') : ''}
            ${p.wantsOut ? tag('Wants out', 'bad') : ''}
            ${state.scouts.filter(s => s.targetId === p.id).map(s => tag(`${s.name} is watching`, 'info')).join('')}
            ${p.injury ? tag(`${p.injury.name}, ${p.injury.daysLeft} days`, 'bad') : ''}
          </div>
          <div class="hero-actions">
            ${mine || (!p.teamId && p.league !== 'DRAFT') ? button(mine ? 'New contract' : 'Offer contract', `GM.actions.openContractTalks('${p.id}')`, 'primary') : ''}
            ${mine ? button(p.tradeListed ? 'Take off trade block' : 'Put on trade block', `GM.actions.toggleTradeListed('${p.id}')`) : ''}
            ${!mine && team && onRoster ? button('Start a trade', `GM.actions.startTradeFor('${p.id}')`, 'primary') : ''}
            ${mine && !state.shortlist.includes(p.id) ? '' : button(state.shortlist.includes(p.id) ? 'Remove from shortlist' : 'Add to shortlist', `GM.actions.toggleShortlist('${p.id}')`)}
            ${mine ? '' : GM.targets.of(state, p.id) ? button('Main target', `GM.actions.openTarget('${p.id}')`) : button('Make a target', `GM.actions.addTarget('${p.id}')`)}
            ${GM.ui.scoutButton(state, p)}
            ${button('Compare', `GM.actions.comparePlayer('${p.id}')`)}
          </div>
          ${mine ? gearPanel(p) : ''}
          ${GM.figure.controls()}
        </div>
        <div class="hero-ovr">
          <div class="now-hero"${exact ? '' : ' title="Scouts\' view"'}>${ovr(rating, 'big')}</div>
          ${GM.ui.potentialHero(p)}
        </div>
      </header>
      <div class="player-page">${pageBody(p)}</div>
    `, { key: `player:${p.id}`, label: p.name, draw: () => openPlayerModal(p.id), turn });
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
        ['Position and age', ...players.map(p => `${GM.core.posLabel(p)}, ${Math.floor(p.age)}`)],
        ['Contract', ...players.map(p => `$${p.salary}M, ${p.contractYears || 0} year${p.contractYears === 1 ? '' : 's'}`)],
        line('Overall', players.map(p => Math.round(p.overall))),
        ['Potential', ...players.map(p => GM.ui.potential(p))],
        ...Object.entries(ATTRIBUTES).map(([key, d]) => line(d.label, attrs.map(a => a[key]))),
        ...Object.entries(INTANGIBLES).map(([key, d]) => line(d.label, players.map(p => GM.core.intangiblesFor(p)[key])))
      ])}
    `, { key: `compare:${ids.join()}`, label: 'the comparison', draw: () => openCompareModal(ids) });
  }

  Object.assign(GM.ui, { knownRating, openPlayerModal, showPlayerTab, openCompareModal, setPlayerGear });
})(window.GM = window.GM || {});
