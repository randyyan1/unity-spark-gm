(function (GM) {
  'use strict';

  GM.sim = GM.sim || {};

  /**
   * The weight room. Every player has a program, run by one of the fitness coaches. Each weight training session on the
   * schedule adds a little to a few ratings (`p.gym`), up to a limit, and what is not kept up fades again.
   */

  const MOST = 6;          // ratings a player can add on top of his own
  const A_LIFT = 0.4;
  const FADE = 0.008;      // a day
  const GUARD = 0.35;      // injury risk that prevention takes away at its best

  const programOf = p => (GM.data.WEIGHT_PROGRAMS[p.weights] ? p.weights : null);

  /** The coach who runs the room: the one the user chose, or the best there is. */
  function weightCoach(team) {
    const people = GM.sim.staffPeople(team, 'fitnessCoach');
    return people.find(x => x.id === team.training.weightCoach) || people[0] || GM.sim.staffVoice(team, 'fitnessCoach');
  }

  /** What the fitness coach would have him do: { program, why }. */
  function weightAdvice(p) {
    const r = GM.core.attributesFor(p);
    const risk = GM.sim.injuryRisk(p);
    if (p.injury) return { program: 'off', why: `Out with ${p.injury.name.toLowerCase()}.` };
    if (p.age >= 33) return { program: 'protect', why: `${Math.floor(p.age)} years old. Keep him on the floor.` };
    if (risk.label === 'High') return { program: 'protect', why: 'High injury risk.' };
    if (r.stamina < 68) return { program: 'engine', why: `Stamina is only ${r.stamina}.` };
    const big = ['PF', 'C'].includes(p.pos);
    const wants = big ? [['strength', 'strength', 82], ['power', 'vertical', 76]] : p.pos === 'SF' ? [['speed', 'speed', 80], ['strength', 'strength', 74], ['power', 'vertical', 78]] : [['speed', 'speed', 84], ['power', 'vertical', 76], ['strength', 'strength', 66]];
    const [program, key] = wants.sort((a, b) => (r[a[1]] - a[2]) - (r[b[1]] - b[2]))[0];
    if (r[key] >= 88) return { program, why: `${GM.data.ATTRIBUTES[key].label} is ${r[key]}. Nothing to repair, so build on his strengths.` };
    return { program, why: `${GM.data.ATTRIBUTES[key].label} is ${r[key]}, low for a ${big ? 'big man' : p.pos === 'SF' ? 'wing' : 'guard'}.` };
  }

  function setWeights(id, program) {
    const p = GM.core.findPlayerById(id);
    if (!p || !GM.data.WEIGHT_PROGRAMS[program]) return { ok: false, message: 'No such program.' };
    p.weights = program;
    GM.core.saveState();
    return { ok: true, message: `${p.name}: ${GM.data.WEIGHT_PROGRAMS[program].label.toLowerCase()}.` };
  }

  function takeWeightAdvice() {
    const team = GM.core.getUserTeam();
    GM.core.getTeamPlayers(team.id, 'NBA').forEach(p => { p.weights = weightAdvice(p).program; });
    GM.core.logDecision('training', 'weights_advice', {});
    GM.core.saveState();
    return { ok: true, message: `Every player follows ${weightCoach(team)?.name || 'the staff'}'s plan.` };
  }

  function setWeightCoach(id) {
    GM.core.getUserTeam().training.weightCoach = id;
    GM.core.saveState();
  }

  /** One day in the weight room. `lifts` is how many weight sessions the day had, `pace` how hard they went. */
  function weightsDay(state, team, lifts, pace = 1) {
    const { clamp } = GM.core;
    state.players.filter(p => p.teamId === team.id).forEach(p => {
      const gym = p.gym || {};
      Object.keys(gym).forEach(key => {
        gym[key] = Number(Math.max(0, gym[key] - FADE).toFixed(3));
        if (!gym[key]) delete gym[key];
      });
      const program = GM.data.WEIGHT_PROGRAMS[programOf(p) || (team.id === state.userTeamId && p.league === 'NBA' ? weightAdvice(p).program : 'off')];
      if (lifts && !p.injury && team.id === state.userTeamId) {
        const coach = 0.7 + (GM.sim.staffRating(team, 'fitnessCoach', p) - 60) * 0.015;
        const years = p.age <= 24 ? 1.15 : p.age <= 30 ? 1 : 0.7;
        const work = A_LIFT * lifts * pace * coach * years * (0.7 + GM.core.ensurePersonality(p).professionalism * 0.03);
        Object.entries(program.lifts).forEach(([key, w]) => {
          const now = gym[key] || 0;
          gym[key] = Number(clamp(now + work * w * (1 - now / (MOST + 1)), 0, MOST).toFixed(3));
        });
        if (program.keep) gym.guard = Number(clamp((gym.guard || 0) + 0.2 * coach * pace, 0, 1).toFixed(3));
        p.fitness = clamp((p.fitness || 90) - program.load * lifts * pace, 40, 100);
      }
      if (Object.keys(gym).length) p.gym = gym;
      else delete p.gym;
    });
  }

  Object.assign(GM.sim, { weightCoach, weightAdvice, setWeights, takeWeightAdvice, setWeightCoach, weightsDay, programOf, GYM_GUARD: GUARD });
})(window.GM = window.GM || {});
