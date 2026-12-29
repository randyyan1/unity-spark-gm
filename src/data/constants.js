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

  // Optional testing override for the user's wage budget ($M). Disabled by default so real saves keep normal club budgets.
  // Enable explicitly via localStorage.setItem('gm_test_wages', '1') or GM.sim.setTestWageMode(true).
  const TEST_WAGE_BUDGET = 300;
  function isTestWageMode() {
    if (typeof window !== 'undefined' && window.GM_TEST_WAGES === true) return true;
    try {
      return typeof localStorage !== 'undefined' && localStorage.getItem('gm_test_wages') === '1';
    } catch (_) {
      return false;
    }
  }

  const PHASES = ['Preseason', 'Early Season', 'Midseason', 'Stretch Run', 'Play-In', 'Playoffs', 'Offseason'];

  const OWNER_ARCHETYPES = {
    win_now: { label: 'Win-Now Mogul', patienceBonus: -8, budgetMult: 1.15 },
    balanced: { label: 'Steady Steward', patienceBonus: 0, budgetMult: 1.0 },
    rebuild: { label: 'Patient Architect', patienceBonus: 12, budgetMult: 0.92 }
  };

  const ARCHETYPES = {
    // Common (16)
    'Floor General': { weights: { shooting: 0.20, technical: 0.35, physical: 0.10, iq: 0.35 }, family: 'Floor General', rarity: 'common', positions: ['PG', 'SG'] },
    'Shot Creator': { weights: { shooting: 0.35, technical: 0.30, physical: 0.15, iq: 0.20 }, family: 'Shot Creator', rarity: 'common', positions: ['PG', 'SG', 'SF'] },
    '3&D Wing': { weights: { shooting: 0.25, technical: 0.20, physical: 0.25, iq: 0.30 }, family: '3&D Wing', rarity: 'common', positions: ['SG', 'SF', 'PF'] },
    'Rim Runner': { weights: { shooting: 0.10, technical: 0.25, physical: 0.40, iq: 0.25 }, family: 'Rim Runner', rarity: 'common', positions: ['PF', 'C'] },
    'Two-Way Anchor': { weights: { shooting: 0.10, technical: 0.25, physical: 0.35, iq: 0.30 }, family: 'Two-Way Anchor', rarity: 'common', positions: ['PF', 'C'] },
    'Sharpshooter': { weights: { shooting: 0.45, technical: 0.20, physical: 0.10, iq: 0.25 }, family: '3&D Wing', rarity: 'common', positions: ['PG', 'SG', 'SF'] },
    'Slasher': { weights: { shooting: 0.15, technical: 0.30, physical: 0.35, iq: 0.20 }, family: 'Rim Runner', rarity: 'common', positions: ['PG', 'SG', 'SF'] },
    'Combo Guard': { weights: { shooting: 0.30, technical: 0.30, physical: 0.18, iq: 0.22 }, family: 'Shot Creator', rarity: 'common', positions: ['PG', 'SG'] },
    'Spot-Up Shooter': { weights: { shooting: 0.42, technical: 0.15, physical: 0.18, iq: 0.25 }, family: '3&D Wing', rarity: 'common', positions: ['SG', 'SF', 'PF'] },
    'Perimeter Lockdown': { weights: { shooting: 0.15, technical: 0.18, physical: 0.32, iq: 0.35 }, family: '3&D Wing', rarity: 'common', positions: ['PG', 'SG', 'SF'] },
    'Glue Guy': { weights: { shooting: 0.22, technical: 0.22, physical: 0.24, iq: 0.32 }, family: '3&D Wing', rarity: 'common', positions: ['SG', 'SF', 'PF'] },
    'Stretch Four': { weights: { shooting: 0.36, technical: 0.18, physical: 0.22, iq: 0.24 }, family: '3&D Wing', rarity: 'common', positions: ['SF', 'PF'] },
    'Glass Cleaner': { weights: { shooting: 0.08, technical: 0.17, physical: 0.45, iq: 0.30 }, family: 'Two-Way Anchor', rarity: 'common', positions: ['PF', 'C'] },
    'Paint Beast': { weights: { shooting: 0.10, technical: 0.22, physical: 0.45, iq: 0.23 }, family: 'Rim Runner', rarity: 'common', positions: ['PF', 'C'] },
    'Post Scorer': { weights: { shooting: 0.24, technical: 0.32, physical: 0.24, iq: 0.20 }, family: 'Two-Way Anchor', rarity: 'common', positions: ['PF', 'C'] },
    '3&D Guard': { weights: { shooting: 0.28, technical: 0.22, physical: 0.20, iq: 0.30 }, family: '3&D Wing', rarity: 'common', positions: ['PG', 'SG'] },
    // Uncommon (17)
    '3-Level Scorer': { weights: { shooting: 0.38, technical: 0.28, physical: 0.16, iq: 0.18 }, family: 'Shot Creator', rarity: 'uncommon', positions: ['PG', 'SG', 'SF', 'PF'] },
    'Playmaking Shot Creator': { weights: { shooting: 0.30, technical: 0.35, physical: 0.12, iq: 0.23 }, family: 'Shot Creator', rarity: 'uncommon', positions: ['PG', 'SG', 'SF'] },
    'Slashing Playmaker': { weights: { shooting: 0.16, technical: 0.34, physical: 0.28, iq: 0.22 }, family: 'Floor General', rarity: 'uncommon', positions: ['PG', 'SG', 'SF'] },
    'Point Forward': { weights: { shooting: 0.20, technical: 0.33, physical: 0.19, iq: 0.28 }, family: 'Floor General', rarity: 'uncommon', positions: ['SF', 'PF'] },
    'Stretch Five': { weights: { shooting: 0.34, technical: 0.18, physical: 0.24, iq: 0.24 }, family: '3&D Wing', rarity: 'uncommon', positions: ['PF', 'C'] },
    'Switchable Wing': { weights: { shooting: 0.20, technical: 0.18, physical: 0.32, iq: 0.30 }, family: '3&D Wing', rarity: 'uncommon', positions: ['SG', 'SF', 'PF'] },
    'High-Flyer': { weights: { shooting: 0.16, technical: 0.22, physical: 0.44, iq: 0.18 }, family: 'Rim Runner', rarity: 'uncommon', positions: ['SG', 'SF', 'PF'] },
    'Mid-Range Maestro': { weights: { shooting: 0.38, technical: 0.27, physical: 0.13, iq: 0.22 }, family: 'Shot Creator', rarity: 'uncommon', positions: ['PG', 'SG', 'SF', 'PF'] },
    'Facilitating Finisher': { weights: { shooting: 0.16, technical: 0.30, physical: 0.30, iq: 0.24 }, family: 'Floor General', rarity: 'uncommon', positions: ['SG', 'SF', 'PF'] },
    'Paint Protector': { weights: { shooting: 0.08, technical: 0.18, physical: 0.40, iq: 0.34 }, family: 'Two-Way Anchor', rarity: 'uncommon', positions: ['PF', 'C'] },
    'Power Bully': { weights: { shooting: 0.14, technical: 0.24, physical: 0.42, iq: 0.20 }, family: 'Rim Runner', rarity: 'uncommon', positions: ['SF', 'PF', 'C'] },
    'Movement Shooter': { weights: { shooting: 0.42, technical: 0.18, physical: 0.16, iq: 0.24 }, family: '3&D Wing', rarity: 'uncommon', positions: ['PG', 'SG', 'SF'] },
    'Ball Hawk': { weights: { shooting: 0.16, technical: 0.24, physical: 0.28, iq: 0.32 }, family: '3&D Wing', rarity: 'uncommon', positions: ['PG', 'SG', 'SF'] },
    'Small-Ball Five': { weights: { shooting: 0.20, technical: 0.22, physical: 0.28, iq: 0.30 }, family: 'Two-Way Anchor', rarity: 'uncommon', positions: ['PF', 'C'] },
    'Two-Way Slasher': { weights: { shooting: 0.14, technical: 0.24, physical: 0.34, iq: 0.28 }, family: 'Rim Runner', rarity: 'uncommon', positions: ['PG', 'SG', 'SF'] },
    'Two-Way Shot Creator': { weights: { shooting: 0.28, technical: 0.24, physical: 0.20, iq: 0.28 }, family: 'Shot Creator', rarity: 'uncommon', positions: ['PG', 'SG', 'SF'] },
    'Playmaking Wing': { weights: { shooting: 0.24, technical: 0.32, physical: 0.16, iq: 0.28 }, family: 'Floor General', rarity: 'uncommon', positions: ['SG', 'SF'] },
    // Rare (12)
    '2-Way Slashing Playmaker': { weights: { shooting: 0.16, technical: 0.30, physical: 0.26, iq: 0.28 }, family: 'Floor General', rarity: 'rare', positions: ['PG', 'SG', 'SF'] },
    '2-Way 3-Level Scorer': { weights: { shooting: 0.30, technical: 0.24, physical: 0.20, iq: 0.26 }, family: 'Shot Creator', rarity: 'rare', positions: ['PG', 'SG', 'SF', 'PF'] },
    'Point Center': { weights: { shooting: 0.20, technical: 0.32, physical: 0.18, iq: 0.30 }, family: 'Floor General', rarity: 'rare', positions: ['PF', 'C'] },
    'Stretch Rim Protector': { weights: { shooting: 0.28, technical: 0.16, physical: 0.28, iq: 0.28 }, family: 'Two-Way Anchor', rarity: 'rare', positions: ['PF', 'C'] },
    'Defensive Playmaker': { weights: { shooting: 0.14, technical: 0.28, physical: 0.24, iq: 0.34 }, family: 'Floor General', rarity: 'rare', positions: ['PG', 'SG', 'SF', 'PF'] },
    '3-Level Point Forward': { weights: { shooting: 0.28, technical: 0.30, physical: 0.17, iq: 0.25 }, family: 'Floor General', rarity: 'rare', positions: ['SF', 'PF'] },
    'Post Playmaker': { weights: { shooting: 0.20, technical: 0.32, physical: 0.20, iq: 0.28 }, family: 'Floor General', rarity: 'rare', positions: ['PF', 'C'] },
    'Deep-Range Playmaker': { weights: { shooting: 0.36, technical: 0.30, physical: 0.10, iq: 0.24 }, family: 'Floor General', rarity: 'rare', positions: ['PG', 'SG'] },
    'Lockdown Shot Creator': { weights: { shooting: 0.26, technical: 0.24, physical: 0.22, iq: 0.28 }, family: 'Shot Creator', rarity: 'rare', positions: ['PG', 'SG', 'SF'] },
    '2-Way Stretch Four': { weights: { shooting: 0.30, technical: 0.16, physical: 0.24, iq: 0.30 }, family: '3&D Wing', rarity: 'rare', positions: ['SF', 'PF'] },
    'Glass-Cleaning Playmaker': { weights: { shooting: 0.14, technical: 0.26, physical: 0.32, iq: 0.28 }, family: 'Two-Way Anchor', rarity: 'rare', positions: ['PF', 'C'] },
    'Shot-Creating Big': { weights: { shooting: 0.32, technical: 0.28, physical: 0.20, iq: 0.20 }, family: 'Shot Creator', rarity: 'rare', positions: ['PF', 'C'] },
    // Unicorn (5)
    'Unicorn': { weights: { shooting: 0.26, technical: 0.24, physical: 0.25, iq: 0.25 }, family: 'Two-Way Anchor', rarity: 'unicorn', positions: ['PF', 'C'] },
    '2-Way Point Center': { weights: { shooting: 0.20, technical: 0.28, physical: 0.24, iq: 0.28 }, family: 'Floor General', rarity: 'unicorn', positions: ['C'] },
    'Generational 2-Way Creator': { weights: { shooting: 0.28, technical: 0.26, physical: 0.21, iq: 0.25 }, family: 'Shot Creator', rarity: 'unicorn', positions: ['PG', 'SG', 'SF'] },
    'Positionless Maestro': { weights: { shooting: 0.24, technical: 0.28, physical: 0.23, iq: 0.25 }, family: 'Floor General', rarity: 'unicorn', positions: ['SF', 'PF'] },
    '7-Foot Sniper': { weights: { shooting: 0.38, technical: 0.22, physical: 0.20, iq: 0.20 }, family: 'Shot Creator', rarity: 'unicorn', positions: ['PF', 'C'] }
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
    isTestWageMode,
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
