(function (GM) {
  'use strict';

  GM.ui = GM.ui || {};

  // Lists and sliders you set several of at a time (tactics, minutes, training, ticket price, draft board).
  // Each change shows at once, and one bar asks you to confirm or undo them together, as FM does.
  // The waiting changes live in the save as plain values, so closing the game does not lose the question.

  const club = () => GM.core.getUserTeam();
  const player = id => GM.core.findPlayerById(id);
  const copy = v => (v === undefined ? null : JSON.parse(JSON.stringify(v)));

  /** How to read, write and name each kind of setting. The part after the colon in a key is `id`. */
  const KINDS = {
    tactic: {
      read: id => club().tactics[id],
      write: (id, v) => { club().tactics[id] = v; },
      name: id => ({ offense: 'Offense', defense: 'Defense', pace: 'Tempo' }[id] || id)
    },
    plan: {
      read: id => (club().tactics.matchPlan || GM.core.defaultMatchPlan())[id],
      write: (id, v) => { club().tactics.matchPlan[id] = v; },
      name: id => ({ crashBoards: 'Crash boards', threeVolume: 'Three-point volume', defIntensity: 'Defensive intensity', restStars: 'Rest stars' }[id] || id),
      show: v => (v === true ? 'yes' : v === false ? 'no' : v)
    },
    philosophy: {
      read: () => { const t = club().tactics; return { offense: t.offense, defense: t.defense, pace: t.pace, matchPlan: t.matchPlan || GM.core.defaultMatchPlan() }; },
      write: (id, v) => { Object.assign(club().tactics, v); },
      name: () => 'Philosophy',
      show: v => `${v.offense} and ${v.defense}`
    },
    minutes: {
      read: () => ({
        rotation: club().tactics.rotation || [],
        target: Object.fromEntries(GM.core.getTeamPlayers(club().id).map(p => [p.id, p.targetMpg ?? null])),
        duty: !!GM.core.getState().duties.rotation
      }),
      write: (id, v) => {
        const here = pid => player(pid)?.teamId === club().id;
        club().tactics.rotation = v.rotation.filter(r => here(r.playerId));
        Object.entries(v.target).filter(([pid]) => here(pid)).forEach(([pid, mpg]) => { player(pid).targetMpg = mpg; });
        GM.core.getState().duties.rotation = v.duty;
      },
      name: () => 'Rotation minutes',
      show: () => ''
    },
    training: {
      read: () => ({ schedule: club().training.schedule, template: club().training.template, duty: !!GM.core.getState().duties.training }),
      write: (id, v) => {
        const state = GM.core.getState();
        Object.assign(club().training, { schedule: v.schedule, template: v.template });
        state.duties.training = v.duty;
        // An undone week was never a decision, so Study Forge should not learn from it.
        const undone = d => d.type === 'training' && GM.data.TRAINING_TEMPLATES[d.choice] && d.season === state.season && d.day === state.dayOfYear;
        state.decisionLog = (state.decisionLog || []).filter(d => !undone(d));
      },
      name: () => 'Weekly training',
      show: v => (v.template === 'custom' ? 'your own week' : GM.data.TRAINING_TEMPLATES[v.template]?.label || '')
    },
    ahead: {
      read: () => club().training.ahead || {},
      write: (id, v) => { club().training.ahead = v; },
      name: () => 'Training plan',
      show: v => (Object.keys(v).length ? `${GM.core.plural(Object.keys(v).length, 'day')} planned` : 'the repeating week')
    },
    weights: {
      read: () => ({ coach: club().training.weightCoach, programs: Object.fromEntries(GM.core.getTeamPlayers(club().id).map(p => [p.id, p.weights ?? null])) }),
      write: (id, v) => {
        club().training.weightCoach = v.coach;
        Object.entries(v.programs).filter(([pid]) => player(pid)).forEach(([pid, program]) => { player(pid).weights = program; });
      },
      name: () => 'Weight programs',
      show: () => ''
    },
    focus: {
      read: id => player(id)?.trainingFocus,
      write: (id, v) => { if (player(id)) player(id).trainingFocus = v; },
      name: id => player(id)?.name || 'Training focus'
    },
    ticket: {
      read: () => club().ticketPrice,
      write: (id, v) => { club().ticketPrice = v; },
      name: () => 'Ticket price',
      show: v => `$${v}`
    },
    board: {
      read: () => ({ board: GM.core.getState().draft.board, avoid: GM.core.getState().draft.avoid }),
      write: (id, v) => { Object.assign(GM.core.getState().draft, v); },
      name: () => 'Your draft board',
      show: () => ''
    }
  };

  /** Which setting an action changes. Called with the action's own arguments. */
  const WATCHED = {
    setTactic: field => `tactic:${field}`,
    setPace: () => 'tactic:pace',
    setMatchPlan: field => `plan:${field}`,
    setMinuteRole: () => 'minutes:',
    setPhilosophy: () => 'philosophy:',
    setTrainingSlot: () => 'training:',
    applyTrainingTemplate: () => 'training:',
    setTrainingFocus: id => `focus:${id}`,
    setDaySession: () => 'ahead:',
    setPracticePace: () => 'ahead:',
    planWeekByStaff: () => 'ahead:',
    setWeights: () => 'weights:',
    takeWeightAdvice: () => 'weights:',
    setWeightCoach: () => 'weights:',
    setTicketPrice: () => 'ticket:',
    rankProspect: () => 'board:'
  };

  const split = key => [key.slice(0, key.indexOf(':')), key.slice(key.indexOf(':') + 1)];
  const readKey = key => {
    const [kind, id] = split(key);
    return copy(KINDS[kind].read(id));
  };

  function waiting() {
    const state = GM.core.getState();
    // Taking over another club, or a new draft class, makes the old settings meaningless.
    const stale = c => c.club !== state.userTeamId || (c.key === 'board:' && c.year !== state.draft?.year);
    state.unconfirmed = (state.unconfirmed || []).filter(c => KINDS[split(c.key)[0]] && !stale(c));
    return state.unconfirmed;
  }

  /** Notes the value a setting had before its first change. Changing it back takes it off the list. */
  function note(key, before) {
    const state = GM.core.getState();
    const list = waiting();
    const found = list.find(c => c.key === key);
    if (!found) list.push({ key, before, club: state.userTeamId, year: state.draft?.year });
    const first = found ? found.before : before;
    if (JSON.stringify(first) !== JSON.stringify(readKey(key))) return;
    const [kind, id] = split(key);
    KINDS[kind].write(id, first);
    state.unconfirmed = list.filter(c => c.key !== key);
  }

  const label = c => {
    const [kind, id] = split(c.key);
    const { name, show = v => v } = KINDS[kind];
    const now = show(readKey(c.key));
    return `${name(id)}${now === '' || now == null ? '' : `: ${now}`}`;
  };

  function draw() {
    const column = document.getElementById('main-column');
    if (!column) return;
    let bar = document.getElementById('change-bar');
    const list = waiting();
    column.classList.toggle('has-changes', list.length > 0);
    if (!list.length) return void bar?.remove();
    if (!bar) {
      bar = document.createElement('section');
      bar.id = 'change-bar';
      bar.setAttribute('aria-label', 'Changes to confirm');
      column.appendChild(bar);
    }
    const names = list.slice(-3).reverse().map(label);
    const { plural } = GM.core;
    bar.innerHTML = `
      <div><b>${plural(list.length, 'change')} to confirm</b><span>${GM.core.escapeHtml(names.join(', '))}${list.length > 3 ? ` and ${list.length - 3} more` : ''}</span></div>
      <div class="tools">${GM.ui.button('Undo', 'GM.ui.undoChanges()')}${GM.ui.button('Confirm', 'GM.ui.keepChanges()', 'primary')}</div>`;
  }

  /** Confirms everything that is waiting. */
  function keepChanges(quiet) {
    const n = waiting().length;
    if (!n) return;
    GM.core.getState().unconfirmed = [];
    GM.core.saveState();
    draw();
    if (quiet !== true) GM.ui.showToast(`${GM.core.plural(n, 'change')} confirmed.`);
  }

  function undoChanges() {
    const list = waiting();
    if (!list.length) return;
    // Latest first, in case two settings touch the same thing.
    [...list].reverse().forEach(c => {
      const [kind, id] = split(c.key);
      KINDS[kind].write(id, c.before);
    });
    GM.core.getState().unconfirmed = [];
    GM.core.saveState();
    GM.ui.renderAll();
    GM.ui.showToast('Changes undone.');
  }

  Object.entries(WATCHED).forEach(([name, keyOf]) => {
    const original = GM.actions[name];
    const watched = function (...args) {
      if (GM.ui.confirmLevel() !== 'all') return original.apply(this, args);
      const key = keyOf(...args);
      const before = readKey(key);
      const result = original.apply(this, args);
      note(key, before);
      GM.core.saveState();
      draw();
      return result;
    };
    watched.now = original;
    GM.actions[name] = watched;
  });

  const renderAll = GM.ui.renderAll;
  GM.ui.renderAll = function (...args) {
    renderAll.apply(this, args);
    draw();
  };

  Object.assign(GM.ui, { waitingChanges: waiting, keepChanges, undoChanges });
})(window.GM = window.GM || {});
