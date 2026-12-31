(function (GM) {
  'use strict';

  GM.data = GM.data || {};

  /**
   * Potential classes, best first, as in NHL franchise mode. `min` is the lowest potential rating (1 to 100) in the class.
   * The names say what a player can become, not what the player is today.
   */
  const POTENTIAL_CLASSES = [
    { id: 'franchise', label: 'Franchise', min: 95, note: 'Someone to build the whole club around.' },
    { id: 'elite', label: 'Elite', min: 86, note: 'Can be one of the best in the league at the position.' },
    { id: 'starter', label: 'Starter', min: 81, note: 'Can hold a place in a good starting five.' },
    { id: 'sixth', label: 'Sixth man', min: 77, note: 'Can lead a bench and start when needed.' },
    { id: 'rotation', label: 'Rotation', min: 73, note: 'Can earn steady minutes.' },
    { id: 'bench', label: 'Bench', min: 69, note: 'Can fill a place at the end of the bench.' },
    { id: 'gleague', label: 'G League', min: 0, note: 'Not expected to stay in the NBA.' }
  ];

  /** How sure your club is. `from` is how much of a player you need to have seen, 0 to 1. */
  const POTENTIAL_ACCURACY = [
    { id: 'unknown', label: 'Unknown', from: -1 },
    { id: 'low', label: 'Low', from: 0 },
    { id: 'medium', label: 'Medium', from: 0.4 },
    { id: 'high', label: 'High', from: 0.75 },
    { id: 'exact', label: 'Exact', from: 1 }
  ];

  Object.assign(GM.data, { POTENTIAL_CLASSES, POTENTIAL_ACCURACY });
})(window.GM = window.GM || {});
