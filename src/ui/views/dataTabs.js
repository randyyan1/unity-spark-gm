(function (GM) {
  'use strict';

  // Tab bodies used by the main screens.
  GM.tabs = GM.tabs || {};

  const WIN = '#7fa3c4';
  const LOSS = '#c48484';
  const MUTED = '#969ba3';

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
      <div class="legend"><span><i style="background:${WIN}"></i>Win</span><span><i style="background:${LOSS}"></i>Loss</span></div>
      <svg viewBox="0 0 ${W} ${H}" class="chart" role="img" aria-label="Points margin in the last ${rows.length} games">
        <line x1="40" x2="${W - 6}" y1="${mid}" y2="${mid}" stroke="#5a5a61" stroke-width="1"/>
        <text x="34" y="18" text-anchor="end" font-size="14" fill="${MUTED}">+${max}</text>
        <text x="34" y="${mid + 4}" text-anchor="end" font-size="14" fill="${MUTED}">0</text>
        <text x="34" y="174" text-anchor="end" font-size="14" fill="${MUTED}">-${max}</text>
        ${bars}
        <text x="42" y="195" font-size="14" fill="${MUTED}">Game ${rows[0].round}</text>
        <text x="${W - 6}" y="195" text-anchor="end" font-size="14" fill="${MUTED}">Game ${rows[rows.length - 1].round}</text>
      </svg>
    `;
  }

  function scatter(rows, userId) {
    if (!rows.some(r => r.games)) return GM.ui.empty('The league map fills in after the first games.');
    const W = 640;
    const H = rows.length > 12 ? 440 : 330;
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
      return `<g><circle cx="${x}" cy="${y}" r="${me ? 8 : 6}" fill="${me ? WIN : '#7c7c84'}" stroke="var(--panel)" stroke-width="2"/><text x="${at.x}" y="${at.y + 4}" text-anchor="middle" font-size="14" font-weight="${me ? 700 : 500}" fill="${me ? '#ffffff' : '#cacac8'}">${r.team.short}</text><title>${r.team.name}: scores ${r.off.toFixed(1)}, allows ${r.def.toFixed(1)}</title></g>`;
    }).join('');
    return `
      <svg viewBox="0 0 ${W} ${H}" class="chart" role="img" aria-label="Points scored and allowed per game for every club">
        <line x1="${X(avgOff)}" x2="${X(avgOff)}" y1="14" y2="${H - pad}" stroke="#44444b"/>
        <line x1="${pad}" x2="${W - 16}" y1="${Y(avgDef)}" y2="${Y(avgDef)}" stroke="#44444b"/>
        <text x="${W - 16}" y="24" text-anchor="end" font-size="14" fill="${MUTED}">Best: scores a lot, allows little</text>
        <text x="${pad}" y="${H - pad - 6}" font-size="14" fill="${MUTED}">Worst</text>
        ${dots}
        <text x="${(W + pad) / 2}" y="${H - 10}" text-anchor="middle" font-size="14" fill="${MUTED}">Points scored per game (league average ${avgOff.toFixed(1)})</text>
        <text transform="translate(14 ${(H - pad) / 2}) rotate(-90)" text-anchor="middle" font-size="14" fill="${MUTED}">Points allowed per game (${avgDef.toFixed(1)})</text>
      </svg>
    `;
  }

  function teamTab(state) {
    const { card, table, statBand, clubCell, ovr } = GM.ui;
    const rows = GM.sim.teamAnalytics(state);
    const me = rows.find(r => r.team.id === state.userTeamId);
    const rank = (fn, low) => GM.core.ordinal(GM.sim.rankOf(rows, state.userTeamId, fn, low));
    const played = me.games > 0;
    const ranked = [...rows].sort((a, b) => b.net - a.net);
    return `
      ${statBand([
        [played ? me.off.toFixed(1) : '0', played ? `Points scored (${rank(r => r.off)})` : 'Points scored'],
        [played ? me.def.toFixed(1) : '0', played ? `Points allowed (${rank(r => r.def, true)})` : 'Points allowed'],
        [played ? `${me.net >= 0 ? '+' : ''}${me.net.toFixed(1)}` : '0', played ? `Net margin (${rank(r => r.net)})` : 'Net margin'],
        [me.close, 'Record in games within 5 points']
      ])}
      <div class="split">
        ${card('Margin, recent games', marginChart(state))}
        ${card('League map', scatter(rows, state.userTeamId))}
      </div>
      ${card('Team comparison', table(['Club', 'Scored', 'Allowed', 'Net', 'Home', 'Away', 'Close games', 'Last 10', 'Top-8 rating', 'Average age'], ranked.map(r => [
        clubCell(r.team), r.off.toFixed(1), r.def.toFixed(1), `<b>${GM.ui.signed(r.net)}</b>`, r.home, r.away, r.close, r.last10, ovr(r.rating), r.age.toFixed(1)
      ]), '', ranked.map(r => (r === me ? 'class="mine"' : ''))))}
    `;
  }

  function opponentTab(state) {
    const { card, table, playerCell, button, row, empty, playerCard } = GM.ui;
    const rep = GM.sim.opponentReport(state);
    if (!rep) return card('Next opponent', empty([4, 5].includes(state.phaseIndex) ? 'Your club has no game right now. The next report comes with your next game.' : 'The next report comes with the new schedule.'));
    const t = rep.opp.team;
    const plan = rep.plan;
    const pair = (label, value) => row(`<span class="text-slate-400">${label}</span>`, `<b>${value[0].toUpperCase()}${value.slice(1)}</b>`);
    return `
      <section class="versus" style="${GM.ui.clubVars(t.id)}">
        <div><h3>${t.name}</h3><p>${t.w}-${t.l} this season, ${rep.opp.last10} in the last 10</p></div>
        <div class="versus-cards">${rep.keyMen.slice(0, 3).map(p => playerCard(p, { rating: GM.ui.knownRating(p) })).join('')}</div>
      </section>
      <div class="split">
        ${card('Report', `
          ${pair('Setup', `${t.tactics.offense}, ${t.tactics.defense}`)}
          ${pair('Strong at', rep.strengths.map(s => s.label).join(' and '))}
          ${pair('Weak at', rep.weaknesses.map(s => s.label).join(' and '))}
          ${rep.next.series && !rep.next.series.playIn ? pair('This series', GM.sim.seriesLine(rep.next.series)) : ''}
          ${rep.next.series && !rep.next.series.playIn && rep.next.series.games?.length ? pair('Series games', rep.next.series.games.map((g, i) => {
            const [us, them] = g.homeId === state.userTeamId ? [g.hScore, g.aScore] : [g.aScore, g.hScore];
            return `G${i + 1} ${us > them ? 'W' : 'L'} ${us}-${them}`;
          }).join(', ')) : ''}
          ${pair(rep.next.isPlayoff ? 'Regular season against you' : 'This season against you', rep.meetings.length ? rep.meetings.slice(-3).map(m => `${m.won ? 'W' : 'L'} ${m.forPts}-${m.agPts}`).join(', ') : 'Not played yet')}
          ${rep.injured.length ? pair('Injured', rep.injured.map(p => p.name).join(', ')) : ''}
        `)}
        ${card('Suggested plan', `
          ${pair('Crash boards', plan.crashBoards)}
          ${pair('Three-point volume', plan.threeVolume)}
          ${pair('Defensive intensity', plan.defIntensity)}
          ${rep.defense ? `<p class="note">${rep.defense} would suit this matchup too. Your squad's familiarity with it matters, so change it yourself in Tactics.</p>` : ''}
          ${button('Use this plan', 'GM.actions.applyOpponentPlan()', 'primary')}
        `)}
      </div>
      ${card('Key players', table(['Player', 'Pos', 'Points', 'Rebounds', 'Assists', 'Play style'], rep.keyMen.map(p => {
        const s = GM.sim.perGame(p);
        return [playerCell(p), GM.core.posLabel(p), s.pts.toFixed(1), s.reb.toFixed(1), s.ast.toFixed(1), p.archetype];
      })))}
    `;
  }

  function leadersTab(state) {
    const { card, playerCard, row, chipPlayer } = GM.ui;
    const pool = state.players.filter(p => p.teamId && p.league === 'NBA' && (p.gp || 0) >= Math.max(1, state.gamesPlayed * 0.5));
    const list = (title, fn) => {
      const top = [...pool].sort((a, b) => fn(b) - fn(a)).slice(0, 6);
      if (!top.length) return card(title, GM.ui.empty('No games played yet.'));
      return card(title, `<div class="leader">${playerCard(top[0], { rating: GM.ui.knownRating(top[0]) })}<div><b>${fn(top[0]).toFixed(1)}</b><span>${GM.core.getTeam(top[0].teamId).name}</span></div></div>` +
        `<div>${top.slice(1).map((p, i) => row(`<span class="rank">${i + 2}</span>${chipPlayer(p)} <small>${GM.core.getTeam(p.teamId).short}</small>`, `<b class="fig">${fn(p).toFixed(1)}</b>`)).join('')}</div>`);
    };
    return `<div class="split thirds">
      ${list('Points per game', p => GM.sim.perGame(p).pts)}
      ${list('Rebounds per game', p => GM.sim.perGame(p).reb)}
      ${list('Assists per game', p => GM.sim.perGame(p).ast)}
    </div>`;
  }

  Object.assign(GM.tabs, { teamData: teamTab, nextOpponent: opponentTab, leagueLeaders: leadersTab });
})(window.GM = window.GM || {});
