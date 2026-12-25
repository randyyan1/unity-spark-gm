(function (GM) {
  'use strict';

  GM.data = GM.data || {};

  // `first` is a summer the tournament was or will be played, `every` how many years pass between editions.
  const FIBA_TOURNAMENTS = [
    { id: 'fiba_world_2027', name: 'FIBA World Cup', host: 'rotating host', zone: 'All', size: 16, first: 2027, every: 4 },
    { id: 'olympics', name: 'Olympic Tournament', host: 'Olympic host city', zone: 'All', size: 12, first: 2028, every: 4 },
    { id: 'eurobasket', name: 'EuroBasket', host: 'Europe', zone: 'Europe', size: 8, first: 2029, every: 4 },
    { id: 'americup', name: 'FIBA AmeriCup', host: 'the Americas', zone: 'Americas', size: 8, first: 2029, every: 4 },
    { id: 'fiba_u19_cup', name: 'FIBA U19 World Cup', host: 'rotating host', zone: 'All', size: 12, first: 2027, every: 1, youth: true }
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

  const DIVISIONS = { East: ['Atlantic', 'Central', 'Southeast'], West: ['Northwest', 'Pacific', 'Southwest'] };

  // Conferences, divisions and G League affiliates as they are in 2026-27. `level` is roughly how good the starting five
  // is on day one, from each club's record in the first two months of the season. The players themselves are made up.
  const TEAM_SEED = [
    { id: 'BOS', name: 'Boston Celtics', short: 'BOS', city: 'Boston', conf: 'East', div: 'Atlantic', gName: 'Maine Celtics', ownerType: 'win_now', prestige: 94, level: 87, salary: 162 },
    { id: 'BKN', name: 'Brooklyn Nets', short: 'BKN', city: 'Brooklyn', conf: 'East', div: 'Atlantic', gName: 'Long Island Nets', ownerType: 'rebuild', prestige: 85, level: 79, salary: 142 },
    { id: 'NYK', name: 'New York Knicks', short: 'NYK', city: 'New York', conf: 'East', div: 'Atlantic', gName: 'Westchester Knicks', ownerType: 'win_now', prestige: 93, level: 83, salary: 164 },
    { id: 'PHI', name: 'Philadelphia 76ers', short: 'PHI', city: 'Philadelphia', conf: 'East', div: 'Atlantic', gName: 'Delaware Blue Coats', ownerType: 'win_now', prestige: 90, level: 85, salary: 163 },
    { id: 'TOR', name: 'Toronto Raptors', short: 'TOR', city: 'Toronto', conf: 'East', div: 'Atlantic', gName: 'Raptors 905', ownerType: 'balanced', prestige: 86, level: 80, salary: 150 },
    { id: 'CHI', name: 'Chicago Bulls', short: 'CHI', city: 'Chicago', conf: 'East', div: 'Central', gName: 'Windy City Bulls', ownerType: 'balanced', prestige: 89, level: 81, salary: 148 },
    { id: 'CLE', name: 'Cleveland Cavaliers', short: 'CLE', city: 'Cleveland', conf: 'East', div: 'Central', gName: 'Cleveland Charge', ownerType: 'win_now', prestige: 87, level: 82, salary: 165 },
    { id: 'DET', name: 'Detroit Pistons', short: 'DET', city: 'Detroit', conf: 'East', div: 'Central', gName: 'Motor City Cruise', ownerType: 'balanced', prestige: 86, level: 84, salary: 150 },
    { id: 'IND', name: 'Indiana Pacers', short: 'IND', city: 'Indianapolis', conf: 'East', div: 'Central', gName: 'Noblesville Boom', ownerType: 'balanced', prestige: 85, level: 81, salary: 153 },
    { id: 'MIL', name: 'Milwaukee Bucks', short: 'MIL', city: 'Milwaukee', conf: 'East', div: 'Central', gName: 'Wisconsin Herd', ownerType: 'rebuild', prestige: 86, level: 77, salary: 147 },
    { id: 'ATL', name: 'Atlanta Hawks', short: 'ATL', city: 'Atlanta', conf: 'East', div: 'Southeast', gName: 'College Park Skyhawks', ownerType: 'balanced', prestige: 86, level: 85, salary: 154 },
    { id: 'CHA', name: 'Charlotte Hornets', short: 'CHA', city: 'Charlotte', conf: 'East', div: 'Southeast', gName: 'Greensboro Swarm', ownerType: 'rebuild', prestige: 81, level: 80, salary: 143 },
    { id: 'MIA', name: 'Miami Heat', short: 'MIA', city: 'Miami', conf: 'East', div: 'Southeast', gName: 'Sioux Falls Skyforce', ownerType: 'win_now', prestige: 92, level: 86, salary: 160 },
    { id: 'ORL', name: 'Orlando Magic', short: 'ORL', city: 'Orlando', conf: 'East', div: 'Southeast', gName: 'Osceola Magic', ownerType: 'balanced', prestige: 84, level: 83, salary: 156 },
    { id: 'WAS', name: 'Washington Wizards', short: 'WAS', city: 'Washington', conf: 'East', div: 'Southeast', gName: 'Capital City Go-Go', ownerType: 'rebuild', prestige: 82, level: 79, salary: 141 },
    { id: 'DEN', name: 'Denver Nuggets', short: 'DEN', city: 'Denver', conf: 'West', div: 'Northwest', gName: 'Grand Rapids Gold', ownerType: 'win_now', prestige: 90, level: 84, salary: 162 },
    { id: 'MIN', name: 'Minnesota Timberwolves', short: 'MIN', city: 'Minneapolis', conf: 'West', div: 'Northwest', gName: 'Iowa Wolves', ownerType: 'balanced', prestige: 87, level: 86, salary: 158 },
    { id: 'OKC', name: 'Oklahoma City Thunder', short: 'OKC', city: 'Oklahoma City', conf: 'West', div: 'Northwest', gName: 'Oklahoma City Blue', ownerType: 'win_now', prestige: 91, level: 84, salary: 160 },
    { id: 'POR', name: 'Portland Trail Blazers', short: 'POR', city: 'Portland', conf: 'West', div: 'Northwest', gName: 'Rip City Remix', ownerType: 'balanced', prestige: 84, level: 84, salary: 149 },
    { id: 'UTA', name: 'Utah Jazz', short: 'UTA', city: 'Salt Lake City', conf: 'West', div: 'Northwest', gName: 'Salt Lake City Stars', ownerType: 'rebuild', prestige: 82, level: 78, salary: 141 },
    { id: 'GSW', name: 'Golden State Warriors', short: 'GSW', city: 'San Francisco', conf: 'West', div: 'Pacific', gName: 'Santa Cruz Warriors', ownerType: 'win_now', prestige: 93, level: 83, salary: 164 },
    { id: 'LAC', name: 'LA Clippers', short: 'LAC', city: 'Los Angeles', conf: 'West', div: 'Pacific', gName: 'San Diego Clippers', ownerType: 'rebuild', prestige: 86, level: 77, salary: 146 },
    { id: 'LAL', name: 'Los Angeles Lakers', short: 'LAL', city: 'Los Angeles', conf: 'West', div: 'Pacific', gName: 'Coachella Valley Lakers', ownerType: 'win_now', prestige: 95, level: 87, salary: 163 },
    { id: 'PHX', name: 'Phoenix Suns', short: 'PHX', city: 'Phoenix', conf: 'West', div: 'Pacific', gName: 'Valley Suns', ownerType: 'balanced', prestige: 87, level: 83, salary: 155 },
    { id: 'SAC', name: 'Sacramento Kings', short: 'SAC', city: 'Sacramento', conf: 'West', div: 'Pacific', gName: 'Stockton Kings', ownerType: 'rebuild', prestige: 81, level: 76, salary: 140 },
    { id: 'DAL', name: 'Dallas Mavericks', short: 'DAL', city: 'Dallas', conf: 'West', div: 'Southwest', gName: 'Texas Legends', ownerType: 'balanced', prestige: 89, level: 85, salary: 155 },
    { id: 'HOU', name: 'Houston Rockets', short: 'HOU', city: 'Houston', conf: 'West', div: 'Southwest', gName: 'Rio Grande Valley Vipers', ownerType: 'win_now', prestige: 89, level: 87, salary: 161 },
    { id: 'MEM', name: 'Memphis Grizzlies', short: 'MEM', city: 'Memphis', conf: 'West', div: 'Southwest', gName: 'Memphis Hustle', ownerType: 'balanced', prestige: 83, level: 86, salary: 152 },
    { id: 'NOP', name: 'New Orleans Pelicans', short: 'NOP', city: 'New Orleans', conf: 'West', div: 'Southwest', gName: 'Laketown Squadron', ownerType: 'rebuild', prestige: 82, level: 78, salary: 142 },
    { id: 'SAS', name: 'San Antonio Spurs', short: 'SAS', city: 'San Antonio', conf: 'West', div: 'Southwest', gName: 'Austin Spurs', ownerType: 'win_now', prestige: 91, level: 88, salary: 158 }
  ];

  // [primary, secondary] kit colours for the match court and the whole interface.
  const TEAM_COLORS = {
    BOS: ['#0b7a43', '#f4f4f0'],
    BKN: ['#1c1c1f', '#e9e9ea'],
    NYK: ['#1f5fae', '#f5842b'],
    PHI: ['#1668b8', '#ed2940'],
    TOR: ['#c4122f', '#b8bcc2'],
    CHI: ['#c81037', '#f0f0f0'],
    CLE: ['#7a0c3a', '#fdbb30'],
    DET: ['#1d42ba', '#d3203a'],
    IND: ['#12285c', '#fdbb30'],
    MIL: ['#14532d', '#eee1c6'],
    ATL: ['#d8323c', '#c1d32f'],
    CHA: ['#0b7285', '#7a5cc4'],
    MIA: ['#98002e', '#f9a01b'],
    ORL: ['#0b6fc0', '#c4ced4'],
    WAS: ['#0c2b5c', '#e31837'],
    DEN: ['#15294f', '#fdc02f'],
    MIN: ['#1d3a63', '#7ac143'],
    OKC: ['#1382c8', '#f26b3c'],
    POR: ['#b5262b', '#d8d8d8'],
    UTA: ['#4b2a7b', '#79a3dc'],
    GSW: ['#1d428a', '#ffc72c'],
    LAC: ['#1b3f7a', '#d3203a'],
    LAL: ['#5a2d86', '#fdb927'],
    PHX: ['#3a2373', '#e56020'],
    SAC: ['#5a2d81', '#9aa3ab'],
    DAL: ['#1257a8', '#b9c2ca'],
    HOU: ['#ba0c2f', '#c4ced4'],
    MEM: ['#4e6a9c', '#f5b112'],
    NOP: ['#0c2f56', '#c9a55c'],
    SAS: ['#2b2f33', '#c4ced4']
  };

  Object.assign(GM.data, {
    FIBA_TOURNAMENTS,
    FIBA_COUNTRIES_INIT,
    DIVISIONS,
    TEAM_SEED,
    TEAM_COLORS
  });
})(window.GM = window.GM || {});
