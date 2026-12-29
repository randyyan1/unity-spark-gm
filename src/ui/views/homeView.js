(function (GM) {
  'use strict';

  GM.views = GM.views || {};

  /** The eight best players. Empty places count as the fill-ins staff would sign. */
  const FILL_IN = 70;
  const topEight = teamId => GM.core.avg([...GM.core.getTeamPlayers(teamId, 'NBA').map(p => p.overall), ...Array(8).fill(FILL_IN)].sort((a, b) => b - a).slice(0, 8));
  const starOf = teamId => GM.core.getTeamPlayers(teamId, 'NBA').filter(p => !p.injury).sort((a, b) => b.overall - a.overall)[0];

  /** The three things a star does best, under his name. */
  function starStats(state, star) {
    // Chosen by standing, read in the usual order.
    const usual = ['pts', 'reb', 'ast', 'stl', 'blk', 'tpm'];
    const stats = GM.sim.bestStats(state, star).sort((a, b) => usual.indexOf(a.key) - usual.indexOf(b.key));
    if (!stats.length) return '';
    return `<span class="mu-stats" title="${stats[0].last ? 'Per game last season' : 'Per game, where he stands out most in the league'}">${stats.map(s => `<span><b>${s.value.toFixed(1)}</b> ${s.label}</span>`).join('')}</span>`;
  }

  /** Your chance in the next game, shown once the network has learned enough to beat the plain home-court average. */
  function chance(state) {
    const o = GM.neural.userOutlook(state);
    if (!o || o.source !== 'neural') return '';
    return `. <span title="Learned from ${o.games.toLocaleString('en-US')} league games">Win chance ${Math.round(o.win * 100)}%</span>`;
  }

  /** Next game as a split poster: your star on the left, theirs on the right. */
  function matchup(state, ut) {
    const { clubVars, ovr } = GM.ui;
    const next = GM.sim.nextUserMatch(state);
    if (!next) {
      return `
        <section class="mu mu-idle">
          <div class="mu-copy"><h3>${state.phaseIndex === 6 ? 'The offseason is open' : 'No game for you today'}</h3>
          <p>${state.phaseIndex === 6 ? 'Run the draft, then sign, trade and extend before the next season starts.' : 'The rest of the league plays on.'}</p>
          ${state.phaseIndex === 6 ? '' : GM.ui.button('Skip ahead', 'GM.actions.openQuickSimModal()', 'plain btn-big')}</div>
        </section>`;
    }
    const home = next.homeId === ut.id;
    const opp = GM.core.getTeam(home ? next.awayId : next.homeId);
    const side = (team, cls) => {
      const star = starOf(team.id);
      return `
        <div class="mu-side ${cls}" style="${clubVars(team.id)}">
          <span class="mu-ghost" aria-hidden="true">${team.short}</span>
          ${star ? `<div class="mu-star">${GM.figure.stage(star)}</div>` : ''}
          <div class="mu-team">
            <b>${GM.core.nickname(team)}</b>
            <span>${team.name.replace(GM.core.nickname(team), '').trim()}, ${team.w}-${team.l}</span>
            <div class="mu-rating" title="Team rating (top 8 rotation)"><small>OVR</small>${ovr(Math.round(topEight(team.id)))}</div>
            ${star ? `<button class="mu-player" onclick="GM.actions.openPlayerModal('${star.id}')"><span class="mu-name">${star.name} ${ovr(GM.ui.knownRating(star))}</span>${starStats(state, star)}</button>` : ''}
          </div>
        </div>`;
    };
    const series = next.series && !next.series.playIn ? next.series : null;
    const ourWins = series ? (series.a === ut.id ? series.aw : series.bw) : 0;
    const oppWins = series ? (series.a === ut.id ? series.bw : series.aw) : 0;
    const seriesBadge = series
      ? `<div class="mu-series-badge" aria-label="Playoff series score"><small>Series</small><span><b>${ourWins}</b><i>–</i><b>${oppWins}</b></span></div>`
      : '';
    const seriesGames = series && (series.games || []).length
      ? `<div class="mu-series-games">${series.games.map((g, i) => {
        const [us, them] = g.homeId === ut.id ? [g.hScore, g.aScore] : [g.aScore, g.hScore];
        const won = us > them;
        const text = `G${i + 1} ${won ? 'W' : 'L'} ${us}-${them}`;
        return g.book && g.day != null
          ? `<button class="mu-game ${won ? 'won' : 'lost'}" onclick="GM.actions.openBoxScore(${g.day})">${text}</button>`
          : `<span class="mu-game ${won ? 'won' : 'lost'}">${text}</span>`;
      }).join('')}</div>`
      : '';
    return `
      <section class="mu">
        ${side(ut, 'left')}${side(opp, 'right')}${seriesBadge}
        <div class="mu-bar">
          <div><b>${next.label}${chance(state)}</b><span>${next.series ? `${GM.sim.seriesLine(next.series)}. ` : ''}${home ? 'At home' : 'On the road'}. Team rating ${topEight(ut.id).toFixed(0)} against ${topEight(opp.id).toFixed(0)}.</span></div>
          ${seriesGames}
        </div>
      </section>`;
  }

  /** The day of the next game by the clock, with the interviews in their places. */
  function gameDay(state) {
    const day = GM.interviews.gameDay(state);
    if (!day) return '';
    const talked = GM.interviews.pregame(state).status !== 'open';
    const practice = GM.sim.practiceDone(state);
    const rest = !practice && GM.sim.practiceBar(state);
    const film = GM.sim.filmDone(state);
    const steps = [
      [day.practice, 'Practice', practice ? `Grade ${practice.grade}` : rest ? 'Rest day' : '<button class="link" onclick="GM.actions.leadPractice()">Lead</button> or <button class="link" onclick="GM.actions.simulatePractice()">simulate</button>', !!practice],
      [day.film, 'Film session', film ? `Grade ${film.grade}` : '<button class="link" onclick="GM.actions.leadFilm()">Lead</button> or <button class="link" onclick="GM.actions.simulateFilm()">simulate</button>', !!film],
      [day.press, 'Pregame interview', talked ? 'Done' : '<button class="link" onclick="GM.ui.openPressConference({ direct: true, pregame: true })">Attend</button> or <button class="link" onclick="GM.actions.delegatePress()">assistant</button>', talked],
      [day.air, 'On air, courtside', GM.data.INTERVIEWS.NETWORK],
      [day.tip, 'Tip-off', 'You coach it live'],
      [day.after, 'Press conference', 'And on air at the buzzer']
    ];
    return `<ol class="game-day">${steps.map(([at, what, more, done], i) => `<li class="${i === 4 ? 'tip' : ''} ${done ? 'done' : ''}"><time>${at}</time><b>${what}</b><span>${more}</span></li>`).join('')}</ol>`;
  }

  function pressTaskHtml(state) {
    const inv = GM.interviews.invitation(state);
    if (!inv) return '';
    const seats = inv.type !== 'general' ? GM.interviews.seatOptions(state, inv.type) : [];
    const wants = seats.length && GM.interviews.mediaWantsPlayer(state, inv.type);
    const cur = state.ui.pressSeatId !== undefined ? state.ui.pressSeatId : (wants ? seats[0].id : '');
    const opts = [['', 'Coach alone'], ...seats.map(o => [o.id, `${o.name}`])];
    return `<div class="press-task-row">
      <b>${inv.label}</b>
      ${seats.length ? GM.ui.select(opts, cur || '', "GM.actions.setTab('pressSeatId', this.value)", 'aria-label="Player for press conference"') : ''}
      ${GM.ui.button('Attend', 'GM.ui.openPressConference({ direct: true, pregame: ' + (inv.slot === 'pressPre') + ' })', 'primary')}
      ${GM.ui.button('Send Assistant', 'GM.actions.delegatePress()')}
    </div>`;
  }

  function summerHubHtml(state) {
    if (state.phaseIndex !== 6) return '';
    const expiring = GM.sim.expiringPlayers ? GM.sim.expiringPlayers(state).length : 0;
    const stage = state.draft?.stage || 'season';
    const ut = GM.core.getUserTeam();
    const room = GM.sim.getWageRoom ? GM.sim.getWageRoom(ut.id) : 0;
    const rosterCount = GM.core.getTeamPlayers(ut.id, 'NBA').length;
    const faCount = GM.core.getFreeAgents ? GM.core.getFreeAgents().length : 0;
    const draftLabel = stage === 'live' ? 'On Clock!' : stage === 'done' ? 'Done' : stage === 'combine' ? 'Combine' : 'Upcoming';
    const steps = [
      ['1. Contracts', expiring ? `${expiring} expiring` : 'All settled', expiring > 0, expiring === 0, "GM.actions.setTab('foTab','contracts','frontoffice')"],
      ['2. Lottery', stage === 'season' ? 'Run Lottery' : 'Done', stage === 'season', stage !== 'season', "GM.actions.setTab('draftTab','room','draft')"],
      ['3. Draft Night', draftLabel, stage === 'live' || stage === 'combine', stage === 'done', "GM.actions.setTab('draftTab','room','draft')"],
      ['4. Free Agency', `${faCount} FA • $${room}M • ${rosterCount}/15`, stage === 'done' && !expiring, false, "GM.actions.setTab('foTab','contracts','frontoffice')"],
      ['5. New Season', GM.core.seasonName(state.season + 1), stage === 'done' && !expiring, false, 'GM.actions.advanceDay()']
    ];
    return `<div class="summer-hub">${steps.map(([k, v, active, done, call]) =>
      `<button class="summer-step ${active ? 'active' : ''} ${done ? 'done' : ''}" onclick="${call}"><small>${k}</small><b>${v}</b></button>`
    ).join('')}</div>`;
  }

  function news(state) {
    const items = (state.inbox || []).slice(0, 4);
    return GM.ui.card('Inbox', `<div class="mail-list">${items.map(m => `
      <button class="mail ${m.unread ? 'unread' : ''}" onclick="GM.actions.openInboxItem('${m.id}')">
        <b>${m.title || 'Update'}</b><span>${m.body || ''}</span>
      </button>`).join('') || GM.ui.empty('Nothing new.')}</div>`, '<button class="link" onclick="GM.actions.setNav(\'inbox\')">Open Inbox</button>');
  }

  function standings(state) {
    const conf = GM.core.hasConferences(state) ? GM.core.getUserTeam().conf : '';
    const all = GM.sim.seeding(state, conf);
    const idx = Math.max(0, all.findIndex(t => t.id === state.userTeamId));
    const start = Math.max(0, Math.min(all.length - 7, idx - 3));
    const rows = all.slice(start, start + 7);
    return GM.ui.card(conf ? `${conf} standings` : 'Standings', GM.ui.table(['#', 'Club', 'W', 'L', 'Diff'], rows.map(t => [
      all.indexOf(t) + 1,
      `<button class="person" onclick="GM.actions.openTeamPage('${t.id}')">${GM.ui.crest(t.id)}<span>${GM.core.nickname(t)}</span></button>`,
      t.w,
      t.l,
      GM.ui.margin(t)
    ]), '', rows.map(t => `class="${t.id === state.userTeamId ? 'mine' : ''}"`)), GM.ui.chipComp('Full', 'nba'));
  }

  function squadWatch(players) {
    const { tag, row } = GM.ui;
    const items = [];
    players.forEach(p => {
      const heat = GM.core.takeoverOf(p);
      if (p.injury) items.push([p, tag(`${p.injury.name}, ${p.injury.daysLeft}d`, 'bad')]);
      else if (p.wantsOut) items.push([p, tag('Wants out', 'bad')]);
      else if (heat.active) items.push([p, tag(`Hot: ${heat.name}`, 'info')]);
      else if (p.morale < 58) items.push([p, GM.ui.moodTag(p)]);
      else if (p.fitness < 66) items.push([p, tag(`Fit ${Math.round(p.fitness)}`, 'warn')]);
    });
    return items.slice(0, 4).map(([p, mark]) => row(GM.ui.playerCell(p), mark)).join('') || GM.ui.empty('Everyone is fit and settled.');
  }

  function viewHome() {
    const { OWNER_ARCHETYPES } = GM.data;
    const { getState, getUserTeam, getTeamPlayers, getTeamPayroll, computeTeamChemistry } = GM.core;
    const { chipGLeague, chipPromise, card, row, tag, button, meter, statBand, empty, tabBar } = GM.ui;

    const state = getState();
    const ut = getUserTeam();
    const owner = OWNER_ARCHETYPES[ut.ownerType] || OWNER_ARCHETYPES.balanced;
    const players = getTeamPlayers(ut.id, 'NBA');
    const chem = computeTeamChemistry(ut, players);
    const payroll = getTeamPayroll(ut.id);
    const budget = ut.finances.wageBudget;
    const objectives = state.board?.objectives || [];
    const asked = objectives.find(o => o.metric === 'wins')?.target;
    const promises = state.promises.filter(pr => (pr.status === 'Active' || pr.season === state.season) && !(pr.kind === 'wins' && Math.abs(pr.target - asked) <= 1));
    const hTab = state.ui.homeTab || 'watch';
    const rightBody = hTab === 'board'
      ? `${objectives.map(GM.ui.objectiveRow).join('')}${promises.slice(0, 2).map(pr => row(`${pr.title}`, tag(pr.status, pr.status === 'Broken' ? 'bad' : pr.status === 'Fulfilled' ? 'good' : 'info'))).join('') || empty('No promises.')}`
      : hTab === 'fans'
        ? (GM.ui.fanGlimpse(state) || empty('Quiet out there.'))
        : squadWatch(players);

    const warRoomDesk = () => {
      const openOffers = (state.tradeOffers || []).filter(o => o.status === 'open').length;
      const onBlock = state.players.filter(p => p.teamId === ut.id && p.tradeListed).length;
      const targetCount = GM.targets?.list ? GM.targets.list(state).length : 0;
      const scoutingNow = (state.scouts || []).filter(s => s.targetId).length;
      const tokens = players.reduce((s, p) => s + (p.badgeTokens || 0), 0);
      const dirCount = Object.values(ut.tactics?.playerInstructions || {}).reduce((s, d) => s + Object.values(d || {}).filter(v => v && v !== 'balanced' && v !== 'standard').length, 0);
      const items = [
        ['Trade Machine', openOffers ? `${openOffers} open offer${openOffers === 1 ? '' : 's'}` : onBlock ? `${onBlock} on trade block` : 'Explore swaps & cap room', "GM.actions.setTab('foTab', 'trades', 'frontoffice')"],
        ['Target Recruiting', `${targetCount} target${targetCount === 1 ? '' : 's'} · ${scoutingNow} scouting`, "GM.actions.setTab('scoutTab', 'targets', 'scouting')"],
        ['Player Lab & Badges', tokens ? `${tokens} badge token${tokens === 1 ? '' : 's'} ready` : 'Weights, mentors & drills', "GM.actions.setTab('trainTab', 'players', 'training')"],
        ['Playbook & Directives', `${ut.tactics?.offense || 'Motion'} · ${dirCount} directive${dirCount === 1 ? '' : 's'}`, "GM.actions.setNav('tactics')"]
      ];
      return `<div class="war-desk">${items.map(([t, sub, call]) => `<button class="war-desk-tile" onclick="${call}"><small>${t}</small><b>${sub}</b></button>`).join('')}</div>`;
    };

    return GM.ui.page('Home', `${ut.name} • ${owner.label} • Affiliate: ${chipGLeague(ut)}`, '', `
      <div class="home-fm">
        ${summerHubHtml(state)}
        <div class="home-top">
          <div class="stack">${matchup(state, ut)}${pressTaskHtml(state)}${gameDay(state)}</div>
          ${news(state)}
        </div>
        ${warRoomDesk()}
        ${statBand([
          [(topEight(ut.id) + chem.courtOvrBonus).toFixed(1), `Eff. OVR (${chem.courtOvrBonus >= 0 ? '+' : ''}${chem.courtOvrBonus})`],
          [`${chem.chemistry}%`, `Chemistry (${chem.devSpeedMult}x dev)`, '', meter(chem.chemistry)],
          [`${state.fanApproval}%`, 'Fan approval', '', meter(state.fanApproval)],
          [`$${payroll}M`, `Cap / $${budget}M budget`, '', meter((payroll / budget) * 100, payroll > budget ? 'bg-rose-400' : 'bg-slate-300')],
          [GM.ui.money(ut.finances?.cash), `Room $${GM.sim.getWageRoom ? GM.sim.getWageRoom(ut.id) : 0}M`, '', '<button class="link" onclick="GM.actions.setFoTab(\'finance\'); GM.actions.setNav(\'frontoffice\')">Cap Sheet</button>']
        ])}
        <div class="home-bottom">
          ${standings(state)}
          ${card('Staff Advice & Tasks', GM.sim.backroomAdvice().slice(0, 4).map(t => row(`<b>${t.from}</b><div class="text-slate-300">${t.text}</div>`, button(t.label, t.call))).join('') || empty('Nothing urgent from your staff today.'))}
          ${card('Club Pulse', rightBody, tabBar(hTab, [['watch', 'Squad'], ['board', 'Board'], ['fans', 'Fans']], id => `GM.actions.setTab('homeTab', '${id}')`))}
        </div>
      </div>
    `);
  }

  GM.views.home = viewHome;
})(window.GM = window.GM || {});
