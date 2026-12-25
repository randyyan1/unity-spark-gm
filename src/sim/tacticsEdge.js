(function (GM) {
  'use strict';

  GM.sim = GM.sim || {};

  /**
   * How much the coach and the plan are worth in a game, in rating points.
   *
   * A good coach whose system suits his players, counters the opponent and is well learned can be worth
   * seven or eight points of team rating, about four points on the scoreboard. That is enough for a weak
   * roster to beat good teams most nights and, with luck in a series, to win a title. A poor coach
   * running a system his players don't fit, and don't know yet, gives most of it back.
   */

  // Tempo as five plain choices instead of a slider. Each sets the pace number the match engines read.
  const TEMPOS = [
    { id: 'grind', label: 'Grind it out', pace: 92, hint: 'Long possessions and fewer shots. Keeps a weaker team close.' },
    { id: 'patient', label: 'Patient', pace: 97, hint: 'Work for a good look before you shoot.' },
    { id: 'balanced', label: 'Balanced', pace: 101, hint: 'Run when it is there, set up when it is not.' },
    { id: 'push', label: 'Push', pace: 106, hint: 'Get out in transition after every stop.' },
    { id: 'run', label: 'Run and gun', pace: 111, hint: 'Shoot early and wear them out. Young legs love it.' }
  ];

  const tempoOf = pace => TEMPOS.reduce((best, t) => (Math.abs(t.pace - pace) < Math.abs(best.pace - pace) ? t : best), TEMPOS[2]);

  // How each offense fares against each defense. Positive helps the offense.
  const COUNTERS = {
    '5-Out Pace': { 'Drop Coverage': 1.8, 'Switch Everything': -1.2, 'Ice Side P&R': 0.4, '2-3 Zone': 2.0, 'Full-Court Press': -0.6 },
    'Motion 2K': { 'Drop Coverage': 0.4, 'Switch Everything': 1.6, 'Ice Side P&R': 0.8, '2-3 Zone': -0.8, 'Full-Court Press': 0.8 },
    'Horns Flare': { 'Drop Coverage': 1.2, 'Switch Everything': 0.2, 'Ice Side P&R': 1.4, '2-3 Zone': 0.4, 'Full-Court Press': -1.2 },
    'Triangle Split': { 'Drop Coverage': -0.6, 'Switch Everything': 1.8, 'Ice Side P&R': 0.2, '2-3 Zone': 1.0, 'Full-Court Press': 1.4 },
    'Pick & Roll Spread': { 'Drop Coverage': 1.6, 'Switch Everything': -0.8, 'Ice Side P&R': -1.6, '2-3 Zone': 0.6, 'Full-Court Press': 0.2 }
  };

  // What each system asks of the players who run it: weights on the four rating groups, plus size.
  const NEEDS = {
    '5-Out Pace': { shooting: 0.6, iq: 0.2, physical: 0.2 },
    'Motion 2K': { iq: 0.5, technical: 0.3, shooting: 0.2 },
    'Horns Flare': { technical: 0.4, shooting: 0.4, iq: 0.2 },
    'Triangle Split': { iq: 0.5, technical: 0.3, size: 0.2 },
    'Pick & Roll Spread': { technical: 0.5, physical: 0.3, shooting: 0.2 },
    'Drop Coverage': { size: 0.5, physical: 0.3, iq: 0.2 },
    'Switch Everything': { physical: 0.5, iq: 0.3, versatility: 0.2 },
    'Ice Side P&R': { iq: 0.6, physical: 0.4 },
    '2-3 Zone': { size: 0.4, iq: 0.4, physical: 0.2 },
    'Full-Court Press': { physical: 0.6, youth: 0.4 }
  };

  const avg = list => (list.length ? list.reduce((a, b) => a + b, 0) / list.length : 0);
  const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
  const round = v => Math.round(v * 10) / 10;

  /** The eight players who play most, with the group ratings each system looks at. */
  function core(team, rotation) {
    const rot = rotation || GM.sim.selectRotation(team);
    const minutes = rot.minutesById || {};
    return [...rot.players].sort((a, b) => (minutes[b.id] || 0) - (minutes[a.id] || 0)).slice(0, 8);
  }

  function groupOf(p, key) {
    const b = p.buckets || p.ratings || {};
    return b[key] == null ? p.overall || 72 : b[key];
  }

  /** 0 means the players are an ordinary fit, positive means they suit it. Rating points, about -2 to +2. */
  function fitOf(players, system) {
    const needs = NEEDS[system];
    if (!needs || !players.length) return 0;
    const heights = players.map(p => p.heightCm || 200);
    const score = Object.entries(needs).reduce((sum, [key, w]) => {
      let v;
      if (key === 'size') v = 75 + (avg(heights) - 201) * 1.4;
      else if (key === 'versatility') v = 85 - (Math.max(...heights) - Math.min(...heights)) * 0.5;
      else if (key === 'youth') v = 75 + (26.5 - avg(players.map(p => p.age || 26))) * 2.5;
      else v = avg(players.map(p => groupOf(p, key)));
      return sum + w * v;
    }, 0);
    const base = avg(players.map(p => p.overall || 72));
    // Measured against the players' own level, so a good team is not a good fit for everything by default.
    return clamp((score - base) * 0.22, -2.2, 2.2);
  }

  /** Fast tempos suit young, athletic players; slow ones suit smart, older ones and teams short on talent. */
  function tempoFit(players, pace) {
    if (!players.length) return 0;
    const legs = avg(players.map(p => groupOf(p, 'physical'))) - avg(players.map(p => groupOf(p, 'iq')));
    const age = avg(players.map(p => p.age || 26)) - 26.5;
    const speed = (pace - 101) / 10;
    return clamp(speed * (legs * 0.08 - age * 0.25), -1.2, 1.2);
  }

  const coachOf = team => team.staff?.headCoach?.rating || 78;
  const knownOf = team => (GM.sim.familiarityOf ? GM.sim.familiarityOf(team) : 65);

  /**
   * The edge one team's coach and plan give it against another, with the reasons in words.
   * Options: isPlayoff (adjustments matter more in a series), rotation and oppRotation (already picked).
   */
  function tacticalEdge(team, opp, options = {}) {
    const t = team.tactics || {};
    const o = (opp && opp.tactics) || {};
    const coach = coachOf(team);
    const mine = core(team, options.rotation);
    const theirs = opp ? core(opp, options.oppRotation) : [];
    // A great coach gets more out of the same plan; a weak one gets less.
    const skill = 0.55 + clamp(coach - 62, 0, 36) / 36;
    const parts = {
      coach: (coach - 80) * 0.16,
      fit: (fitOf(mine, t.offense) + fitOf(mine, t.defense)) * 0.75 + tempoFit(mine, t.pace || 101),
      matchup: opp ? (COUNTERS[t.offense]?.[o.defense] || 0) - (COUNTERS[o.offense]?.[t.defense] || 0) : 0,
      known: (knownOf(team) - 60) * 0.045 + ((t.vision?.level || 0) * 0.015)
    };
    // A side that can't match the other for talent gains by slowing the game down.
    if (opp && options.talentGap != null && options.talentGap < -2 && (t.pace || 101) <= 97) parts.fit += Math.min(1.2, -options.talentGap * 0.12);
    let total = parts.coach + skill * (parts.fit + parts.matchup) + parts.known;
    if (options.isPlayoff) total *= 1.25;
    total = clamp(total, -6, 9);
    return {
      total: round(total),
      parts: { coach: round(parts.coach), fit: round(skill * parts.fit), matchup: round(skill * parts.matchup), known: round(parts.known) },
      reasons: reasonsFor(team, opp, parts, skill)
    };
  }

  function reasonsFor(team, opp, parts, skill) {
    const t = team.tactics || {};
    const out = [];
    const coach = coachOf(team);
    out.push({ good: parts.coach >= 0, text: `${team.staff?.headCoach?.name || 'Your coach'} (${coach}) ${coach >= 86 ? 'is one of the best at getting a plan across' : coach >= 78 ? 'gets a plan across well enough' : 'struggles to get a plan across'}.` });
    const fit = skill * parts.fit;
    out.push({ good: fit >= 0, text: fit >= 1 ? `The players suit ${t.offense} and ${t.defense}.` : fit <= -1 ? `${t.offense} and ${t.defense} ask for things these players don't do well.` : `The players are an ordinary fit for ${t.offense} and ${t.defense}.` });
    if (opp) {
      const m = skill * parts.matchup;
      out.push({ good: m >= 0, text: m >= 1 ? `${t.offense} picks apart their ${opp.tactics.defense}.` : m <= -1 ? `Their ${opp.tactics.offense} hurts your ${t.defense}, and ${t.offense} gets little against ${opp.tactics.defense}.` : `Neither plan has the better of the other.` });
    }
    out.push({ good: parts.known >= 0, text: parts.known >= 0 ? 'The squad knows the system well.' : 'The squad is still learning the system.' });
    return out;
  }

  /** Every game played in a system teaches it a little, on top of training. */
  function learnFromGame(team) {
    const t = team.tactics;
    if (!t) return;
    t.familiarity = t.familiarity || { offense: {}, defense: {} };
    ['offense', 'defense'].forEach(side => {
      const known = t.familiarity[side];
      known[t[side]] = Math.min(100, (known[t[side]] == null ? 25 : known[t[side]]) + 0.3);
    });
  }

  Object.assign(GM.sim, { TEMPOS, tempoOf, COUNTERS, tacticalEdge, learnFromGame });
})(window.GM = window.GM || {});
