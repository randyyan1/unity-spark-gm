(function (GM) {
  'use strict';

  GM.views = GM.views || {};

  const PAGE = 28;

  function tile(state, round, nextRound) {
    const { getTeam } = GM.core;
    const game = round.games.find(g => g.homeId === state.userTeamId || g.awayId === state.userTeamId);
    if (!game) return '';
    const home = game.homeId === state.userTeamId;
    const opp = getTeam(home ? game.awayId : game.homeId);
    const mine = home ? game.hScore : game.aScore;
    const theirs = home ? game.aScore : game.hScore;
    const won = mine > theirs;
    return `
      <button class="game ${game.played ? (won ? 'won' : 'lost') : ''} ${round.round === nextRound ? 'next' : ''}" style="${GM.ui.clubVars(opp.id)}" onclick="GM.actions.openTeamPage('${opp.id}')" aria-label="Game ${round.round} ${home ? 'against' : 'at'} ${opp.name}">
        <small>${round.round}</small><b>${home ? 'vs' : 'at'} ${opp.short}</b>
        <span>${game.played ? `${won ? 'W' : 'L'} ${mine}-${theirs}` : round.round === nextRound ? 'Next' : home ? 'Home' : 'Away'}</span>
      </button>`;
  }

  GM.views.calendar = function viewCalendar() {
    const { PHASES, CBA } = GM.data;
    const { getState, getTeam } = GM.core;
    const { page, button, card, crest, row, empty, tabs, tag } = GM.ui;
    const state = getState();
    GM.sim.ensureSchedule(state);
    const match = GM.sim.nextUserMatch(state);
    const next = GM.sim.nextUserFixture(state);
    const schedule = state.schedule || [];
    const nextRound = match && next ? next.round : 0;
    const pages = Array.from({ length: Math.ceil(CBA.REG_GAMES / PAGE) }, (_, i) => [String(i), `Games ${i * PAGE + 1} to ${Math.min(CBA.REG_GAMES, (i + 1) * PAGE)}`]);
    const auto = String(Math.min(pages.length - 1, Math.floor((state.gamesPlayed || 0) / PAGE)));
    const chosen = pages.some(([id]) => id === state.ui.calendarPage) ? state.ui.calendarPage : auto;
    const recent = schedule.filter(r => r.games.some(g => g.played)).slice(-6).reverse();
    const idle = state.phaseIndex === 5 ? 'Coach your playoff game, or advance the day to sim it.' : state.phaseIndex === 6 ? 'Offseason. The draft, contracts and board review are open.' : 'No upcoming regular-season game on the book.';

    return page('Season Calendar', `${PHASES[state.phaseIndex]}, day ${state.dayOfYear}. The regular season is ${CBA.REG_GAMES} games.`,
      `<div class="tools">${match ? button('Coach Next Match', 'GM.actions.openMatch()', 'primary') : ''}${button(state.phaseIndex === 6 ? GM.data.DRAFT_STAGES[state.draft.stage].next : 'Advance 1 Day', 'GM.actions.advanceDay()')}</div>${tabs('calendarPage', chosen, pages)}`, `
      <div class="split wide-left top">
        ${card('Schedule', `<div class="season-grid">${schedule.slice(chosen * PAGE, (Number(chosen) + 1) * PAGE).map(r => tile(state, r, nextRound)).join('') || empty('No games on the book yet.')}</div>`)}
        <div class="stack">
          ${card('Next Fixture', match ? `
            <div class="fixture">${crest(match.awayId, 'lg')}<span>at</span>${crest(match.homeId, 'lg')}</div>
            <p class="text-slate-300">${getTeam(match.awayId).name} at ${getTeam(match.homeId).name}. ${match.homeId === state.userTeamId ? 'Home date' : 'Road date'}, ${match.label.replace('Game', 'game')}.</p>` : empty(idle))}
          ${card('Recent Results', recent.map(round => {
            const g = round.games.find(x => x.homeId === state.userTeamId || x.awayId === state.userTeamId);
            if (!g) return '';
            const won = (g.homeId === state.userTeamId) === (g.hScore > g.aScore);
            return row(`${getTeam(g.awayId).short} at ${getTeam(g.homeId).short}`, `<b>${g.aScore}-${g.hScore}</b>${tag(won ? 'Win' : 'Loss', won ? 'good' : 'bad')}`);
          }).join('') || empty('No results logged yet. Advance a day to tip off.'))}
        </div>
      </div>`);
  };
})(window.GM = window.GM || {});
