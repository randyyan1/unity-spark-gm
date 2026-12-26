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
          <p>${state.phaseIndex === 6 ? 'Run the draft, then sign, trade and extend before the next season starts.' : 'Advance the day to keep the season moving.'}</p>
          <div class="mu-actions"><button class="btn btn-big btn-primary" onclick="GM.actions.advanceDay()"><span>${state.phaseIndex === 6 ? GM.sim.nextDraftStep(state) : 'Advance 1 Day'}</span></button></div></div>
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
            ${star ? `<button class="mu-player" onclick="GM.actions.openPlayerModal('${star.id}')"><span class="mu-name">${star.name} ${ovr(GM.ui.knownRating(star))}</span>${starStats(state, star)}</button>` : ''}
          </div>
        </div>`;
    };
    return `
      <section class="mu">
        ${side(ut, 'left')}${side(opp, 'right')}
        <div class="mu-bar">
          <div><b>${next.label}${chance(state)}</b><span>${next.series ? `${GM.sim.seriesLine(next.series)}. ` : ''}${home ? 'At home' : 'On the road'}. Team rating ${topEight(ut.id).toFixed(0)} against ${topEight(opp.id).toFixed(0)}.</span></div>
          <div class="mu-actions">
            <button class="btn btn-big btn-primary" onclick="GM.actions.openMatch()"><span>Coach Next Match</span></button>
            <button class="btn btn-big btn-plain" onclick="GM.actions.advanceDay()"><span>Advance 1 Day</span></button>
          </div>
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
      ['10:30 AM', 'Practice', practice ? `Grade ${practice.grade}` : rest ? 'Rest day' : '<button class="link" onclick="GM.actions.leadPractice()">Lead</button> or <button class="link" onclick="GM.actions.simulatePractice()">simulate</button>', !!practice],
      ['12:30 PM', 'Film session', film ? `Grade ${film.grade}` : '<button class="link" onclick="GM.actions.leadFilm()">Lead</button> or <button class="link" onclick="GM.actions.simulateFilm()">simulate</button>', !!film],
      [day.press, 'Pregame interview', talked ? 'Done' : `<button class="link" onclick="GM.actions.openPressConference()">Take questions</button>`, talked],
      [day.air, 'On air, courtside', GM.data.INTERVIEWS.NETWORK],
      [day.tip, 'Tip-off', 'You coach it live'],
      [day.after, 'Press conference', 'And on air at the buzzer']
    ];
    return `<ol class="game-day">${steps.map(([at, what, more, done], i) => `<li class="${i === 4 ? 'tip' : ''} ${done ? 'done' : ''}"><time>${at}</time><b>${what}</b><span>${more}</span></li>`).join('')}</ol>`;
  }

  function news(state) {
    const items = (state.inbox || []).slice(0, 5);
    return GM.ui.card('Inbox', `<div class="mail-list">${items.map(m => `
      <button class="mail ${m.unread ? 'unread' : ''}" onclick="GM.actions.openInboxItem('${m.id}')">
        <b>${m.title || 'Update'}</b><span>${m.body || ''}</span>
      </button>`).join('') || GM.ui.empty('Nothing new.')}</div>`, '<button class="link" onclick="GM.actions.setNav(\'inbox\')">Open Inbox</button>');
  }

  function standings(state) {
    const conf = GM.core.hasConferences(state) ? GM.core.getUserTeam().conf : '';
    const rows = GM.sim.seeding(state, conf);
    return GM.ui.card(conf ? `${conf} standings` : 'Standings', GM.ui.table(['#', 'Club', 'W', 'L', 'Diff'], rows.map((t, i) => [
      i + 1,
      `<button class="person" onclick="GM.actions.openTeamPage('${t.id}')">${GM.ui.crest(t.id)}<span>${GM.core.nickname(t)}</span></button>`,
      t.w,
      t.l,
      GM.ui.margin(t)
    ]), '', rows.map((t, i) => `class="${t.id === state.userTeamId ? 'mine' : ''} ${conf && [5, 9].includes(i) ? 'cut' : ''}"`)), GM.ui.chipComp('NBA Standings', 'nba') + GM.ui.chipComp('FIBA', 'international'));
  }

  function squadWatch(players) {
    const { tag, row } = GM.ui;
    const items = [];
    players.forEach(p => {
      const heat = GM.core.takeoverOf(p);
      if (p.injury) items.push([p, tag(`${p.injury.name}, ${p.injury.daysLeft} days`, 'bad')]);
      else if (p.wantsOut) items.push([p, tag('Wants out', 'bad')]);
      else if (heat.active) items.push([p, tag(`Takeover: ${heat.name}`, 'info')]);
      else if (p.morale < 58) items.push([p, GM.ui.moodTag(p)]);
      else if (p.fitness < 66) items.push([p, tag(`Fitness ${Math.round(p.fitness)}`, 'warn')]);
    });
    return GM.ui.card('Squad watch', items.slice(0, 5).map(([p, mark]) => row(GM.ui.playerCell(p), mark)).join('') || GM.ui.empty('Everyone is fit and settled.'), '<button class="link" onclick="GM.actions.setNav(\'squad\')">Open Squad</button>');
  }

  function viewHome() {
    const { OWNER_ARCHETYPES, CBA } = GM.data;
    const { getState, getUserTeam, getTeamPlayers, getTeamPayroll, computeTeamChemistry } = GM.core;
    const { chipGLeague, chipPromise, card, row, tag, button, meter, statBand, empty } = GM.ui;

    const state = getState();
    const ut = getUserTeam();
    const owner = OWNER_ARCHETYPES[ut.ownerType] || OWNER_ARCHETYPES.balanced;
    const press = state.press && state.press.pending;
    const tools = button(press ? 'Press Room (media waiting)' : 'Press Room', 'GM.actions.openPressConference()', press ? 'primary' : 'plain');

    const players = getTeamPlayers(ut.id, 'NBA');
    const chem = computeTeamChemistry(ut, players);
    const payroll = getTeamPayroll(ut.id);
    const objectives = state.board?.objectives || [];

    return GM.ui.page('Home', `${ut.name}. ${owner.label}, prestige ${ut.prestige}. Affiliate: ${chipGLeague(ut)}`, tools, `
      <div class="split wide-left"><div class="stack">${matchup(state, ut)}${gameDay(state)}</div>${news(state)}</div>
      ${statBand([
        [(topEight(ut.id) + chem.courtOvrBonus).toFixed(1), `Effective overall (${chem.courtOvrBonus >= 0 ? '+' : ''}${chem.courtOvrBonus} from chemistry)`],
        [`${chem.chemistry}%`, `Chemistry (players develop ${chem.devSpeedMult}x)`, '', meter(chem.chemistry)],
        [`${ut.ownerPatience}%`, 'Owner patience and job security', '', meter(ut.ownerPatience)],
        [`${state.fanApproval}%`, 'Fan approval', '', meter(state.fanApproval)],
        [`$${payroll}M`, `Payroll, tax line $${CBA.LUXURY_TAX}M`, '', meter((payroll / CBA.LUXURY_TAX) * 100, payroll > CBA.LUXURY_TAX ? 'bg-rose-400' : 'bg-slate-300')],
        [GM.ui.money(ut.finances?.cash), `Cash, with $${GM.sim.getWageRoom ? GM.sim.getWageRoom(ut.id) : 0}M wage room`, '', '<button class="link" onclick="GM.actions.setFoTab(\'finance\'); GM.actions.setNav(\'frontoffice\')">Open Finances</button>']
      ])}
      <div class="split thirds">
        ${standings(state)}
        <div class="stack">
          ${card('Staff advice', GM.sim.backroomAdvice().slice(0, 3).map(t => row(`<b>${t.from}</b><div class="text-slate-300">${t.text}</div>`, button(t.label, t.call))).join('') || empty('Your staff have nothing to raise today.'))}
          ${squadWatch(players)}
        </div>
        <div class="stack">
          ${card('Board and promises', `
            ${objectives.map(GM.ui.objectiveRow).join('')}
            ${state.promises.filter(pr => pr.status === 'Active' || pr.season === state.season).slice(0, 3).map(pr => row(`${pr.title} <span class="text-slate-400">${pr.current} now</span>`, tag(pr.status, pr.status === 'Broken' ? 'bad' : pr.status === 'Fulfilled' ? 'good' : 'info'))).join('') || empty('No active promises.')}
          `, chipPromise('Open Promises'))}
          ${card('Fan buzz and mail', state.socials.slice(0, 3).map(s => row(`<b>${s.author}</b> <span class="text-slate-400">${s.handle || s.tag || ''}</span>${s.title ? `<div>${s.title}</div>` : ''}<div class="text-slate-300">${s.body}</div>`)).join('') || empty('Quiet out there.'), '<button class="link" onclick="GM.actions.setNav(\'socials\')">Open Socials</button>')}
        </div>
      </div>
    `);
  }

  GM.views.home = viewHome;
})(window.GM = window.GM || {});
