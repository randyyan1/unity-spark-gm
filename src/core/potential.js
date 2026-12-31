(function (GM) {
  'use strict';

  // What a player can become, and how much of that your club can see.
  // The truth is `p.arc.ceiling` for anyone who came through a draft here, and `p.pa` for everyone else.
  // `p.pa` is what the public expects, which can be wrong. Scouting moves your view from the public one to the truth.

  // Until some day between 22 and 25 nobody knows what a young player will become, so the view of him keeps moving.
  const LAST_GROWTH_AGE = 30;
  const FIRST_SETTLED_AGE = 22;
  const SETTLED_AGES = 4;
  // The most anyone can be said to know about a player who is still changing, once he is in the league.
  const YOUNG_LIMIT = 90;
  const MOOD_DAYS = 24;
  // A young player this good has shown what he is, so there is nothing left to guess.
  const PROVEN = 82;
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

  /** The age at which a player's potential stops being a guess. Each player has his own, from 22 to 25. */
  const settledAge = p => FIRST_SETTLED_AGE + Math.floor(GM.core.hash01(`${p.id}:settled`) * SETTLED_AGES);
  const proven = p => isLeague(p) && p.overall >= PROVEN;
  const settled = p => proven(p) || p.age >= settledAge(p);

  /** 1 for a raw teenager, falling towards 0 with age and with every step towards being a good player. */
  const youth = p => (settled(p) ? 0 : clamp((settledAge(p) - p.age) / 5, 0.3, 1) * clamp((PROVEN - p.overall) / 10, 0.3, 1));

  /** How far opinion on a young player has swung today: it drifts over weeks, and a hot or cold spell in the league pulls it along. */
  function swing(state, p) {
    if (settled(p)) return 0;
    const at = ((state.season || 1) * 200 + (state.dayOfYear || 1)) / MOOD_DAYS;
    const mood = i => GM.core.hash01(`${p.id}:mood:${i}`) * 2 - 1;
    const from = Math.floor(at);
    const drift = mood(from) + (mood(from + 1) - mood(from)) * (at - from);
    const spell = isLeague(p) ? clamp(((p.form == null ? 74 : p.form) - 74) * 0.12, -1.5, 1.5) : 0;
    return (drift * 4 + spell) * youth(p);
  }

  /**
   * How much better or worse than his rating a young player plays, 0 for anyone who has settled. Room to grow shows a little,
   * and being underrated or overrated by the media shows a lot, so the numbers tell where the label is wrong.
   */
  function promise(p) {
    if (!p.age || settled(p)) return 0;
    return clamp((truth(p) - p.overall) * 0.4 + truth(p) - hype(p), -8, 16);
  }

  /** What anyone can tell from watching league games: little about a rookie, nearly everything about a veteran. */
  function publicKnowledge(p) {
    return p.age >= LAST_GROWTH_AGE || proven(p) ? 100 : clamp(10 + (Math.floor(p.age) - 19) * 9, 10, 90);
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

  /**
   * Current league overalls are exact. Draft overalls stay hidden until scouted.
   * `enough` is the scout-knowledge line a draft prospect must pass.
   */
  function overallExact(state, p, enough = 92) {
    if (!p) return false;
    if (p.league !== 'DRAFT') return true;
    if (!state) return false;
    if (state.fogMode === false) return true;
    if (p.teamId && p.teamId === state.userTeamId) return true;
    return (p.scoutKnowledge || 0) >= enough;
  }

  /**
   * Call before a prospect joins the league, so what your scouts saw of potential is kept.
   * Current overall is already exact once the player is in the league.
   */
  function keepScouting(p) {
    if (isLeague(p)) return;
    const known = p.scoutKnowledge || 0;
    p.potKnown = settled(p) ? known : Math.min(YOUNG_LIMIT, known);
  }

  /** Clears leftover overall fog from older saves. League overalls are exact. */
  function watch(p) {
    delete p.unseen;
  }

  /** The rating as far as your club knows it, as a range. Both ends are the same once it is certain. */
  function rating(state, p) {
    const now = Math.round(p.overall);
    if (overallExact(state, p)) return [now, now];
    if (p.league === 'DRAFT' && p.arc && GM.draftClass?.read) return GM.draftClass.read(state, p).ovr;
    return [now, now];
  }

  /**
   * Your club's view of a player's potential: the class, how sure you are, and the range it could be.
   * Early looks lean on the public view, and heavy scouting moves it to the truth, which is how late bloomers are found.
   * A young player's reading still swings, however well he is scouted. The real number shows once he has settled.
   */
  function read(state, p) {
    const known = knowledge(state, p) / 100;
    const { POTENTIAL_CLASSES, POTENTIAL_ACCURACY } = GM.data;
    const STARTER = classIndex(81);
    const seen = hype(p);
    // Nobody has heard of an overseas player until a scout has been to a game.
    const unheard = !isLeague(p) && p.league !== 'DRAFT' && known < 0.2;
    const sure = settled(p) || state.fogMode === false;
    const level = unheard ? 0 : Math.min(sure ? 4 : 3, POTENTIAL_ACCURACY.findLastIndex(a => known >= a.from));
    const accuracy = POTENTIAL_ACCURACY[level];
    const base = { known, settled: sure, level, accuracy, media: classOf(seen) };
    if (!level) return { ...base, cls: null, range: null, mid: 0, gap: 0, bloomer: false };

    let mid = truth(p);
    let range = [mid, mid];
    if (level < 4) {
      const skill = GM.draftClass.scoutingSkill(state);
      const trust = Math.pow(known, 1.2) * (0.8 + skill * 0.2);
      const lean = (GM.core.hash01(`${p.id}:${state.userTeamId}:read`) - 0.5) * 9 * (1 - skill * 0.5) * 4 * known * (1 - known);
      const calm = 1 - known * 0.45;
      const err = 1 + (1 - known) * 6 + (1 - skill) * 2 + youth(p) * 2 * calm;
      // A prospect's rating is a scouts' opinion too, so only league players set a real lower limit.
      const floor = isLeague(p) ? p.overall : 55;
      const top = isLeague(p) ? within(p, 99) : 99;
      mid = clamp(seen + (mid - seen) * trust + lean + swing(state, p) * calm, floor, top);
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
    return r.level === 4 ? `${r.cls.label} potential` : `${r.cls.label} potential (${r.accuracy.label.toLowerCase()} accuracy)`;
  }

  /** When a young player should make the jump, once your staff know enough to say. */
  function stride(state, p) {
    const r = read(state, p);
    if (r.level < 3 || !p.arc || truth(p) - p.overall < 3 || p.age > 27) return '';
    const at = Math.max(Math.floor(p.age), p.arc.ready);
    return r.level === 4 ? `around age ${at}` : `between ${Math.max(Math.floor(p.age), at - 1)} and ${at + 1}`;
  }

  GM.potential = { classOf, classIndex, truth, hype, settled, settledAge, promise, trainingCap, knowledge, learn, keepScouting, watch, overallExact, rating, read, span, say, stride };
})(window.GM = window.GM || {});
