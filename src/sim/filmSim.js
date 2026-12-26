(function (GM) {
  'use strict';

  GM.sim = GM.sim || {};

  /**
   * A film session before every game, led by the coach or by the staff. Three clips on the next opponent and the last
   * game; at each one the coach says what the team should take from it. What they take in shows up the next day in how
   * well they know the plan.
   */

  const next = state => (state.dayOfYear || 1) + 1;
  const last = p => p.name.split(' ').slice(1).join(' ') || p.name;
  const isNow = (state, x) => !!x && x.season === state.season && x.day === next(state) && x.club === state.userTeamId;
  const filmDone = state => (isNow(state, state.film) ? state.film : null);

  /** The film that counts for the day being played. */
  function filmToday(state, team) {
    const f = state.film;
    return f && team.id === state.userTeamId && f.club === team.id && f.season === state.season && f.day === state.dayOfYear ? f : null;
  }

  /** Why there is no film now, or ''. */
  function filmBar(state) {
    if (state.job?.status === 'fired') return 'You have no team to coach.';
    if (filmDone(state)) return 'You have already watched film. The next session is after your next day.';
    if (!GM.sim.nextRival(state)) return 'There is no opponent to watch right now.';
    return '';
  }

  /** The best, a middling and the worst choice, always in the same order on the card. */
  const three = ranked => [ranked[0], ranked[Math.floor(ranked.length / 2)], ranked[ranked.length - 1]].sort((a, b) => a[0].localeCompare(b[0]));

  const CLIPS = {
    attack(state, rival) {
      const shell = rival.tactics.defense;
      const ranked = Object.keys(GM.data.OFFENSE_NEEDS).map(name => [name, GM.core.counterOf(name, shell)]).sort((a, b) => b[1] - a[1]);
      return {
        title: `Their defense: ${shell}`,
        board: shell,
        text: 'What do we run at it?',
        facts: [['How it works', GM.data.DEFENSE_NEEDS[shell].about], ['You run', GM.core.getUserTeam().tactics.offense]],
        options: three(ranked).map(([name]) => [name, name, GM.data.OFFENSE_NEEDS[name].about.replace(/\.$/, '')]),
        right: ranked[0][0],
        why: `${ranked[0][0]} hurts ${shell} the most.`
      };
    },
    stop(state, rival) {
      const set = rival.tactics.offense;
      const ranked = Object.keys(GM.data.DEFENSE_NEEDS).map(name => [name, GM.core.counterOf(set, name)]).sort((a, b) => a[1] - b[1]);
      return {
        title: `Their offense: ${set}`,
        board: set,
        text: 'What takes it away?',
        facts: [['How it works', GM.data.OFFENSE_NEEDS[set].about], ['You play', GM.core.getUserTeam().tactics.defense]],
        options: three(ranked).map(([name]) => [name, name, GM.data.DEFENSE_NEEDS[name].about.replace(/\.$/, '')]),
        right: ranked[0][0],
        why: `${ranked[0][0]} gives ${set} the most trouble.`
      };
    },
    star(state, rival) {
      const p = GM.core.getTeamPlayers(rival.id, 'NBA').filter(x => !x.injury).sort((a, b) => b.overall - a.overall)[0];
      if (!p) return null;
      const r = GM.core.attributesFor(p);
      const ways = [['outside', r.three], ['drive', (r.layup + r.dunk) / 2], ['post', r.post]].sort((a, b) => b[1] - a[1]);
      const word = v => (v >= 85 ? 'Elite' : v >= 75 ? 'Strong' : v >= 65 ? 'Average' : 'Weak');
      const { STAR_THREATS } = GM.data;
      return {
        title: `Their best man: ${p.name}`,
        playerId: p.id,
        text: `How do we guard ${last(p)}?`,
        // Two things he does equally well are told apart, so the card always holds what is needed to answer.
        facts: [...(word(ways[0][1]) === word(ways[1][1]) ? [['Goes to first', { outside: 'The three', drive: 'The drive', post: 'The post' }[ways[0][0]]]] : []), ['Outside', word(r.three)], ['Driving', word((r.layup + r.dunk) / 2)], ['Post', word(r.post)]],
        options: Object.entries(STAR_THREATS).map(([id, t]) => [id, t.say, t.hint]),
        right: ways[0][0],
        why: { outside: 'Most of his damage starts behind the line.', drive: 'He wants the rim. Make him pull up.', post: 'Once he has it down there it is too late.' }[ways[0][0]]
      };
    },
    edge(state, rival) {
      const { EDGE_WORDS, nth } = GM.sim;
      const list = GM.sim.placesOf(state, rival.id);
      const [weak, mid, strong] = [list[list.length - 1], list[3], list[0]];
      return {
        title: `Where the ${GM.core.nickname(rival)} can be beaten`,
        text: 'What do we go after?',
        facts: [strong, mid, weak].sort((a, b) => a[0].localeCompare(b[0])).map(([key, n]) => [EDGE_WORDS[key].replace(/^./, c => c.toUpperCase()), `${nth(n)} in the league`]),
        options: [strong, mid, weak].sort((a, b) => a[0].localeCompare(b[0])).map(([key]) => [key, GM.data.TARGETS[key], `If ${EDGE_WORDS[key]} is their soft spot`]),
        right: weak[0],
        why: `They are only ${nth(weak[1])} in ${EDGE_WORDS[weak[0]]}.`
      };
    },
    last(state) {
      const g = state.press?.lastGame;
      if (!g || g.season !== state.season || g.day !== state.dayOfYear || !g.boards) return null;
      const them = GM.core.getTeam(g.oppId);
      const man = GM.core.findPlayerById(g.oppBest?.id);
      const right = g.boards[1] - g.boards[0] >= 6 ? 'boards' : g.oppBest && g.oppBest.pts > g.oppBest.expected + 5 ? 'star' : 'own';
      return {
        title: `Last game: ${g.won ? 'won' : 'lost'} ${g.us}-${g.them} against the ${GM.core.nickname(them)}`,
        text: 'What do they need to see again?',
        facts: [['Rebounds', `${g.boards[0]} to ${g.boards[1]}`], ...(man ? [[last(man), `${g.oppBest.pts} points, ${Math.round(g.oppBest.expected)} on a normal night`]] : [])],
        options: [
          ['boards', 'Every shot we did not box out.', 'When they won the glass'],
          ['star', 'Their best man, all his baskets.', 'When one man got loose'],
          ['own', 'Our own best trips.', 'When neither hurt you']
        ],
        right,
        why: { boards: 'They beat you to too many rebounds.', star: 'He scored well above his average.', own: 'Nothing they did needs fixing. Your own good trips are worth repeating.' }[right]
      };
    }
  };

  /** Three clips. The last game comes first when there was one; the rest take turns, so no two days are the same. */
  function filmClips(state) {
    const rival = GM.sim.nextRival(state);
    const about = ['attack', 'star', 'stop', 'edge'];
    const turn = about.map((_, i) => about[(i + state.dayOfYear) % about.length]);
    return ['last', ...turn].map(id => { const clip = CLIPS[id](state, rival); return clip && { id, ...clip }; }).filter(Boolean).slice(0, 3);
  }

  function openFilm(how) {
    const state = GM.core.getState();
    return { how, rivalId: GM.sim.nextRival(state).id, clips: filmClips(state), marks: [] };
  }

  function answerClip(film, said) {
    const clip = film.clips[film.marks.length];
    const right = said === clip.right;
    film.marks.push({ id: clip.id, title: clip.title, right });
    return right;
  }

  /** Clips not reached are shown by the staff. A better film coach sees more in them. */
  function finishFilm(film) {
    const state = GM.core.getState();
    const team = GM.core.getUserTeam();
    const sees = GM.core.clamp(0.25 + (GM.sim.staffRating(team, 'filmCoach') - 60) * 0.0125, 0.15, 0.75);
    while (film.marks.length < film.clips.length) {
      const clip = film.clips[film.marks.length];
      answerClip(film, Math.random() < sees ? clip.right : '');
      film.marks[film.marks.length - 1].staff = film.how === 'led';
    }
    const good = film.marks.filter(m => m.right).length;
    const score = Math.round(35 + (good / film.marks.length) * 60);
    state.film = { season: state.season, day: next(state), club: state.userTeamId, how: film.how, rivalId: film.rivalId, score, grade: GM.sim.practiceGrade(score), marks: film.marks };
    GM.core.logDecision('training', film.how === 'led' ? 'film_led' : 'film_simulated', { grade: state.film.grade });
    GM.core.saveState();
    return { ok: true, message: `${film.how === 'led' ? 'Film session over' : 'The staff ran the film session'}: ${state.film.grade}. ${good} of ${film.marks.length} points came across.` };
  }

  function simulateFilm() {
    const bar = filmBar(GM.core.getState());
    if (bar) return { ok: false, message: bar };
    return finishFilm(openFilm('simulated'));
  }

  /** What the film adds to a day's training, in the same terms as a session. */
  function filmSession(film) {
    const worth = film.score / 100;
    return { load: 0, gains: { iq: 0.15 * worth }, famOff: 0.6 * worth, famDef: 0.6 * worth };
  }

  Object.assign(GM.sim, { filmDone, filmToday, filmBar, filmClips, openFilm, answerClip, finishFilm, simulateFilm, filmSession });
})(window.GM = window.GM || {});
