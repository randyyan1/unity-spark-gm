(function (GM) {
  'use strict';

  GM.core = GM.core || {};

  /**
   * How much tactics are worth. Three things count: whether the set suits the five on the floor, how it matches up
   * with what the other bench runs, and how well the players know what their coach wants.
   * unity/Assets/Match/Engine/MatchSim.Plan.cs does the same sum from the same tables, which matchSpec.js sends along.
   */

  const NEEDS = { offense: () => GM.data.OFFENSE_NEEDS, defense: () => GM.data.DEFENSE_NEEDS };
  const POINTS_PER_EDGE = 6.5;
  const FIT_SCALE = 3;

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

  let centres = null;

  /** How the league's average five scores in every set. Fits are measured against it, so no set is easy for everybody. */
  function planCentres(state = GM.core.getState()) {
    const key = `${state.userTeamId}|${state.season}|${Math.floor((state.gamesPlayed || 0) / 20)}|${state.players.length}`;
    if (centres && centres.key === key) return centres;
    const fives = state.teams.map(t => bestOf(state, t.id)).filter(f => f.length);
    centres = { key };
    Object.keys(NEEDS).forEach(side => {
      centres[side] = Object.fromEntries(Object.entries(NEEDS[side]()).map(([name, needs]) => [name, fives.reduce((s, f) => s + raw(needs, f), 0) / Math.max(1, fives.length)]));
    });
    return centres;
  }

  /** How well each set suits these five, -1 to 1, against the other sets. A weak squad has a best set too. */
  function setFits(side, five, league = planCentres()) {
    const table = NEEDS[side]();
    const names = Object.keys(table);
    if (!five.length) return Object.fromEntries(names.map(n => [n, 0]));
    const scores = names.map(n => raw(table[n], five) - league[side][n]);
    const mean = scores.reduce((a, b) => a + b, 0) / scores.length;
    return Object.fromEntries(names.map((n, i) => [n, GM.core.clamp((scores[i] - mean) / FIT_SCALE, -1, 1)]));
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

  /** One side of the ball: fit, counter, understanding and the bench, as one number around zero. */
  function edgeOf(fit, counter, known, vision, coach) {
    return 0.45 * fit + 0.4 * counter + 0.45 * ((known + vision) / 2 - 55) / 45 + (coach - 78) * 0.012;
  }

  /** What the two plans are worth against each other, in points for each team. */
  function planPoints(a, b, rotA, rotB) {
    const [pa, pb] = [planOf(a, rotA), planOf(b, rotB)];
    const side = (team, plan, kind, counter) => edgeOf(setFits(kind, plan.ratings)[team.tactics[kind]] || 0, counter, knownOf(team, kind), plan.vision, team.staff?.headCoach?.rating || 78);
    const attack = (off, planOff, def, planDef) => {
      const c = counterOf(off.tactics.offense, def.tactics.defense);
      return (side(off, planOff, 'offense', c) - side(def, planDef, 'defense', 0)) * POINTS_PER_EDGE;
    };
    return [attack(a, pa, b, pb), attack(b, pb, a, pa)];
  }

  const tempoOf = pace => GM.data.TEMPOS.reduce((best, t) => (Math.abs(t.pace - pace) < Math.abs(best.pace - pace) ? t : best));

  const word = v => (v >= 0.55 ? 'Perfect fit' : v >= 0.2 ? 'Good fit' : v > -0.2 ? 'Okay fit' : v > -0.55 ? 'Poor fit' : 'Wrong squad for it');

  // ---- minutes as jobs -------------------------------------------------------

  /** The minutes on file, or a sensible start. */
  function rotationOf(team, roster) {
    const saved = team.tactics.rotation || [];
    return roster.map((p, i) => ({ playerId: p.id, minutes: saved.length ? Number(saved.find(r => r.playerId === p.id)?.minutes) || 0 : i < 5 ? 32 : i < 9 ? 20 : 0 }));
  }

  const jobOf = minutes => GM.data.MINUTE_ROLES.reduce((best, r) => ((r.minutes === 0) === (minutes < 3) && Math.abs(r.minutes - minutes) < Math.abs(best.minutes - minutes) ? r : best), GM.data.MINUTE_ROLES[minutes < 3 ? GM.data.MINUTE_ROLES.length - 1 : 0]);

  /** Turns jobs into minutes that add up to 240, with nobody above 42. */
  function shareMinutes(jobs) {
    const rows = Object.entries(jobs).map(([playerId, id]) => ({ playerId, minutes: GM.data.MINUTE_ROLES.find(r => r.id === id).minutes }));
    const playing = rows.filter(r => r.minutes > 0);
    for (let pass = 0; pass < 6 && playing.length; pass++) {
      const total = playing.reduce((s, r) => s + r.minutes, 0);
      playing.forEach(r => { r.minutes = Math.min(42, r.minutes * 240 / total); });
    }
    playing.forEach(r => { r.minutes = Math.round(r.minutes); });
    // Rounding leaves a minute or two over. The longest shifts take it up.
    let left = 240 - playing.reduce((s, r) => s + r.minutes, 0);
    playing.sort((a, b) => b.minutes - a.minutes);
    for (let i = 0; left && i < 100; i++) {
      const r = playing[i % playing.length];
      if (left > 0 && r.minutes >= 42) continue;
      r.minutes += Math.sign(left);
      left -= Math.sign(left);
    }
    return rows;
  }

  /** Best answer to what the other side runs, for these five. */
  function bestSet(side, five, theirs) {
    const fits = setFits(side, five);
    return Object.keys(fits)
      .map(name => ({ name, fit: fits[name], counter: theirs ? (side === 'offense' ? counterOf(name, theirs) : -counterOf(theirs, name)) : 0 }))
      .map(o => ({ ...o, worth: o.fit * 0.45 + o.counter * 0.4 }))
      .sort((a, b) => b.worth - a.worth);
  }

  /** Rival coaches pick sets for their squad before each season. The better the coach, the better the choice. */
  function choosePlans(state) {
    state.teams.forEach(team => {
      const t = team.tactics;
      if (t.plannedFor === state.season) return;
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
    });
  }

  /** What a night together teaches, more with real minutes. */
  function gameTeaches(rotation) {
    rotation.players.forEach(p => learnVision(p, 0.25 + (rotation.minutesById[p.id] || 0) * 0.012));
  }

  Object.assign(GM.core, { FIT_SCALE, planCentres, setFits, counterOf, visionOf, learnVision, planOf, planPoints, planEdge: edgeOf, tempoOf, fitWord: word, bestSet, rotationOf, jobOf, shareMinutes, choosePlans, gameTeaches });
})(window.GM = window.GM || {});
