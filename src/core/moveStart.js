(function (GM) {
  'use strict';

  // The style a player walks in with: from his ratings, his archetype, his past and a taste of his own that never changes.
  // What he learns from there is GM.moves, when that is loaded.

  function taste(text) {
    let h = 2166136261;
    for (let i = 0; i < text.length; i++) h = Math.imul(h ^ text.charCodeAt(i), 16777619);
    h = Math.imul(h ^ (h >>> 15), 2246822507);
    return ((h ^ (h >>> 13)) >>> 0) / 4294967296;
  }

  /** How often he goes to each move of a kind, as shares that add up to 1. What he is not good enough for gets 0. */
  function odds(p, kind) {
    const rated = GM.core.attributesFor(p);
    const weights = GM.data.MOVES[kind].map(move => {
      const needs = Object.entries(move.needs);
      if (needs.some(([key, least]) => rated[key] < least)) return 0;
      // Well past what it takes, he trusts it more.
      const spare = needs.length ? Math.min(...needs.map(([key, least]) => rated[key] - least)) : 0;
      return move.start * (move.likes?.[p.archetype] || move.likes?.[GM.core.archetypeFamily(p.archetype)] || 1) * (1 + Math.min(spare, 20) / 25) * (0.35 + 1.9 * taste(`${p.id}|${kind}|${move.id}`) ** 2) * (GM.story ? GM.story.moveTaste(p, kind, move.id) : 1);
    });
    const all = weights.reduce((a, b) => a + b, 0);
    return Object.fromEntries(GM.data.MOVES[kind].map((move, i) => [move.id, weights[i] / all]));
  }

  function favourite(p, kind) {
    return Object.entries(odds(p, kind)).reduce((best, x) => (x[1] > best[1] ? x : best))[0];
  }

  GM.moveStart = { odds, favourite };
})(window.GM = window.GM || {});
