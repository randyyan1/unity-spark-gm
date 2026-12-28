(function (GM) {
  'use strict';

  GM.sim = GM.sim || {};

  /**
   * What is said in the film room besides the clips: players ask, and the coach can praise or criticize a player or one
   * of the staff. Everything needed to judge it is on the screen: the numbers that matter, and what kind of person it is.
   */

  const WORDS = 2;       // How many people the coach turns to in one session.
  const REST = 4;        // Days before the same person can be singled out again.
  const LASTS = 3;       // Days a word stays with one of the staff.
  const { clamp } = GM.core;
  const today = state => state.season * 1000 + (state.dayOfYear || 1);
  const first = p => p.name.split(' ')[0];
  const move = (p, key, by, from) => { p[key] = clamp((p[key] ?? from) + by, key === 'form' ? 40 : 1, key === 'form' ? 99 : 100); };

  // ---- questions -------------------------------------------------------------------

  const LATER = ['later', 'Not now.'];
  const surname = name => name.split(' ').slice(1).join(' ') || name;

  // Whose side of the ball a clip or a question is on.
  const SIDE = { attack: 'offense', edge: 'offense', last: 'offense', stop: 'defense', star: 'defense', shoot: 'offense', double: 'offense', run: 'offense', screen: 'defense', help: 'defense' };

  /** The assistant who speaks up on it, with his place in the room, or null when there is none. */
  function filmHelper(id) {
    const who = GM.sim.helperFor(SIDE[id]);
    const index = who ? GM.match.crewInRoom(GM.core.getUserTeam()).findIndex(c => c.id === who.id) : -1;
    return who && { ...who, short: surname(who.name), index };
  }

  /** What that assistant takes from a clip: { name, index, pick }. Better ones are right more often. */
  function filmTake(clip, rng = Math.random) {
    const who = filmHelper(clip.id);
    if (!who) return null;
    const other = clip.options.filter(o => o[0] !== clip.right);
    return { name: who.short, index: who.index, pick: rng() < who.sees ? clip.right : other[Math.floor(rng() * other.length)][0] };
  }

  /** Each looks for somebody who would ask it, and returns what the answer hangs on. */
  const QUESTIONS = {
    shoot({ squad, rate }) {
      const p = squad.filter(x => x.pos !== 'C').sort((a, b) => Math.abs(rate(b).three - 74) - Math.abs(rate(a).three - 74))[0];
      return p && { p, text: 'If I am open in the corner, do I let it go?', facts: [['Three-point', rate(p).three]], options: [['yes', 'Shoot it.'], ['no', 'Drive or move it.']], right: rate(p).three >= 74 ? 'yes' : 'no' };
    },
    double({ squad, rate }) {
      const p = [...squad].sort((a, b) => rate(b).post - rate(a).post)[0];
      return p && { p, text: 'If they double me, do I go up or kick it out?', facts: [['Post', rate(p).post], ['Passing', rate(p).pass]], options: [['up', 'Go up strong.'], ['out', 'Kick it out.']], right: rate(p).pass >= rate(p).post - 12 ? 'out' : 'up' };
    },
    screen({ squad, team, rate }) {
      const p = squad.filter(x => x.pos !== 'C').sort((a, b) => rate(b).perimD - rate(a).perimD)[0];
      const shell = team.tactics.defense;
      return p && { p, text: 'When they screen me, do we switch?', facts: [['You play', shell]], options: [['switch', 'Switch it.'], ['stay', 'Fight over it.']], right: shell === 'Switch Everything' ? 'switch' : 'stay' };
    },
    help({ squad, star, rate }) {
      const p = star && squad.filter(x => Math.abs((x.heightCm || 200) - (star.heightCm || 200)) < 12).sort((a, b) => rate(b).perimD - rate(a).perimD)[0];
      return p && { p, text: `Do I get help on ${star.name}?`, facts: [[star.name, star.overall], ['His defense', rate(p).perimD]], options: [['help', 'Help is coming.'], ['alone', 'He is yours.']], right: star.overall - rate(p).perimD >= 8 ? 'help' : 'alone' };
    },
    run({ squad, places, rate }) {
      const p = squad.filter(x => x.pos === 'PG' || x.pos === 'SG').sort((a, b) => rate(b).speed - rate(a).speed)[0];
      return p && places.us !== places.them && { p, text: 'Do we push it off their misses?', facts: [['Our speed', GM.sim.nth(places.us)], ['Theirs', GM.sim.nth(places.them)]], options: [['run', 'Every time.'], ['walk', 'Slow it down.']], right: places.us < places.them ? 'run' : 'walk' };
    }
  };

  /** Two questions for a session, each after one of its clips and from somebody else. */
  function filmQuestions(state, rival) {
    const team = GM.core.getUserTeam();
    const rate = p => { const r = GM.core.attributesFor(p); return Object.fromEntries(Object.entries(r).map(([k, v]) => [k, Math.round(v)])); };
    const speed = id => GM.sim.placesOf(state, id).find(x => x[0] === 'speed')[1];
    const squad = GM.core.getTeamPlayers(team.id, 'NBA').filter(p => !p.injury).sort((a, b) => b.overall - a.overall).slice(0, 10);
    const about = {
      team, rate,
      star: GM.core.getTeamPlayers(rival.id, 'NBA').filter(p => !p.injury).sort((a, b) => b.overall - a.overall)[0],
      places: { us: speed(team.id), them: speed(rival.id) }
    };
    const ids = Object.keys(QUESTIONS);
    const list = [];
    for (let i = 0; i < ids.length && list.length < 2; i += 1) {
      const id = ids[(i * 2 + state.dayOfYear) % ids.length];
      const q = QUESTIONS[id]({ ...about, squad: squad.filter(p => !list.some(x => x.playerId === p.id)) });
      const helper = q && filmHelper(id);
      if (q) list.push({ id, helper, after: list.length, playerId: q.p.id, name: q.p.name, text: q.text, facts: q.facts, options: [...q.options, helper ? ['staff', `Let ${helper.short} answer.`] : LATER], right: q.right });
    }
    return list;
  }

  /** The question that comes after the clip just answered, if there is one still open. */
  const questionNow = film => (film.asks || []).find(q => q.after === film.marks.length - 1 && !q.said) || null;

  function answerQuestion(film, q, said) {
    const p = GM.core.findPlayerById(q.playerId);
    if (said === 'staff') return helperAnswers(film, q, p);
    const right = said === q.right;
    q.said = said;
    film.lift = (film.lift || 0) + (right ? 4 : said === 'later' ? -1 : -3);
    move(p, 'trust', right ? 1.5 : -1.5, 60);
    if (right) move(p, 'morale', 1, 75);
    const better = q.options.find(o => o[0] === q.right)[1];
    const extra = right && GM.dialogueEngine && GM.data.DIALOGUE_BANK?.FILM_LINES
      ? ` ${GM.dialogueEngine.pickOne('film', GM.data.DIALOGUE_BANK.FILM_LINES)}`
      : '';
    return { right, text: right ? `Got it, Coach.${extra}` : said === 'later' ? 'He wanted an answer.' : `Better: ${better}` };
  }

  /** An assistant takes the question. It spares the coach a guess, is worth less, and depends on how good he is. */
  function helperAnswers(film, q, p, rng = Math.random) {
    const right = rng() < q.helper.sees;
    q.said = 'staff';
    film.lift = (film.lift || 0) + (right ? 2 : -2);
    move(p, 'trust', right ? 0.5 : -0.5, 60);
    return { right, helper: q.helper.index, text: right ? `${q.helper.short} clears it up.` : `${q.helper.short} leaves him guessing.` };
  }

  // ---- praise and criticism ----------------------------------------------------------

  // What of the club's play each job answers for.
  const AREAS = {
    assistantOffense: 'pass', assistantDefense: 'perimD', shootingCoach: 'three', skillsCoach: 'pass', defenseCoach: 'interiorD',
    fitnessCoach: 'speed', developmentCoach: 'post', filmCoach: 'perimD', trainer: 'speed'
  };

  /** Everybody the coach can turn to today: { id, name, staff, index, facts, deserved }. Deserved runs from -1 to 1. */
  function filmPeople(film) {
    const state = GM.core.getState();
    const team = GM.core.getUserTeam();
    const said = film.words || [];
    const free = x => !said.some(w => w.id === x.id) && today(state) - (x.wordAt || -REST) >= REST;
    const players = GM.core.getTeamPlayers(team.id, 'NBA').filter(p => !p.injury).sort((a, b) => b.overall - a.overall).slice(0, 14).filter(free).map(p => {
      const form = Math.round(p.form || 74);
      return {
        id: p.id, name: p.name, staff: false,
        facts: [['Form', form >= 78 ? 'Hot' : form <= 70 ? 'Cold' : 'Steady'], ['Morale', Math.round(p.morale ?? 75)], ['Character', GM.core.personalityLabel(p)]],
        deserved: form >= 78 ? 1 : form <= 70 ? -1 : 0
      };
    });
    const places = Object.fromEntries(GM.sim.placesOf(state, team.id));
    const crew = GM.match.crewInRoom(team).map((c, index) => ({ c, index })).filter(({ c }) => free(c)).map(({ c, index }) => {
      const key = AREAS[c.post] || 'speed';
      return {
        id: c.id, name: c.name, staff: true, index,
        facts: [['Job', GM.data.STAFF_POSTS[c.post].label], [GM.sim.EDGE_WORDS[key].replace(/^./, x => x.toUpperCase()), GM.sim.nth(places[key])]],
        deserved: places[key] <= 10 ? 1 : places[key] >= 21 ? -1 : 0
      };
    });
    return { left: WORDS - said.length, players, crew };
  }

  /** Praise or criticize one of them, in front of everybody. How it lands depends on whether it is fair, and on who it is. */
  function speakTo(film, id, tone) {
    const state = GM.core.getState();
    const team = GM.core.getUserTeam();
    const list = filmPeople(film);
    const who = [...list.players, ...list.crew].find(x => x.id === id);
    if (!who || list.left <= 0) return null;
    const hard = tone === 'criticize';
    const fair = hard ? -who.deserved : who.deserved;
    let well;
    let text;
    if (who.staff) {
      const c = GM.staff.find(team, id);
      well = fair > 0 || (fair === 0 && !hard);
      const by = fair > 0 ? 3 : fair < 0 ? -3 : hard ? -2 : 1;
      c.wordAt = today(state);
      c.word = { until: today(state) + LASTS, by };
      GM.bonds.move('staff', c, by * 1.5, by > 0 ? 'You praised their work' : hard ? 'You were hard on them' : 'You praised work that was not good');
      text = by > 0 ? `Works harder for ${LASTS} days.` : fair < 0 && !hard ? 'Takes it easy for a few days.' : 'Did not deserve that.';
    } else {
      const p = GM.core.findPlayerById(id);
      const q = GM.core.ensurePersonality(p);
      p.wordAt = today(state);
      // Being told off suits those who are driven and level; being praised suits nearly everyone who has earned it.
      const takes = hard ? fair * 2.5 + (q.determination - 10) * 0.22 + (q.professionalism - 10) * 0.16 + (q.temperament - 10) * 0.16 : fair * 2 + 0.8 + (q.ambition - 10) * 0.05;
      well = takes > 0;
      if (hard) {
        move(p, 'form', well ? 4 : -1, 74);
        move(p, 'morale', well ? -1 : -5, 75);
        move(p, 'trust', well ? 0 : -4, 60);
      } else {
        move(p, 'morale', well ? 3 : 0, 75);
        move(p, 'trust', well ? 1 : -2, 60);
        if (well) move(p, 'form', 1, 74);
      }
      text = hard ? (well ? `${first(p)} wants to answer you on the floor.` : fair > 0 ? `True, but ${first(p)} shuts down.` : `${first(p)} thinks that is unfair.`)
        : well ? `${first(p)} sits up straight.` : `${first(p)} knows he has not earned it.`;
    }
    film.words = [...(film.words || []), { id, name: who.name, tone, well }];
    GM.core.logDecision('talk', who.staff ? `film_staff_${tone}` : `film_${tone}`, { good: well });
    return { well, text, staff: who.staff, index: who.index, name: who.name };
  }

  Object.assign(GM.sim, { filmQuestions, filmHelper, filmTake, questionNow, answerQuestion, filmPeople, speakTo });
})(window.GM = window.GM || {});
