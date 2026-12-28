(function (GM) {
  'use strict';

  GM.data = GM.data || {};

  // The film room's board. Half a court in feet: 50 wide, the rim at 25, 5.25. Each man starts at `at` and runs through
  // `run`; `pass` is from one man to another once they are there.
  const SPREAD = [[28, 31], [46, 5], [4, 5], [6, 24], [33, 25]];
  const BOARDS = {
    '5-Out Pace': { at: [[25, 31], [45, 22], [5, 22], [46, 5], [4, 5]], run: { 0: [[32, 20], [29, 9]], 1: [[41, 29]] }, pass: [0, 3] },
    'Motion 2K': { at: [[25, 31], [43, 22], [7, 22], [17, 17], [33, 17]], run: { 0: [[30, 20], [9, 6]], 2: [[17, 28]], 4: [[28, 25]] }, pass: [1, 2] },
    'Horns Flare': { at: [[25, 32], [46, 5], [4, 5], [18, 19], [32, 19]], run: { 0: [[37, 24]], 3: [[8, 23]], 4: [[29, 9]] }, pass: [0, 3] },
    'Triangle Split': { at: [[42, 20], [22, 29], [46, 5], [16, 15], [33, 9]], run: { 0: [[36, 15], [22, 8]], 2: [[43, 17]] }, pass: [4, 2] },
    'Pick & Roll Spread': { at: SPREAD, run: { 0: [[39, 19]], 4: [[33, 18], [26, 8]] }, pass: [0, 4] },
    'Drop Coverage': { against: SPREAD, at: [[27, 28], [42, 8], [9, 8], [12, 20], [29, 17]], run: { 0: [[36, 21]], 4: [[27, 9]] } },
    'Switch Everything': { against: SPREAD, at: [[27, 28], [42, 8], [9, 8], [11, 21], [32, 22]], run: { 0: [[32, 13]], 4: [[37, 21]] } },
    'Ice Side P&R': { against: SPREAD, at: [[26, 29], [43, 8], [11, 8], [15, 18], [35, 19]], run: { 0: [[33, 29], [36, 25]], 4: [[40, 13]], 3: [[24, 12]] } },
    '2-3 Zone': { against: SPREAD, at: [[32, 22], [18, 22], [9, 10], [25, 9], [41, 10]], run: { 0: [[35, 23]], 1: [[25, 20]], 2: [[14, 10]], 4: [[44, 8]] } },
    'Full-Court Press': { against: SPREAD, at: [[28, 34], [40, 20], [10, 14], [12, 27], [33, 29]], run: { 0: [[35, 26]], 4: [[41, 22]], 3: [[20, 20]] } }
  };

  // What to look at in a player's or a club's numbers, and what to do about it.
  const STAR_THREATS = {
    outside: 'Run him off the line.',
    drive: 'Wall up early.',
    post: 'Deny him the catch.'
  };
  const TARGETS = {
    three: 'Sag off their shooters.',
    post: 'No double in the post.',
    rebound: 'Crash the glass.',
    perimD: 'Shoot threes.',
    interiorD: 'Attack the rim.',
    speed: 'Run.',
    pass: 'Pressure the ball.'
  };

  // Weight programs. `lifts` says what one session works on, and `keep` protects instead of building.
  const WEIGHT_PROGRAMS = {
    strength: { label: 'Strength', lifts: { strength: 1, post: 0.4, interiorD: 0.4 }, load: 0.6 },
    power: { label: 'Explosive power', lifts: { vertical: 1, dunk: 0.6, block: 0.4 }, load: 0.6 },
    speed: { label: 'Speed', lifts: { speed: 0.8, agility: 0.8, speedBall: 0.4 }, load: 0.3 },
    engine: { label: 'Conditioning', lifts: { stamina: 1, agility: 0.2 }, load: 0.2 },
    protect: { label: 'Injury prevention', lifts: {}, keep: 1, load: -0.4 },
    off: { label: 'No weights', lifts: {}, load: -0.8 }
  };

  // What one player can work on: the ratings it raises (the first is the main one), the core rating that grows with it,
  // and the badges that come sooner.
  const SKILL_WORK = {
    three: { label: 'Three-point shot', bucket: 'shooting', works: { three: 1, offball: 0.4, ft: 0.3 }, badges: ['Shooting'] },
    mid: { label: 'Mid-range shot', bucket: 'shooting', works: { mid: 1, ft: 0.4, shotIq: 0.3 }, badges: ['Shooting'] },
    finish: { label: 'Finishing', bucket: 'technical', works: { layup: 1, close: 0.6, dunk: 0.3 }, badges: ['Finishing'] },
    post: { label: 'Post game', bucket: 'technical', works: { post: 1, close: 0.5, standDunk: 0.3 }, badges: ['Finishing'] },
    handle: { label: 'Ball handling', bucket: 'technical', works: { handle: 1, speedBall: 0.5 }, badges: ['Playmaking'] },
    passing: { label: 'Passing', bucket: 'technical', works: { pass: 1, vision: 0.7 }, badges: ['Playmaking'] },
    perimeter: { label: 'Perimeter defense', bucket: 'iq', works: { perimD: 1, steal: 0.5, help: 0.2 }, badges: ['Defense'] },
    interior: { label: 'Interior defense', bucket: 'iq', works: { interiorD: 1, block: 0.6, help: 0.2 }, badges: ['Defense'] },
    boards: { label: 'Rebounding', bucket: 'physical', works: { drb: 1, orb: 0.7 }, badges: ['Defense'] },
    engine: { label: 'Conditioning', bucket: 'physical', works: { stamina: 1, speed: 0.4, agility: 0.4 }, badges: ['Finishing', 'Mentality'] }
  };
  // What each position should have at the least. The staff look for the biggest gap.
  const SKILL_NEEDS = {
    PG: { handle: 86, passing: 85, three: 82, perimeter: 77, finish: 80 },
    SG: { three: 85, handle: 80, perimeter: 79, finish: 81, mid: 80 },
    SF: { three: 81, perimeter: 80, finish: 81, handle: 74, mid: 78 },
    PF: { boards: 82, interior: 80, three: 75, finish: 78, post: 77 },
    C: { interior: 86, boards: 87, post: 81, finish: 76 }
  };

  Object.assign(GM.data, { BOARDS, STAR_THREATS, TARGETS, WEIGHT_PROGRAMS, SKILL_WORK, SKILL_NEEDS });
})(window.GM = window.GM || {});
