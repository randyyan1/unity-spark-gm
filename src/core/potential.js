(function (GM) {
  'use strict';

  // What a player can become, and how much of that your club can see.
  // The truth is `p.arc.ceiling` for anyone who came through a draft here, and `p.pa` for everyone else.
  // `p.pa` is what the public expects, which can be wrong. Scouting moves your view from the public one to the truth.

  const LAST_GROWTH_AGE = 30;
  const BLOOMER_GAP = 9;

  const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
  const isLeague = p => p.league !== 'DRAFT' && (!!p.teamId || p.league === 'FA');

  function classIndex(rating) {
    return GM.data.POTENTIAL_CLASSES.findIndex(c => rating >= c.min);
  }

  const classOf = rating => GM.data.POTENTIAL_CLASSES[classIndex(rating)];

  /** Nobody has much left to gain in the last years before 30, whatever was once hoped for. */
  function within(p, top) {
    const room = p.age < 27 ? 99 : Math.max(0, (LAST_GROWTH_AGE - Math.floor(p.age)) * 2);
    return Math.round(Math.min(99, Math.max(p.overall, Math.min(top, p.overall + room))));
  }

  /** The real potential. Only rules and exact reports may use it. */
  const truth = p => within(p, p.arc ? p.arc.ceiling : p.pa || p.overall);

  /** What the media and other clubs expect. */
  const hype = p => within(p, p.pa || p.overall);

  /** The rating at which training stops helping. Busts stop at their real ceiling, late bloomers need a leap to pass the hype. */
  function trainingCap(p) {
    return p.arc ? Math.min(p.pa, Math.max(p.arc.ceiling, p.overall)) : p.pa;
  }

  /** What anyone can tell from watching league games: little about a rookie, nearly everything about a veteran. */
  function publicKnowledge(p) {
    return p.age >= LAST_GROWTH_AGE ? 100 : clamp(10 + (Math.floor(p.age) - 19) * 9, 10, 90);
  }

  /** How much of a player's potential your club has seen, 0 to 100. */
  function knowledge(state, p) {
    if (state.fogMode === false) return 100;
    if (!isLeague(p)) return p.scoutKnowledge || 0;
    return Math.max(p.potKnown || 0, publicKnowledge(p));
  }

  /** Adds scouting to a player, wherever that player is. */
  function learn(state, p, gain) {
    const next = Math.min(100, Math.round((knowledge(state, p) + gain) * 10) / 10);
    if (isLeague(p)) p.potKnown = next;
    else p.scoutKnowledge = Math.round(next);
    return isLeague(p) ? p.potKnown : p.scoutKnowledge;
  }

  /** Call before a prospect joins the league, so what your scouts saw is kept and what they missed stays hidden. */
  function keepScouting(p) {
    if (!isLeague(p)) p.potKnown = p.scoutKnowledge || 0;
  }

  /**
   * Your club's view of a player's potential: the class, how sure you are, and the range it could be.
   * Early looks lean on the public view. Only a full report shows the real number, which is how late bloomers are found.
   */
  function read(state, p) {
    const known = knowledge(state, p) / 100;
    const { POTENTIAL_CLASSES, POTENTIAL_ACCURACY } = GM.data;
    const STARTER = classIndex(81);
    const seen = hype(p);
    // Nobody has heard of an overseas player until a scout has been to a game.
    const unheard = !isLeague(p) && p.league !== 'DRAFT' && known < 0.2;
    const level = unheard ? 0 : POTENTIAL_ACCURACY.findLastIndex(a => known >= a.from);
    const accuracy = POTENTIAL_ACCURACY[level];
    const base = { known, level, accuracy, media: classOf(seen) };
    if (!level) return { ...base, cls: null, range: null, mid: 0, gap: 0, bloomer: false };

    let mid = truth(p);
    let range = [mid, mid];
    if (level < 4) {
      const skill = GM.draftClass.scoutingSkill(state);
      const trust = Math.pow(known, 1.2) * (0.8 + skill * 0.2);
      const lean = (GM.core.hash01(`${p.id}:${state.userTeamId}:read`) - 0.5) * 9 * (1 - skill * 0.5) * 4 * known * (1 - known);
      const err = 1 + (1 - known) * 8 + (1 - skill) * 2;
      // A prospect's rating is a scouts' opinion too, so only league players set a real lower limit.
      const floor = isLeague(p) ? p.overall : 55;
      const top = isLeague(p) ? within(p, 99) : 99;
      mid = clamp(seen + (mid - seen) * trust + lean, floor, top);
      range = [Math.round(clamp(mid - err, floor, top)), Math.round(clamp(mid + err, floor, top))];
    }
    const gap = mid - seen;
    const cls = classOf(Math.round(mid));
    return {
      ...base,
      cls,
      range,
      mid,
      gap,
      // Nobody expected a starter, and that is what this player can become, or better.
      bloomer: level >= 3 && gap >= BLOOMER_GAP && classIndex(seen) > STARTER && POTENTIAL_CLASSES.indexOf(cls) <= STARTER
    };
  }

  const span = ([lo, hi]) => (lo === hi ? `${lo}` : `${lo}-${hi}`);

  /** "Elite potential, 84-90 (medium accuracy)", for reports and messages. */
  function say(state, p) {
    const r = read(state, p);
    if (!r.level) return 'potential unknown';
    return r.level === 4 ? `${r.cls.label} potential, ${span(r.range)}` : `${r.cls.label} potential, ${span(r.range)} (${r.accuracy.label.toLowerCase()} accuracy)`;
  }

  /** When a young player should make the jump, once your staff know enough to say. */
  function stride(state, p) {
    const r = read(state, p);
    if (r.level < 3 || !p.arc || truth(p) - p.overall < 3 || p.age > 27) return '';
    const at = Math.max(Math.floor(p.age), p.arc.ready);
    return r.level === 4 ? `around age ${at}` : `between ${Math.max(Math.floor(p.age), at - 1)} and ${at + 1}`;
  }

  GM.potential = { classOf, classIndex, truth, hype, trainingCap, knowledge, learn, keepScouting, read, span, say, stride };
})(window.GM = window.GM || {});
