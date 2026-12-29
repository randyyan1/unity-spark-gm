(function (GM) {
  'use strict';

  GM.ui = GM.ui || {};

  // Two pop-ups at the turn of the year: how the season went, and whose contract runs out before the next one.

  function trophy() {
    return `<svg class="trophy" viewBox="0 0 120 150" aria-hidden="true">
      <defs><linearGradient id="trophy-gold" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#fff2b8"/><stop offset=".45" stop-color="#e9b93c"/><stop offset="1" stop-color="#8f5d10"/></linearGradient></defs>
      <g fill="url(#trophy-gold)">
        <circle cx="60" cy="34" r="30"/>
        <path d="M36 58Q60 78 84 58L74 116H46Z"/>
        <path d="M34 116H86L92 134H28Z"/>
      </g>
      <g fill="none" stroke="#7a4e0c" stroke-width="2.200" opacity=".7"><path d="M60 4V64M30 34H90M39 13Q54 34 39 55M81 13Q66 34 81 55"/></g>
      <rect x="22" y="134" width="76" height="12" rx="3" fill="#2b2320"/>
    </svg>`;
  }

  /** The user's playoff run in one sentence. */
  function runStory(state, team) {
    const po = state.playoffs;
    const mine = GM.sim.playoffRoundsSoFar(po).map(r => ({ name: r.name, s: r.series.filter(s => s.a === team.id || s.b === team.id).pop() })).filter(r => r.s);
    const last = mine[mine.length - 1];
    if (!last) return 'You missed the playoffs.';
    const top = last.s.a === team.id;
    const rival = GM.core.getTeam(top ? last.s.b : last.s.a);
    const score = top ? `${last.s.aw}-${last.s.bw}` : `${last.s.bw}-${last.s.aw}`;
    if (last.s.playIn) return `You lost to the ${rival.name} in the play-in, one step from the playoffs.`;
    if (po.champion === team.id) return `You beat the ${rival.name} ${score} in the Finals. The city will not sleep tonight.`;
    return `Your run ended in the ${last.name === 'NBA Finals' ? last.name : last.name.toLowerCase()}, ${score} against the ${rival.name}.`;
  }

  function openSeasonReview() {
    const state = GM.core.getState();
    const team = GM.core.getUserTeam();
    const champion = GM.core.getTeam(state.playoffs.champion);
    const won = champion.id === team.id;
    const { card, row, tag, button, playerCard, empty } = GM.ui;
    const { plural } = GM.core;
    const conf = GM.core.hasConferences(state) ? team.conf : '';
    const place = GM.sim.seeding(state, conf).findIndex(t => t.id === team.id) + 1;
    const line = s => `${s.pts.toFixed(1)} points a game`;
    const best = GM.core.getTeamPlayers(team.id, 'NBA').filter(p => p.gp >= 20).sort((a, b) => GM.sim.awardScore(state, b) - GM.sim.awardScore(state, a)).slice(0, 3);
    const honours = state.awards.filter(a => a.season === state.season && a.team === team.short && !/^Player of the Month|^All-Star/.test(a.label));
    const league = ['Finals MVP', 'Most Valuable Player', 'Defensive Player of the Year', 'Rookie of the Year', 'Executive of the Year']
      .map(label => state.awards.find(a => a.season === state.season && a.label === label)).filter(Boolean);
    const expiring = GM.sim.expiringPlayers(state).length;

    GM.ui.showModal(`
      <header class="review-hero" style="${GM.ui.clubVars(champion.id)}">
        <button onclick="GM.actions.closeModal()" class="close" aria-label="Close">✕</button>
        ${trophy()}
        <div>
          <h3>${won ? 'You are champions' : `${champion.name} are champions`}</h3>
          <p>${runStory(state, team)}</p>
        </div>
      </header>
      ${GM.ui.statBand([
        [`${team.w}-${team.l}`, 'Your record'],
        [GM.core.ordinal(place), conf ? `In the ${conf}ern Conference` : `Out of ${state.teams.length} clubs`],
        [`${state.fanApproval}%`, 'Fan approval'],
        [`${GM.core.computeTeamChemistry(team).chemistry}%`, 'Team chemistry']
      ])}
      <div class="split">
        ${card('Your best three', `<div class="versus-cards">${best.map(p => playerCard(p, { line: line(GM.sim.perGame(p)) })).join('')}</div>`)}
        ${card('What the board asked for', (state.board?.objectives || []).map(GM.ui.objectiveRow).join('') || empty('The board had no targets this season.'))}
        ${card('Season Hardware', honours.map(a => row(`<b>${a.name}</b>`, tag(a.label, 'good'))).join('') || empty('No awards this season.'))}
        ${card('Around the league', league.map(a => row(`<b>${a.name}</b> <small>${a.team}</small>`, tag(a.label, 'info'))).join(''))}
      </div>
      <p class="note">${expiring ? `${plural(expiring, 'contract')} at your club ${expiring === 1 ? 'runs' : 'run'} out this summer. Talk to the players you want to keep before the next season starts.` : 'Nobody at your club is out of contract this summer.'}</p>
      <div class="modal-foot">
        ${expiring ? button('See contracts', "GM.actions.closeModal(); GM.actions.setTab('foTab', 'contracts', 'frontoffice')") : ''}
        ${button('Start the summer', 'GM.actions.closeModal()', 'primary btn-big')}
      </div>
    `);
  }

  /** Lists who would leave if the next season started now. Returns false when nobody would. */
  function openExpiringReminder() {
    const state = GM.core.getState();
    const leaving = GM.sim.expiringPlayers(state);
    if (!leaving.length) return false;
    const { modalHead, table, ovr, playerCell, button } = GM.ui;
    GM.ui.showModal(`
      ${modalHead(`${GM.core.plural(leaving.length, 'player')} will leave when the new season starts`, 'Their contracts run out this summer. Sign the ones you want to keep, or let them go.')}
      ${table(['Rating', 'Player', 'Age', 'Salary', 'Asks for', ''], leaving.map(p => {
        const ask = GM.sim.contractDemand(p);
        return [ovr(GM.ui.knownRating(p)), playerCell(p, `${GM.core.posLabel(p)}, ${p.league === 'NBA' ? 'main roster' : 'G League'}`), Math.floor(p.age), `$${p.salary}M`, `$${ask.salary}M, ${GM.core.plural(ask.years, 'year')}`, button('Talk', `GM.actions.openContractTalks('${p.id}')`, 'primary')];
      }))}
      <div class="modal-foot">
        ${button('Not yet', 'GM.actions.closeModal()')}
        ${button('Let them go and start the season', 'GM.actions.startNextSeason()', 'danger')}
      </div>
    `);
    return true;
  }

  Object.assign(GM.ui, { trophy, openSeasonReview, openExpiringReminder });
})(window.GM = window.GM || {});
