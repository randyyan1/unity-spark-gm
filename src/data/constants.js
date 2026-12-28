(function (GM) {
  'use strict';

  GM.data = GM.data || {};

  const POS_HEIGHT_RANGES = {
    PG: [183, 198],
    SG: [193, 203],
    SF: [198, 208],
    PF: [203, 213],
    C: [208, 224]
  };

  // What each position asks of the man who plays it, in shares of 1. His rating somewhere else follows from these.
  const POSITION_NEEDS = {
    PG: { handle: 0.2, vision: 0.15, pass: 0.15, speedBall: 0.1, perimD: 0.13, three: 0.14, shotIq: 0.13 },
    SG: { three: 0.24, handle: 0.14, mid: 0.13, perimD: 0.15, offball: 0.14, layup: 0.1, speed: 0.1 },
    SF: { three: 0.17, perimD: 0.18, layup: 0.13, offball: 0.13, help: 0.11, agility: 0.1, drb: 0.09, dunk: 0.09 },
    PF: { drb: 0.18, interiorD: 0.18, strength: 0.16, close: 0.14, help: 0.12, post: 0.11, three: 0.11 },
    C: { interiorD: 0.22, drb: 0.18, block: 0.18, strength: 0.15, post: 0.1, orb: 0.09, standDunk: 0.08 }
  };

  // `days` is the shortest and longest layoff, `share` how often it happens compared with the others.
  const INJURY_TYPES = [
    { name: 'Ankle Sprain', days: [3, 9], share: 26, physCapHit: 0 },
    { name: 'Sore Knee', days: [2, 6], share: 16, physCapHit: 0 },
    { name: 'Back Spasms', days: [2, 5], share: 12, physCapHit: 0 },
    { name: 'Hamstring Strain', days: [6, 14], share: 13, physCapHit: 0 },
    { name: 'Groin Strain', days: [5, 11], share: 9, physCapHit: 0 },
    { name: 'Calf Strain', days: [5, 12], share: 9, physCapHit: 0 },
    { name: 'Broken Finger', days: [12, 20], share: 6, physCapHit: 0 },
    { name: 'Stress Fracture', days: [22, 34], share: 4, physCapHit: 1 },
    { name: 'Torn Meniscus', days: [26, 42], share: 3, physCapHit: 2 },
    { name: 'ACL Tear', days: [80, 120], share: 1, physCapHit: 4 },
    { name: 'Achilles Tear', days: [90, 130], share: 1, physCapHit: 5 }
  ];

  // Seasons are named after the year they end in: 2026-27 is 2027.
  const FIRST_YEAR = 2027;

  const CBA = {
    REG_GAMES: 82,
    SOFT_CAP: 141,
    LUXURY_TAX: 165,
    MAX_ROSTER: 15,
    MAX_YEARS_OWN: 5,
    MAX_YEARS_NEW: 4
  };

  // For testing only: what the user's club may spend on wages, in $M. The owner pays every wage above the tax line,
  // so the club does not run out of cash. The real rules are still to be decided.
  const TEST_WAGE_BUDGET = 300;

  const PHASES = ['Preseason', 'Early Season', 'Midseason', 'Stretch Run', 'Play-In', 'Playoffs', 'Offseason'];

  const OWNER_ARCHETYPES = {
    win_now: { label: 'Win-Now Mogul', patienceBonus: -8, budgetMult: 1.15 },
    balanced: { label: 'Steady Steward', patienceBonus: 0, budgetMult: 1.0 },
    rebuild: { label: 'Patient Architect', patienceBonus: 12, budgetMult: 0.92 }
  };

  const ARCHETYPES = {
    'Shot Creator': { weights: { shooting: 0.35, technical: 0.30, physical: 0.15, iq: 0.20 } },
    '3&D Wing': { weights: { shooting: 0.25, technical: 0.20, physical: 0.25, iq: 0.30 } },
    'Rim Runner': { weights: { shooting: 0.10, technical: 0.25, physical: 0.40, iq: 0.25 } },
    'Floor General': { weights: { shooting: 0.20, technical: 0.35, physical: 0.10, iq: 0.35 } },
    'Two-Way Anchor': { weights: { shooting: 0.10, technical: 0.25, physical: 0.35, iq: 0.30 } }
  };

  const OFFENSE_SETS = ['5-Out Pace', 'Motion 2K', 'Horns Flare', 'Triangle Split', 'Pick & Roll Spread'];
  const DEF_SHELLS = ['Drop Coverage', 'Switch Everything', 'Ice Side P&R', '2-3 Zone', 'Full-Court Press'];

  const CRASH_BOARDS = ['Get Back', 'Balanced', 'Crash'];
  const THREE_VOLUME = ['Low', 'Balanced', 'High'];
  const DEF_INTENSITY = ['Conservative', 'Balanced', 'Aggressive'];
  const INBOX_CATEGORIES = ['result', 'injury', 'board', 'offer', 'scout', 'contract', 'finance', 'squad', 'awards', 'draft'];

  Object.assign(GM.data, {
    POS_HEIGHT_RANGES,
    POSITION_NEEDS,
    INJURY_TYPES,
    FIRST_YEAR,
    CBA,
    TEST_WAGE_BUDGET,
    PHASES,
    VERSION: '0.1.0',
    OWNER_ARCHETYPES,
    ARCHETYPES,
    OFFENSE_SETS,
    DEF_SHELLS,
    CRASH_BOARDS,
    THREE_VOLUME,
    DEF_INTENSITY,
    INBOX_CATEGORIES
  });
})(window.GM = window.GM || {});
