(function (GM) {
  'use strict';

  GM.ui = GM.ui || {};

  // ---- helpers --------------------------------------------------------------

  const esc = s => GM.core.escapeHtml(s == null ? '' : String(s));
  const cap = words => (words ? words[0].toUpperCase() + words.slice(1) : '');
  const factList = facts => `<dl class="facts">${facts.map(([k, v]) => `<div><dt>${k}</dt><dd>${v}</dd></div>`).join('')}</dl>`;

  const COUNTRY_INFO = {
    USA: ['🇺🇸', 'United States'],
    SRB: ['🇷🇸', 'Serbia'],
    FRA: ['🇫🇷', 'France'],
    CAN: ['🇨🇦', 'Canada'],
    GER: ['🇩🇪', 'Germany'],
    ESP: ['🇪🇸', 'Spain'],
    AUS: ['🇦🇺', 'Australia'],
    JPN: ['🇯🇵', 'Japan'],
    BRA: ['🇧🇷', 'Brazil'],
    GRE: ['🇬🇷', 'Greece'],
    NGA: ['🇳🇬', 'Nigeria'],
    SSD: ['🇸🇸', 'South Sudan'],
    SLO: ['🇸🇮', 'Slovenia'],
    LTU: ['🇱🇹', 'Lithuania'],
    ITA: ['🇮🇹', 'Italy'],
    CRO: ['🇭🇷', 'Croatia'],
    ARG: ['🇦🇷', 'Argentina'],
    DOM: ['🇩🇴', 'Dominican Republic'],
    CMR: ['🇨🇲', 'Cameroon'],
    BAH: ['🇧🇸', 'Bahamas'],
    GBR: ['🇬🇧', 'United Kingdom'],
    TUR: ['🇹🇷', 'Turkey'],
    LAT: ['🇱🇻', 'Latvia'],
    FIN: ['🇫🇮', 'Finland'],
    PHI: ['🇵🇭', 'Philippines'],
    CHN: ['🇨🇳', 'China'],
    MEX: ['🇲🇽', 'Mexico'],
    PUR: ['🇵🇷', 'Puerto Rico'],
    NZL: ['🇳🇿', 'New Zealand'],
    BEL: ['🇧🇪', 'Belgium'],
    POL: ['🇵🇱', 'Poland'],
    SEN: ['🇸🇳', 'Senegal'],
    GEO: ['🇬🇪', 'Georgia'],
    BIH: ['🇧🇦', 'Bosnia & Herzegovina'],
    MNE: ['🇲🇪', 'Montenegro'],
    ISR: ['🇮🇱', 'Israel'],
    NED: ['🇳🇱', 'Netherlands'],
    SUI: ['🇨🇭', 'Switzerland'],
    SWE: ['🇸🇪', 'Sweden'],
    CZE: ['🇨🇿', 'Czech Republic'],
    UKR: ['🇺🇦', 'Ukraine'],
    JAM: ['🇯🇲', 'Jamaica'],
    ANG: ['🇦🇴', 'Angola'],
    CIV: ['🇨🇮', 'Ivory Coast']
  };

  function nationLabel(code) {
    const raw = String(code || 'USA').trim();
    const entry = COUNTRY_INFO[raw.toUpperCase()];
    return entry ? `${entry[0]} ${entry[1]}` : raw;
  }

  /** Whether you may see real ratings. The rule lives in `GM.potential.overallExact`. */
  function isExact(p, enough = 92) {
    return GM.potential.overallExact(GM.core.getState(), p, enough);
  }

  /** Overall as far as you know it: exact once in the league, a range or "??" for unscouted draft prospects. */
  function knownRating(p) {
    if (isExact(p)) return Math.round(p.overall);
    const label = GM.sim.scoutingViewLabel(p);
    return label.startsWith('OVR') ? label.split(' / ')[0].replace('OVR ', '') : '??';
  }

  // ---- overview panels ------------------------------------------------------

  // Position coordinates on a compact half-court SVG (220x148).
  const COURT_DOTS = {
    PG: [110, 118],
    SG: [44, 96],
    SF: [176, 96],
    PF: [56, 46],
    C: [164, 46]
  };

  function positionColor(p, pos) {
    if (pos === p.pos) return 'nat';
    if (pos === p.pos2) return 'sec';
    const diff = GM.core.placeEffect(p, pos);
    if (diff >= -3) return 'sec';
    if (diff >= -7) return 'ok';
    return 'low';
  }

  function positionsPanel(p, exact, seen = true) {
    const { POSITIONS, ratingAt, posLabel } = GM.core;
    const roleSuitability = POSITIONS.map(pos => {
      const r = ratingAt(p, pos);
      const tone = positionColor(p, pos);
      const tag = pos === p.pos ? 'Primary'
        : pos === p.pos2 ? 'Secondary'
          : tone === 'ok' ? (pos === 'C' || pos === 'PF' ? 'Small-Ball' : 'Switchable')
            : tone === 'sec' ? 'Combo Fit' : 'Mismatch';
      return { pos, r, tone, tag };
    });
    const zones = seen ? GM.core.dossierOn(GM.core.getState(), p, exact).zones : null;

    return `
      <section class="pf-panel pf-pos-panel">
        <header class="pf-panel-head">
          <h4>Hot Zones &amp; Lineup Fit</h4>
          <span class="pf-muted">${posLabel(p)}</span>
        </header>
        ${GM.ui.hotZoneCourt(zones, { compact: true, seen })}
        <div class="pf-role-list pf-lineup-strip">
          ${roleSuitability.map(item => `
            <div class="pf-role-row ${item.pos === p.pos ? 'on' : ''}">
              <span class="pf-role-pos dot-${item.tone}">${item.pos}</span>
              <span class="pf-role-name">${item.tag}</span>
              <span class="pf-role-ovr">${seen ? (exact ? GM.ui.attr(item.r) : GM.ui.attr(GM.core.letterGrade(item.r))) : '<span class="pf-muted">??</span>'}</span>
            </div>`).join('')}
        </div>
      </section>`;
  }

  function attrRow(label, val, exact) {
    const shown = exact ? val : GM.core.letterGrade(val);
    const band = exact ? (val >= 88 ? 'hi' : val >= 78 ? 'good' : '') : '';
    return `<div class="pf-attr-row ${band}"><span>${label}</span>${GM.ui.attr(shown)}</div>`;
  }

  function attributesPanel(p, exact, seen) {
    if (!seen) {
      return `<section class="pf-panel pf-attrs-empty">${GM.ui.empty('Not scouted yet. Send a scout to uncover ratings.')}</section>`;
    }
    const { ATTRIBUTES, INTANGIBLES } = GM.data;
    const attrs = GM.core.attributesFor(p);
    const intang = GM.core.intangiblesFor(p);

    const byGroup = grp => Object.entries(ATTRIBUTES)
      .filter(([, d]) => d.group === grp)
      .map(([k, d]) => attrRow(d.label, attrs[k], exact)).join('');

    const intangRows = Object.entries(INTANGIBLES)
      .map(([k, d]) => attrRow(d.label, intang[k], exact)).join('');

    return `
      <div class="pf-attrs-cols">
        <section class="pf-panel">
          <h4 class="pf-col-head">Inside Scoring</h4>
          <div class="pf-attr-list">${byGroup('inside')}</div>
          <h4 class="pf-col-head pf-sub-head">Outside Scoring</h4>
          <div class="pf-attr-list">${byGroup('outside')}</div>
        </section>
        <section class="pf-panel">
          <h4 class="pf-col-head">Playmaking</h4>
          <div class="pf-attr-list">${byGroup('playmaking')}</div>
          <h4 class="pf-col-head pf-sub-head">Defense</h4>
          <div class="pf-attr-list">${byGroup('defense')}</div>
        </section>
        <section class="pf-panel">
          <h4 class="pf-col-head">Athleticism</h4>
          <div class="pf-attr-list">${byGroup('athletic')}</div>
          <h4 class="pf-col-head pf-sub-head">Rebounding &amp; Mental</h4>
          <div class="pf-attr-list">${byGroup('rebounding')}${intangRows}</div>
        </section>
      </div>`;
  }

  function infoPanel(p, seen) {
    const { formatHeight, formatWeight, lookOf, personalityLabel } = GM.core;
    const t = GM.core.takeoverOf(p);
    const shoe = GM.shoes.of(p).model.label;
    const favMoves = seen ? [
      GM.data.MOVES.handle.find(m => m.id === GM.moves.favourite(p, 'handle'))?.label,
      GM.data.MOVES.form.find(m => m.id === GM.moves.favourite(p, 'form'))?.label
    ].filter(Boolean) : [];
    const badgeDef = id => (Array.isArray(GM.data.BADGES) ? GM.data.BADGES.find(x => x.id === id) : GM.data.BADGES?.[id]);
    const prettyId = id => String(id || '').replace(/_/g, ' ').replace(/\b\w/g, c => c.toUpperCase());
    const badges = seen ? (p.badges || []).slice(0, 4).map(b => badgeDef(b.id)?.name || badgeDef(b.id)?.label || prettyId(b.id)) : [];

    return `
      <section class="pf-panel pf-info-panel">
        <header class="pf-panel-head"><h4>Player Info</h4></header>
        <dl class="pf-info-list">
          <div><dt>Height</dt><dd>${formatHeight(p.heightCm).split(' (')[0]}</dd></div>
          <div><dt>Weight</dt><dd>${formatWeight(lookOf(p).weightKg)}</dd></div>
          <div><dt>Archetype</dt><dd>${esc(p.archetype)}</dd></div>
          <div><dt>Personality</dt><dd>${seen ? esc(personalityLabel(p)) : 'Unknown'}</dd></div>
          <div><dt>Takeover</dt><dd>${seen ? esc(t.name) : 'Unknown'}${t.active ? ' <em class="good">Active</em>' : ''}</dd></div>
          <div><dt>Shoes</dt><dd>${esc(shoe)}</dd></div>
        </dl>
        ${favMoves.length ? `<div class="pf-traits"><h5>Signature Style</h5><ul>${favMoves.map(m => `<li>${esc(m)}</li>`).join('')}</ul></div>` : ''}
        ${badges.length ? `<div class="pf-traits"><h5>Key Badges</h5><ul>${badges.map(b => `<li>${esc(b)}</li>`).join('')}</ul></div>` : ''}
      </section>`;
  }

  function bottomStrip({ p, mine }) {
    const s = GM.sim.perGame(p);
    const po = GM.sim.playoffAverages(p);
    const mood = GM.sim.happinessLabel(p);
    const fit = Math.round(p.fitness || 90);
    const train = (p.trainRating || 6.6).toFixed(1);
    const spans = GM.clubs.spans(p);
    const clubCount = new Set(spans.filter(x => x.id).map(x => x.id)).size || (p.teamId ? 1 : 0);
    const pastSeasons = GM.records.seasonsOf(p);
    const totalGp = (s.gp || 0) + pastSeasons.reduce((sum, h) => sum + (h.gp || 0), 0);
    const totalPts = Math.round((s.gp || 0) * (s.pts || 0) + pastSeasons.reduce((sum, h) => sum + (h.gp || 0) * Number(h.pts || 0), 0));

    const statRows = [
      s.gp ? `<tr><td>Regular Season</td><td>${s.gp}</td><td>${Math.round(p.avgMin || 0)}</td><td><b>${s.pts.toFixed(1)}</b></td><td>${s.reb.toFixed(1)}</td><td>${s.ast.toFixed(1)}</td></tr>` : '',
      po.gp ? `<tr><td>Playoffs</td><td>${po.gp}</td><td>—</td><td><b>${po.pts.toFixed(1)}</b></td><td>${po.reb.toFixed(1)}</td><td>${po.ast.toFixed(1)}</td></tr>` : ''
    ].filter(Boolean).join('') || '<tr><td colspan="6" class="pf-muted">No games played this season yet.</td></tr>';

    return `
      <div class="pf-bottom-strip">
        <section class="pf-mini">
          <h5>Happiness</h5>
          <b class="${mood === 'Delighted' || mood === 'Happy' ? 'good' : mood === 'Unhappy' ? 'bad' : ''}">${mood}</b>
          <small>Morale ${Math.round(p.morale || 70)}%</small>
        </section>
        <section class="pf-mini">
          <h5>Fitness</h5>
          <b class="${p.injury ? 'bad' : fit >= 85 ? 'good' : 'warn'}">${p.injury ? `Out ${p.injury.daysLeft}d` : `${fit}%`}</b>
          <small>${p.injury ? esc(p.injury.name) : fit >= 90 ? 'Peak condition' : 'Game ready'}</small>
        </section>
        <section class="pf-mini">
          <h5>Training</h5>
          <b>${train}</b>
          <small>${mine && p.trainingFocus && GM.data.SKILL_WORK?.[p.trainingFocus] ? GM.ui.workName(p.trainingFocus) : 'General work'}</small>
        </section>
        <section class="pf-mini pf-mini-wide">
          <h5>Season Stats</h5>
          <table class="pf-mini-table">
            <thead><tr><th>Split</th><th>GP</th><th>MIN</th><th>PTS</th><th>REB</th><th>AST</th></tr></thead>
            <tbody>${statRows}</tbody>
          </table>
        </section>
        <section class="pf-mini">
          <h5>Career Stats</h5>
          <b>${GM.core.plural(clubCount, 'Team')}</b>
          <small>${totalGp} GP · ${totalPts.toLocaleString()} PTS</small>
        </section>
      </div>`;
  }

  function overviewTab(view) {
    const { p, exact, prospect, seen } = view;
    return `
      ${prospect ? GM.ui.draftFile(p) : ''}
      <div class="pf-overview-grid">
        ${positionsPanel(p, exact, seen)}
        ${attributesPanel(p, exact, seen)}
        ${infoPanel(p, seen)}
      </div>
      ${bottomStrip(view)}`;
  }

  // ---- talk & contract / badges & style tabs --------------------------------

  function pickTalk(group, val, btn) {
    const id = group === 'topic' ? 'talk-topic' : 'talk-tone';
    const inp = document.getElementById(id);
    if (inp) inp.value = val;
    btn.closest('.talk-pills')?.querySelectorAll('.talk-pill').forEach(b => b.classList.toggle('on', b === btn));
  }

  function talkPanel(p) {
    const { TALK_TOPICS, TALK_TONES, SQUAD_ROLES } = GM.data;
    const { button, card } = GM.ui;
    const entries = Object.entries(TALK_TOPICS).filter(([, t]) => !t.when || t.when(p));
    const groups = [
      ['Praise', entries.filter(([id]) => id.startsWith('praise_') || id === 'encourage')],
      ['Challenge', entries.filter(([id]) => id.startsWith('criticise_'))],
      ['Role & Situation', entries.filter(([id]) => id.startsWith('discuss_'))]
    ];
    const tones = Object.entries(TALK_TONES);
    return card(`Pull ${p.name.split(' ')[0]} Aside`, `
      <input type="hidden" id="talk-topic" value="praise_form" />
      <input type="hidden" id="talk-tone" value="calm" />
      <div class="talk-cards">
        ${groups.map(([label, items]) => `
          <div class="talk-group">
            <small>${label}</small>
            <div class="talk-pills">
              ${items.map(([id, t]) => `<button type="button" class="talk-pill ${id === 'praise_form' ? 'on' : ''}" onclick="GM.ui.pickTalk('topic','${id}',this)">${t.label}</button>`).join('')}
            </div>
          </div>`).join('')}
        <div class="talk-bar">
          <div class="talk-group">
            <small>Approach</small>
            <div class="talk-pills">
              ${tones.map(([id, lbl]) => `<button type="button" class="talk-pill ${id === 'calm' ? 'on' : ''}" onclick="GM.ui.pickTalk('tone','${id}',this)">${lbl}</button>`).join('')}
            </div>
          </div>
          ${button('Start Conversation', `GM.actions.talkToPlayer('${p.id}')`, 'primary')}
        </div>
        <div class="talk-group">
          <small>Agreed Role</small>
          <div class="talk-pills">
            ${Object.entries(SQUAD_ROLES).map(([id, r]) => `<button type="button" class="talk-pill ${p.squadRole === id ? 'on' : ''}" onclick="GM.actions.setSquadRole('${p.id}', '${id}')">${r.label}</button>`).join('')}
          </div>
        </div>
      </div>
    `);
  }

  function gearPanel(p) {
    const g = p.customGear || {};
    const opt = (key, label, items, cur) => `<div class="gear-row"><span>${label}</span><div>${items.map(([v, t]) => `<button class="${(cur || 'auto') === v ? 'on' : ''}" onclick="GM.ui.setPlayerGear('${p.id}','${key}','${v}')">${t}</button>`).join('')}</div></div>`;
    return GM.ui.card('Gear & shoes', `<div class="gear-grid">
      ${opt('band', 'Headband', [['auto', 'Auto'], ['none', 'None'], ['terry', 'Terry'], ['slim', 'Slim'], ['tied', 'Tied']], g.band)}
      ${opt('arms', 'Arm sleeves', [['auto', 'Auto'], ['none', 'None'], ['left', 'Left'], ['right', 'Right'], ['both', 'Both']], g.arms)}
      ${opt('legs', 'Leg gear', [['auto', 'Auto'], ['none', 'None'], ['tights', 'Tights'], ['knee', 'Knee']], g.legs)}
      ${opt('wrist', 'Wristbands', [['auto', 'Auto'], ['none', 'None'], ['left', 'Left'], ['right', 'Right'], ['both', 'Both']], g.wrist)}
      ${opt('tint', 'Gear color', [['auto', 'Auto'], ['white', 'White'], ['black', 'Black'], ['team', 'Team']], g.tint)}
      ${opt('shoe', 'Shoes', [['auto', 'Auto'], ['white', 'White'], ['black', 'Black'], ['team', 'Team'], ['gold', 'Gold']], g.shoe)}
    </div>`);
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

  function contractCard({ p, mine, team, onRoster }) {
    const { card } = GM.ui;
    const market = GM.sim.marketSalary(p);
    const held = onRoster && team;
    const facts = [
      ...(held ? [
        ['Team', team.name],
        ['Salary', `$${p.salary}M a year`],
        ['Years left', p.contractYears || 0],
        ['Option', p.option ? `${p.option[0].toUpperCase()}${p.option.slice(1)} option` : 'None'],
        ['No-trade clause', p.noTrade ? 'Yes' : 'No']
      ] : [['Team', 'None']]),
      ['Market value', `$${market}M a year`],
      ...(mine && p.squadRole ? [['Agreed role', GM.data.SQUAD_ROLES[p.squadRole].label]] : [])
    ];
    return card('Contract', factList(facts));
  }

  function personalTab(view) {
    const { p, state, mine } = view;
    const story = GM.story.of(p);
    const { text, hint } = GM.story.tell(p);
    const heard = GM.story.known(state, p);
    const cares = GM.story.cares(p);
    const fan = state.teams.find(t => t.id === story.fan);
    return `
      ${mine ? talkPanel(p) : ''}
      <div class="split top">
        ${contractCard(view)}
        ${GM.ui.card('Backstory', `
          ${heard ? `<p>${text}${hint ? ` ${hint}` : ''}</p>` : GM.ui.empty('Scout or interview this player to hear it.')}
          ${factList([
            ['From', story.town],
            ['Played for', story.school.replace(/^the /, '')],
            ...(fan ? [['Childhood team', fan.name]] : []),
            ...(heard && cares.length ? [['Cares about', cap(GM.core.listOf(cares))]] : [])
          ])}`)}
      </div>
      ${mine ? GM.ui.teammatePanel(p) : ''}
      ${mine ? gearPanel(p) : ''}`;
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
    return card('Playing style', `${factList(rows)}${log ? `<ul class="note">${log}</ul>` : ''}`);
  }

  function performanceTab({ p, state, mine, exact, seen }) {
    const { card, empty } = GM.ui;
    return `
      ${GM.ui.numbersCard(state, p)}
      ${seen ? `<div class="split">${card('Skills', GM.ui.skillWeb(p, exact))}${GM.ui.reportCard(state, p, exact)}</div>` : ''}
      <div class="split">
        ${exact ? takeoverPanel(p) : ''}
        ${card('Badges', seen ? GM.ui.badgeList(p) : empty('Not scouted yet.'), mine && p.badgeTokens ? `${GM.core.plural(p.badgeTokens, 'token')} to spend in Training` : '')}
      </div>
      ${seen ? styleCard(p) : ''}`;
  }

  // ---- history tab ----------------------------------------------------------

  function seasonRows(p, exact) {
    const { ovr } = GM.ui;
    const { seasonName } = GM.core;
    const { season } = GM.core.getState();
    const club = p.teamId ? GM.core.getTeam(p.teamId) : null;
    const clubLabel = t => (t ? `<span class="pf-hist-club">${GM.ui.crest(t.id)}<span>${esc(t.name)}</span></span>` : 'Free agent');
    const line = (label, s) => (s.gp ? [[label, clubLabel(club), s.gp, s.pts.toFixed(1), s.reb.toFixed(1), s.ast.toFixed(1), exact ? ovr(Math.round(p.overall)) : '??']] : []);
    return [
      ...line(`${seasonName(season)} PO`, GM.sim.playoffAverages(p)),
      ...line(seasonName(season), GM.sim.perGame(p)),
      ...GM.records.seasonsOf(p).map(h => {
        const t = GM.core.getState().teams.find(x => x.short === h.team || x.id === h.team);
        return [seasonName(h.season), t ? clubLabel(t) : esc(h.team), h.gp, h.pts, h.reb, h.ast, exact ? ovr(h.ovr) : '??'];
      })
    ];
  }

  function careerTab({ p, state, exact, team }) {
    const { table, empty, clubCell } = GM.ui;
    const story = GM.story.of(p);
    const { text, hint } = GM.story.tell(p);
    const heard = GM.story.known(state, p);
    const spans = GM.clubs.spans(p).reverse();
    const seasons = seasonRows(p, exact);
    const pastSeasons = GM.records.seasonsOf(p);
    const curStats = GM.sim.perGame(p);
    const totalGp = (curStats.gp || 0) + pastSeasons.reduce((sum, h) => sum + (h.gp || 0), 0);
    const totalPts = Math.round((curStats.gp || 0) * (curStats.pts || 0) + pastSeasons.reduce((sum, h) => sum + (h.gp || 0) * Number(h.pts || 0), 0));
    const uniqueClubs = [...new Set(spans.filter(s => s.id).map(s => s.id))];
    const lastName = (p.name.split(' ').slice(1).join(' ') || p.name).toUpperCase();
    const jerseyNum = p.number != null ? p.number : Math.abs(p.name.charCodeAt(0) % 99);
    const fanTeam = state.teams.find(t => t.id === story.fan);
    const friends = GM.story.friends(state, p).slice(0, 4);
    const honours = p.honours || [];
    const school = story.school.replace(/^the /, '');
    const country = nationLabel(p.nationality);

    const bioLead = `${p.name} is a ${Math.floor(p.age)}-year-old ${GM.core.posLabel(p)} (${p.archetype})${team ? ` playing for ${team.name}` : ''}.`;
    const bioBody = heard
      ? `${text}${hint ? ` ${hint}` : ''} Developed at ${school} (${GM.story.schoolYears(p)}) before reaching the pro ranks${p.draft?.no ? ` as the No. ${p.draft.no} overall pick` : ''}.`
      : `Born in ${story.town}, ${p.name} came up through ${school} (${GM.story.schoolYears(p)})${p.draft?.no ? ` and entered the league as pick No. ${p.draft.no}` : ''}.`;

    return `
      <div class="pf-career-top">
        <section class="pf-panel pf-bio-card">
          <header class="pf-panel-head"><h4>Bio</h4></header>
          <div class="pf-bio-body">
            <div class="pf-jersey" ${team ? `style="${GM.ui.clubVars(team.id)}"` : ''}>
              <span class="pf-jersey-name">${esc(lastName)}</span>
              <strong class="pf-jersey-num">${jerseyNum}</strong>
            </div>
            <div class="pf-bio-copy">
              <b>${esc(bioLead)}</b>
              <p>${esc(bioBody)}</p>
            </div>
          </div>
        </section>

        <section class="pf-panel pf-career-stats">
          <header class="pf-panel-head">
            <h4>Career Stats</h4>
            <div class="pf-career-totals">
              <span><small>Teams</small><b>${uniqueClubs.length || (team ? 1 : 0)}</b></span>
              <span><small>GP</small><b>${totalGp}</b></span>
              <span><small>PTS</small><b>${totalPts.toLocaleString()}</b></span>
            </div>
          </header>
          ${seasons.length ? table(['Season', 'Team', 'GP', 'PTS', 'REB', 'AST', 'OVR'], seasons) : empty('No pro seasons recorded yet.')}
          <header class="pf-panel-head" style="margin-top:12px;">
            <h4>Season Highs</h4>
            <span class="pf-muted">Best single game this season</span>
          </header>
          ${Object.keys(p.seasonHighs || {}).length ? `
            <div class="pf-career-totals" style="padding:10px 14px;display:grid;grid-template-columns:repeat(6,minmax(0,1fr));gap:8px;">
              <span><small>PTS</small><b>${p.seasonHighs.pts || 0}</b></span>
              <span><small>REB</small><b>${p.seasonHighs.reb || 0}</b></span>
              <span><small>AST</small><b>${p.seasonHighs.ast || 0}</b></span>
              <span><small>STL</small><b>${p.seasonHighs.stl || 0}</b></span>
              <span><small>BLK</small><b>${p.seasonHighs.blk || 0}</b></span>
              <span><small>3PM</small><b>${p.seasonHighs.tpm || 0}</b></span>
            </div>` : empty('No season highs recorded yet.')}
          <header class="pf-panel-head" style="margin-top:8px;">
            <h4>Career Highs</h4>
            <span class="pf-muted">Best single-game performance</span>
          </header>
          ${Object.keys(p.gameHighs || {}).length ? `
            <div class="pf-career-totals" style="padding:10px 14px;display:grid;grid-template-columns:repeat(6,minmax(0,1fr));gap:8px;">
              <span><small>PTS</small><b>${p.gameHighs.pts || 0}</b></span>
              <span><small>REB</small><b>${p.gameHighs.reb || 0}</b></span>
              <span><small>AST</small><b>${p.gameHighs.ast || 0}</b></span>
              <span><small>STL</small><b>${p.gameHighs.stl || 0}</b></span>
              <span><small>BLK</small><b>${p.gameHighs.blk || 0}</b></span>
              <span><small>3PM</small><b>${p.gameHighs.tpm || 0}</b></span>
            </div>` : empty('No career highs recorded yet.')}
        </section>

        <section class="pf-panel pf-nat-card">
          <header class="pf-panel-head"><h4>Origin &amp; Draft</h4></header>
          <div class="pf-nat-head">
            <b>${esc(country)}</b>
            <small>${esc(story.town)}</small>
          </div>
          <dl class="pf-info-list">
            <div><dt>College / School</dt><dd>${esc(school)}</dd></div>
            <div><dt>Years</dt><dd>${esc(GM.story.schoolYears(p))}</dd></div>
            <div><dt>Draft</dt><dd>${p.draft?.no ? `Pick #${p.draft.no} (${p.draft.year || ''})` : 'Undrafted / Vet'}</dd></div>
            <div><dt>Personality</dt><dd>${esc(GM.core.personalityLabel(p))}</dd></div>
          </dl>
        </section>
      </div>

      <div class="pf-career-bot">
        <section class="pf-panel">
          <header class="pf-panel-head"><h4>Connections</h4></header>
          <div class="pf-fav-list">
            ${heard ? `<div class="pf-fav-row"><span>Mentor</span><b>${esc(cap(GM.story.believer(p)))}</b></div>` : ''}
            ${friends.length ? friends.map(f => `<div class="pf-fav-row"><span>Former teammate</span>${GM.ui.chipPlayer(f)}</div>`).join('') : '<p class="pf-muted">No former teammates in the league.</p>'}
          </div>
        </section>

        <section class="pf-panel">
          <header class="pf-panel-head"><h4>Teams</h4></header>
          <div class="pf-fav-clubs">
            <h5>Played For (${uniqueClubs.length})</h5>
            ${uniqueClubs.length ? uniqueClubs.slice(0, 3).map(id => `<div class="pf-fav-club">${clubCell(GM.core.getTeam(id))}</div>`).join('') : '<p class="pf-muted">No NBA teams yet.</p>'}
            ${fanTeam ? `<h5>Childhood Team</h5><div class="pf-fav-club">${clubCell(fanTeam)}</div>` : ''}
          </div>
        </section>

        <section class="pf-panel">
          <header class="pf-panel-head"><h4>Details</h4></header>
          <dl class="pf-info-list">
            <div><dt>Country</dt><dd>${esc(country)}</dd></div>
            <div><dt>Hometown</dt><dd>${esc(story.town)}</dd></div>
            ${p.wasArchetype ? `<div><dt>Evolved from</dt><dd>${esc(p.wasArchetype)}</dd></div>` : ''}
            <div><dt>Joined team</dt><dd>${p.joinedSeason ? GM.core.seasonName(p.joinedSeason) : '—'}</dd></div>
          </dl>
        </section>

        <section class="pf-panel pf-milestones">
          <header class="pf-panel-head"><h4>Accolades</h4></header>
          <div class="pf-mile-grid">
            <div class="pf-mile-list">
              ${honours.length ? honours.slice(0, 5).map(h => `<div class="pf-mile-item"><span class="pf-trophy" aria-hidden="true">&#127942;</span><span>${esc(h)}</span></div>`).join('') : '<p class="pf-muted">No major awards or titles yet.</p>'}
            </div>
            <div class="pf-mile-counts">
              <div><span>Awards</span><b>${honours.length}</b></div>
              <div><span>Seasons</span><b>${seasons.length}</b></div>
              <div><span>Teams</span><b>${uniqueClubs.length}</b></div>
              <div><span>Badges</span><b>${(p.badges || []).length}</b></div>
            </div>
          </div>
        </section>
      </div>`;
  }

  // ---- navigation & modal shell ---------------------------------------------

  const TABS = [
    ['overview', 'Overview'],
    ['personal', 'Talk & Contract'],
    ['performance', 'Badges & Style'],
    ['career', 'History']
  ];
  let tab = 'overview';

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
      return `<button onclick="GM.ui.openPlayerModal('${to.id}', true)" aria-label="${label}: ${to.name}" title="${to.name}"><svg viewBox="0 0 16 16" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2.2" aria-hidden="true"><path d="${path}"/></svg></button>`;
    };
    return `<div class="pf-pager">${arrow(-1, 'Previous player', 'm3 10 5-5 5 5')}${arrow(1, 'Next player', 'm3 6 5 5 5-5')}</div>`;
  }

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

  const BODIES = {
    overview: overviewTab,
    personal: personalTab,
    performance: performanceTab,
    career: careerTab
  };

  const tabsFor = p => (p.league === 'DRAFT' ? [TABS[0], TABS[2]] : TABS);

  function pageBody(p) {
    const list = tabsFor(p);
    const open = list.some(([id]) => id === tab) ? tab : 'overview';
    return `
      <div class="pf-tab-row">
        ${GM.ui.tabBar(open, list, id => `GM.ui.showPlayerTab('${p.id}', '${id}')`)}
        <button class="btn btn-plain pf-cmp-btn" onclick="GM.actions.comparePlayer('${p.id}')"><span>Compare</span></button>
      </div>
      <div class="player-body">${BODIES[open](viewOf(p))}</div>`;
  }

  function showPlayerTab(playerId, id) {
    tab = id === 'talk' ? 'personal' : id === 'ratings' ? 'performance' : id === 'contract' ? 'personal' : id;
    const p = GM.core.findPlayerById(playerId);
    const box = document.querySelector('#generic-modal .player-page');
    if (!p || !box) return;
    box.innerHTML = pageBody(p);
    GM.ui.linkPlayers(box);
  }

  function actionsDropdown({ p, state, mine, team, onRoster }) {
    const items = [];
    if (mine || (!p.teamId && p.league !== 'DRAFT')) {
      items.push(`<button onclick="GM.actions.openContractTalks('${p.id}')">${mine ? 'Offer new contract' : 'Offer contract'}</button>`);
    }
    if (mine) {
      items.push(`<button onclick="GM.ui.showPlayerTab('${p.id}', 'personal')">Talk to player</button>`);
      items.push(`<button onclick="GM.actions.toggleTradeListed('${p.id}')">${p.tradeListed ? 'Take off trade block' : 'Put on trade block'}</button>`);
      if (p.league === 'GLEAGUE' || p.overall < 80) {
        items.push(`<button onclick="GM.actions.toggleLeagueAssign('${p.id}')">${p.league === 'NBA' ? 'Assign to G League' : 'Call up to NBA'}</button>`);
      }
    } else {
      if (team && onRoster) items.push(`<button onclick="GM.actions.startTradeFor('${p.id}')">Start a trade</button>`);
      items.push(`<button onclick="GM.actions.toggleShortlist('${p.id}')">${state.shortlist.includes(p.id) ? 'Remove from shortlist' : 'Add to shortlist'}</button>`);
      items.push(GM.targets.of(state, p.id)
        ? `<button onclick="GM.actions.openTarget('${p.id}')">Open target file</button>`
        : `<button onclick="GM.actions.addTarget('${p.id}')">Make a target</button>`);
      if (state.fogMode !== false && (p.scoutKnowledge || 0) < 92) {
        items.push(`<button onclick="GM.actions.sendScoutTo('${p.id}')">Send scout</button>`);
      }
    }
    items.push(`<button onclick="GM.actions.comparePlayer('${p.id}')">Compare player</button>`);
    return `
      <details class="pf-actions">
        <summary class="btn btn-primary"><span>Actions &#9662;</span></summary>
        <div class="pf-actions-drop">${items.join('')}</div>
      </details>`;
  }

  /** The player's page, dense basketball layout, as a pop-up from anywhere. */
  /** Only what is out of the ordinary about him, worst news first. */
  function heroTags({ p, state, mine, seen, team }) {
    const { tag, moodTag, bondWord } = GM.ui;
    const rarity = GM.core.archetypeRarity(p.archetype);
    return [
      p.injury && tag(`Out ${p.injury.daysLeft}d`, 'bad'),
      p.wantsOut && tag('Wants out', 'bad'),
      p.tradeListed && tag('Trade block', 'warn'),
      team?.captainId === p.id && tag('Captain', 'warn'),
      mine && moodTag(p),
      mine && bondWord('player', p),
      seen && rarity === 'unicorn' && tag('Unicorn', 'warn'),
      seen && rarity === 'rare' && tag('Rare archetype', 'good'),
      p.wasArchetype && tag(`Evolved from ${p.wasArchetype}`, 'slate'),
      GM.potential.read(state, p).bloomer && tag('Late bloomer', 'good'),
      ...state.scouts.filter(s => s.targetId === p.id).map(s => tag(`${s.name} is watching`, 'info'))
    ].filter(Boolean).join('');
  }

  function openPlayerModal(playerId, turn = false) {
    const { SQUAD_ROLES } = GM.data;
    const { findPlayerById } = GM.core;
    const { ovr } = GM.ui;
    const p = findPlayerById(playerId);
    if (!p) return;
    const view = viewOf(p);
    const { state, mine, prospect, team, onRoster } = view;
    const rating = knownRating(p);
    const jerseyNum = p.number != null ? p.number : '';
    const market = GM.sim.marketSalary(p);
    const roleLabel = mine && p.squadRole ? SQUAD_ROLES[p.squadRole].label : team ? p.archetype : p.league === 'FA' ? 'Free agent' : 'Draft prospect';
    const totalGp = (GM.sim.perGame(p).gp || 0) + GM.records.seasonsOf(p).reduce((sum, h) => sum + (h.gp || 0), 0);
    const country = nationLabel(p.nationality);

    GM.ui.showModal(`
      <div class="pf-shell">
        <header class="pf-hero" ${team ? `style="${GM.ui.clubVars(team.id)}"` : ''}>
          <button onclick="GM.actions.closeModal()" class="close pf-close" aria-label="Close">✕</button>
          <div class="pf-id-col">
            <div class="pf-face-wrap" ${team ? `style="${GM.ui.clubVars(team.id)}"` : ''}>${GM.figure.stage(p)}</div>
            ${pager(state, p)}
            <div class="pf-name-block">
              <div class="pf-name-row">
                <h3>${esc(p.name)}</h3>
                ${jerseyNum !== '' ? `<span class="pf-num">${jerseyNum}</span>` : ''}
                ${heroTags(view)}
              </div>
              <p class="pf-sub">${GM.core.posLabel(p)} · ${esc(country)} · ${Math.floor(p.age)} years old</p>
              <div class="pf-hero-btns">
                ${actionsDropdown(view)}
                ${GM.ui.scoutButton(state, p)}
                ${GM.figure.controls()}
              </div>
            </div>
          </div>

          <div class="pf-meta-strip">
            <div class="pf-meta-cell">
              ${team ? `<button class="pf-club-btn" data-ctx-team="${team.id}" onclick="GM.actions.openTeamPage('${team.id}')">${GM.ui.crest(team.id)}<span><b>${esc(team.name)}</b><small>${esc(roleLabel)}</small></span></button>`
                : `<div><b>${prospect ? 'Draft Class' : 'Free Agent'}</b><small>${esc(roleLabel)}</small></div>`}
            </div>
            <div class="pf-meta-cell">
              <b>${esc(country)}</b>
              <small>${totalGp} career GP · ${esc(p.archetype)}</small>
            </div>
            <div class="pf-meta-cell">
              <b>$${market}M / yr</b>
              <small>${onRoster && team ? `$${p.salary}M · ${GM.core.plural(p.contractYears || 0, 'yr')} left` : 'No current contract'}</small>
            </div>
            <div class="pf-meta-cell pf-ability-cell">
              <div class="pf-rating-pair">
                <div><small>Overall</small><div>${ovr(rating)}</div></div>
                <div><small>Potential</small><div class="pf-pot-inline">${GM.ui.potential(p)}</div></div>
              </div>
            </div>
          </div>
        </header>
        <div class="player-page">${pageBody(p)}</div>
      </div>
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
        ['Country', ...players.map(p => nationLabel(p.nationality))],
        ['Contract', ...players.map(p => `$${p.salary}M, ${p.contractYears || 0} year${p.contractYears === 1 ? '' : 's'}`)],
        line('Overall', players.map(p => Math.round(p.overall))),
        ['Potential', ...players.map(p => GM.ui.potential(p))],
        ...Object.entries(ATTRIBUTES).map(([key, d]) => line(d.label, attrs.map(a => a[key]))),
        ...Object.entries(INTANGIBLES).map(([key, d]) => line(d.label, players.map(p => GM.core.intangiblesFor(p)[key])))
      ])}
    `, { key: `compare:${ids.join()}`, label: 'the comparison', draw: () => openCompareModal(ids) });
  }

  Object.assign(GM.ui, { knownRating, nationLabel, openPlayerModal, showPlayerTab, openCompareModal, setPlayerGear, pickTalk });
})(window.GM = window.GM || {});
