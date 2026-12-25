(function (GM) {
  'use strict';

  GM.views = GM.views || {};

  const WIN = '#3987e5';
  const LOSS = '#e66767';
  const MUTED = '#94a3b8';

  function ordinal(n) {
    const tail = n % 100 >= 11 && n % 100 <= 13 ? 'th' : ['th', 'st', 'nd', 'rd'][n % 10] || 'th';
    return `${n}${tail}`;
  }

  function marginChart(state) {
    const rows = GM.sim.userResults(state).slice(-24);
    if (!rows.length) return GM.ui.empty('Play some games to see your results here.');
    const W = 640;
    const H = 200;
    const mid = 92;
    const max = Math.max(12, ...rows.map(r => Math.abs(r.margin)));
    const step = (W - 50) / rows.length;
    const bar = Math.min(18, step - 2);
    const bars = rows.map((r, i) => {
      const h = Math.max(3, (Math.abs(r.margin) / max) * 78);
      const x = 42 + i * step + (step - bar) / 2;
      const y = r.won ? mid - h : mid;
      const opp = GM.core.getTeam(r.oppId).short;
      return `<g class="hub-bar"><rect x="${42 + i * step}" y="8" width="${step}" height="170" fill="transparent"/><rect x="${x}" y="${y}" width="${bar}" height="${h}" rx="3" fill="${r.won ? WIN : LOSS}"/><title>Game ${r.round} ${r.home ? 'vs' : 'at'} ${opp}: ${r.forPts}-${r.agPts}, ${r.won ? 'won' : 'lost'} by ${Math.abs(r.margin)}</title></g>`;
    }).join('');
    return `
      <div class="flex gap-4 text-[11px] text-slate-300">
        <span class="flex items-center gap-1.5"><span class="w-2.5 h-2.5 rounded-sm" style="background:${WIN}"></span>Win</span>
        <span class="flex items-center gap-1.5"><span class="w-2.5 h-2.5 rounded-sm" style="background:${LOSS}"></span>Loss</span>
      </div>
      <svg viewBox="0 0 ${W} ${H}" class="w-full" role="img" aria-label="Points margin in the last ${rows.length} games">
        <line x1="40" x2="${W - 6}" y1="${mid}" y2="${mid}" stroke="#475569" stroke-width="1"/>
        <text x="34" y="18" text-anchor="end" font-size="11" fill="${MUTED}">+${max}</text>
        <text x="34" y="${mid + 4}" text-anchor="end" font-size="11" fill="${MUTED}">0</text>
        <text x="34" y="174" text-anchor="end" font-size="11" fill="${MUTED}">-${max}</text>
        ${bars}
        <text x="42" y="195" font-size="11" fill="${MUTED}">Game ${rows[0].round}</text>
        <text x="${W - 6}" y="195" text-anchor="end" font-size="11" fill="${MUTED}">Game ${rows[rows.length - 1].round}</text>
      </svg>
    `;
  }

  function scatter(rows, userId) {
    if (!rows.some(r => r.games)) return GM.ui.empty('The league map fills in after the first games.');
    const W = 640;
    const H = 330;
    const pad = 46;
    const span = values => {
      const lo = Math.min(...values);
      const hi = Math.max(...values);
      const room = Math.max(2, (hi - lo) * 0.18);
      return [lo - room, hi + room];
    };
    const [x0, x1] = span(rows.map(r => r.off));
    const [y0, y1] = span(rows.map(r => r.def));
    const X = v => pad + ((v - x0) / (x1 - x0)) * (W - pad - 16);
    const Y = v => 14 + ((v - y0) / (y1 - y0)) * (H - pad - 14);
    const avgOff = GM.core.avg(rows.map(r => r.off));
    const avgDef = GM.core.avg(rows.map(r => r.def));
    // Try each side of the dot until the label clears every dot and every label already placed.
    const spots = rows.map(r => ({ x: X(r.off), y: Y(r.def) }));
    const placed = [];
    const labelAt = (x, y) => {
      const options = [[26, 0], [-26, 0], [0, -17], [0, 19], [30, 15], [-30, 15], [30, -15], [-30, -15]].map(([dx, dy]) => ({ x: x + dx, y: y + dy }));
      const clear = o => spots.every(q => Math.abs(q.x - o.x) > 22 || Math.abs(q.y - o.y) > 12) && placed.every(q => Math.abs(q.x - o.x) > 32 || Math.abs(q.y - o.y) > 13);
      const spot = options.find(clear) || options[0];
      placed.push(spot);
      return spot;
    };
    const dots = rows.map(r => {
      const me = r.team.id === userId;
      const x = X(r.off);
      const y = Y(r.def);
      const at = labelAt(x, y);
      return `<g><circle cx="${x}" cy="${y}" r="${me ? 8 : 6}" fill="${me ? WIN : '#64748b'}" stroke="#101827" stroke-width="2"/><text x="${at.x}" y="${at.y + 4}" text-anchor="middle" font-size="12" font-weight="${me ? 700 : 500}" fill="${me ? '#ffffff' : '#cbd5e1'}">${r.team.short}</text><title>${r.team.name}: scores ${r.off.toFixed(1)}, allows ${r.def.toFixed(1)}</title></g>`;
    }).join('');
    return `
      <svg viewBox="0 0 ${W} ${H}" class="w-full" role="img" aria-label="Points scored and allowed per game for every club">
        <line x1="${X(avgOff)}" x2="${X(avgOff)}" y1="14" y2="${H - pad}" stroke="#334155"/>
        <line x1="${pad}" x2="${W - 16}" y1="${Y(avgDef)}" y2="${Y(avgDef)}" stroke="#334155"/>
        <text x="${W - 16}" y="24" text-anchor="end" font-size="11" fill="${MUTED}">Best: scores a lot, allows little</text>
        <text x="${pad}" y="${H - pad - 6}" font-size="11" fill="${MUTED}">Worst</text>
        ${dots}
        <text x="${(W + pad) / 2}" y="${H - 10}" text-anchor="middle" font-size="11" fill="${MUTED}">Points scored per game (league average ${avgOff.toFixed(1)})</text>
        <text transform="translate(14 ${(H - pad) / 2}) rotate(-90)" text-anchor="middle" font-size="11" fill="${MUTED}">Points allowed per game (${avgDef.toFixed(1)})</text>
      </svg>
    `;
  }

  function teamTab(state) {
    const { card, table, stat } = GM.ui;
    const rows = GM.sim.teamAnalytics(state);
    const me = rows.find(r => r.team.id === state.userTeamId);
    const rank = (fn, low) => ordinal(GM.sim.rankOf(rows, state.userTeamId, fn, low));
    const played = me.games > 0;
    return `
      <div class="grid grid-cols-2 lg:grid-cols-4 gap-3">
        ${stat(played ? me.off.toFixed(1) : '0', played ? `Points scored (${rank(r => r.off)})` : 'Points scored')}
        ${stat(played ? me.def.toFixed(1) : '0', played ? `Points allowed (${rank(r => r.def, true)})` : 'Points allowed')}
        ${stat(played ? `${me.net >= 0 ? '+' : ''}${me.net.toFixed(1)}` : '0', played ? `Net margin (${rank(r => r.net)})` : 'Net margin')}
        ${stat(me.close, 'Record in games within 5 points')}
      </div>
      <div class="grid grid-cols-1 xl:grid-cols-2 gap-4">
        ${card('Margin, recent games', marginChart(state))}
        ${card('League map', scatter(rows, state.userTeamId))}
      </div>
      ${card('Team comparison', table(['Club', 'Scored', 'Allowed', 'Net', 'Home', 'Away', 'Close games', 'Last 10', 'Top-8 rating', 'Average age'], [...rows].sort((a, b) => b.net - a.net).map(r => [
        `<span class="${r === me ? 'text-white font-bold' : ''}">${r.team.short}</span>`, r.off.toFixed(1), r.def.toFixed(1), `${r.net >= 0 ? '+' : ''}${r.net.toFixed(1)}`, r.home, r.away, r.close, r.last10, r.rating.toFixed(1), r.age.toFixed(1)
      ])))}
    `;
  }

  function opponentTab(state) {
    const { card, table, chipPlayer, button, row, empty } = GM.ui;
    const rep = GM.sim.opponentReport(state);
    if (!rep) return card('Next opponent', empty('Reports return when the next regular-season game is scheduled.'));
    const t = rep.opp.team;
    const plan = rep.plan;
    return `
      <div class="grid grid-cols-1 lg:grid-cols-2 gap-4">
        ${card(`${t.name} (${t.w}-${t.l})`, `
          ${row('<span class="text-slate-400">Setup</span>', `${t.tactics.offense}, ${t.tactics.defense}`)}
          ${row('<span class="text-slate-400">Strong at</span>', rep.strengths.map(s => s.label).join(' and '))}
          ${row('<span class="text-slate-400">Weak at</span>', rep.weaknesses.map(s => s.label).join(' and '))}
          ${row('<span class="text-slate-400">Last 10</span>', rep.opp.last10)}
          ${row('<span class="text-slate-400">This season against you</span>', rep.meetings.length ? rep.meetings.slice(-3).map(m => `${m.won ? 'W' : 'L'} ${m.forPts}-${m.agPts}`).join(', ') : 'Not played yet')}
          ${rep.injured.length ? row('<span class="text-slate-400">Injured</span>', rep.injured.map(p => p.name).join(', ')) : ''}
        `)}
        ${card('Suggested plan', `
          ${row('<span class="text-slate-400">Crash boards</span>', plan.crashBoards)}
          ${row('<span class="text-slate-400">Three-point volume</span>', plan.threeVolume)}
          ${row('<span class="text-slate-400">Defensive intensity</span>', plan.defIntensity)}
          ${rep.defense ? `<p class="text-xs text-slate-400">${rep.defense} would suit this matchup too. Your squad's familiarity with it matters, so change it yourself in Tactics.</p>` : ''}
          ${button('Use this plan', 'GM.actions.applyOpponentPlan()', 'primary')}
        `)}
      </div>
      ${card('Key players', table(['Player', 'Pos', 'Points', 'Rebounds', 'Assists', 'Role with the ball'], rep.keyMen.map(p => {
        const s = GM.sim.perGame(p);
        return [chipPlayer(p), p.pos, s.pts.toFixed(1), s.reb.toFixed(1), s.ast.toFixed(1), GM.data.ROLES_ON[GM.core.roleOf(t, p).on].label];
      })))}
    `;
  }

  function leadersTab(state) {
    const { card, chipPlayer, row } = GM.ui;
    const pool = state.players.filter(p => p.teamId && p.league === 'NBA' && (p.gp || 0) >= Math.max(1, state.gamesPlayed * 0.5));
    const list = (title, fn) => card(title, [...pool].sort((a, b) => fn(b) - fn(a)).slice(0, 6).map((p, i) => row(`<span class="text-slate-400 mr-2">${i + 1}</span>${chipPlayer(p)} <span class="text-slate-400">${GM.core.getTeam(p.teamId).short}</span>`, `<span class="font-bold text-white">${fn(p).toFixed(1)}</span>`)).join('') || GM.ui.empty('No games played yet.'));
    return `<div class="grid grid-cols-1 lg:grid-cols-3 gap-4">
      ${list('Points per game', p => GM.sim.perGame(p).pts)}
      ${list('Rebounds per game', p => GM.sim.perGame(p).reb)}
      ${list('Assists per game', p => GM.sim.perGame(p).ast)}
    </div>`;
  }

  GM.views.datahub = function viewDataHub() {
    const state = GM.core.getState();
    const tab = state.ui.hubTab || 'team';
    return GM.ui.page('Data Hub', `Prepared by ${GM.core.getUserTeam().staff.analyst.name}, data analyst.`, GM.ui.tabs('hubTab', tab, [['team', 'Team'], ['opponent', 'Next Opponent'], ['leaders', 'League Leaders']]), tab === 'opponent' ? opponentTab(state) : tab === 'leaders' ? leadersTab(state) : teamTab(state));
  };
})(window.GM = window.GM || {});
