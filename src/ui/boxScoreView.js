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

  const share = (made, tried) => (tried ? Math.round((made / tried) * 100) : 0);

  /** What the email after a game compares, and how big a gap in each counts as the same. Fewer turnovers are better. */
  const COMPARED = [
    { label: 'Shooting', of: t => share(t.fgm, t.fga), unit: '%', gap: 5 },
    { label: 'Threes', of: t => t.tpm, unit: '', gap: 3 },
    { label: 'Free throws', of: t => t.ftm, unit: '', gap: 6 },
    { label: 'Rebounds', of: t => t.reb, unit: '', gap: 6 },
    { label: 'Turnovers', of: t => t.to, unit: '', gap: 4, low: true }
  ];

  /** The email after a game: your best players, both teams side by side and who got hurt. All of it is read from the box score. */
  function gameSummary(state, item) {
    const game = item.season === state.season && GM.sim.bookedGame(state, item.day);
    if (!game) return '';
    const home = game.homeId === item.entityId;
    const [ours, theirs] = (home ? [game.book.home, game.book.away] : [game.book.away, game.book.home]).map(GM.sim.readSide);
    const [us, them] = [ours, theirs].map(GM.sim.sideTotal);
    const won = us.pts > them.pts;
    const rows = COMPARED.map(c => ({ ...c, us: c.of(us), them: c.of(them) }));
    const edge = r => ((r.us - r.them) / r.gap) * (r.low ? -1 : 1) * (won ? 1 : -1);
    const key = rows.reduce((best, r) => (edge(r) > edge(best) ? r : best));
    const worth = l => l.pts + l.reb * 0.8 + l.ast * 1.1;
    const best = [...ours].sort((a, b) => worth(b) - worth(a)).slice(0, 3);
    const who = l => {
      const p = GM.core.findPlayerById(l.id);
      return p ? GM.ui.playerCell(p) : l.name || 'Former player';
    };
    const hurt = (state.inbox || []).filter(m => m.category === 'injury' && m.season === item.season && m.day === item.day);
    const opp = GM.core.getTeam(home ? game.awayId : game.homeId);
    // What you asked for and what came of it, as it stood that night.
    const asked = (game.book.asked || []).map(([id, key, n, most, got]) => ({ id, key, got, want: { n, ...(most ? { most: true } : {}) } }));
    const targets = asked.length ? `
      <table class="table"><thead><tr><th>Stat targets</th><th>You asked</th><th>He had</th></tr></thead>
        <tbody>${asked.map(r => `<tr><td>${who(r)}</td><td>${GM.core.targetText({ [r.key]: r.want })}</td><td class="${GM.core.targetReached(r.want, r.got) ? 'good' : 'bad'}"><b>${r.got}</b></td></tr>`).join('')}</tbody></table>` : '';
    return `
      <div class="after-game">
        <table class="table"><thead><tr>${['Your best', 'PTS', 'REB', 'AST', 'FG'].map(h => `<th>${h}</th>`).join('')}</tr></thead>
          <tbody>${best.map(l => `<tr><td>${who(l)}</td><td><b>${l.pts}</b></td><td>${l.reb}</td><td>${l.ast}</td><td>${l.fgm}/${l.fga}</td></tr>`).join('')}</tbody></table>
        ${targets}
        <table class="table"><thead><tr><th></th><th>${GM.core.getTeam(item.entityId).short}</th><th>${opp.short}</th></tr></thead>
          <tbody>${rows.map(r => `<tr><td>${r.label}${r === key && edge(r) >= 1 ? ` ${GM.ui.tag('Decided it', won ? 'good' : 'bad')}` : ''}</td><td>${r.us}${r.unit}</td><td>${r.them}${r.unit}</td></tr>`).join('')}</tbody></table>
      </div>
      ${hurt.length ? `<p>${hurt.map(m => m.title).join(', ')}</p>` : ''}`;
  }

  Object.assign(GM.ui, { openBoxScore, gameSummary });
})(window.GM = window.GM || {});
