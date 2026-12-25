(function (GM) {
  'use strict';

  GM.data = GM.data || {};

  /**
   * Cities that could join the league. The NBA approved Las Vegas in December 2026 and is considering Seattle, so those two come first.
   * Nicknames are suggestions that the user can change. `conf` and `div` are where the city lies on the map,
   * and `farm` is where its G League club plays.
   */
  const EXPANSION_CITIES = [
    { id: 'LVG', city: 'Las Vegas', nickname: 'Neon', conf: 'West', div: 'Pacific', farm: 'Reno', prestige: 86, colors: ['#5b2bb0', '#ffd23f'], real: 'Approved by the NBA' },
    { id: 'SEA', city: 'Seattle', nickname: 'SuperSonics', conf: 'West', div: 'Northwest', farm: 'Tacoma', prestige: 87, colors: ['#00653a', '#ffc200'], real: 'The NBA is considering it' },
    { id: 'KCK', city: 'Kansas City', nickname: 'Smoke', conf: 'West', div: 'Northwest', farm: 'Topeka', prestige: 81, colors: ['#8f1f1f', '#e8b04b'] },
    { id: 'SDG', city: 'San Diego', nickname: 'Sails', conf: 'West', div: 'Pacific', farm: 'Chula Vista', prestige: 83, colors: ['#1481a8', '#f3e3c2'] },
    { id: 'VAN', city: 'Vancouver', nickname: 'Orcas', conf: 'West', div: 'Northwest', farm: 'Victoria', prestige: 83, colors: ['#0f4a6e', '#7fd1d8'] },
    { id: 'MEX', city: 'Mexico City', nickname: 'Capitanes', conf: 'West', div: 'Southwest', farm: 'Puebla', prestige: 82, colors: ['#e0561c', '#f4e6d0'] },
    { id: 'STL', city: 'St. Louis', nickname: 'Spirits', conf: 'East', div: 'Central', farm: 'Springfield', prestige: 82, colors: ['#c8471b', '#d9dde2'] },
    { id: 'LOU', city: 'Louisville', nickname: 'Derby', conf: 'East', div: 'Central', farm: 'Lexington', prestige: 82, colors: ['#7a1f45', '#f1c6d3'] },
    { id: 'PIT', city: 'Pittsburgh', nickname: 'Ironmen', conf: 'East', div: 'Central', farm: 'Erie', prestige: 82, colors: ['#26292e', '#ffb81c'] },
    { id: 'NSH', city: 'Nashville', nickname: 'Strings', conf: 'East', div: 'Southeast', farm: 'Knoxville', prestige: 82, colors: ['#21409a', '#f2a900'] },
    { id: 'MTL', city: 'Montreal', nickname: 'Voyageurs', conf: 'East', div: 'Atlantic', farm: 'Laval', prestige: 83, colors: ['#17388f', '#e4572e'] }
  ];

  const EXPANSION = {
    // Two at a time keeps the number of clubs even, so everybody plays on every game day.
    CLUBS_AT_ONCE: 2,
    MOST_CLUBS: 36,
    PROTECTED: 8,
    // When both new clubs are from one side of the country, the nearest club here changes conference.
    MOVES: {
      West: [['MEM', 'Southeast'], ['NOP', 'Southeast'], ['MIN', 'Central']],
      East: [['MIL', 'Northwest'], ['CHI', 'Northwest'], ['IND', 'Northwest']]
    },
    // Clubs near a border change division when one ends up two clubs bigger than another in the same conference.
    SHIFTS: {
      Northwest: { Southwest: 'OKC', Pacific: 'POR' },
      Pacific: { Southwest: 'PHX', Northwest: 'SAC' },
      Southwest: { Pacific: 'SAS', Northwest: 'DAL' },
      Atlantic: { Central: 'TOR', Southeast: 'PHI' },
      Central: { Southeast: 'IND', Atlantic: 'CLE' },
      Southeast: { Atlantic: 'WAS', Central: 'ATL' }
    },
    // The user's name for a club can be this long.
    NICKNAME_LENGTH: 18
  };

  Object.assign(GM.data, { EXPANSION_CITIES, EXPANSION });
})(window.GM = window.GM || {});
