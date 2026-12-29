(function (GM) {
  'use strict';

  GM.ui = GM.ui || {};
  GM.actions = GM.actions || {};

  // One button moves the game on. It names what is next on the schedule and leads here, where you play it or simulate it.

  let chosen = '';

  const rivalOf = (state, game) => GM.core.getTeam(game.homeId === state.userTeamId ? game.awayId : game.homeId);

  /** Compact daily club briefing: tired starters, open player concerns, trade offers, and training focus. */
  function dailyBriefing(state) {
    const ut = GM.core.getUserTeam && GM.core.getUserTeam();
    if (!ut) return '';
    const items = [];
    const roster = GM.core.getTeamPlayers(ut.id).filter(p => p.league === 'NBA' && !p.injury);
    const tired = roster.filter(p => (p.fitness ?? 92) < 78).sort((a, b) => (a.fitness ?? 92) - (b.fitness ?? 92));
    if (tired.length) {
      items.push(`<b>Fatigue watch:</b> ${tired.slice(0, 2).map(p => `${p.name} (${Math.round(p.fitness)}%)`).join(', ')} <button class="link" onclick="GM.actions.closeToday(); GM.actions.setNav('rotation')">Rotation</button>`);
    }
    const concerns = (state.concerns || []).filter(c => c.status === 'open');
    if (concerns.length) {
      items.push(`<b>Dressing room:</b> ${GM.core.plural(concerns.length, 'player')} waiting to talk <button class="link" onclick="GM.actions.closeToday(); GM.actions.setNav('dynamics')">Talk</button>`);
    }
    const offers = (state.tradeOffers || []).filter(o => o.status === 'open');
    if (offers.length) {
      items.push(`<b>Trade desk:</b> ${GM.core.plural(offers.length, 'incoming offer')} <button class="link" onclick="GM.actions.closeToday(); GM.actions.setNav('trades')">Review</button>`);
    }
    if (!items.length) return '';
    return `<div class="today-briefing" style="margin:0 0 12px;padding:10px 12px;border-radius:8px;background:rgba(255,255,255,0.04);border:1px solid rgba(255,255,255,0.08);font-size:0.9rem;display:grid;gap:6px;">${items.map(i => `<div>${i}</div>`).join('')}</div>`;
  }

  /** The day in order. Off-days focus on Recovery/Practice, Film, and Front Office; Game Days lead to tip-off. */
  function steps(state, game = GM.sim.nextUserMatch(state)) {
    const practice = GM.sim.practiceDone(state);
    const film = GM.sim.filmDone(state);
    const restDay = GM.sim.isRecoveryDay && GM.sim.isRecoveryDay(state);
    const offDay = !!(game && game.future);
    const list = [
      { id: 'practice', label: offDay ? 'Practice & Recovery' : 'Practice', done: practice?.grade || (restDay ? 'Rest' : ''), off: practice || restDay ? '' : GM.sim.practiceBar(state) && 'Rest' },
      { id: 'film', label: 'Film', done: film?.grade || '', off: '' }
    ];
    list.push(offDay ? { id: 'offday', label: 'End Off-Day', done: '', off: '' } : { id: 'match', label: 'Match', done: '', off: '' });
    return list;
  }

  const isOpen = step => !step.done && !step.off;

  /** What the button that moves the game on says and does. */
  function nextUp(state) {
    if (state.job?.status !== 'fired') {
      if (state.phaseIndex === 6) return { label: GM.sim.nextDraftStep(state), call: 'GM.actions.advanceDay()' };
      const game = GM.sim.nextUserMatch(state);
      if (game) {
        const { id, label } = steps(state, game).find(isOpen) || { id: game.future ? 'offday' : 'match', label: game.future ? 'End Off-Day' : 'Match' };
        if (id === 'offday') {
          const opp = rivalOf(state, game);
          return { label: `Off-day (${game.daysAway}d to ${opp ? opp.short : 'next'})`, call: 'GM.actions.openToday()' };
        }
        return { label: id === 'match' ? 'Match day' : label, call: 'GM.actions.openToday()' };
      }
    }
    return { label: 'Continue', call: "GM.actions.advanceUntil('next')" };
  }

  // ---- the three steps -------------------------------------------------------------

  const choice = (title, body, play, playCall, simCall) => `
    <h3>${title}</h3>
    ${body}
    <div class="today-choice">${GM.ui.button(play, playCall, 'go')}${GM.ui.button('Simulate', simCall, 'plain btn-big')}</div>`;
  const list = items => `<ul>${items.map(x => `<li>${x}</li>`).join('')}</ul>`;

  function inlinePressTask(state) {
    const inv = GM.interviews?.invitation?.(state);
    if (!inv) return '';
    const seats = inv.type !== 'general' ? GM.interviews.seatOptions(state, inv.type) : [];
    const wants = seats.length && GM.interviews.mediaWantsPlayer(state, inv.type);
    const cur = state.ui.pressSeatId !== undefined ? state.ui.pressSeatId : (wants ? seats[0].id : '');
    const opts = [['', 'Coach alone'], ...seats.map(o => [o.id, o.name])];
    return `<div class="press-task-row">
      <b>${inv.label}</b>
      ${seats.length ? GM.ui.select(opts, cur || '', "GM.actions.setTab('pressSeatId', this.value)", 'aria-label="Player for press conference"') : ''}
      ${GM.ui.button('Attend', `GM.actions.closeToday(); GM.ui.openPressConference({ direct: true, pregame: ${inv.slot === 'pressPre'} })`, 'primary')}
      ${GM.ui.button('Send Assistant', "GM.actions.delegatePress(); GM.actions.openToday()")}
    </div>`;
  }

  const STAGES = {
    practice(state, game) {
      const { drills } = GM.sim.practicePlan(state);
      const restBtn = game && game.future
        ? GM.ui.button('Light recovery day (+fitness)', "GM.actions.takeRecoveryDay()", 'plain btn-big')
        : '';
      return `${dailyBriefing(state)}<h3>${game && game.future ? 'Practice & Recovery' : 'Practice'}</h3>
        ${list(drills.map(id => GM.data.DRILLS[id].label))}
        <p><button class="link" onclick="GM.actions.closeToday(); GM.actions.setNav('training')">Change plan in Training</button></p>
        <div class="today-choice">${GM.ui.button('Lead practice', 'GM.actions.leadPractice()', 'go')}${GM.ui.button('Simulate', "GM.actions.simulateToday('practice')", 'plain btn-big')}${restBtn}</div>`;
    },
    film(state, game) {
      return `${dailyBriefing(state)}${choice(`Film on the ${GM.core.nickname(rivalOf(state, game))}`, list(GM.sim.filmClips(state).map(c => c.title)), 'Lead film', 'GM.actions.leadFilm()', "GM.actions.simulateToday('film')")}`;
    },
    offday(state, game) {
      const opp = rivalOf(state, game);
      const awayText = `${GM.core.plural(game.daysAway, 'day')} until ${game.label} (${game.homeId === state.userTeamId ? 'home vs' : 'away at'} ${opp ? opp.name : 'next opponent'}).`;
      return `${dailyBriefing(state)}<h3>Off-day wrap-up</h3>
        <p>${awayText}</p>
        <p>Check <button class="link" onclick="GM.actions.closeToday(); GM.actions.setNav('training')">Training</button>, <button class="link" onclick="GM.actions.closeToday(); GM.actions.setNav('scouting')">Scouting</button>, or <button class="link" onclick="GM.actions.closeToday(); GM.actions.setNav('tactics')">Tactics</button> before moving on.</p>
        <div class="today-choice">${GM.ui.button('Advance 1 day', 'GM.actions.closeToday(); GM.actions.advanceDay()', 'go')}${GM.ui.button('Skip to game day', "GM.actions.closeToday(); GM.actions.advanceUntil('next')", 'plain btn-big')}</div>`;
    },
    match(state, game) {
      const gap = GM.sim.squadGap(state);
      const changes = GM.ui.waitingChanges().length;
      const notes = [
        gap ? `Squad too small. Staff sign ${GM.core.plural(gap, 'fill-in')}.` : '',
        changes ? `Your ${GM.core.plural(changes, 'unconfirmed change')} will be used.` : ''
      ].filter(Boolean);
      const team = GM.core.getUserTeam();
      const five = GM.core.startingFive(team, GM.sim.selectRotation(team));
      notes.unshift(`Starting: ${GM.core.listOf(five.map(p => p.name))}. <button class="link" onclick="GM.actions.closeToday(); GM.actions.setNav('rotation')">Change rotation</button>`);
      return `${dailyBriefing(state)}${inlinePressTask(state)}${GM.ui.dayDuel(state, game)}${choice(`${game.homeId === state.userTeamId ? 'At home to' : 'Away at'} the ${rivalOf(state, game).name}`,
        notes.map(n => `<p>${n}</p>`).join(''), 'Coach match', 'GM.actions.openMatch()', "GM.actions.simulateToday('match')")}`;
    }
  };

  function draw() {
    const state = GM.core.getState();
    const game = state.job?.status !== 'fired' && state.phaseIndex !== 6 && GM.sim.nextUserMatch(state);
    if (!game) return '';
    const all = steps(state, game);
    const open = all.filter(isOpen);
    const now = open.find(x => x.id === chosen) || open[0];
    const sub = game.future ? `Off-day • ${GM.core.plural(game.daysAway, 'day')} to ${game.label}` : game.label;
    return `
      ${GM.ui.windowHead(`Day ${state.dayOfYear + 1}`, sub, GM.ui.dayStrip(state), 'GM.actions.closeToday()')}
      <div class="today-body">
        <ol class="today-steps">${all.map(x => `
          <li><button class="${x === now ? 'on' : ''}" ${x === now ? 'aria-current="step"' : ''} ${x.done || x.off ? 'disabled' : ''} onclick="GM.actions.pickToday('${x.id}')"><b>${x.label}</b><span>${x.done || x.off}</span></button></li>`).join('')}</ol>
        <div class="today-stage">${STAGES[now.id](state, game)}</div>
      </div>
      <footer class="window-foot">
        ${GM.ui.button('Skip ahead', 'GM.actions.openQuickSimModal()')}
        ${game.future ? GM.ui.button('Skip to game day', "GM.actions.closeToday(); GM.actions.advanceUntil('next')") : ''}
        ${open.length > 1 ? GM.ui.button(game.future ? 'Finish off-day' : 'Simulate the whole day', "GM.actions.simulateToday('day')") : ''}
      </footer>`;
  }

  const screen = GM.ui.fullWindow('today', 'Today', draw);

  function openToday() {
    chosen = '';
    screen.open();
  }

  function pickToday(id) {
    chosen = id;
    screen.redraw();
  }

  const SIMULATE = {
    practice: () => GM.sim.practiceBar(GM.core.getState()) || GM.sim.simulatePractice(),
    film: () => GM.sim.filmBar(GM.core.getState()) || GM.sim.simulateFilm()
  };

  /** Leaves one step to the staff, or everything that is left of the day. */
  function simulateToday(what) {
    if (SIMULATE[what]) {
      SIMULATE[what]();
      chosen = '';
      GM.ui.renderAll();
      screen.focus();
      return;
    }
    if (what === 'day') Object.values(SIMULATE).forEach(run => run());
    GM.actions.advanceDay();
  }

  function takeRecoveryDay() {
    if (GM.sim.setRecoveryDay) GM.sim.setRecoveryDay();
    chosen = '';
    GM.ui.renderAll();
    screen.redraw();
  }

  Object.assign(GM.ui, { nextUp });
  Object.assign(GM.actions, { openToday, closeToday: screen.close, pickToday, simulateToday, takeRecoveryDay });
})(window.GM = window.GM || {});
