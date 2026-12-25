(function (GM) {
  'use strict';

  GM.data = GM.data || {};

  const FIRST_NAMES = [
    'Marcus', 'Devon', 'Jalen', 'Luka', 'Tariq', 'Mateo', 'Kofi', 'Soren', 'Darius', 'Caleb',
    'Zaire', 'Nikola', 'Evan', 'Rami', 'Tomas', 'Zion', 'Amir', 'Noah', 'Bram', 'Keita'
  ];

  const LAST_NAMES = [
    'Brooks', 'Kovacs', 'Okafor', 'Chen', 'Lindqvist', 'Alvarez', 'Sterling', 'Vance', 'Diallo', 'Patel',
    'Mercer', 'Novak', 'Bauer', 'Haddad', 'Reyes', 'Grant', 'Sato', 'Kerr', 'Mendez', 'Walsh'
  ];

  const FIBA_TOURNAMENTS = [
    { id: 'fiba_world_2027', name: 'FIBA World Cup 2027', host: 'Qatar', zone: 'All', size: 16 },
    { id: 'eurobasket', name: 'EuroBasket Championship', host: 'Europe', zone: 'Europe', size: 8 },
    { id: 'americup', name: 'FIBA AmeriCup', host: 'Americas', zone: 'Americas', size: 8 },
    { id: 'fiba_u19_cup', name: 'FIBA U19 World Cup', host: 'Global Youth', zone: 'All', size: 12 }
  ];

  const FIBA_COUNTRIES_INIT = [
    { code: 'USA', name: 'United States', flag: '🇺🇸', zone: 'Americas', rating: 96, rank: 1 },
    { code: 'SRB', name: 'Serbia', flag: '🇷🇸', zone: 'Europe', rating: 91, rank: 2 },
    { code: 'FRA', name: 'France', flag: '🇫🇷', zone: 'Europe', rating: 90, rank: 3 },
    { code: 'CAN', name: 'Canada', flag: '🇨🇦', zone: 'Americas', rating: 89, rank: 4 },
    { code: 'GER', name: 'Germany', flag: '🇩🇪', zone: 'Europe', rating: 88, rank: 5 },
    { code: 'ESP', name: 'Spain', flag: '🇪🇸', zone: 'Europe', rating: 86, rank: 6 },
    { code: 'AUS', name: 'Australia', flag: '🇦🇺', zone: 'Asia-Oceania', rating: 85, rank: 7 },
    { code: 'JPN', name: 'Japan', flag: '🇯🇵', zone: 'Asia-Oceania', rating: 78, rank: 8 },
    { code: 'BRA', name: 'Brazil', flag: '🇧🇷', zone: 'Americas', rating: 80, rank: 9 },
    { code: 'GRE', name: 'Greece', flag: '🇬🇷', zone: 'Europe', rating: 84, rank: 10 },
    { code: 'NGA', name: 'Nigeria', flag: '🇳🇬', zone: 'Africa', rating: 77, rank: 11 },
    { code: 'SSD', name: 'South Sudan', flag: '🇸🇸', zone: 'Africa', rating: 76, rank: 12 }
  ];

  const TEAM_SEED = [
    { id: 'BOS', name: 'Boston Celtics', short: 'BOS', city: 'Boston', conf: 'East', gName: 'Maine Celtics', ownerType: 'win_now', prestige: 94, salary: 162 },
    { id: 'OKC', name: 'Oklahoma City Thunder', short: 'OKC', city: 'Oklahoma City', conf: 'West', gName: 'Oklahoma City Blue', ownerType: 'rebuild', prestige: 93, salary: 146 },
    { id: 'DEN', name: 'Denver Nuggets', short: 'DEN', city: 'Denver', conf: 'West', gName: 'Grand Rapids Gold', ownerType: 'win_now', prestige: 91, salary: 158 },
    { id: 'NYK', name: 'New York Knicks', short: 'NYK', city: 'New York', conf: 'East', gName: 'Westchester Knicks', ownerType: 'win_now', prestige: 90, salary: 160 },
    { id: 'DAL', name: 'Dallas Mavericks', short: 'DAL', city: 'Dallas', conf: 'West', gName: 'Texas Legends', ownerType: 'balanced', prestige: 89, salary: 152 },
    { id: 'MIL', name: 'Milwaukee Bucks', short: 'MIL', city: 'Milwaukee', conf: 'East', gName: 'Wisconsin Herd', ownerType: 'win_now', prestige: 88, salary: 164 },
    { id: 'MIN', name: 'Minnesota Timberwolves', short: 'MIN', city: 'Minneapolis', conf: 'West', gName: 'Iowa Wolves', ownerType: 'balanced', prestige: 87, salary: 155 },
    { id: 'LAL', name: 'Los Angeles Lakers', short: 'LAL', city: 'Los Angeles', conf: 'West', gName: 'South Bay Lakers', ownerType: 'win_now', prestige: 92, salary: 159 }
  ];

  // [primary, secondary] kit colours for the match court.
  const TEAM_COLORS = {
    BOS: ['#0b7a43', '#f4f4f0'],
    OKC: ['#1382c8', '#f26b3c'],
    DEN: ['#15294f', '#fdc02f'],
    NYK: ['#1f5fae', '#f5842b'],
    DAL: ['#1257a8', '#b9c2ca'],
    MIL: ['#14532d', '#eee1c6'],
    MIN: ['#1d3a63', '#7ac143'],
    LAL: ['#5a2d86', '#fdb927']
  };

  Object.assign(GM.data, {
    FIRST_NAMES,
    LAST_NAMES,
    FIBA_TOURNAMENTS,
    FIBA_COUNTRIES_INIT,
    TEAM_SEED,
    TEAM_COLORS
  });
})(window.GM = window.GM || {});
