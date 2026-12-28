(function (GM) {
  'use strict';

  /**
   * Who works for a club. The best person in each job is team.staff[post], anyone sharing the job is in team.crew.
   * A job can be empty, so read staff through here: rating() for formulas, voice() for whoever speaks.
   * At the user's club the head coach is the user.
   */

  const EMPTY = 60;      // What an unfilled job counts as.
  const AWAY = 4;        // Taken off while the person is out watching a target (GM.targets).
  const BEST_AT = 6;     // Added when the work is what the person is best at.
  const HELP = 0.06;     // What each helper adds, per point above an empty job.

  const posts = () => GM.data.STAFF_POSTS;
  const byRating = (a, b) => b.rating - a.rating;

  const lead = (team, post) => team.staff?.[post] || null;

  /** Everyone in a job, best first. */
  function people(team, post) {
    const first = lead(team, post);
    return first ? [first, ...(team.crew || []).filter(p => p.post === post)].sort(byRating) : [];
  }

  const everyone = team => Object.keys(posts()).flatMap(post => people(team, post));

  /** The coaching staff under the head coach, assistants first. These count towards the limit. */
  const coaches = team => everyone(team).filter(p => p.post !== 'headCoach' && !posts()[p.post].office);

  /** Analysts and scouts. */
  const office = team => everyone(team).filter(p => posts()[p.post].office);

  const find = (team, id) => everyone(team).find(p => p.id === id && !p.you) || null;

  const GROUP = {
    Guards: p => p.pos === 'PG' || p.pos === 'SG',
    Wings: p => p.pos === 'SG' || p.pos === 'SF' || p.pos === 'PF',
    Bigs: p => p.pos === 'PF' || p.pos === 'C',
    'Young players': p => p.age <= 23
  };

  /** Is this what the person is best at? `work` is a player, or the name of a strength. */
  function suits(person, work) {
    if (!work || !person.strength) return false;
    if (typeof work === 'string') return person.strength === work;
    return !!GROUP[person.strength]?.(work);
  }

  /** What the coach said to them in the film room stays with them for a few days. */
  function wordFor(person) {
    if (!person.word) return 0;
    const { season, dayOfYear } = GM.core.getState();
    return season * 1000 + (dayOfYear || 1) <= person.word.until ? person.word.by : 0;
  }

  /** How well a job is done, 60 to 99. `work` is the player or the task, so the right specialist takes it. */
  function rating(team, post, work = null) {
    const list = people(team, post);
    if (!list.length) return EMPTY;
    const worth = p => p.rating + (suits(p, work) ? BEST_AT : 0) + wordFor(p) + GM.bonds.effort(p) - (p.watching ? AWAY : 0);
    const best = Math.max(...list.map(worth));
    const help = list.reduce((sum, p) => sum + Math.max(0, p.rating - EMPTY) * HELP, 0) - Math.max(0, list[0].rating - EMPTY) * HELP;
    return Math.min(99, best + help);
  }

  /** The people on the bench as one number: you, the assistant for that side and the analyst. */
  function bench(team, side) {
    if (!side) return (bench(team, 'offense') + bench(team, 'defense')) / 2;
    const [post, name] = side === 'offense' ? ['assistantOffense', 'Offense'] : ['assistantDefense', 'Defense'];
    return rating(team, 'headCoach') * 0.5 + rating(team, post, team.tactics?.[side]) * 0.35 + rating(team, 'gameAnalyst', name) * 0.15;
  }

  const scouting = (team, work) => rating(team, 'scoutLead', work) * 0.7 + rating(team, 'scoutAnalyst', work) * 0.3;

  const NOBODY = { id: '', name: 'Your staff', rating: EMPTY, post: '' };

  /** Who speaks for a job. When it is empty, an assistant does, then any coach. */
  function voice(team, post) {
    return lead(team, post) || lead(team, 'assistantOffense') || lead(team, 'assistantDefense') || coaches(team)[0] || office(team)[0] || NOBODY;
  }

  const looks = {};

  /** The person as someone the menus and the arena can draw, the same shape as coachPerson(). The face comes from the id. */
  function person(p, team) {
    if (p.you) return GM.core.coachPerson();
    if (!looks[p.id]) {
      const look = GM.core.lookFrom(GM.core.peopleOf(p), `staff:${p.id}`, p.age, { heightCm: 176 + Math.floor(GM.core.hash01(`${p.id}:height`) * 17) });
      const type = posts()[p.post].office ? 'shirt' : 'zip';
      looks[p.id] = { ...look, clothes: { ...look.clothes, type, quiet: true, main: '#23252b', trousers: '#1e1f24' } };
    }
    return { isCoach: true, id: p.id, name: p.name, look: looks[p.id], age: p.age, teamId: team ? team.id : null };
  }

  GM.staff = { EMPTY, lead, people, everyone, coaches, office, find, suits, rating, bench, scouting, voice, person };
})(window.GM = window.GM || {});
