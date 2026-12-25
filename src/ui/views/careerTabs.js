(function (GM) {
  'use strict';

  // Tab bodies used by the main screens.
  GM.tabs = GM.tabs || {};

  function profileTab(state) {
    const { card, button, row, meter, statBand, field, input, select, empty, attr } = GM.ui;
    const m = state.manager;
    const { MANAGER_ATTRS, MANAGER_BACKGROUNDS } = GM.data;
    const started = m.record.seasons > 0 || state.gamesPlayed > 0;
    return `
      ${statBand([
        [m.reputation, 'Reputation'],
        [`${m.record.w}-${m.record.l}`, 'Record, completed seasons'],
        [m.record.titles, 'Titles'],
        [m.points, 'Attribute points to spend']
      ])}
      <div class="split top">
        ${card(GM.core.escapeHtml(m.name), Object.entries(MANAGER_ATTRS).map(([key, a]) => `
          <div class="gauge">
            <span><b>${a.label}</b><small class="under">${a.effect}</small></span><span class="person">${attr(GM.core.traitRating(m.attrs[key]))}${m.points ? button('Improve', `GM.actions.spendManagerPoint('${key}')`, 'primary') : ''}</span>
            ${meter(GM.core.traitRating(m.attrs[key]))}
          </div>`).join(''), `<span>${MANAGER_BACKGROUNDS[m.background].label}</span>`)}
        <div class="stack">
          ${started ? '' : card('Set up your GM', `
            <div class="fields">
              ${field('Name', input('manager-name', m.name, 'type="text" maxlength="40"'))}
              ${field('Background', select(Object.entries(MANAGER_BACKGROUNDS).map(([id, b]) => [id, b.label]), m.background, '', 'id="manager-bg"'))}
            </div>
            ${button('Save profile', 'GM.actions.saveManager()', 'primary')}
            <p class="note">You can change this until the first game.</p>
          `)}
          ${card('Development', m.courseDays ? row('Executive course in progress', `${m.courseDays} day${m.courseDays === 1 ? '' : 's'} left`) : `<p class="note">A 40-day course earns 2 attribute points. The club pays $1M.</p>${button('Ask for a course', 'GM.actions.startManagerCourse()', 'primary')}`)}
          ${card('Honours', m.honours.map(h => row(h)).join('') || empty('None yet.'))}
        </div>
      </div>
    `;
  }

  function jobsTab(state) {
    const { card, row, button, tag, empty } = GM.ui;
    const { OWNER_ARCHETYPES } = GM.data;
    const team = GM.core.getUserTeam();
    return `
      <div class="split">
        ${card('Open jobs', state.openings.map(o => {
          const t = GM.core.getTeam(o.teamId);
          return row(GM.ui.clubCell(t, `${t.w}-${t.l}, ${OWNER_ARCHETYPES[t.ownerType].label}, prestige ${t.prestige}`), o.status === 'open' ? button('Apply', `GM.actions.openJobInterview('${t.id}')`, 'primary') : tag('Turned you down', 'bad'));
        }).join('') || empty('No vacancies right now. Struggling clubs change GM midseason and in the offseason.'))}
        ${card('Your job', `${row(GM.ui.clubCell(team), `Job security <b>${team.ownerPatience}%</b>`)}<div>${button('Resign', 'GM.actions.confirmResign()', 'danger')}</div>`)}
      </div>
      ${card('GM carousel', state.gmCarouselLog.slice(0, 12).map(l => row(l.text, `<small>${l.year}</small>`)).join(''))}
    `;
  }

  function awardsTab(state) {
    const { card, table, empty } = GM.ui;
    const bySeason = {};
    state.awards.forEach(a => { (bySeason[a.season] = bySeason[a.season] || []).push(a); });
    return Object.keys(bySeason).sort((a, b) => b - a).slice(0, 5).map(s => card(`${GM.core.seasonName(Number(s))} season`, table(['Award', 'Winner', 'Club', ''], bySeason[s].map(a => [`<b>${a.label}</b>`, a.playerId && GM.core.findPlayerById(a.playerId) ? GM.ui.playerCell(GM.core.findPlayerById(a.playerId)) : GM.core.escapeHtml(a.name), a.team, `<span class="text-slate-400">${a.detail}</span>`])))).join('') || card('Awards', empty('The first Player of the Month is named after 14 games.'));
  }

  function historyTab(state) {
    const { card, table, row, empty } = GM.ui;
    const records = Object.values(state.records);
    return `
      ${card('Your seasons', table(['Season', 'Club', 'Record', 'Champion', 'MVP'], state.seasonHistory.map(h => [GM.core.seasonName(h.season), h.team, `${h.w}-${h.l}`, h.champion, h.mvp]), 'A season is added here when the next one starts.'))}
      <div class="split">
        ${card('League records', records.map(r => row(`${r.label} <b class="fig">${r.value}</b>`, `${r.holder}, ${GM.core.seasonName(r.season)}`)).join('') || empty('Records start after the first regular season.'))}
        ${card('Hall of Fame', state.hallOfFame.map(h => row(`<b>${h.name}</b>`, `${h.team}, ${GM.core.seasonName(h.season)}`)).join('') || empty('Empty for now.'))}
      </div>
    `;
  }

  Object.assign(GM.tabs, { gmProfile: profileTab, jobCenter: jobsTab, awards: awardsTab, history: historyTab });
})(window.GM = window.GM || {});
