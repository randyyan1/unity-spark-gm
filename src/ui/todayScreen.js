(function (GM) {
  'use strict';

  GM.ui = GM.ui || {};
  GM.actions = GM.actions || {};

  // One button moves the game on. It names what is next on the schedule and leads here, where you play it or simulate it.

  let chosen = '';

  const rivalOf = (state, game) => GM.core.getTeam(game.homeId === state.userTeamId ? game.awayId : game.homeId);

  /** The day in order. `off` is why a step does not take place, `done` its grade. */
  function steps(state) {
    const practice = GM.sim.practiceDone(state);
    const film = GM.sim.filmDone(state);
    return [
      { id: 'practice', label: 'Practice', done: practice?.grade || '', off: practice ? '' : GM.sim.practiceBar(state) && 'Rest' },
      { id: 'film', label: 'Film', done: film?.grade || '', off: '' },
      { id: 'match', label: 'Match', done: '', off: '' }
    ];
  }

  const isOpen = step => !step.done && !step.off;

  /** What the button that moves the game on says and does. */
  function nextUp(state) {
    if (state.job?.status !== 'fired') {
      if (state.phaseIndex === 6) return { label: GM.sim.nextDraftStep(state), call: 'GM.actions.advanceDay()' };
      if (GM.sim.nextUserMatch(state)) {
        const { id, label } = steps(state).find(isOpen);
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
    practice(state) {
      const { drills } = GM.sim.practicePlan(state);
      return choice('Practice', `${list(drills.map(id => GM.data.DRILLS[id].label))}
        <p><button class="link" onclick="GM.actions.setNav('training')">Change it in Training</button></p>`, 'Lead practice', 'GM.actions.leadPractice()', "GM.actions.simulateToday('practice')");
    },
    film(state, game) {
      return choice(`Film on the ${GM.core.nickname(rivalOf(state, game))}`, list(GM.sim.filmClips(state).map(c => c.title)), 'Lead film', 'GM.actions.leadFilm()', "GM.actions.simulateToday('film')");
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
      return `${inlinePressTask(state)}${GM.ui.dayDuel(state, game)}${choice(`${game.homeId === state.userTeamId ? 'At home to' : 'Away at'} the ${rivalOf(state, game).name}`,
        notes.map(n => `<p>${n}</p>`).join(''), 'Coach match', 'GM.actions.openMatch()', "GM.actions.simulateToday('match')")}`;
    }
  };

  function draw() {
    const state = GM.core.getState();
    const game = state.job?.status !== 'fired' && state.phaseIndex !== 6 && GM.sim.nextUserMatch(state);
    if (!game) return '';
    const all = steps(state);
    const open = all.filter(isOpen);
    const now = open.find(x => x.id === chosen) || open[0];
    return `
      ${GM.ui.windowHead(`Day ${state.dayOfYear + 1}`, game.label, GM.ui.dayStrip(state), 'GM.actions.closeToday()')}
      <div class="today-body">
        <ol class="today-steps">${all.map(x => `
          <li><button class="${x === now ? 'on' : ''}" ${x === now ? 'aria-current="step"' : ''} ${x.done || x.off ? 'disabled' : ''} onclick="GM.actions.pickToday('${x.id}')"><b>${x.label}</b><span>${x.done || x.off}</span></button></li>`).join('')}</ol>
        <div class="today-stage">${STAGES[now.id](state, game)}</div>
      </div>
      <footer class="window-foot">
        ${GM.ui.button('Skip ahead', 'GM.actions.openQuickSimModal()')}
        ${open.length > 1 ? GM.ui.button('Simulate the whole day', "GM.actions.simulateToday('day')") : ''}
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

  Object.assign(GM.ui, { nextUp });
  Object.assign(GM.actions, { openToday, closeToday: screen.close, pickToday, simulateToday });
})(window.GM = window.GM || {});
