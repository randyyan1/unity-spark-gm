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
        games(t) ? (t.w / games(t)).toFixed(3) : '.000',
        i ? ((lead - (t.w - t.l)) / 2).toFixed(1) : '0',
        per(t.ptsFor, t),
        per(t.ptsAgainst, t),
        `<span class="${diff > 0 ? 'text-emerald-300' : diff < 0 ? 'text-rose-300' : ''}">${diff > 0 ? '+' : ''}${diff.toFixed(1)}</span>`,
        `${chipGLeague(t)} <span class="text-slate-400">${t.gw}-${t.gl}</span>`
      ];
    }), '', list.map(t => (t.id === state.userTeamId ? 'class="mine"' : ''))));
  }

  function fibaTab(state) {
    const { card, button, tag, row, empty } = GM.ui;
    return `
      <div class="split">
        ${GM.data.FIBA_TOURNAMENTS.map(tr => {
          const done = !!state.tournamentAwards[`${state.season}:${tr.id}`];
          return `<section class="card cup"><div class="card-body"><h3>${tr.name}</h3><p>Host: ${tr.host}. ${tr.id.includes('u19') ? 'U19' : 'Senior'} bracket.</p>${done ? tag('Completed', 'good') : button('Simulate', `GM.actions.simulateFIBA('${tr.id}')`, 'primary')}</div></section>`;
        }).join('')}
      </div>
      ${card('Tournament History', state.fibaHistory.map(h => row(`<b>${h.name}</b>`, `Gold ${h.gold}, silver ${h.silver}, bronze ${h.bronze}, MVP ${h.mvp}`)).join('') || empty('No tournaments simulated yet.'))}
    `;
  }

  GM.views.competitions = function viewCompetitions() {
    const state = GM.core.getState();
    const bodies = { nba: standingsTab, international: fibaTab, data: GM.tabs.teamData, leaders: GM.tabs.leagueLeaders, awards: GM.tabs.awards, history: GM.tabs.history };
    const tab = bodies[state.ui.compTab] ? state.ui.compTab : 'nba';
    return GM.ui.page('Competitions & FIBA', '', GM.ui.tabs('compTab', tab, [['nba', 'NBA Standings'], ['international', 'FIBA & U19'], ['data', 'Team Data'], ['leaders', 'League Leaders'], ['awards', 'Awards'], ['history', 'Records & History']]), bodies[tab](state));
  };
})(window.GM = window.GM || {});
