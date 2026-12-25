(function (GM) {
  'use strict';

  GM.views = GM.views || {};

  function standingsTab(state) {
    const { card, table, clubCell, chipGLeague } = GM.ui;
    const list = [...state.teams].sort((a, b) => (b.w - a.w) || ((b.ptsFor - b.ptsAgainst) - (a.ptsFor - a.ptsAgainst)));
    const lead = list[0].w - list[0].l;
    const games = t => t.w + t.l;
    const per = (v, t) => (games(t) ? (v / games(t)).toFixed(1) : '0.0');
    return card('NBA Standings', table(['#', 'Team', 'W', 'L', 'Win %', 'Behind', 'Scored', 'Allowed', 'Diff', 'Affiliate'], list.map((t, i) => {
      const diff = games(t) ? (t.ptsFor - t.ptsAgainst) / games(t) : 0;
      return [
        i + 1,
        clubCell(t),
        `<b>${t.w}</b>`,
        t.l,
        games(t) ? (t.w / games(t)).toFixed(3).replace(/^0/, '') : '.000',
        lead > t.w - t.l ? ((lead - (t.w - t.l)) / 2).toFixed(1) : '–',
        per(t.ptsFor, t),
        per(t.ptsAgainst, t),
        `<span class="${diff > 0 ? 'text-emerald-300' : diff < 0 ? 'text-rose-300' : ''}">${diff > 0 ? '+' : ''}${diff.toFixed(1)}</span>`,
        `${chipGLeague(t)} <span class="text-slate-400">${t.gw}-${t.gl}</span>`
      ];
    }), '', list.map(t => (t.id === state.userTeamId ? 'class="mine"' : ''))));
  }

  /** One playoff series: both clubs with their wins, and the scores so far on hover. */
  function seriesCard(state, s, seeds) {
    const side = (id, wins, lost) => `<button class="${lost ? 'out' : ''} ${id === state.userTeamId ? 'mine' : ''}" onclick="GM.actions.openTeamPage('${id}')"><i>${seeds.indexOf(id) + 1 || ''}</i>${GM.ui.crest(id)}<span>${GM.core.getTeam(id).name.split(' ').pop()}</span><b>${wins}</b></button>`;
    const scores = (s.games || []).map((g, i) => `Game ${i + 1}: ${GM.core.getTeam(g.awayId).short} ${g.aScore}, ${GM.core.getTeam(g.homeId).short} ${g.hScore}`).join('\n');
    return `<div class="series" title="${scores}">${side(s.a, s.aw, s.winner === s.b)}${side(s.b, s.bw, s.winner === s.a)}</div>`;
  }

  /** The bracket as it stands. Before the playoffs it shows who would meet if the season ended today. */
  function bracketTab(state) {
    const { card } = GM.ui;
    const po = state.playoffs;
    const seeds = po?.seeds || GM.sim.seeding(state).map(t => t.id);
    const wait = n => Array.from({ length: n }, () => '<div class="series wait"><span>To be decided</span></div>').join('');
    const draw = list => list.map(s => seriesCard(state, s, seeds)).join('');
    const played = po ? [...(po.past || []).map(r => r.series), po.series] : [[[0, 7], [3, 4], [1, 6], [2, 5]].map(([a, b]) => ({ a: seeds[a], b: seeds[b], aw: 0, bw: 0, winner: null }))];
    const champion = po?.champion ? GM.core.getTeam(po.champion) : null;
    return card(po ? `${state.year} playoffs` : 'If the season ended today', `
      <div class="bracket">
        ${['Quarterfinals', 'Semifinals', 'NBA Finals'].map((name, i) => `<section><h4>${name}</h4><div>${played[i] ? draw(played[i]) : wait([4, 2, 1][i])}</div></section>`).join('')}
        <section><h4>Champion</h4><div>${champion ? `<button class="champion" style="${GM.ui.clubVars(champion.id)}" onclick="GM.actions.openTeamPage('${champion.id}')">${GM.ui.trophy()}<b>${champion.name}</b></button>` : `<div class="champion wait">${GM.ui.trophy()}</div>`}</div></section>
      </div>`, 'Best of seven. The better seed hosts games 1, 2, 5 and 7.');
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

  GM.views.competitions = function viewCompetitions() {
    const state = GM.core.getState();
    const bodies = { nba: standingsTab, playoffs: bracketTab, international: fibaTab, data: GM.tabs.teamData, leaders: GM.tabs.leagueLeaders, awards: GM.tabs.awards, history: GM.tabs.history };
    const tab = bodies[state.ui.compTab] ? state.ui.compTab : 'nba';
    return GM.ui.page('Competitions & FIBA', '', GM.ui.tabs('compTab', tab, [['nba', 'NBA Standings'], ['playoffs', 'Playoffs'], ['international', 'FIBA & U19'], ['data', 'Team Data'], ['leaders', 'League Leaders'], ['awards', 'Awards'], ['history', 'Records & History']]), bodies[tab](state));
  };
})(window.GM = window.GM || {});
