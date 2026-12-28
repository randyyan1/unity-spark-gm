(function (GM) {
  'use strict';

  GM.ui = GM.ui || {};

  const HEADS = ['Player', 'MIN', 'PTS', 'REB', 'AST', 'STL', 'BLK', 'TO', 'FG', '3P', 'FT', 'PF'];
  const numbers = l => [l.min, `<b>${l.pts}</b>`, l.reb, l.ast, l.stl, l.blk, l.to, `${l.fgm}/${l.fga}`, `${l.tpm}/${l.tpa}`, `${l.ftm}/${l.fta}`, l.pf];

  function sideTable(team, text) {
    const lines = GM.sim.readSide(text);
    const sum = GM.sim.sideTotal(lines);
    const name = l => (GM.core.findPlayerById(l.id)
      ? `<button class="chip" onclick="GM.actions.openPlayerModal('${l.id}')">${l.name}</button>`
      : l.name);
    const cells = row => row.map(c => `<td>${c}</td>`).join('');
    return GM.ui.card(team.name, `
      <div class="table-wrap"><table class="table box-table">
        <thead><tr>${HEADS.map(h => `<th>${h}</th>`).join('')}</tr></thead>
        <tbody>${lines.map(l => `<tr>${cells([name(l), ...numbers(l)])}</tr>`).join('')}</tbody>
        <tfoot><tr>${cells(['Total', '', ...numbers(sum).slice(1)])}</tr></tfoot>
      </table></div>`);
  }

  /** Points by quarter, for games you coached. */
  function quarterTable(game, teams) {
    if (!game.book.q) return '';
    const [h, a] = game.book.q;
    const rows = teams.map(t => (t.id === game.homeId ? h : a));
    const head = h.map((_, i) => `<th>${i < 4 ? `Q${i + 1}` : `OT${i > 4 ? i - 3 : ''}`}</th>`).join('');
    return `<table class="table box-quarters"><thead><tr><th></th>${head}</tr></thead><tbody>${teams.map((t, i) => `<tr><td>${GM.core.nickname(t)}</td>${rows[i].map(n => `<td>${n}</td>`).join('')}</tr>`).join('')}</tbody></table>`;
  }

  function openBoxScore(day) {
    const state = GM.core.getState();
    const game = GM.sim.bookedGame(state, day);
    if (!game) return;
    const home = game.homeId === state.userTeamId;
    const us = GM.core.getTeam(home ? game.homeId : game.awayId);
    const them = GM.core.getTeam(home ? game.awayId : game.homeId);
    const [mine, theirs] = home ? [game.hScore, game.aScore] : [game.aScore, game.hScore];
    const { home: h, away: a } = game.book;
    GM.ui.showModal(`
      ${GM.ui.modalHead(`${GM.core.nickname(us)} ${mine}, ${GM.core.nickname(them)} ${theirs}`, `${home ? 'Home' : 'Away'}, day ${day}`)}
      ${quarterTable(game, [us, them])}
      ${sideTable(us, home ? h : a)}
      ${sideTable(them, home ? a : h)}
      <div class="modal-foot">${GM.ui.button(`Open ${GM.core.nickname(them)}`, `GM.actions.openTeamPage('${them.id}')`)}</div>
    `, { key: `box:${day}`, label: 'the box score', draw: () => openBoxScore(day) });
  }

  Object.assign(GM.ui, { openBoxScore });
})(window.GM = window.GM || {});
