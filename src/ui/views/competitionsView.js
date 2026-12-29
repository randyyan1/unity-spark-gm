(function (GM) {
  'use strict';

  GM.views = GM.views || {};

  const NAMES = { East: 'Eastern Conference', West: 'Western Conference' };
  const games = t => t.w + t.l;
  const share = t => (games(t) ? (t.w / games(t)).toFixed(3).replace(/^0/, '') : '.000');
  const behind = (t, lead) => (lead.w - lead.l > t.w - t.l ? ((lead.w - lead.l - (t.w - t.l)) / 2).toFixed(1) : '–');

  /** A long word where there is room, a short one in a narrow window. */
  const either = (long, short) => `<span class="wide-only">${long}</span><span class="narrow-only">${short}</span>`;

  /** The city drops out where the window is narrow. */
  function clubName(t) {
    const nick = GM.core.nickname(t);
    return `<button class="person" onclick="GM.actions.openTeamPage('${t.id}')">${GM.ui.crest(t.id)}<span><span class="wide-only">${t.name.replace(nick, '').trim()} </span>${nick}</span></button>`;
  }

  /** The table everyone knows: one conference or division, with a line under the playoff and play-in places. */
  function shortTable(state, title, list, lines = {}) {
    const rows = list.map((t, i) => [i + 1, clubName(t), `<b>${t.w}</b>`, t.l, share(t), behind(t, list[0]), GM.ui.margin(t)]);
    const attrs = list.map((t, i) => `class="${t.id === state.userTeamId ? 'mine' : ''} ${lines[i + 1] ? 'cut' : ''}"`);
    return GM.ui.card(title, GM.ui.table(['#', 'Club', 'W', 'L', 'Win %', either('Behind', 'GB'), 'Diff'], rows, '', attrs));
  }

  function leagueTable(state) {
    const { card, table, clubCell, chipGLeague } = GM.ui;
    const list = GM.sim.seeding(state);
    const per = (v, t) => (games(t) ? (v / games(t)).toFixed(1) : '0.0');
    return card('NBA Standings', table(['#', 'Team', 'W', 'L', 'Win %', 'Behind', 'Scored', 'Allowed', 'Diff', 'Affiliate'], list.map((t, i) => [
      i + 1, clubCell(t), `<b>${t.w}</b>`, t.l, share(t), behind(t, list[0]), per(t.ptsFor, t), per(t.ptsAgainst, t), GM.ui.margin(t),
      `${chipGLeague(t)} <span class="text-slate-400">${t.gw}-${t.gl}</span>`
    ]), '', list.map(t => (t.id === state.userTeamId ? 'class="mine"' : ''))));
  }

  function standingsTab(state) {
    if (!GM.core.hasConferences(state)) {
      const missing = GM.core.missingClubs(state).length;
      return `${missing ? `<p class="note">The other ${missing} NBA clubs join before next season, with two conferences and a play-in. This season finishes with ${state.teams.length} clubs.</p>` : ''}${leagueTable(state)}`;
    }
    const by = state.ui.standingsBy || 'conference';
    const { CONFERENCES, divisionsOf } = GM.core;
    // The user's conference comes first.
    const confs = [...CONFERENCES].sort((a, b) => (b === GM.core.getUserTeam().conf) - (a === GM.core.getUserTeam().conf));
    const bodies = {
      conference: () => `
        <div class="split">${confs.map(conf => shortTable(state, NAMES[conf], GM.sim.seeding(state, conf), { 6: true, 10: true })).join('')}</div>
        <p class="note">The top six in each conference go straight to the playoffs. Places seven to ten meet in the play-in for the last two spots.</p>`,
      division: () => `<div class="split">${confs.map(conf => `<div class="stack">${divisionsOf(state, conf).map(div => shortTable(state, `${div} Division`, GM.sim.seeding(state, conf).filter(t => t.div === div))).join('')}</div>`).join('')}</div>`,
      league: () => leagueTable(state)
    };
    return `${GM.ui.tabs('standingsBy', bodies[by] ? by : 'conference', [['conference', 'Conference'], ['division', 'Division'], ['league', 'Whole league']])}${(bodies[by] || bodies.conference)()}`;
  }

  /** One playoff series: both clubs with their wins, and the scores so far on hover. */
  function seriesCard(state, s, seedOf) {
    const side = (id, score, lost) => `<button class="${lost ? 'out' : ''} ${id === state.userTeamId ? 'mine' : ''}" onclick="GM.actions.openTeamPage('${id}')"><i>${seedOf(id)}</i>${GM.ui.crest(id)}<span>${GM.core.nickname(GM.core.getTeam(id))}</span><b>${score}</b></button>`;
    const scores = (s.games || []).map((g, i) => `Game ${i + 1}: ${GM.core.getTeam(g.awayId).short} ${g.aScore}, ${GM.core.getTeam(g.homeId).short} ${g.hScore}`).join('\n');
    // A play-in is one game, so its score says more than a count of wins.
    const only = s.playIn && s.games?.[0];
    const wins = (id, n) => (s.playIn ? (only ? (only.homeId === id ? only.hScore : only.aScore) : '') : state.playoffs ? n : '');
    return `<div class="series" title="${scores}">${side(s.a, wins(s.a, s.aw), s.winner === s.b)}${side(s.b, wins(s.b, s.bw), s.winner === s.a)}</div>`;
  }

  const waiting = '<div class="series wait"><span>To be decided</span></div>';

  /** Two one-game rounds decide seeds seven and eight. */
  function playInCard(state, list, seedOf, started) {
    const labels = { seventh: 'For the No. 7 seed', alive: 'Loser goes home', eighth: 'For the No. 8 seed' };
    const rows = GM.core.CONFERENCES.map(conf => `
      <div class="play-in"><h4>${conf}</h4>${Object.keys(labels).map(kind => {
        const s = list.find(x => x.conf === conf && x.playIn === kind);
        return `<div><small>${labels[kind]}</small>${s ? seriesCard(state, s, seedOf) : waiting}</div>`;
      }).join('')}</div>`).join('');
    return GM.ui.card(started ? 'Play-in' : 'Play-in, if the season ended today', rows, 'One game each');
  }

  /** The bracket as it stands. Before the playoffs it shows who would meet if the season ended today. */
  function bracketTab(state) {
    const { card } = GM.ui;
    const po = state.playoffs;
    const coming = po ? null : GM.sim.projectedBracket(state);
    const names = (po ? po.names || ['', 'Quarterfinals', 'Semifinals', 'NBA Finals'] : coming.names).slice(1);
    const split = GM.core.hasConferences(state) && names.length === 4;
    const table = id => (split ? GM.sim.seeding(state, GM.core.getTeam(id).conf) : GM.sim.seeding(state)).findIndex(t => t.id === id) + 1;
    const seedOf = id => po?.seedNo?.[id] || (po && !split && po.seeds ? po.seeds.indexOf(id) + 1 : table(id)) || '';
    // Places in the conference before the play-in settled seeds seven and eight.
    const placeOf = id => table(id);
    const rounds = po ? GM.sim.playoffRoundsSoFar(po) : [{ name: names[0], series: coming.first }];
    const playIn = po ? rounds.find(r => r.series.some(s => s.playIn))?.series : coming.playIn;
    const played = name => rounds.find(r => r.name === name && !r.series.some(s => s.playIn))?.series;
    const first = played(names[0]);
    const size = 2 ** (names.length - 1);
    const champion = po?.champion ? GM.core.getTeam(po.champion) : null;
    const column = (name, i) => {
      const list = played(name);
      return `<section><h4>${name.replace('Conference', either('Conference', 'Conf.'))}</h4><div>${list ? list.map(s => seriesCard(state, s, seedOf)).join('') : Array.from({ length: size / 2 ** i }, () => waiting).join('')}</div></section>`;
    };
    return `
      ${split && playIn?.length ? playInCard(state, playIn, placeOf, !!po) : ''}
      ${card(po ? `${state.year} playoffs` : 'If the season ended today', `
      <div class="bracket ${split ? 'full' : ''}">
        ${split ? `<div class="sides" aria-hidden="true"><span>East</span><span>West</span></div>` : ''}
        ${names.map(column).join('')}
        <section><h4>Champion</h4><div>${champion ? `<button class="champion" style="${GM.ui.clubVars(champion.id)}" onclick="GM.actions.openTeamPage('${champion.id}')">${GM.ui.trophy()}<b><span class="wide-only">${champion.name.replace(GM.core.nickname(champion), '').trim()} </span>${GM.core.nickname(champion)}</b></button>` : `<div class="champion wait">${GM.ui.trophy()}</div>`}</div></section>
      </div>${!first && po ? '<p class="note">The play-in decides who fills the last places of the first round.</p>' : ''}`, 'Best of seven. The better seed hosts games 1, 2, 5 and 7.')}`;
  }

  function fibaTab(state) {
    const { card, button, tag, row, empty } = GM.ui;
    const list = GM.sim.tournamentsFor(state);
    const summer = state.phaseIndex === 6;
    return `
      <div class="split thirds">
        ${list.map(tr => `<section class="card cup"><div class="card-body"><h3>${tr.title}</h3><p>${tr.youth ? 'Players aged 19 or younger' : 'Senior national teams'}, ${tr.size} countries.</p>${tr.done ? tag('Played', 'good') : tr.open ? button('Play it out', `GM.actions.simulateFIBA('${tr.id}')`, 'primary') : tag(tr.year === state.year ? 'This summer, after the season' : `Summer of ${tr.year}`, 'slate')}</div></section>`).join('')}
      </div>
      ${summer ? '' : '<p class="note">National teams play in the summer. Your medalists come back in better spirits.</p>'}
      ${card('Tournament History', state.fibaHistory.map(h => row(`<b>${h.name}</b>`, `Gold ${h.gold}, silver ${h.silver}, bronze ${h.bronze}${h.mvp ? `, MVP ${h.mvp}` : ''}`)).join('') || empty('No tournaments played yet.'))}
    `;
  }

  function gleagueTab(state) {
    const { card, table, ovr, playerCell, button } = GM.ui;
    const esc = GM.core.escapeHtml;
    const userTeam = GM.core.getUserTeam();
    const myPlayers = GM.core.getTeamPlayers(userTeam.id);
    const assigned = myPlayers.filter(p => p.league === 'GLEAGUE');
    const assignable = myPlayers.filter(p => p.league !== 'GLEAGUE' && !p.injury).sort((a, b) => a.overall - b.overall);

    const affiliatePanel = card(`${esc(userTeam.gName)} · Affiliate Assignments`, `
      <div class="gl-assign-bar">
        <p class="note">Assign young or deep-bench players to <b>${esc(userTeam.gName)}</b> for heavy G League development reps, or recall them to the NBA anytime.</p>
        <div class="gl-assign-ctrl">
          <select id="gl-assign-pick">
            ${assignable.map(p => `<option value="${p.id}">${esc(p.name)} (${p.pos}, ${Math.round(p.overall)} OVR, age ${Math.floor(p.age)})</option>`).join('')}
          </select>
          <button class="btn small primary" onclick="const el=document.getElementById('gl-assign-pick'); if(el&&el.value) GM.actions.assignToGLeague(el.value)">Send to G League</button>
        </div>
      </div>
      ${assigned.length ? table(['OVR', 'Player', 'Pos', 'G League GP', 'Action'], assigned.map(p => [
        ovr(Math.round(p.overall)), playerCell(p), p.pos, p.farm?.gp || 0,
        button('Recall to NBA', `GM.actions.recallFromGLeague('${p.id}')`, 'primary')
      ])) : '<p class="note" style="margin-top:8px">No players currently assigned to your G League affiliate.</p>'}
    `);

    const teams = [...state.teams].sort((a, b) => (b.gw || 0) - (a.gw || 0) || (a.gl || 0) - (b.gl || 0));
    const stand = table(['#', 'Affiliate', 'Parent', 'W', 'L', 'Win%'], teams.map((t, i) => {
      const gp = (t.gw || 0) + (t.gl || 0);
      return [i + 1, `<b>${esc(t.gName)}</b>`, GM.ui.clubCell(t), t.gw || 0, t.gl || 0, gp ? (t.gw / gp).toFixed(3) : '.000'];
    }));
    const stars = state.players.filter(p => p.league === 'GLEAGUE' || (p.farm && p.farm.gp > 0))
      .sort((a, b) => ((b.farm?.pts || 0) / Math.max(1, b.farm?.gp || 1)) - ((a.farm?.pts || 0) / Math.max(1, a.farm?.gp || 1)) || b.overall - a.overall)
      .slice(0, 15);
    const leaders = table(['OVR', 'Player', 'GP', 'PPG', 'APG', 'Call-Up'], stars.map(p => {
      const f = p.farm || { gp: 0, pts: 0, reb: 0, ast: 0 };
      const g = Math.max(1, f.gp);
      const act = p.teamId === userTeam.id
        ? button('Recall', `GM.actions.recallFromGLeague('${p.id}')`)
        : (!p.teamId || p.league === 'GLEAGUE' ? button('Two-Way ($1.2M)', `GM.actions.callUpGLeaguePlayer('${p.id}')`, 'primary') : '');
      return [ovr(GM.ui.knownRating(p)), playerCell(p), f.gp, f.gp ? (f.pts / g).toFixed(1) : '0.0', f.gp ? (f.ast / g).toFixed(1) : '0.0', act];
    }), 'No G League stats recorded yet.');
    return `${affiliatePanel}<div class="split top" style="margin-top:14px">${card('G League Standings (50-Game Season)', stand)}${card('G League Standouts & Call-Ups', leaders)}</div>`;
  }

  function globalLeagueTab(state) {
    if (GM.sim.ensureGlobalLeague) GM.sim.ensureGlobalLeague(state);
    const { card, table, ovr, playerCell, button } = GM.ui;
    const clubs = [...(state.globalClubs || [])].sort((a, b) => b.w - a.w || (b.pf - b.pa) - (a.pf - a.pa));
    const stand = table(['#', 'Club', 'League', 'W', 'L', 'Diff'], clubs.map((c, i) => {
      const diff = (c.pf || 0) - (c.pa || 0);
      return [i + 1, `<b>${GM.core.escapeHtml(c.name)}</b> <small>${GM.ui.nationLabel ? GM.ui.nationLabel(c.country) : c.country}</small>`, c.conf, c.w || 0, c.l || 0, `${diff >= 0 ? '+' : ''}${diff}`];
    }));
    const stars = (state.worldProPlayers || []).filter(p => p.globalClubId)
      .sort((a, b) => ((b.globalStats?.pts || 0) / Math.max(1, b.globalStats?.gp || 1)) - ((a.globalStats?.pts || 0) / Math.max(1, a.globalStats?.gp || 1)) || b.overall - a.overall)
      .slice(0, 15);
    const leaders = table(['OVR', 'Player', 'Club', 'PPG', 'APG', 'FIBA Buyout'], stars.map(p => {
      const c = clubs.find(x => x.id === p.globalClubId);
      const gs = p.globalStats || { gp: 0, pts: 0, ast: 0 };
      const g = Math.max(1, gs.gp);
      const fee = GM.sim.buyoutFeeOf ? GM.sim.buyoutFeeOf(p) : 1.0;
      return [ovr(GM.ui.knownRating(p)), playerCell(p), c ? c.short : p.league, gs.gp ? (gs.pts / g).toFixed(1) : '0.0', gs.gp ? (gs.ast / g).toFixed(1) : '0.0', button(`Sign ($${fee}M)`, `GM.actions.signGlobalPlayer('${p.id}')`, 'primary')];
    }), 'Global Pro League tips off alongside the NBA season.');
    return `<div class="split top">${card('Global Pro League Standings (EuroLeague & NBL)', stand)}${card('Global Scoring Leaders & Buyouts', leaders)}</div>`;
  }

  GM.views.competitions = function viewCompetitions() {
    const state = GM.core.getState();
    const bodies = { nba: standingsTab, gleague: gleagueTab, global: globalLeagueTab, playoffs: bracketTab, international: fibaTab, data: GM.tabs.teamData, leaders: GM.tabs.leagueLeaders, awards: GM.tabs.awards, history: GM.tabs.history, expansion: GM.tabs.expansion };
    const tab = bodies[state.ui.compTab] ? state.ui.compTab : 'nba';
    const primary = [['nba', 'NBA'], ['playoffs', 'Playoffs'], ['gleague', 'G League'], ['global', 'Euro & NBL'], ['international', 'FIBA Summer'], ['expansion', 'Expansion']];
    const secondary = [['leaders', 'Leaders'], ['data', 'Team Analytics'], ['awards', 'Awards'], ['history', 'History']];
    const secBar = `<div class="comp-sec-tabs" role="tablist" aria-label="League stats and records">${secondary.map(([id, label]) => `<button role="tab" aria-selected="${tab === id}" onclick="GM.actions.setTab('compTab', '${id}')" class="comp-pill ${tab === id ? 'on' : ''}">${label}</button>`).join('')}</div>`;
    return GM.ui.page('Competitions & Leagues', '', secBar + GM.ui.tabs('compTab', tab, primary), bodies[tab](state));
  };
})(window.GM = window.GM || {});
