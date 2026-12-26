(function (GM) {
  'use strict';

  GM.ui = GM.ui || {};

  /**
   * Choosing what to train: the three-week plan, the weight room, and the picker both of them open.
   * The picker is where the staff give their recommendations. The model is src/sim/trainingPlan.js and weightsSim.js.
   */

  const POSTS = { assistantOffense: 'Offensive assistant', assistantDefense: 'Defensive assistant', fitnessCoach: 'Fitness coach', gameAnalyst: 'Data analyst', filmCoach: 'Film coach' };
  const loadName = load => (load > 2 ? 'high' : load > 0 ? 'medium' : 'rest');
  const loadTag = load => GM.ui.tag(load > 2 ? 'Heavy' : load > 0 ? 'Medium' : 'Restful', load > 2 ? 'bad' : load > 0 ? 'warn' : 'good');

  function gameText(game) {
    return game ? `${game.home ? 'vs' : 'at'} ${GM.core.getTeam(game.oppId).short}` : '';
  }

  /** The button that shows a session and opens the picker. */
  const sessionButton = (id, call, name) => {
    const session = GM.data.TRAINING_SESSIONS[id];
    return `<button class="control pick-open" data-load="${loadName(session.load)}" onclick="${call}" aria-label="${name}: ${session.label}. Change it">${session.label}</button>`;
  };

  const choice = (label, note, side, call, now) => `<button class="pick ${now ? 'on' : ''}" ${now ? 'aria-current="true"' : ''} onclick="${call}"><b>${label}</b><span>${note}</span><small>${now ? 'Chosen now' : side}</small></button>`;

  // ---- the picker ---------------------------------------------------------------------

  function picker({ title, note, advice, current, call }) {
    const { TRAINING_SESSIONS } = GM.data;
    const { modalHead, card } = GM.ui;
    const by = people => people.map(p => `${p.name}, ${POSTS[p.post].toLowerCase()}`).join(' and ');
    GM.ui.showModal(`
      ${modalHead(title, note)}
      ${card('Your staff recommend', `<div class="picks said">${advice.map(a => choice(TRAINING_SESSIONS[a.session].label, a.why, by(a.people), call(a.session), a.session === current)).join('')}</div>`)}
      ${card('Every session', `<div class="picks">${Object.entries(TRAINING_SESSIONS).map(([id, x]) => choice(x.label, x.note, loadTag(x.load), call(id), id === current)).join('')}</div>`)}`);
  }

  function pickDaySession(day, slot) {
    const state = GM.core.getState();
    const plan = GM.sim.dayPlan(state, day);
    const game = GM.sim.gameOn(state, day);
    picker({
      title: `Day ${day}, session ${slot + 1}`,
      note: game ? `You play ${game.home ? 'the' : 'at the'} ${GM.core.nickname(GM.core.getTeam(game.oppId))} that night.` : 'No game known for that day.',
      advice: GM.sim.adviceFor(state, day, slot),
      current: plan.sessions[slot],
      call: id => `GM.actions.setDaySession(${day}, ${slot}, '${id}')`
    });
  }

  function pickWeekSession(d, slot) {
    const state = GM.core.getState();
    picker({
      title: `Repeating week, day ${d + 1}, session ${slot + 1}`,
      note: 'This comes back every week, except on days you planned yourself.',
      advice: GM.sim.weekAdvice(state, d, slot),
      current: GM.core.getUserTeam().training.schedule[d][slot],
      call: id => `GM.actions.setWeekSession(${d}, ${slot}, '${id}')`
    });
  }

  function pickWeights(id) {
    const p = GM.core.findPlayerById(id);
    const advice = GM.sim.weightAdvice(p);
    const coach = GM.sim.weightCoach(GM.core.getUserTeam());
    const { WEIGHT_PROGRAMS } = GM.data;
    const call = program => `GM.actions.setWeights('${id}', '${program}')`;
    const now = GM.sim.programOf(p) || advice.program;
    const { modalHead, card } = GM.ui;
    GM.ui.showModal(`
      ${modalHead(`Weight program for ${p.name}`, `${p.pos}, ${Math.floor(p.age)} years old, ${GM.core.formatHeight(p.heightCm)}`)}
      ${card('Your fitness coach recommends', `<div class="picks said">${choice(WEIGHT_PROGRAMS[advice.program].label, advice.why, coach?.name || '', call(advice.program), advice.program === now)}</div>`)}
      ${card('Every program', `<div class="picks">${Object.entries(WEIGHT_PROGRAMS).map(([key, x]) => choice(x.label, x.note, Object.keys(x.lifts).map(k => GM.data.ATTRIBUTES[k].label).join(', '), call(key), key === now)).join('')}</div>`)}`);
  }

  // ---- the plan ---------------------------------------------------------------------------

  function planTab(state, team) {
    const { TRAINING_TEMPLATES } = GM.data;
    const { card, button, tabBar } = GM.ui;
    const days = GM.sim.daysAhead(state);
    const practiced = GM.sim.practiceDone(state);
    const cell = (x, i) => `
      <div class="${i === 0 ? 'today' : ''}">
        <h4>Day ${x.day}<small>${gameText(x.game)}</small></h4>
        ${i === 0 && practiced ? `<p>Practiced, grade <b>${practiced.grade}</b></p>` : x.sessions.map((id, slot) => sessionButton(id, `GM.actions.pickDaySession(${x.day}, ${slot})`, `Day ${x.day}, session ${slot + 1}`)).join('')}
        ${x.own || x.pace !== 'normal' ? `<p>${x.pace === 'normal' ? 'Planned by you' : `${GM.data.PRACTICE_PACE[x.pace].label} pace`}</p>` : ''}
      </div>`;
    const load = team.training.schedule.flat().reduce((s, id) => s + (GM.data.TRAINING_SESSIONS[id]?.load || 0), 0);
    const run = state.duties.training ? `<span class="text-amber-300">${GM.sim.staffVoice(team, 'assistantOffense')?.name || 'Your staff'} sets this each week</span>` : '';
    return `
      ${card('The next three weeks', `<div class="week plan">${days.map(cell).join('')}</div>
        <p class="note">Choose a session to change it. Your staff tell you what they would pick. Colored edges show how heavy a session is.</p>`, button('Let the staff plan 7 days', 'GM.actions.planWeekByStaff()'))}
      ${card('Repeating week', `
        ${tabBar(team.training.template, Object.entries(TRAINING_TEMPLATES).map(([id, t]) => [id, t.label]), id => `GM.actions.applyTrainingTemplate('${id}')`)}
        <div class="week">${team.training.schedule.map((day, d) => `<div><h4>Day ${d + 1}</h4>${day.map((id, slot) => sessionButton(id, `GM.actions.pickWeekSession(${d}, ${slot})`, `Repeating day ${d + 1}, session ${slot + 1}`)).join('')}</div>`).join('')}</div>
        <p class="note">Fills every day you have not planned. Weekly load: <b class="${load > 12 ? 'text-rose-300' : load > 7 ? 'text-amber-300' : 'text-emerald-300'}">${load > 12 ? 'Heavy' : load > 7 ? 'Medium' : 'Light'}</b>. Heavy weeks drain fitness, which hurts performance and raises injury risk.</p>`, run)}`;
  }

  // ---- the weight room ---------------------------------------------------------------------------

  function weightsTab(state, team) {
    const { card, table, playerCell, select, button, meter, attr } = GM.ui;
    const roster = GM.core.getTeamPlayers(team.id, 'NBA').sort((a, b) => b.overall - a.overall);
    const coaches = GM.sim.staffPeople(team, 'fitnessCoach');
    const coach = GM.sim.weightCoach(team);
    const days = GM.sim.daysAhead(state).filter(x => x.sessions.includes('strength')).slice(0, 3);
    const cell = (p, key) => {
      const up = Math.round(p.gym?.[key] || 0);
      return `<span class="nowrap" data-sort="${GM.core.attributesFor(p)[key]}">${attr(GM.core.attributesFor(p)[key])}${up ? ` <small class="text-emerald-300">+${up}</small>` : ''}</span>`;
    };
    const rows = roster.map(p => {
      const program = GM.data.WEIGHT_PROGRAMS[GM.sim.programOf(p) || GM.sim.weightAdvice(p).program];
      return [
        playerCell(p, `${p.pos}, age ${Math.floor(p.age)}`),
        `<button class="control pick-open" onclick="GM.actions.pickWeights('${p.id}')" aria-label="Program for ${p.name}: ${program.label}. Change it">${program.label}</button>`,
        `<span data-sort="${p.fitness}">${Math.round(p.fitness)}</span>${meter(p.fitness)}`,
        ...['strength', 'vertical', 'speed', 'stamina'].map(key => cell(p, key))
      ];
    });
    return card('Weight room', `
      <div class="film-row">
        <p>${days.length ? `Next weight training: day ${GM.core.listOf(days.map(x => x.day))}.` : 'No weight training planned in the next three weeks, so nothing here will grow.'} Each session adds to what a player's program works on, up to 6 points. It fades slowly without work.</p>
        <div class="tools">
          ${coaches.length > 1 ? `<label class="weights-by">Run by ${select(coaches.map(c => [c.id, `${c.name} (${c.rating})`]), coach.id, 'GM.actions.setWeightCoach(this.value)')}</label>` : `<span>Run by <b>${coach?.name || 'nobody'}</b></span>`}
          ${button('Use all recommendations', 'GM.actions.takeWeightAdvice()')}
        </div>
      </div>
      ${table(['Player', 'Program', 'Fitness', 'Strength', 'Vertical', 'Speed', 'Stamina'], rows)}`);
  }

  // ---- buttons --------------------------------------------------------------------------------------

  const done = result => { GM.ui.closeModal(); GM.ui.renderAll(); if (result?.message) GM.ui.showToast(result.message); return result; };

  function setDaySession(day, slot, id) {
    const state = GM.core.getState();
    if (!GM.data.TRAINING_SESSIONS[id] || day <= state.dayOfYear) return;
    GM.sim.setDayPlan(day, { sessions: GM.sim.dayPlan(state, day).sessions.map((x, i) => (i === slot ? id : x)) });
    done();
  }

  Object.assign(GM.ui, { planTab, weightsTab, sessionButton });
  GM.actions = GM.actions || {};
  Object.assign(GM.actions, {
    pickDaySession, pickWeekSession, pickWeights, setDaySession,
    setWeekSession: (d, slot, id) => { GM.ui.closeModal(); GM.actions.setTrainingSlot(d, slot, id); },
    planWeekByStaff: () => done(GM.sim.planWeekByStaff(GM.core.getState())),
    setWeights: (id, program) => done(GM.sim.setWeights(id, program)),
    takeWeightAdvice: () => done(GM.sim.takeWeightAdvice()),
    setWeightCoach: id => { GM.sim.setWeightCoach(id); GM.ui.renderAll(); }
  });
})(window.GM = window.GM || {});
