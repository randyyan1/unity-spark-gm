(function (GM) {
  'use strict';

  GM.data = GM.data || {};

  // How every club's uniform is cut and lettered. Our own designs in the manner of the league, not copies of the real ones.
  // font: see FONTS in src/figure/uniform.js. arch: how far the word bends, 1 is a college arch, 0 is straight.
  // slant: a word that climbs to the right. collar: 'double' piping, one 'solid' broad band, or a 'thin' line.
  // side: 'panel' with a line at each edge, 'solid' panel, 'twin' thin stripes, or 'none'.
  const U = (word, font, arch, collar, side, slant = 0) => ({ word, font, arch, collar, side, slant });
  GM.data.UNIFORMS = {
    BOS: U('BOSTON', 'college', 0.9, 'double', 'none'),
    BKN: U('BROOKLYN', 'block', 0, 'thin', 'twin'),
    NYK: U('NEW YORK', 'round', 1, 'double', 'panel'),
    PHI: U('PHILA', 'slab', 0.5, 'double', 'panel'),
    TOR: U('TORONTO', 'square', 0.6, 'solid', 'twin'),
    CHI: U('BULLS', 'slab', 0.35, 'double', 'panel'),
    CLE: U('CLEVELAND', 'block', 0.45, 'thin', 'solid'),
    DET: U('DETROIT', 'heavy', 0.6, 'double', 'panel'),
    IND: U('PACERS', 'speed', 0, 'solid', 'panel', 0.12),
    MIL: U('MILWAUKEE', 'block', 0.7, 'solid', 'solid'),
    ATL: U('ATLANTA', 'round', 0.8, 'double', 'solid'),
    CHA: U('CHARLOTTE', 'tall', 0.7, 'double', 'twin'),
    MIA: U('MIAMI', 'heavy', 0, 'double', 'panel'),
    ORL: U('ORLANDO', 'speed', 0.2, 'solid', 'twin'),
    WAS: U('WASHINGTON', 'tall', 0.4, 'solid', 'panel'),
    DEN: U('DENVER', 'college', 0.6, 'solid', 'panel'),
    MIN: U('WOLVES', 'square', 0, 'thin', 'solid'),
    OKC: U('OKLAHOMA CITY', 'tall', 0.3, 'double', 'solid'),
    POR: U('PORTLAND', 'round', 0, 'thin', 'panel', 0.1),
    UTA: U('Jazz', 'script', 0, 'double', 'none', 0.14),
    GSW: U('GOLDEN STATE', 'tall', 0.8, 'solid', 'panel'),
    LAC: U('Clippers', 'script', 0, 'solid', 'twin', 0.14),
    LAL: U('LOS ANGELES', 'speed', 0.25, 'double', 'panel'),
    PHX: U('PHOENIX', 'heavy', 0.5, 'solid', 'solid'),
    SAC: U('SACRAMENTO', 'tall', 0.6, 'thin', 'panel'),
    DAL: U('DALLAS', 'round', 0.6, 'solid', 'panel'),
    HOU: U('HOUSTON', 'heavy', 0.3, 'solid', 'none'),
    MEM: U('MEMPHIS', 'square', 0.5, 'double', 'panel'),
    NOP: U('NEW ORLEANS', 'tall', 0.7, 'thin', 'solid'),
    SAS: U('SAN ANTONIO', 'western', 0.4, 'thin', 'none'),
    LVG: U('Las Vegas', 'script', 0, 'double', 'solid', 0.14),
    SEA: U('SEATTLE', 'round', 1, 'solid', 'panel'),
    KCK: U('KANSAS CITY', 'slab', 0.5, 'double', 'panel'),
    SDG: U('San Diego', 'script', 0, 'solid', 'none', 0.12),
    VAN: U('VANCOUVER', 'tall', 0.6, 'thin', 'solid'),
    MEX: U('CAPITANES', 'college', 0.6, 'double', 'panel'),
    STL: U('Spirits', 'script', 0, 'double', 'panel', 0.14),
    LOU: U('LOUISVILLE', 'college', 0.7, 'solid', 'none'),
    PIT: U('PITTSBURGH', 'block', 0.4, 'solid', 'solid'),
    NSH: U('NASHVILLE', 'western', 0.6, 'double', 'twin'),
    MTL: U('MONTREAL', 'round', 0.4, 'thin', 'panel'),
    none: U('BM', 'heavy', 0, 'double', 'panel')
  };
})(window.GM = window.GM || {});
