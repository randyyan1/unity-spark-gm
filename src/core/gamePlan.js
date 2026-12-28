(function (GM) {
  'use strict';

  GM.core = GM.core || {};

  /**
   * How much tactics are worth. The squad comes first: whether it covers every job and whether the set suits it. Then
   * how well the players know what their coach wants, and between squads of equal strength, which set they run into.
   * unity/Assets/Match/Engine/MatchSim.Plan.cs does the same sum from the same tables, which matchSpec.js sends along.
   */

  const NEEDS = { offense: () => GM.data.OFFENSE_NEEDS, defense: () => GM.data.DEFENSE_NEEDS };
  const POINTS_PER_EDGE = 6.5;
  const CHOICE_POINTS = 1.2;
  const HABIT_POINTS = 0.6;
  const weigh = () => GM.data.PLAN_WEIGHTS;

  function raw(needs, five) {
    let sum = 0;
    Object.entries(needs.team).forEach(([k, w]) => { sum += w * five.reduce((t, r) => t + (r[k] || 70), 0) / five.length; });
    Object.entries(needs.best).forEach(([k, w]) => { sum += w * Math.max(...five.map(r => r[k] || 70)); });
    return sum;
  }

  const bestOf = (state, teamId) => state.players
    .filter(p => p.teamId === teamId && p.league === 'NBA')
    .sort((a, b) => b.overall - a.overall)
    .slice(0, 5)
    .map(p => GM.core.attributesFor(p));

  const meanOf = list => list.reduce((a, b) => a + b, 0) / Math.max(1, list.length);

  /** How well a job is done by the players who would do it. */
  function jobScore(job, five) {
    return meanOf(five.map(r => meanOf(job.keys.map(k => r[k] || 70))).sort((a, b) => b - a).slice(0, job.count));
  }

  /** What a five is made for, one way or the other. */
  const lean = (need, five) => {
    if (!need.best) return pull(need, five);
    const scores = five.map(r => meanOf(need.best.map(k => r[k] || 70)));
    return Math.max(...scores) - meanOf(scores);
  };
  const pull = (need, five) => meanOf(five.map(r => meanOf(need.up.map(k => r[k] || 70)) - meanOf(need.down.map(k => r[k] || 70))));

  /** Jobs that fall well short of the rest of the five. Measured against its own level, so a weak squad can be a balanced one. */
  function gapsOf(five, league) {
    const jobs = GM.data.SQUAD_JOBS.map(job => ({ ...job, off: jobScore(job, five) - league.jobs[job.id] }));
    const level = meanOf(jobs.map(j => j.off));
    const short = jobs.map(j => ({ id: j.id, label: j.label, by: Math.max(0, level - j.off - 2) })).filter(j => j.by > 0).sort((a, b) => b.by - a.by);
    return { short, total: short.reduce((s, j) => s + j.by, 0) };
  }

  let centres = null;

  /** How the league's average five scores in every set. Fits are measured against it, so no set is easy for everybody. */
  function planCentres(state = GM.core.getState()) {
    const key = `${state.userTeamId}|${state.season}|${Math.floor((state.gamesPlayed || 0) / 20)}|${state.players.length}`;
    if (centres && centres.key === key) return centres;
    const fives = state.teams.map(t => bestOf(state, t.id)).filter(f => f.length);
    centres = { key };
    Object.keys(NEEDS).forEach(side => {
      centres[side] = Object.fromEntries(Object.entries(NEEDS[side]()).map(([name, needs]) => [name, meanOf(fives.map(f => raw(needs, f)))]));
    });
    centres.jobs = Object.fromEntries(GM.data.SQUAD_JOBS.map(job => [job.id, meanOf(fives.map(f => jobScore(job, f)))]));
    centres.choices = Object.fromEntries(Object.entries(GM.data.CHOICE_NEEDS).map(([key, need]) => [key, meanOf(fives.map(f => lean(need, f)))]));
    centres.habits = Object.fromEntries(GM.data.HABITS.map(h => [h.id, meanOf(fives.map(f => lean(h, f)))]));
    centres.gaps = meanOf(fives.map(f => gapsOf(f, centres).total));
    return centres;
  }

  /** How well each set suits these five, -1 to 1, against the other sets. A weak squad has a best set too. */
  function setFits(side, five, league = planCentres()) {
    const table = NEEDS[side]();
    const names = Object.keys(table);
    if (!five.length) return Object.fromEntries(names.map(n => [n, 0]));
    const scores = names.map(n => raw(table[n], five) - league[side][n]);
    const mean = scores.reduce((a, b) => a + b, 0) / scores.length;
    return Object.fromEntries(names.map((n, i) => [n, GM.core.clamp((scores[i] - mean) / weigh().fitScale, -1, 1)]));
  }

  /** Whether the five covers every job, -1 to 1 around the league's average. `short` names what is missing, worst first. */
  function squadBalance(five, league = planCentres()) {
    if (!five.length) return { worth: 0, short: [] };
    const { short, total } = gapsOf(five, league);
    return { worth: GM.core.clamp((league.gaps - total) / 8, -1, 1), short };
  }

  /** What crashing, shooting threes or pressing up is worth to these five, in points. Balanced is always worth nothing. */
  function choiceWorth(five, matchPlan = {}, league = planCentres()) {
    if (!five.length) return 0;
    return Object.entries(GM.data.CHOICE_NEEDS).reduce((sum, [key, need]) => {
      const way = matchPlan[key] === need.more ? 1 : matchPlan[key] === need.less ? -1 : 0;
      return sum + way * GM.core.clamp((lean(need, five) - league.choices[key]) / 6, -1, 1) * CHOICE_POINTS;
    }, 0);
  }

  /** The habits in force: the philosophy's own, with the coach's changes on top. */
  function habitsOf(tactics = {}) {
    const from = GM.data.PHILOSOPHIES.find(p => p.id === tactics.philosophy)?.habits;
    return Object.fromEntries(GM.data.HABITS.map(({ id }) => [id, GM.core.clamp(Math.round(Number(tactics.habits?.[id] ?? from?.[id])) || 0, -1, 1)]));
  }

  /** What each habit is worth to these five, in points. */
  function habitWorth(five, habits, league = planCentres()) {
    if (!five.length) return 0;
    return GM.data.HABITS.reduce((sum, h) => sum + habits[h.id] * GM.core.clamp((lean(h, five) - league.habits[h.id]) / 6, -1, 1) * HABIT_POINTS, 0);
  }

  // Everything a plan for a few games may change. What the squad knows and who plays stay the club's.
  const PLAN_FIELDS = ['offense', 'defense', 'pace', 'matchPlan', 'philosophy', 'habits'];
  const copyPlan = from => JSON.parse(JSON.stringify(Object.fromEntries(PLAN_FIELDS.map(k => [k, from[k] ?? null]))));

  /** Changes from now on hold for this many games only. The usual plan waits in `short.usual`; 0 brings it back at once. */
  function planFor(tactics, games) {
    if (games > 0) {
      tactics.short = { left: games, usual: tactics.short?.usual || copyPlan(tactics) };
    } else if (tactics.short) {
      const { usual } = tactics.short;
      PLAN_FIELDS.forEach(k => {
        if (usual[k] == null) delete tactics[k];
        else tactics[k] = usual[k];
      });
      delete tactics.short;
    }
  }

  /** Counts a finished game off a short plan. */
  function planPlayed(tactics) {
    if (tactics?.short) planFor(tactics, tactics.short.left - 1);
  }

  /** How level two squads are, 1 for equals and falling as one pulls away. Set against set only counts this much. */
  function evenness(a, b) {
    return 1 / (1 + ((a - b) / weigh().evenGap) ** 2);
  }

  function levelOf(team, { players, minutesById } = GM.sim.selectRotation(team)) {
    const minutes = players.reduce((s, p) => s + (minutesById[p.id] || 0), 0);
    return minutes ? players.reduce((s, p) => s + (p.overall + GM.core.effectFor(team, p)) * (minutesById[p.id] || 0), 0) / minutes : 70;
  }

  const counterOf = (offense, defense) => GM.data.COUNTERS[offense]?.[defense] || 0;

  /** How well a player reads what this coach wants, 0 to 100. It grows with games, answers and training, and starts over at a new club. */
  function visionOf(p) {
    if (p.vision != null && p.visionTeam === p.teamId) return p.vision;
    return GM.core.clamp(50 + ((p.buckets?.iq || 72) - 74) * 0.7, 30, 72);
  }

  function learnVision(p, amount) {
    const now = visionOf(p);
    p.visionTeam = p.teamId;
    // The last steps are the slow ones.
    p.vision = Number(GM.core.clamp(now + (amount > 0 ? amount * (1.15 - now / 100) : amount), 5, 100).toFixed(2));
  }

  /** The likely five and what they know. */
  function planOf(team, rotation) {
    const { players, minutesById } = rotation || GM.sim.selectRotation(team);
    const five = [...players].sort((a, b) => (minutesById[b.id] || 0) - (minutesById[a.id] || 0)).slice(0, 5);
    const minutes = players.reduce((s, p) => s + (minutesById[p.id] || 0), 0) || 1;
    return {
      ratings: five.map(p => GM.core.attributesFor(p)),
      vision: players.reduce((s, p) => s + visionOf(p) * (minutesById[p.id] || 0), 0) / minutes
    };
  }

  const knownOf = (team, side) => team.tactics.familiarity?.[side]?.[team.tactics[side]] ?? 25;

  const fitWorth = fit => weigh().fit * (fit < 0 ? fit * weigh().misfit : fit);

  /** One side of the ball as one number around zero. `counter` comes in already faded by how level the squads are. */
  function edgeOf({ fit, balance, counter = 0, known, vision, coach }) {
    const w = weigh();
    return fitWorth(fit) + w.balance * balance + w.counter * counter + w.know * ((known + vision) / 2 - 55) / 45 + (coach - 78) * 0.012;
  }

  /** What the two plans are worth against each other, in points for each team. */
  function planPoints(a, b, rotA, rotB) {
    const [pa, pb] = [planOf(a, rotA), planOf(b, rotB)];
    const even = evenness(levelOf(a, rotA), levelOf(b, rotB));
    const side = (team, plan, kind, counter) => edgeOf({
      fit: setFits(kind, plan.ratings)[team.tactics[kind]] || 0,
      balance: squadBalance(plan.ratings).worth,
      counter,
      known: knownOf(team, kind),
      vision: plan.vision,
      coach: GM.staff.bench(team, kind)
    });
    const attack = (off, planOff, def, planDef) => {
      const c = counterOf(off.tactics.offense, def.tactics.defense) * even;
      return (side(off, planOff, 'offense', c) - side(def, planDef, 'defense', 0)) * POINTS_PER_EDGE + choiceWorth(planOff.ratings, off.tactics.matchPlan) + habitWorth(planOff.ratings, habitsOf(off.tactics));
    };
    return [attack(a, pa, b, pb), attack(b, pb, a, pa)];
  }

  const tempoOf = pace => {
    const n = Number(pace);
    if (!Number.isFinite(n)) return GM.data.TEMPOS[2];
    return GM.data.TEMPOS.reduce((best, t) => (Math.abs(t.pace - n) < Math.abs(best.pace - n) ? t : best));
  };

  const word = v => (v >= 0.45 ? 'Perfect fit' : v >= 0.15 ? 'Good fit' : v > -0.15 ? 'Okay fit' : v > -0.45 ? 'Poor fit' : 'Wrong squad for it');

  /** Best answer to what the other side runs, for these five. `even` is how level the squads are. */
  function bestSet(side, five, theirs, even = 1) {
    const fits = setFits(side, five);
    return Object.keys(fits)
      .map(name => ({ name, fit: fits[name], counter: theirs ? even * (side === 'offense' ? counterOf(name, theirs) : -counterOf(theirs, name)) : 0 }))
      .map(o => ({ ...o, worth: fitWorth(o.fit) + o.counter * weigh().counter }))
      .sort((a, b) => b.worth - a.worth);
  }

  /** Rival coaches pick sets for their squad before each season. The better the coach, the better the choice. */
  function choosePlans(state) {
    state.teams.forEach(team => {
      const t = team.tactics;
      if (t.plannedFor === state.season) return;
      planFor(t, 0);
      const first = t.plannedFor == null;
      t.plannedFor = state.season;
      if (team.id === state.userTeamId && (!first || state.gamesPlayed > 0)) return;
      const ratings = bestOf(state, team.id);
      if (!ratings.length) return;
      const blur = (100 - (team.staff?.headCoach?.rating || 78)) / 45;
      ['offense', 'defense'].forEach(side => {
        const fits = setFits(side, ratings, planCentres(state));
        // Nobody presses for a whole season on a whim; it costs too much.
        const seen = Object.keys(fits).map(name => ({ name, looks: fits[name] - (name === 'Full-Court Press' ? 0.45 : 0) + (Math.random() + Math.random() - 1) * blur + (name === t[side] && !first ? 0.5 : 0) }));
        t[side] = seen.sort((a, b) => b.looks - a.looks)[0].name;
      });
      const league = planCentres(state);
      const suits = p => habitWorth(ratings, p.habits, league) + (Math.random() + Math.random() - 1) * blur * 1.5;
      t.philosophy = GM.data.PHILOSOPHIES.map(p => [p.id, suits(p)]).sort((a, b) => b[1] - a[1])[0][0];
      delete t.habits;
      if (team.id === state.userTeamId) return;
      // The smaller choices only move when the squad is clearly made for one of them.
      const { choices } = planCentres(state);
      t.matchPlan = { ...GM.core.defaultMatchPlan(), ...t.matchPlan };
      Object.entries(GM.data.CHOICE_NEEDS).forEach(([key, need]) => {
        const by = lean(need, ratings) - choices[key] + (Math.random() + Math.random() - 1) * blur * 6;
        t.matchPlan[key] = by > 5 ? need.more : by < -5 ? need.less : 'Balanced';
      });
    });
  }

  /** What a night together teaches, more with real minutes. */
  function gameTeaches(rotation) {
    rotation.players.forEach(p => learnVision(p, 0.25 + (rotation.minutesById[p.id] || 0) * 0.012));
  }

  Object.assign(GM.core, { POINTS_PER_EDGE, planCentres, setFits, squadBalance, evenness, levelOf, counterOf, visionOf, learnVision, planOf, planPoints, planEdge: edgeOf, tempoOf, fitWord: word, bestSet, choosePlans, gameTeaches, habitsOf, habitWorth, planFor, planPlayed });
})(window.GM = window.GM || {});
