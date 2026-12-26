(function (GM) {
  'use strict';

  GM.views = GM.views || {};

  const PAGE = 28;

  const userGame = (state, games) => games.find(g => g.homeId === state.userTeamId || g.awayId === state.userTeamId);

  /** One game of the user's club. `no` is its number, in the season or in the series. */
  function tile(state, game, no, isNext) {
    const { getTeam } = GM.core;
    if (!game) return '';
    const home = game.homeId === state.userTeamId;
    const opp = getTeam(home ? game.awayId : game.homeId);
    const mine = home ? game.hScore : game.aScore;
    const theirs = home ? game.aScore : game.hScore;
    const won = mine > theirs;
    return `
      <button class="game ${game.played ? (won ? 'won' : 'lost') : ''} ${isNext ? 'next' : ''}" style="${GM.ui.clubVars(opp.id)}" onclick="GM.actions.openTeamPage('${opp.id}')" aria-label="Game ${no} ${home ? 'against' : 'at'} ${opp.name}">
        <small>${no}</small><b>${home ? 'vs' : 'at'} ${opp.short}</b>
        <span>${game.played ? `${won ? 'W' : 'L'} ${mine}-${theirs}` : isNext ? 'Next' : home ? 'Home' : 'Away'}</span>
      </button>`;
  }

  /** The user's playoff run, one block of tiles per series, with the next game at the end. */
  function playoffRun(state, match) {
    const played = GM.sim.userPlayoffGames(state);
    const rounds = [...new Set(played.map(g => g.round))];
    if (match?.series && !rounds.includes(state.playoffs.name)) rounds.push(state.playoffs.name);
    return rounds.map(name => {
      const games = played.filter(g => g.round === name);
      const next = match?.series && name === state.playoffs.name ? tile(state, match, games.length + 1, true) : '';
      return `<h4>${name}</h4><div class="season-grid">${games.map(g => tile(state, g, g.no)).join('')}${next}</div>`;
    }).join('') || GM.ui.empty('Your club is not in these playoffs.');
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
    const nextRound = match && !match.series && next ? next.round : 0;
    const playoffs = state.phaseIndex >= 4 && state.playoffs;
    const pages = Array.from({ length: Math.ceil(CBA.REG_GAMES / PAGE) }, (_, i) => [String(i), `Games ${i * PAGE + 1} to ${Math.min(CBA.REG_GAMES, (i + 1) * PAGE)}`]);
    if (playoffs) pages.push(['playoffs', 'Playoffs']);
    const auto = playoffs ? 'playoffs' : String(Math.min(pages.length - 1, Math.floor((state.gamesPlayed || 0) / PAGE)));
    const chosen = pages.some(([id]) => id === state.ui.calendarPage) ? state.ui.calendarPage : auto;
    const recent = [...schedule.map(r => userGame(state, r.games)).filter(g => g?.played), ...(playoffs ? GM.sim.userPlayoffGames(state) : [])].slice(-6).reverse();
    const idle = [4, 5].includes(state.phaseIndex) ? 'Your club has no game right now. Advance the day to follow the playoffs.' : state.phaseIndex === 6 ? 'Offseason. The draft, contracts and board review are open.' : 'No upcoming regular-season game on the book.';

    return page('Season Calendar', `${PHASES[state.phaseIndex]}, day ${state.dayOfYear}. The regular season is ${CBA.REG_GAMES} games.`,
      `<div class="tools">${match ? button('Coach Next Match', 'GM.actions.openMatch()', 'primary') : ''}${button(state.phaseIndex === 6 ? GM.sim.nextDraftStep(state) : 'Advance 1 Day', 'GM.actions.advanceDay()')}</div>${tabs('calendarPage', chosen, pages)}`, `
      <div class="split wide-left top">
        ${chosen === 'playoffs' ? card('Your playoff run', `<div class="stack">${playoffRun(state, match)}</div>`, '<button class="link" onclick="GM.actions.openCompTab(\'playoffs\')">Full bracket</button>') : card('Schedule', `<div class="season-grid">${schedule.slice(chosen * PAGE, (Number(chosen) + 1) * PAGE).map(r => tile(state, userGame(state, r.games), r.round, r.round === nextRound)).join('') || empty('No games on the book yet.')}</div>`)}
        <div class="stack">
          ${card('Next Fixture', match ? `
            <div class="fixture">${crest(match.awayId, 'lg')}<span>at</span>${crest(match.homeId, 'lg')}</div>
            <p class="text-slate-300">${getTeam(match.awayId).name} at ${getTeam(match.homeId).name}. ${match.homeId === state.userTeamId ? 'Home date' : 'Road date'}, ${match.series ? match.label : match.label.replace('Game', 'game')}.${match.series ? ` ${GM.sim.seriesLine(match.series)}.` : ''}</p>` : empty(idle))}
          ${card('Recent Results', recent.map(g => {
            const won = (g.homeId === state.userTeamId) === (g.hScore > g.aScore);
            return row(`${getTeam(g.awayId).short} at ${getTeam(g.homeId).short}`, `<b>${g.aScore}-${g.hScore}</b>${tag(won ? 'Win' : 'Loss', won ? 'good' : 'bad')}`);
          }).join('') || empty('No results logged yet. Advance a day to tip off.'))}
        </div>
      </div>`);
  };
})(window.GM = window.GM || {});
