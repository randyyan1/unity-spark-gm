(function (GM) {
  'use strict';

  GM.ui = GM.ui || {};

  /**
   * Choosing what to train: the three-week plan, the weight room, and the picker both of them open.
   * The picker is where the staff give their recommendations. The model is src/sim/trainingPlan.js and weightsSim.js.
   */

  const loadName = load => (load > 2 ? 'high' : load > 0 ? 'medium' : 'rest');

  function gameText(game) {
    return game ? `${game.home ? 'vs' : 'at'} ${GM.core.getTeam(game.oppId).short}` : '';
  }

  /** The button that shows a session and opens the picker. */
  const sessionButton = (id, call, name) => {
    const session = GM.data.TRAINING_SESSIONS[id];
    return `<button class="control pick-open" data-load="${loadName(session.load)}" onclick="${call}" aria-label="${name}: ${session.label}. Change it">${session.label}</button>`;
  };

  /** One recommendation: what, why, and who says so. */
  const said = (label, why, who, call, now) => `<button class="pick ${now ? 'on' : ''}" ${now ? 'aria-current="true"' : ''} onclick="${call}"><b>${label}</b><span>${why}</span><small>${who}</small></button>`;

  // ---- the picker ---------------------------------------------------------------------

  function picker({ title, advice, current, call }) {
    const { TRAINING_SESSIONS } = GM.data;
    const { modalHead, card } = GM.ui;
    const by = people => people.map(p => GM.data.STAFF_POSTS[p.post].label).join(', ');
    GM.ui.showModal(`
      ${modalHead(title)}
      ${card('Recommended', `<div class="picks said">${advice.map(a => said(TRAINING_SESSIONS[a.session].label, a.why, by(a.people), call(a.session), a.session === current)).join('')}</div>`)}
      ${card('All sessions', `<div class="pick-grid">${Object.entries(TRAINING_SESSIONS).map(([id, x]) => `<button class="control pick-open ${id === current ? 'on' : ''}" ${id === current ? 'aria-current="true"' : ''} data-load="${loadName(x.load)}" onclick="${call(id)}">${x.label}</button>`).join('')}</div>`)}`);
  }

  function pickDaySession(day, slot) {
    const state = GM.core.getState();
    const plan = GM.sim.dayPlan(state, day);
    const game = GM.sim.gameOn(state, day);
    picker({
      title: game ? `Day ${day}, ${gameText(game)}` : `Day ${day}`,
      advice: GM.sim.adviceFor(state, day, slot),
      current: plan.sessions[slot],
      call: id => `GM.actions.setDaySession(${day}, ${slot}, '${id}')`
    });
  }

  function pickWeekSession(d, slot) {
    const state = GM.core.getState();
    picker({
      title: `Every week, day ${d + 1}`,
      advice: GM.sim.weekAdvice(state, d, slot),
      current: GM.core.getUserTeam().training.schedule[d][slot],
      call: id => `GM.actions.setWeekSession(${d}, ${slot}, '${id}')`
    });
  }

  function pickWeights(id) {
    const p = GM.core.findPlayerById(id);
    const advice = GM.sim.weightAdvice(p);
    const { WEIGHT_PROGRAMS } = GM.data;
    const call = program => `GM.actions.setWeights('${id}', '${program}')`;
    const now = GM.sim.programOf(p) || advice.program;
    const { modalHead, card } = GM.ui;
    GM.ui.showModal(`
      ${modalHead(p.name, 'Weight program')}
      ${card('Recommended', `<div class="picks said">${said(WEIGHT_PROGRAMS[advice.program].label, advice.why, 'Fitness coach', call(advice.program), advice.program === now)}</div>`)}
      ${card('All programs', `<div class="picks said">${Object.entries(WEIGHT_PROGRAMS).map(([key, x]) => said(x.label, x.keep ? 'Lower injury risk' : Object.keys(x.lifts).map(k => GM.data.ATTRIBUTES[k].label).join(', '), '', call(key), key === now)).join('')}</div>`)}`);
  }

  // ---- what one player works on ---------------------------------------------------------------

  const workName = id => GM.data.SKILL_WORK[id]?.label || 'Balanced';
  const workButton = p => `<button class="control pick-open" onclick="GM.actions.pickWork('${p.id}')" aria-label="${p.name} works on: ${workName(GM.sim.workOf(p))}. Change it">${workName(GM.sim.workOf(p))}</button>`;

  function pickWork(id) {
    const p = GM.core.findPlayerById(id);
    const { SKILL_WORK, ATTRIBUTES } = GM.data;
    const { modalHead, card } = GM.ui;
    const r = GM.core.attributesFor(p);
    const advice = GM.sim.workAdvice(p);
    const now = GM.sim.workOf(p);
    const call = work => `GM.actions.setTrainingFocus('${id}', '${work}')`;
    const raises = x => Object.keys(x.works).map(k => `${ATTRIBUTES[k].label} ${r[k]}`).join(', ');
    GM.ui.showModal(`
      ${modalHead(p.name, 'Works on')}
      ${card('Recommended', `<div class="picks said">${said(SKILL_WORK[advice.id].label, advice.why, 'Your staff', call(advice.id), advice.id === now)}</div>`)}
      ${card('All skills', `<div class="picks said">${Object.entries(SKILL_WORK).map(([key, x]) => said(x.label, raises(x), '', call(key), key === now)).join('')}${said('Balanced', 'A bit of everything', '', call('Balanced'), !now)}</div>`)}`);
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
        ${i === 0 && practiced ? `<p>Practiced: <b>${practiced.grade}</b></p>` : x.sessions.map((id, slot) => sessionButton(id, `GM.actions.pickDaySession(${x.day}, ${slot})`, `Day ${x.day}, session ${slot + 1}`)).join('')}
        ${x.pace === 'normal' ? '' : `<p>${GM.data.PRACTICE_PACE[x.pace].label} pace</p>`}
      </div>`;
    const load = team.training.schedule.flat().reduce((s, id) => s + (GM.data.TRAINING_SESSIONS[id]?.load || 0), 0);
    const run = state.duties.training ? `<span class="text-amber-300">${GM.sim.staffVoice(team, 'assistantOffense')?.name || 'Your staff'} sets this each week</span>` : '';
    return `
      ${card('Next three weeks', `<div class="week plan">${days.map(cell).join('')}</div>`, button('Let staff plan a week', 'GM.actions.planWeekByStaff()'))}
      ${card('Every week', `
        ${tabBar(team.training.template, Object.entries(TRAINING_TEMPLATES).map(([id, t]) => [id, t.label]), id => `GM.actions.applyTrainingTemplate('${id}')`)}
        <div class="week">${team.training.schedule.map((day, d) => `<div><h4>Day ${d + 1}</h4>${day.map((id, slot) => sessionButton(id, `GM.actions.pickWeekSession(${d}, ${slot})`, `Repeating day ${d + 1}, session ${slot + 1}`)).join('')}</div>`).join('')}</div>`, run || `<span>Load: <b class="${load > 12 ? 'text-rose-300' : load > 7 ? 'text-amber-300' : 'text-emerald-300'}">${load > 12 ? 'Heavy' : load > 7 ? 'Medium' : 'Light'}</b></span>`)}`;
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
        playerCell(p, `${GM.core.posLabel(p)}, age ${Math.floor(p.age)}`),
        `<button class="control pick-open" onclick="GM.actions.pickWeights('${p.id}')" aria-label="Program for ${p.name}: ${program.label}. Change it">${program.label}</button>`,
        `<span data-sort="${p.fitness}">${Math.round(p.fitness)}</span>${meter(p.fitness)}`,
        ...['strength', 'vertical', 'speed', 'stamina'].map(key => cell(p, key))
      ];
    });
    return card('Weight room', `
      <div class="film-row">
        <p>${days.length ? `Next: day ${GM.core.listOf(days.map(x => x.day))}` : 'No weight training planned'}</p>
        <div class="tools">
          ${coaches.length > 1 ? `<label class="weights-by">Run by ${select(coaches.map(c => [c.id, `${c.name} (${c.rating})`]), coach.id, 'GM.actions.setWeightCoach(this.value)')}</label>` : `<span>Run by <b>${coach?.name || 'nobody'}</b></span>`}
          ${button('Use recommendations', 'GM.actions.takeWeightAdvice()')}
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

  Object.assign(GM.ui, { planTab, weightsTab, sessionButton, workButton, workName });
  GM.actions = GM.actions || {};
  Object.assign(GM.actions, {
    pickDaySession, pickWeekSession, pickWeights, pickWork, setDaySession,
    setWeekSession: (d, slot, id) => { GM.ui.closeModal(); GM.actions.setTrainingSlot(d, slot, id); },
    planWeekByStaff: () => done(GM.sim.planWeekByStaff(GM.core.getState())),
    takeWorkAdvice: () => done(GM.sim.takeWorkAdvice()),
    setWeights: (id, program) => done(GM.sim.setWeights(id, program)),
    takeWeightAdvice: () => done(GM.sim.takeWeightAdvice()),
    setWeightCoach: id => { GM.sim.setWeightCoach(id); GM.ui.renderAll(); }
  });
})(window.GM = window.GM || {});
