(function (GM) {
  'use strict';

  GM.views = GM.views || {};

  const topEight = teamId => GM.core.avg(GM.core.getTeamPlayers(teamId, 'NBA').map(p => p.overall).sort((a, b) => b - a).slice(0, 8));
  const starOf = teamId => GM.core.getTeamPlayers(teamId, 'NBA').filter(p => !p.injury).sort((a, b) => b.overall - a.overall)[0];

  /** Next game as a split poster: your star on the left, theirs on the right. */
  function matchup(state, ut) {
    const { clubVars, portrait, ovr } = GM.ui;
    const next = GM.sim.nextUserMatch(state);
    if (!next) {
      return `
        <section class="mu mu-idle">
          <div class="mu-copy"><h3>${state.phaseIndex === 6 ? 'The offseason is open' : 'No game for you today'}</h3>
          <p>${state.phaseIndex === 6 ? 'Run the draft, then sign, trade and extend before the next season starts.' : 'Advance the day to keep the season moving.'}</p>
          <div class="mu-actions"><button class="btn btn-big btn-primary" onclick="GM.actions.advanceDay()"><span>${state.phaseIndex === 6 ? GM.data.DRAFT_STAGES[state.draft.stage].next : 'Advance 1 Day'}</span></button></div></div>
        </section>`;
    }
    const home = next.homeId === ut.id;
    const opp = GM.core.getTeam(home ? next.awayId : next.homeId);
    const side = (team, cls) => {
      const star = starOf(team.id);
      return `
        <div class="mu-side ${cls}" style="${clubVars(team.id)}">
          <span class="mu-ghost" aria-hidden="true">${team.short}</span>
          ${star ? `<div class="mu-star">${portrait(star)}</div>` : ''}
          <div class="mu-team">
            <b>${team.name.split(' ').pop()}</b>
            <span>${team.name.split(' ').slice(0, -1).join(' ')}, ${team.w}-${team.l}</span>
            ${star ? `<button class="mu-player" onclick="GM.actions.openPlayerModal('${star.id}')">${star.name} ${ovr(GM.ui.knownRating(star))}</button>` : ''}
          </div>
        </div>`;
    };
    return `
      <section class="mu">
        ${side(ut, 'left')}${side(opp, 'right')}
        <div class="mu-bar">
          <div><b>${next.label}</b><span>${home ? 'At home' : 'On the road'}. Team rating ${topEight(ut.id).toFixed(0)} against ${topEight(opp.id).toFixed(0)}.</span></div>
          <div class="mu-actions">
            <button class="btn btn-big btn-primary" onclick="GM.actions.openMatch()"><span>Coach Next Match</span></button>
            <button class="btn btn-big btn-plain" onclick="GM.actions.advanceDay()"><span>Advance 1 Day</span></button>
          </div>
        </div>
      </section>`;
  }

  function news(state) {
    const items = (state.inbox || []).slice(0, 5);
    return GM.ui.card('Inbox', `<div class="mail-list">${items.map(m => `
      <button class="mail ${m.unread ? 'unread' : ''}" onclick="GM.actions.openInboxItem('${m.id}')">
        <b>${m.title || 'Update'}</b><span>${m.body || ''}</span>
      </button>`).join('') || GM.ui.empty('Nothing new.')}</div>`, '<button class="link" onclick="GM.actions.setNav(\'inbox\')">Open Inbox</button>');
  }

  function standings(state) {
    const rows = [...state.teams].sort((a, b) => (b.w - a.w) || ((b.ptsFor - b.ptsAgainst) - (a.ptsFor - a.ptsAgainst)));
    return GM.ui.card('Standings', GM.ui.table(['#', 'Club', 'W', 'L', 'Diff'], rows.map((t, i) => [
      i + 1,
      `<button class="person" onclick="GM.actions.openTeamPage('${t.id}')">${GM.ui.crest(t.id)}<span>${t.name.split(' ').pop()}</span></button>`,
      t.w,
      t.l,
      `${t.ptsFor - t.ptsAgainst > 0 ? '+' : ''}${t.ptsFor - t.ptsAgainst}`
    ]), '', rows.map(t => (t.id === state.userTeamId ? 'class="mine"' : ''))), GM.ui.chipComp('NBA Standings', 'nba') + GM.ui.chipComp('FIBA', 'international'));
  }

  function squadWatch(players) {
    const { chipPlayer, tag, row } = GM.ui;
    const items = [];
    players.forEach(p => {
      const heat = GM.core.takeoverOf(p);
      if (p.injury) items.push([p, tag(`${p.injury.name}, ${p.injury.daysLeft} days`, 'bad')]);
      else if (p.wantsOut) items.push([p, tag('Wants out', 'bad')]);
      else if (heat.active) items.push([p, tag(`Takeover: ${heat.name}`, 'info')]);
      else if (p.morale < 58) items.push([p, GM.ui.moodTag(p)]);
      else if (p.fitness < 66) items.push([p, tag(`Fitness ${Math.round(p.fitness)}`, 'warn')]);
    });
    return GM.ui.card('Squad watch', items.slice(0, 5).map(([p, mark]) => row(`<div class="person">${GM.ui.face(p)}<div>${chipPlayer(p)}</div></div>`, mark)).join('') || GM.ui.empty('Everyone is fit and settled.'), '<button class="link" onclick="GM.actions.setNav(\'squad\')">Open Squad</button>');
  }

  function viewHome() {
    const { OWNER_ARCHETYPES, CBA } = GM.data;
    const { getState, getUserTeam, getTeamPlayers, getTeamPayroll, computeTeamChemistry } = GM.core;
    const { chipGLeague, chipPromise, card, row, tag, button, meter, statBand, empty } = GM.ui;

    const state = getState();
    const sub = state.ui.homeSub || 'overview';
    const ut = getUserTeam();
    const owner = OWNER_ARCHETYPES[ut.ownerType] || OWNER_ARCHETYPES.balanced;
    const press = state.press && state.press.pending;
    const tools = `
      ${button(press ? 'Press Room (media waiting)' : 'Press Room', 'GM.actions.openPressConference()', press ? 'primary' : 'plain')}
      ${GM.ui.tabBar(sub, [['overview', 'Overview'], ['mail', 'Mail'], ['socials', 'Socials']], id => `GM.actions.setHomeSub('${id}')`)}`;
    const head = body => GM.ui.page(`${ut.name} Front Office`, `${owner.label}, prestige ${ut.prestige}. Affiliate: ${chipGLeague(ut)}`, tools, body);

    if (sub === 'mail' || sub === 'socials') {
      state.ui.socialFilter = sub === 'mail' ? 'mail' : 'fan';
      return head(GM.ui.socialFeed(state));
    }

    const players = getTeamPlayers(ut.id, 'NBA');
    const chem = computeTeamChemistry(ut, players);
    const payroll = getTeamPayroll(ut.id);
    const cash = ut.finances?.cash;
    const objectives = state.board?.objectives || [];

    return head(`
      <div class="split wide-left">${matchup(state, ut)}${news(state)}</div>
      ${statBand([
        [(topEight(ut.id) + chem.courtOvrBonus).toFixed(1), `Effective overall (${chem.courtOvrBonus >= 0 ? '+' : ''}${chem.courtOvrBonus} from chemistry)`],
        [`${chem.chemistry}%`, `Chemistry (players develop ${chem.devSpeedMult}x)`, '', meter(chem.chemistry)],
        [`${ut.ownerPatience}%`, 'Owner patience and job security', '', meter(ut.ownerPatience)],
        [`${state.fanApproval}%`, 'Fan approval', '', meter(state.fanApproval)],
        [`$${payroll}M`, `Payroll, tax line $${CBA.LUXURY_TAX}M`, '', meter((payroll / CBA.LUXURY_TAX) * 100, payroll > CBA.LUXURY_TAX ? 'bg-rose-400' : 'bg-slate-300')],
        [`$${cash == null ? 0 : cash}M`, `Cash, with $${GM.sim.getWageRoom ? GM.sim.getWageRoom(ut.id) : 0}M wage room`, '', '<button class="link" onclick="GM.actions.setFoTab(\'finance\'); GM.actions.setNav(\'frontoffice\')">Open Finances</button>']
      ])}
      <div class="split thirds">
        ${standings(state)}
        <div class="stack">
          ${card('Staff advice', GM.sim.backroomAdvice().slice(0, 3).map(t => row(`<b>${t.from}</b><div class="text-slate-300">${t.text}</div>`, button(t.label, t.call))).join('') || empty('Your staff have nothing to raise today.'))}
          ${squadWatch(players)}
        </div>
        <div class="stack">
          ${card('Board and promises', `
            ${objectives.map(o => row(o.title, tag(`Target ${o.target}`))).join('')}
            ${state.promises.slice(0, 3).map(pr => row(`${pr.title} <span class="text-slate-400">${pr.current} of ${pr.target}</span>`, tag(pr.status, pr.status === 'Broken' ? 'bad' : pr.status === 'Fulfilled' ? 'good' : 'info'))).join('') || empty('No active promises.')}
          `, chipPromise('Open Promises'))}
          ${card('Fan buzz and mail', state.socials.slice(0, 3).map(s => row(`<b>${s.author}</b> <span class="text-slate-400">${s.handle || s.tag || ''}</span><div class="text-slate-300">${s.body}</div>`)).join('') || empty('Quiet out there.'), '<button class="link" onclick="GM.actions.setNav(\'socials\')">Open Socials</button>')}
        </div>
      </div>
    `);
  }

  GM.views.home = viewHome;
})(window.GM = window.GM || {});
