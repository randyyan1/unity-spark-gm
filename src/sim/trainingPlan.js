(function (GM) {
  'use strict';

  GM.sim = GM.sim || {};

  /**
   * Planning ahead. The weekly schedule repeats; single days can be planned three weeks out and win over it.
   * Whenever the user picks a session, the staff say what they would pick and why.
   */

  const AHEAD = 21;
  const FORMER = { assistantOffense: 'assistant', assistantDefense: 'assistant', fitnessCoach: 'trainer', filmCoach: 'assistant', gameAnalyst: 'analyst' };
  const keyOf = (state, day) => `${state.season}-${day}`;
  const avg = list => GM.core.avg(list);

  /** Who speaks for a post, and how good its people are. Saves from before the full staff only have the lead jobs. */
  const staffVoice = (team, post) => (GM.staff ? GM.staff.voice(team, post) : team.staff?.[post] || team.staff?.[FORMER[post]]) || null;
  const staffPeople = (team, post) => (GM.staff ? GM.staff.people(team, post) : [staffVoice(team, post)].filter(Boolean));
  const staffRating = (team, post, player) => (GM.staff ? GM.staff.rating(team, post, player) : staffVoice(team, post)?.rating || 60);

  // ---- the days ---------------------------------------------------------------

  /** What a day holds: planned for that day, or else the repeating week. */
  function dayPlan(state, day) {
    const team = GM.core.getUserTeam();
    const week = team.training.schedule[day % 7];
    const own = team.training.ahead?.[keyOf(state, day)];
    return { day, sessions: (own?.sessions || week).slice(), pace: own?.pace || 'normal', own: !!own };
  }

  function setDayPlan(day, change) {
    const state = GM.core.getState();
    const team = GM.core.getUserTeam();
    const { sessions, pace } = { ...dayPlan(state, day), ...change };
    const ahead = team.training.ahead = team.training.ahead || {};
    const plain = pace === 'normal' && sessions.every((id, i) => id === team.training.schedule[day % 7][i]);
    if (plain) delete ahead[keyOf(state, day)];
    else ahead[keyOf(state, day)] = { sessions, pace };
    GM.core.saveState();
  }

  /** The day being played stays until the next one, because the day report still names its sessions. */
  function forgetPastDays(state) {
    const training = GM.core.getUserTeam().training;
    Object.keys(training.ahead || {}).forEach(key => {
      const [season, day] = key.split('-').map(Number);
      if (season !== state.season || day < state.dayOfYear) delete training.ahead[key];
    });
  }

  /** The user's game on a coming day: { oppId, home, round }, or null. Playoff games are only known a day ahead. */
  function gameOn(state, day) {
    const away = day - state.dayOfYear;
    if (away < 1) return null;
    const side = g => ({ oppId: g.homeId === state.userTeamId ? g.awayId : g.homeId, home: g.homeId === state.userTeamId });
    if (away === 1) {
      const next = GM.sim.nextUserMatch(state);
      return next ? side(next) : null;
    }
    if (state.phaseIndex > 3) return null;
    const round = (state.schedule || []).find(r => r.round === (state.gamesPlayed || 0) + away);
    const game = round?.games.find(g => g.homeId === state.userTeamId || g.awayId === state.userTeamId);
    return game ? { ...side(game), round: round.round } : null;
  }

  function daysAhead(state) {
    return Array.from({ length: AHEAD }, (_, i) => {
      const day = state.dayOfYear + 1 + i;
      return { ...dayPlan(state, day), game: gameOn(state, day) };
    });
  }

  // ---- what the staff would pick --------------------------------------------------

  const loadOf = ids => ids.reduce((s, id) => s + (GM.data.TRAINING_SESSIONS[id]?.load || 0), 0);
  const EDGE_WORDS = { three: 'three-point shooting', post: 'post scoring', rebound: 'rebounding', perimD: 'perimeter defense', interiorD: 'rim protection', speed: 'speed', pass: 'passing' };

  /** Where a club stands in the league at each thing: [[key, place]], best first. */
  function placesOf(state, teamId, rows = GM.sim.teamAnalytics(state)) {
    return Object.keys(EDGE_WORDS).map(key => [key, GM.sim.rankOf(rows, teamId, r => r.profile[key])]).sort((a, b) => a[1] - b[1]);
  }

  const nth = n => `${n}${['th', 'st', 'nd', 'rd'][n % 100 > 10 && n % 100 < 14 ? 0 : n % 10] || 'th'}`;

  /**
   * Recommendations for one session: [{ session, people: [{ name, post }], why }]. `day` is a day of the season, or
   * null for the repeating week. `beside` is what else is on that day and `around` the days on both sides of it.
   */
  function sessionAdvice(state, { day = null, beside = [], around = [] } = {}) {
    const team = GM.core.getUserTeam();
    const rows = GM.sim.teamAnalytics(state);
    const places = Object.fromEntries(placesOf(state, team.id, rows));
    const said = [];
    const add = (post, session, why) => {
      const who = staffVoice(team, post);
      if (!who || beside.includes(session)) return;
      const same = said.find(x => x.session === session);
      if (!same) said.push({ session, people: [{ name: who.name, post }], why });
      else if (!same.people.some(p => p.name === who.name)) same.people.push({ name: who.name, post });
    };

    const { offense, defense, familiarity } = team.tactics;
    const [knowOff, knowDef] = [familiarity?.offense[offense] ?? 25, familiarity?.defense[defense] ?? 25];
    if (knowOff < 80 && !beside.includes('offense_install')) add('assistantOffense', 'offense_install', `The team knows ${offense} at ${Math.round(knowOff)} of 100.`);
    else if (places.pass > places.three) add('assistantOffense', 'skills', `You are ${nth(places.pass)} in the league for passing.`);
    else add('assistantOffense', 'shooting', `You are ${nth(places.three)} in the league for three-point shooting.`);
    if (knowDef < 80 && !beside.includes('defense_install')) add('assistantDefense', 'defense_install', `The team knows ${defense} at ${Math.round(knowDef)} of 100.`);
    else add('assistantDefense', 'defense', `You are ${nth(places.perimD)} in the league for perimeter defense.`);

    const eight = GM.core.getTeamPlayers(team.id, 'NBA').filter(p => !p.injury).sort((a, b) => b.overall - a.overall).slice(0, 8);
    const legs = Math.round(avg(eight.map(p => p.fitness || 90)));
    const soon = day == null || day - state.dayOfYear <= 3;
    const near = around.slice(2, 4).flat();
    const lifts = [...around.flat(), ...beside].filter(id => id === 'strength').length;
    if (soon && legs < 64) add('fitnessCoach', loadOf(beside) > 1 ? 'recovery' : 'rest', `Your top eight are down to ${legs} fitness.`);
    else if (loadOf([...near, ...beside]) > 5.5) add('fitnessCoach', 'recovery', 'The days around it are heavy.');
    else if (lifts < 1) add('fitnessCoach', 'strength', 'Nobody lifts in the days around it.');
    else if (lifts < 2 && !near.includes('strength')) add('fitnessCoach', 'strength', 'Two lifts a week build muscle. One only keeps it.');
    else add('fitnessCoach', 'recovery', 'There is enough weight work around it.');

    const game = day == null ? null : gameOn(state, day);
    if (game) {
      const them = GM.core.nickname(GM.core.getTeam(game.oppId));
      const list = placesOf(state, game.oppId, rows);
      const [[best, high], [worst, low]] = [list[0], list[list.length - 1]];
      const answer = { three: 'defense', post: 'strength', rebound: 'strength', perimD: 'skills', interiorD: 'shooting', speed: 'recovery', pass: 'defense' };
      const attack = { perimD: 'shooting', interiorD: 'skills', rebound: 'strength' };
      if (attack[worst]) add('gameAnalyst', attack[worst], `The ${them} are only ${nth(low)} in ${EDGE_WORDS[worst]}. Go after it.`);
      else add('gameAnalyst', answer[best], `The ${them} are ${nth(high)} in ${EDGE_WORDS[best]}. Get ready for it.`);
    }
    return said;
  }

  /** Recommendations for one slot of a coming day. */
  function adviceFor(state, day, slot) {
    const beside = dayPlan(state, day).sessions.filter((_, i) => i !== slot);
    const around = [-3, -2, -1, 1, 2, 3].map(d => dayPlan(state, day + d).sessions);
    return sessionAdvice(state, { day, beside, around });
  }

  /** Recommendations for one slot of the repeating week. */
  function weekAdvice(state, d, slot) {
    const { schedule } = GM.core.getUserTeam().training;
    return sessionAdvice(state, { beside: schedule[d].filter((_, i) => i !== slot), around: [-3, -2, -1, 1, 2, 3].map(x => schedule[(d + x + 7) % 7]) });
  }

  /** The staff plan the next seven days that have not been practiced yet, one after the other. */
  function planWeekByStaff(state) {
    const from = state.dayOfYear + (GM.sim.practiceDone(state) ? 2 : 1);
    for (let day = from; day < from + 7; day += 1) {
      // Their fitness coach has a say in every day; the rest take turns.
      const fit = list => list.find(a => a.people.some(p => p.post === 'fitnessCoach'));
      setDayPlan(day, { sessions: ['rest', 'rest'], pace: 'normal' });
      const talk = adviceFor(state, day, 0).filter(a => !a.people.every(p => p.post === 'fitnessCoach'));
      const first = talk[(day - from) % talk.length]?.session || 'shooting';
      setDayPlan(day, { sessions: [first, 'rest'] });
      setDayPlan(day, { sessions: [first, fit(adviceFor(state, day, 1))?.session || 'recovery'] });
    }
    GM.core.logDecision('training', 'staff_week', {});
    GM.core.saveState();
    return { ok: true, message: 'Your staff planned the next seven days.' };
  }

  Object.assign(GM.sim, {
    staffVoice, staffPeople, staffRating, dayPlan, setDayPlan, forgetPastDays, gameOn, daysAhead,
    placesOf, sessionAdvice, adviceFor, weekAdvice, planWeekByStaff, nth, EDGE_WORDS
  });
})(window.GM = window.GM || {});
