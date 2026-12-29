(function (GM) {
  'use strict';

  GM.views = GM.views || {};

  const isMine = (state, g) => g.homeId === state.userTeamId || g.awayId === state.userTeamId;

  /** When a game is, counted from today: every day has one game. */
  const when = days => (days === 0 ? 'Today' : days === 1 ? 'Tomorrow' : `In ${days} days`);

  /** One game on one line: when it is or how it ended, the other club, home or away. A game with a box score opens it. */
  function line(state, game, lead, tone = '') {
    const home = game.homeId === state.userTeamId;
    const opp = GM.core.getTeam(home ? game.awayId : game.homeId);
    return `
      <li><button class="date ${tone}" style="${GM.ui.clubVars(opp.id)}" onclick="${game.book ? `GM.actions.openBoxScore(${game.day})` : `GM.actions.openTeamPage('${opp.id}')`}">
        <b>${lead}</b>${GM.figure.markTag(opp.id)}<span>${opp.name}</span><em>${home ? 'Home' : 'Away'}</em>
      </button></li>`;
  }

  function result(state, game) {
    const home = game.homeId === state.userTeamId;
    const [mine, theirs] = home ? [game.hScore, game.aScore] : [game.aScore, game.hScore];
    const won = mine > theirs;
    return line(state, game, `<i>${won ? 'Won' : 'Lost'}</i> ${mine}-${theirs}`, won ? 'won' : 'lost');
  }

  const mark = text => `<li class="date-mark">${text}</li>`;
  const list = items => `<ol class="dates">${items.join('')}</ol>`;

  /** Today's game first, then the rest of the regular season with its two big dates. */
  function comingUp(state) {
    const match = GM.sim.nextUserMatch(state);
    if (!match) return '';
    if (match.series) return list([mark(`${match.label}. ${GM.sim.seriesLine(match.series)}.`), line(state, match, when(0), 'now')]);
    const played = state.gamesPlayed || 0;
    return list([
      ...state.schedule.filter(r => r.round > played).flatMap(r => {
        const game = r.games.find(g => isMine(state, g));
        const days = r.gameDay != null ? Math.max(0, r.gameDay - (state.dayOfYear || 1) - 1) : r.round - played - 1;
        return [
          game ? line(state, game, when(days), days ? '' : 'now') : '',
          r.round === GM.sim.DEADLINE_GAME ? mark('Trade deadline') : ''
        ];
      }),
      mark('Playoffs')
    ]);
  }

  /** The latest game first. Playoff games sit under the name of their round. */
  function results(state) {
    const season = (state.schedule || []).map(r => r.games.find(g => isMine(state, g))).filter(g => g?.played).reverse();
    const playoffs = state.phaseIndex >= 4 ? GM.sim.userPlayoffGames(state).reverse() : [];
    const rounds = [...new Set(playoffs.map(g => g.round))];
    const lines = [
      ...rounds.flatMap(name => [mark(name), ...playoffs.filter(g => g.round === name).map(g => result(state, g))]),
      rounds.length && season.length ? mark('Regular season') : '',
      ...season.map(g => result(state, g))
    ].filter(Boolean);
    return lines.length ? list(lines) : '';
  }

  GM.views.calendar = function viewCalendar() {
    const { page, button, card, empty } = GM.ui;
    const state = GM.core.getState();
    GM.sim.ensureSchedule(state);
    const summer = state.phaseIndex === 6;
    const bracket = state.phaseIndex >= 4 && state.playoffs ? '<button class="link" onclick="GM.actions.openCompTab(\'playoffs\')">Full bracket</button>' : '';

    return page('Season Calendar', '', `<div class="tools">${summer ? '' : button('Skip ahead', 'GM.actions.openQuickSimModal()')}</div>`, `
      <div class="split">
        ${card('Coming up', comingUp(state) || empty(summer ? 'The season is over.' : 'No game for your club right now.'), bracket)}
        ${card('Results', results(state) || empty('No games played yet.'))}
      </div>`);
  };
})(window.GM = window.GM || {});
