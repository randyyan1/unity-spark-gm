(function (GM) {
  'use strict';

  GM.core = GM.core || {};

  const VERSION = 2;
  const AGE_GRACE = 4;

  const badgeDef = id => GM.data.BADGE_CATALOG.find(b => b.id === id);

  function ratingsFor(p) {
    const q = GM.core.ensurePersonality(p);
    return {
      ...GM.core.attributesFor(p),
      ...GM.core.intangiblesFor(p),
      leadership: GM.core.traitRating(q.leadership),
      discipline: GM.core.traitRating((q.temperament + q.professionalism) / 2)
    };
  }

  /** Points between the player's weakest needed rating and what Bronze asks for. Negative means not good enough. */
  function badgeMargin(p, def, ratings = ratingsFor(p)) {
    if (p.heightCm < def.minHeightCm || p.heightCm > def.maxHeightCm) return -99;
    const over = Object.entries(def.needs).map(([key, min]) => ratings[key] - min);
    const under = Object.entries(def.below || {}).map(([key, max]) => max - ratings[key]);
    return Math.min(...over, ...under);
  }

  /** Highest tier the player's ratings allow, 0 when they can't have the badge. */
  function badgeCap(p, def, grace = 0, ratings) {
    const margin = badgeMargin(p, def, ratings) + grace;
    if (margin < 0) return 0;
    if (def.flaw) return 1;
    return GM.data.BADGE_STEPS.filter((step, tier) => tier > 0 && margin >= step).length;
  }

  /** Every badge the player qualifies for, best fit first. */
  function badgeOptions(p) {
    const ratings = ratingsFor(p);
    return GM.data.BADGE_CATALOG
      .filter(def => !def.flaw)
      .map(def => ({ def, cap: badgeCap(p, def, 0, ratings), margin: badgeMargin(p, def, ratings) }))
      .filter(o => o.cap > 0)
      .sort((a, b) => b.margin - a.margin);
  }

  /** Starting badges that fit the player. Veterans have built theirs up, young players have room left. */
  function giveBadges(p) {
    const { hash01, clamp } = GM.core;
    const kept = (p.badges || []).filter(b => badgeDef(b.id) && b.tier >= 2);
    const wanted = Math.round(clamp((p.overall - 66) / 4, 1, 7));
    const room = p.age <= 22 ? 2 : p.age <= 26 ? 1 : 0;
    const badges = kept.slice();
    badgeOptions(p).forEach(({ def, cap }) => {
      if (badges.length >= wanted || badges.some(b => b.id === def.id)) return;
      const unlucky = hash01(`${p.id}:${def.id}:tier`) < 0.4 ? 1 : 0;
      badges.push({ id: def.id, tier: clamp(cap - room - unlucky, 1, 4) });
    });
    const ratings = ratingsFor(p);
    GM.data.BADGE_CATALOG.filter(def => def.flaw && badgeCap(p, def, 0, ratings) > 0 && hash01(`${p.id}:${def.id}`) < 0.6)
      .slice(0, 2)
      .forEach(def => badges.push({ id: def.id, tier: 1 }));
    p.badges = badges;
    p.badgeXp = {};
    p.badgeVer = VERSION;
  }

  function ensureBadges(p) {
    if (p.badgeVer !== VERSION) giveBadges(p);
  }

  /** Rating points badges add in simulated games, measured against a typical rotation player. */
  function badgeImpact(p) {
    const score = (p.badges || []).reduce((sum, b) => sum + (badgeDef(b.id)?.flaw ? -1.5 : b.tier), 0);
    return GM.core.clamp((score - 5) * 0.08, -0.6, 0.9);
  }

  Object.assign(GM.core, { AGE_GRACE, badgeDef, badgeCap, badgeOptions, giveBadges, ensureBadges, badgeImpact });
})(window.GM = window.GM || {});
