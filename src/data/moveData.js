(function (GM) {
  'use strict';

  GM.data = GM.data || {};

  // Everything a player can do with the ball. Nobody sets these by hand: players find their own style.
  // The match gets the shares as plain lists, so the order here must match unity/Assets/Match/Engine/Moves.cs.
  // Saved careers know a move by its place too, so new ones go at the end of their list (src/core/shortRecords.js).
  // `needs` are the least ratings a player must have; `likes` say who takes to it from the start.
  const MOVES = {
    dribble: [
      { id: 'cross', label: 'Crossover', needs: {}, start: 3 },
      { id: 'legs', label: 'Between the legs', needs: { handle: 62 }, start: 2, likes: { 'Floor General': 1.4, 'Shot Creator': 1.3 } },
      { id: 'behind', label: 'Behind the back', needs: { handle: 74 }, start: 1.6, likes: { 'Floor General': 1.5 } },
      { id: 'inout', label: 'In and out', needs: { handle: 62 }, start: 1.4, likes: { 'Shot Creator': 1.4 } },
      { id: 'hesi', label: 'Hesitation', needs: {}, start: 2, likes: { '3&D Wing': 1.4 } },
      { id: 'spin', label: 'Spin', needs: { handle: 58 }, start: 1.2, likes: { 'Two-Way Anchor': 2, 'Rim Runner': 2 } },
      { id: 'stepback', label: 'Step-back', needs: { handle: 70, mid: 75 }, start: 1, likes: { 'Shot Creator': 2 } }
    ],
    shot: [
      { id: 'catch', label: 'Catch and shoot', needs: {}, start: 3, likes: { '3&D Wing': 1.6 } },
      { id: 'pullup', label: 'Pull-up', needs: { handle: 60 }, start: 2, likes: { 'Shot Creator': 1.4, 'Floor General': 1.2 } },
      { id: 'stepback', label: 'Step-back jumper', needs: { handle: 70, mid: 75 }, start: 1, likes: { 'Shot Creator': 1.8 } },
      { id: 'fade', label: 'Fadeaway', needs: { mid: 74 }, start: 1, likes: { 'Shot Creator': 1.5 } },
      { id: 'hook', label: 'Hook', needs: { post: 62 }, start: 1, likes: { 'Two-Way Anchor': 2.5, 'Rim Runner': 1.5 } }
    ],
    finish: [
      { id: 'layup', label: 'Layup', needs: {}, start: 3 },
      { id: 'roll', label: 'Finger roll', needs: { layup: 70 }, start: 1.4, likes: { 'Floor General': 1.5 } },
      { id: 'scoop', label: 'Scoop', needs: { layup: 76 }, start: 1 },
      { id: 'euro', label: 'Euro step', needs: { layup: 68, handle: 62 }, start: 1.2, likes: { 'Shot Creator': 1.6 } },
      { id: 'floater', label: 'Floater', needs: { close: 68 }, start: 1, likes: { 'Floor General': 2 } },
      { id: 'power', label: 'Power finish', needs: { strength: 70 }, start: 1.4, likes: { 'Two-Way Anchor': 1.8, 'Rim Runner': 1.5 } },
      { id: 'one', label: 'One-hand dunk', needs: { dunk: 72 }, start: 3, dunk: true },
      { id: 'two', label: 'Two-hand dunk', needs: { dunk: 65 }, start: 3, dunk: true, likes: { 'Two-Way Anchor': 1.6 } },
      { id: 'hawk', label: 'Tomahawk', needs: { dunk: 82, vertical: 78 }, start: 1.2, dunk: true },
      { id: 'windmill', label: 'Windmill', needs: { dunk: 88, vertical: 85 }, start: 0.7, dunk: true },
      { id: 'cradle', label: 'Cradle', needs: { dunk: 86, vertical: 80 }, start: 0.7, dunk: true }
    ],
    pass: [
      { id: 'chest', label: 'Chest pass', needs: {}, start: 4 },
      { id: 'whip', label: 'One-hand whip', needs: { pass: 60 }, start: 1.4, likes: { 'Shot Creator': 1.3 } },
      { id: 'bounce', label: 'Bounce pass', needs: {}, start: 1.8, likes: { 'Floor General': 1.3 } },
      { id: 'behind', label: 'Behind the back', needs: { pass: 80 }, start: 0.35, likes: { 'Floor General': 1.6 } },
      { id: 'nolook', label: 'No-look', needs: { pass: 78, vision: 78 }, start: 0.5, likes: { 'Floor General': 1.8 } },
      { id: 'over', label: 'Overhead', needs: {}, start: 0.9, likes: { 'Two-Way Anchor': 2, 'Rim Runner': 1.4 } }
    ],
    // How he looks doing it. He has one of these at a time.
    handle: [
      { id: 'smooth', label: 'Smooth', needs: {}, start: 2 },
      { id: 'shifty', label: 'Low and shifty', needs: { handle: 74, agility: 74 }, start: 2, likes: { 'Shot Creator': 1.4, 'Floor General': 1.3 } },
      { id: 'strong', label: 'Strong', needs: { strength: 68 }, start: 1.6, likes: { 'Two-Way Anchor': 2, '3&D Wing': 1.2 } },
      { id: 'rhythm', label: 'Rhythm', needs: { handle: 78 }, start: 1.6, likes: { 'Shot Creator': 1.6 } },
      { id: 'tall', label: 'Upright', needs: {}, start: 1.2, likes: { 'Rim Runner': 2, '3&D Wing': 1.5 } }
    ],
    form: [
      { id: 'classic', label: 'Classic', needs: {}, start: 3 },
      { id: 'high', label: 'High release', needs: { mid: 68 }, start: 1.4 },
      { id: 'compact', label: 'Quick and compact', needs: { three: 74 }, start: 1.6, likes: { 'Floor General': 1.3 } },
      { id: 'push', label: 'Push shot', needs: {}, start: 0.8, likes: { 'Rim Runner': 2, 'Two-Way Anchor': 1.6 } },
      { id: 'drift', label: 'Leg kick', needs: { three: 70 }, start: 1.2, likes: { 'Shot Creator': 1.5 } }
    ]
  };

  Object.assign(GM.data, { MOVES });
})(window.GM = window.GM || {});
