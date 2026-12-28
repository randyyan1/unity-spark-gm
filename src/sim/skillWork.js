(function (GM) {
  'use strict';

  GM.sim = GM.sim || {};

  /**
   * What a player works on by himself. The user picks one skill for each of his players, and every training day adds to
   * the ratings behind it (`p.skill`). It stays, also when he moves on to something else: this is how a coach shapes
   * the player he wants, next to the overall growth that ends at a player's potential.
   */

  const MOST = 10;         // points one rating can gain
  const IN_ALL = 34;       // points one player can gain over all ratings: nobody learns everything
  const A_DAY = 0.085;
  const STEP = 4;          // every so many points are news, and make a young player better overall
  // What older saves have in p.trainingFocus.
  const OLD = { Shooting: () => 'three', Playmaking: () => 'handle', Defense: p => (['PF', 'C'].includes(p.pos) ? 'interior' : 'perimeter'), Conditioning: () => 'engine' };

  /** What he works on: a key of SKILL_WORK, or null for a bit of everything. */
  function workOf(p) {
    const id = OLD[p.trainingFocus]?.(p) || p.trainingFocus;
    return GM.data.SKILL_WORK[id] ? id : null;
  }

  const mainOf = id => Object.keys(GM.data.SKILL_WORK[id].works)[0];
  const youth = age => (age <= 22 ? 1.6 : age <= 25 ? 1.3 : age <= 29 ? 0.9 : age <= 32 ? 0.6 : 0.35);

  /** One day of it. `quality` is how well he trained, `coach` his coach's rating, `drilled` whether the team worked on it too. */
  function workDay(p, id, quality, coach, drilled) {
    const now = p.skill || {};
    const had = Object.values(now).reduce((s, v) => s + v, 0);
    const ratings = GM.core.attributesFor(p);
    const main = mainOf(id);
    const before = now[main] || 0;
    const work = A_DAY * quality * youth(p.age) * (0.7 + (coach - 60) * 0.015) * (drilled ? 1.5 : 1) * Math.max(0, 1 - had / IN_ALL);
    Object.entries(GM.data.SKILL_WORK[id].works).forEach(([key, w]) => {
      // The best ratings are the hardest to raise.
      const room = GM.core.clamp((99 - ratings[key]) / 15, 0.1, 1);
      const old = now[key] || 0;
      now[key] = Number(Math.min(MOST, old + work * w * room * (1 - old / (MOST * 1.25))).toFixed(3));
    });
    p.skill = now;
    const step = Math.floor(now[main] / STEP);
    if (step <= Math.floor(before / STEP)) return;
    // He passes what was expected of him this way. From 26 it takes twice the work, and from 30 it only holds what he has.
    if (p.age < 26 || (p.age < 30 && step % 2 === 0)) lift(p, GM.data.SKILL_WORK[id].bucket);
    if (p.teamId === GM.core.getState().userTeamId) tell(p, main, now[main]);
  }

  /** One point better overall, through the core rating he worked on. */
  function lift(p, bucket) {
    const goal = Math.min(99, p.overall + 1);
    while (p.overall < goal && p.buckets[bucket] < 99) {
      p.buckets[bucket] += 1;
      p.overall = GM.core.computeOverall(p.buckets, p.archetype);
    }
    p.seasonGain = (p.seasonGain || 0) + 1;
  }

  function tell(p, key, gain) {
    const label = GM.data.ATTRIBUTES[key].label;
    GM.core.pushInbox({
      category: 'training', title: `${p.name}: ${label.toLowerCase()} up ${Math.floor(gain)}`,
      body: `His own work in training pays off. ${label} is ${GM.core.attributesFor(p)[key]} now.`,
      entityType: 'player', entityId: p.id
    });
  }

  /** What the staff would have him work on: { id, why }. The biggest gap between his ratings and what his position needs. */
  function workAdvice(p) {
    const r = GM.core.attributesFor(p);
    const needs = GM.data.SKILL_NEEDS[p.pos] || GM.data.SKILL_NEEDS.SF;
    const [id] = Object.entries(needs).sort((a, b) => (r[mainOf(a[0])] - a[1]) - (r[mainOf(b[0])] - b[1]))[0];
    return { id, why: `${GM.data.ATTRIBUTES[mainOf(id)].label} ${r[mainOf(id)]}` };
  }

  function takeWorkAdvice() {
    GM.core.getTeamPlayers(GM.core.getState().userTeamId).forEach(p => { p.trainingFocus = workAdvice(p).id; });
    GM.core.saveState();
    return { ok: true, message: 'Every player works on what the staff advise.' };
  }

  Object.assign(GM.sim, { workOf, workDay, workAdvice, takeWorkAdvice, workRating: mainOf });
})(window.GM = window.GM || {});
