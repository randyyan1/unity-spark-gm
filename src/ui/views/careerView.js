(function (GM) {
  'use strict';

  GM.views = GM.views || {};

  function profileTab(state) {
    const { card, button, row, meter, stat, field, input, select, empty } = GM.ui;
    const m = state.manager;
    const { MANAGER_ATTRS, MANAGER_BACKGROUNDS } = GM.data;
    const started = m.record.seasons > 0 || state.gamesPlayed > 0;
    return `
      <div class="grid grid-cols-2 lg:grid-cols-4 gap-3">
        ${stat(m.reputation, 'Reputation', 'text-amber-300')}
        ${stat(`${m.record.w}-${m.record.l}`, 'Record, completed seasons')}
        ${stat(m.record.titles, 'Titles', 'text-emerald-300')}
        ${stat(m.points, 'Attribute points to spend', 'text-sky-300')}
      </div>
      <div class="grid grid-cols-1 lg:grid-cols-2 gap-4">
        ${card(GM.core.escapeHtml(m.name), Object.entries(MANAGER_ATTRS).map(([key, a]) => `
          <div class="space-y-1 text-xs">
            <div class="flex items-center justify-between gap-2"><span><span class="font-semibold text-white">${a.label}</span> <span class="text-slate-400">${a.effect}</span></span><span class="flex items-center gap-2"><span class="font-bold">${m.attrs[key]}</span>${m.points ? button('+1', `GM.actions.spendManagerPoint('${key}')`, 'primary') : ''}</span></div>
            ${meter(m.attrs[key] * 5)}
          </div>`).join(''), `<span class="text-xs text-slate-400">${MANAGER_BACKGROUNDS[m.background].label}</span>`)}
        <div class="space-y-4">
          ${started ? '' : card('Set up your GM', `
            <div class="grid grid-cols-2 gap-3">
              ${field('Name', input('manager-name', m.name, 'type="text" maxlength="40"'))}
              ${field('Background', select(Object.entries(MANAGER_BACKGROUNDS).map(([id, b]) => [id, b.label]), m.background, '', 'id="manager-bg"'))}
            </div>
            ${button('Save profile', 'GM.actions.saveManager()', 'primary')}
            <p class="text-xs text-slate-400">You can change this until the first game.</p>
          `)}
          ${card('Development', m.courseDays ? row('Executive course in progress', `${m.courseDays} day(s) left`) : `<p class="text-xs text-slate-400">A 40-day course earns 2 attribute points. The club pays $1M.</p>${button('Ask for a course', 'GM.actions.startManagerCourse()', 'primary')}`)}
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
      <div class="grid grid-cols-1 lg:grid-cols-2 gap-4">
        ${card('Open jobs', state.openings.map(o => {
          const t = GM.core.getTeam(o.teamId);
          return row(`<span class="font-bold text-white">${t.name}</span> <span class="text-slate-400">${t.w}-${t.l}, ${OWNER_ARCHETYPES[t.ownerType].label}, prestige ${t.prestige}</span>`, o.status === 'open' ? button('Apply', `GM.actions.openJobInterview('${t.id}')`, 'primary') : tag('Turned you down', 'bad'));
        }).join('') || empty('No vacancies right now. Struggling clubs change GM midseason and in the offseason.'))}
        ${card('Your job', `${row(`<span class="font-bold text-white">${team.name}</span>`, `Job security ${team.ownerPatience}%`)}${button('Resign', 'GM.actions.confirmResign()', 'danger')}`)}
      </div>
      ${card('GM carousel', state.gmCarouselLog.slice(0, 12).map(l => row(l.text, `<span class="text-slate-400">${l.year}</span>`)).join(''))}
    `;
  }

  function awardsTab(state) {
    const { card, table, empty } = GM.ui;
    const bySeason = {};
    state.awards.forEach(a => { (bySeason[a.season] = bySeason[a.season] || []).push(a); });
    return Object.keys(bySeason).sort((a, b) => b - a).slice(0, 5).map(s => card(`Season ${s}`, table(['Award', 'Winner', 'Club', ''], bySeason[s].map(a => [a.label, a.playerId && GM.core.findPlayerById(a.playerId) ? GM.ui.chipPlayer(GM.core.findPlayerById(a.playerId)) : GM.core.escapeHtml(a.name), a.team, `<span class="text-slate-400">${a.detail}</span>`])))).join('') || card('Awards', empty('The first Player of the Month is named after 14 games.'));
  }

  function historyTab(state) {
    const { card, table, row, empty } = GM.ui;
    const records = Object.values(state.records);
    return `
      ${card('Your seasons', table(['Season', 'Club', 'Record', 'Champion', 'MVP'], state.seasonHistory.map(h => [h.season, h.team, `${h.w}-${h.l}`, h.champion, h.mvp]), 'Finish a season to start your history.'))}
      <div class="grid grid-cols-1 lg:grid-cols-2 gap-4">
        ${card('League records', records.map(r => row(`<span class="text-slate-400">${r.label}</span> <span class="font-bold text-white">${r.value}</span>`, `${r.holder}, season ${r.season}`)).join('') || empty('Records start after the first regular season.'))}
        ${card('Hall of Fame', state.hallOfFame.map(h => row(`<span class="font-bold text-white">${h.name}</span>`, `${h.team}, season ${h.season}`)).join('') || empty('Empty for now.'))}
      </div>
    `;
  }

  GM.views.career = function viewCareer() {
    const state = GM.core.getState();
    const tab = state.ui.careerTab || 'profile';
    const body = tab === 'jobs' ? jobsTab(state) : tab === 'awards' ? awardsTab(state) : tab === 'history' ? historyTab(state) : profileTab(state);
    return GM.ui.page('Career', 'Your GM profile, the job market and league history.', GM.ui.tabs('careerTab', tab, [['profile', 'Profile'], ['jobs', 'Job Center'], ['awards', 'Awards'], ['history', 'History']]), body);
  };
})(window.GM = window.GM || {});
