(function (GM) {
  'use strict';

  GM.data = GM.data || {};

  // The shoes players wear. All brands, marks and models are made up. Rename them here and nowhere else.
  // look: which picture of the shoe, data/players/textures/shoes_<look>.webp, with the brand's own panels and mark on it.
  // pays: how much the brand spends on players, against 1. feel: how light it is, how it grips, cushions and supports, 0 to 1.
  // cut: how high the collar is. style: 'plain', 'loud' or 'old' (a model brought back from the past).
  const M = (id, label, cut, style, light, grip, cushion, support) => ({ id, label, cut, style, feel: [light, grip, cushion, support] });
  GM.data.SHOES = {
    BRANDS: [
      { id: 'korrva', name: 'Korrva', look: 0, pays: 1.5, models: [M('k1', 'Korrva Surge', 'low', 'loud', 0.9, 0.7, 0.3, 0.3), M('k2', 'Korrva Command', 'mid', 'plain', 0.5, 0.6, 0.6, 0.6), M('k3', 'Korrva Tower', 'high', 'plain', 0.2, 0.5, 0.8, 0.9)] },
      { id: 'vantik', name: 'Vantik', look: 1, pays: 1.3, models: [M('v1', 'Vantik Bolt', 'low', 'loud', 1, 0.6, 0.2, 0.3), M('v2', 'Vantik Charge', 'mid', 'loud', 0.6, 0.7, 0.6, 0.4), M('v3', 'Vantik Coil', 'mid', 'plain', 0.4, 0.4, 0.9, 0.5)] },
      { id: 'orrin', name: 'Orrin', look: 2, pays: 1.1, models: [M('o1', 'Orrin Court', 'low', 'plain', 0.7, 0.8, 0.4, 0.4), M('o2', 'Orrin Halo', 'mid', 'plain', 0.4, 0.6, 0.8, 0.5), M('o3', 'Orrin 88', 'high', 'old', 0.2, 0.6, 0.5, 0.8)] },
      { id: 'zephra', name: 'Zephra', look: 3, pays: 0.8, models: [M('z1', 'Zephra Drift', 'low', 'plain', 0.8, 0.9, 0.3, 0.2), M('z2', 'Zephra Tide', 'mid', 'loud', 0.6, 0.8, 0.5, 0.4), M('z3', 'Zephra Anchor', 'high', 'plain', 0.2, 0.7, 0.6, 1)] },
      { id: 'tallo', name: 'Tallo', look: 4, pays: 0.6, models: [M('t1', 'Tallo Kite', 'low', 'plain', 0.7, 0.6, 0.6, 0.3), M('t2', 'Tallo Workday', 'mid', 'plain', 0.5, 0.6, 0.7, 0.7), M('t3', 'Tallo Street', 'high', 'loud', 0.4, 0.5, 0.6, 0.7)] },
      { id: 'norvane', name: 'Norvane', look: 5, pays: 0.9, models: [M('n1', 'Norvane Star', 'high', 'old', 0.3, 0.5, 0.4, 0.8), M('n2', 'Norvane Classic', 'mid', 'old', 0.5, 0.6, 0.4, 0.5), M('n3', 'Norvane Flash', 'low', 'loud', 0.9, 0.7, 0.4, 0.2)] }
    ]
  };
})(window.GM = window.GM || {});
