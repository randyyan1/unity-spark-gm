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

  const EXTRA = 2;       // How many clips the coach can add to a session.
  const threatsOf = rival => GM.core.getTeamPlayers(rival.id, 'NBA').filter(x => !x.injury).sort((a, b) => b.overall - a.overall);

  const CLIPS = {
    attack(state, rival) {
      const shell = rival.tactics.defense;
      const ranked = Object.keys(GM.data.OFFENSE_NEEDS).map(name => [name, GM.core.counterOf(name, shell)]).sort((a, b) => b[1] - a[1]);
      return {
        title: `Beat ${shell}`,
        board: shell,
        facts: [['You run', GM.core.getUserTeam().tactics.offense]],
        options: three(ranked).map(([name]) => [name, name]),
        right: ranked[0][0],
        why: GM.data.OFFENSE_NEEDS[ranked[0][0]].about
      };
    },
    stop(state, rival) {
      const set = rival.tactics.offense;
      const ranked = Object.keys(GM.data.DEFENSE_NEEDS).map(name => [name, GM.core.counterOf(set, name)]).sort((a, b) => a[1] - b[1]);
      return {
        title: `Stop ${set}`,
        board: set,
        facts: [['You play', GM.core.getUserTeam().tactics.defense]],
        options: three(ranked).map(([name]) => [name, name]),
        right: ranked[0][0],
        why: GM.data.DEFENSE_NEEDS[ranked[0][0]].about
      };
    },
    star(state, rival, playerId) {
      const p = playerId ? GM.core.findPlayerById(playerId) : threatsOf(rival)[0];
      if (!p) return null;
      const r = GM.core.attributesFor(p);
      const ways = [['outside', r.three], ['drive', (r.layup + r.dunk) / 2], ['post', r.post]].sort((a, b) => b[1] - a[1]);
      const word = v => (v >= 85 ? 'Elite' : v >= 75 ? 'Strong' : v >= 65 ? 'Average' : 'Weak');
      const { STAR_THREATS } = GM.data;
      return {
        title: `Stop ${p.name}`,
        playerId: p.id,
        // Two things he does equally well are told apart, so the card always holds what is needed to answer.
        facts: [...(word(ways[0][1]) === word(ways[1][1]) ? [['Goes to first', { outside: 'The three', drive: 'The drive', post: 'The post' }[ways[0][0]]]] : []), ['Outside', word(r.three)], ['Driving', word((r.layup + r.dunk) / 2)], ['Post', word(r.post)]],
        options: Object.entries(STAR_THREATS).map(([id, t]) => [id, t]),
        right: ways[0][0],
        why: { outside: 'He lives behind the line.', drive: 'He wants the rim.', post: 'He wants it down low.' }[ways[0][0]]
      };
    },
    edge(state, rival) {
      const { EDGE_WORDS, nth } = GM.sim;
      const list = GM.sim.placesOf(state, rival.id);
      const [weak, mid, strong] = [list[list.length - 1], list[3], list[0]];
      return {
        title: `Beat the ${GM.core.nickname(rival)}`,
        facts: [strong, mid, weak].sort((a, b) => a[0].localeCompare(b[0])).map(([key, n]) => [EDGE_WORDS[key].replace(/^./, c => c.toUpperCase()), nth(n)]),
        options: [strong, mid, weak].sort((a, b) => a[0].localeCompare(b[0])).map(([key]) => [key, GM.data.TARGETS[key]]),
        right: weak[0],
        why: `${nth(weak[1])} in ${EDGE_WORDS[weak[0]]}.`
      };
    },
    last(state) {
      const g = state.press?.lastGame;
      if (!g || g.season !== state.season || g.day !== state.dayOfYear || !g.boards) return null;
      const them = GM.core.getTeam(g.oppId);
      const man = GM.core.findPlayerById(g.oppBest?.id);
      const right = g.boards[1] - g.boards[0] >= 6 ? 'boards' : g.oppBest && g.oppBest.pts > g.oppBest.expected + 5 ? 'star' : 'own';
      return {
        oppId: g.oppId,
        manId: man?.id || '',
        score: `${g.us}-${g.them}`,
        title: `Last game: ${g.won ? 'beat' : 'lost to'} the ${GM.core.nickname(them)} ${g.us}-${g.them}`,
        facts: [['Rebounds', `${g.boards[0]} to ${g.boards[1]}`], ...(man ? [[last(man), `${g.oppBest.pts} points, usually ${Math.round(g.oppBest.expected)}`]] : [])],
        options: [
          ['boards', 'Show the missed box-outs.'],
          ['star', 'Show their best man.'],
          ['own', 'Show our best trips.']
        ],
        right,
        why: { boards: 'You lost the glass.', star: 'He got loose.', own: 'Nothing to fix.' }[right]
      };
    }
  };

  /** Three clips. The last game comes first when there was one; the rest take turns, so no two days are the same. */
  function filmClips(state) {
    const rival = GM.sim.nextRival(state);
    const about = ['attack', 'star', 'stop', 'edge'];
    const turn = about.map((_, i) => about[(i + state.dayOfYear) % about.length]);
    return ['last', ...turn].map(id => clipOf(state, rival, id)).filter(Boolean).slice(0, 3);
  }

  /** One clip. `key` names it: its kind, and who it is about when that is somebody the coach picked. */
  function clipOf(state, rival, id, playerId) {
    const clip = CLIPS[id](state, rival, playerId);
    return clip && { id, key: clip.playerId ? `${id}:${clip.playerId}` : id, ...clip };
  }

  /** Everything on the next opponent that could be shown today, whether it is in the session or not. */
  function allClips(state) {
    const rival = GM.sim.nextRival(state);
    return [...['attack', 'stop', 'edge'].map(id => clipOf(state, rival, id)), ...threatsOf(rival).slice(0, 4).map(p => clipOf(state, rival, 'star', p.id))].filter(Boolean);
  }

  /** What the coach can still add: nothing twice, and only so many. */
  function clipsToAdd(film) {
    if (film.clips.filter(c => c.added).length >= EXTRA) return [];
    return allClips(GM.core.getState()).filter(c => !film.clips.some(x => x.key === c.key));
  }

  /** Puts a clip in right after the one just discussed. */
  function addClip(film, key) {
    const clip = clipsToAdd(film).find(c => c.key === key);
    if (clip) film.clips.splice(film.marks.length, 0, { ...clip, added: true });
    return !!clip;
  }

  function openFilm(how) {
    const state = GM.core.getState();
    const rival = GM.sim.nextRival(state);
    return { how, rivalId: rival.id, clips: filmClips(state), marks: [], asks: how === 'led' ? GM.sim.filmQuestions(state, rival) : [] };
  }

  function answerClip(film, said) {
    const clip = film.clips[film.marks.length];
    const right = said === clip.right;
    film.marks.push({ id: clip.id, title: clip.title, right, added: clip.added });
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
    // A clip the coach added is worth a little more, and so is a good answer to a player.
    const score = GM.core.clamp(Math.round(35 + (good / film.marks.length) * 60 + film.marks.filter(m => m.added && m.right).length * 2 + (film.lift || 0)), 20, 98);
    state.film = { season: state.season, day: next(state), club: state.userTeamId, how: film.how, rivalId: film.rivalId, score, grade: GM.sim.practiceGrade(score), marks: film.marks };
    GM.core.logDecision('training', film.how === 'led' ? 'film_led' : 'film_simulated', { grade: state.film.grade });
    GM.core.saveState();
    return { ok: true, message: `Film session ${state.film.grade}. ${good} of ${film.marks.length} points came across.` };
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

  Object.assign(GM.sim, { allClips, clipsToAdd, addClip, filmDone, filmToday, filmBar, filmClips, openFilm, answerClip, finishFilm, simulateFilm, filmSession });
})(window.GM = window.GM || {});
