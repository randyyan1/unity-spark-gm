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

  const BADGE_CATALOG = [
    { id: 'limitless_range', label: 'Limitless Range', cat: 'Shooting', minAttr: 82, minHeightCm: 0, maxHeightCm: 999 },
    { id: 'deadeye', label: 'Deadeye', cat: 'Shooting', minAttr: 76, minHeightCm: 0, maxHeightCm: 999 },
    { id: 'ankle_breaker', label: 'Ankle Breaker', cat: 'Playmaking', minAttr: 78, minHeightCm: 0, maxHeightCm: 211 },
    { id: 'dime_dropper', label: 'Dime Dropper', cat: 'Playmaking', minAttr: 75, minHeightCm: 0, maxHeightCm: 999 },
    { id: 'posterizer', label: 'Posterizer', cat: 'Finishing', minAttr: 77, minHeightCm: 190, maxHeightCm: 999 },
    { id: 'challenger', label: 'Challenger', cat: 'Defense', minAttr: 74, minHeightCm: 0, maxHeightCm: 999 },
    { id: 'anchor_rim', label: 'Paint Protector', cat: 'Defense', minAttr: 76, minHeightCm: 203, maxHeightCm: 999 },
    { id: 'rebound_chaser', label: 'Rebound Chaser', cat: 'Defense', minAttr: 73, minHeightCm: 198, maxHeightCm: 999 }
  ];

  const BADGE_TIERS = ['None', 'Bronze', 'Silver', 'Gold', 'HOF'];

  const INJURY_TYPES = [
    { name: 'Ankle Sprain', days: 10, physCapHit: 0, risk: 'Low' },
    { name: 'Hamstring Strain', days: 18, physCapHit: 1, risk: 'Med' },
    { name: 'Knee Tendinitis', days: 24, physCapHit: 1, risk: 'Med' },
    { name: 'Achilles / ACL Tear', days: 90, physCapHit: 4, risk: 'Severe' }
  ];

  const CBA = {
    REG_GAMES: 82,
    SOFT_CAP: 141,
    LUXURY_TAX: 165,
    MAX_ROSTER: 15
  };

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
    BADGE_CATALOG,
    BADGE_TIERS,
    INJURY_TYPES,
    CBA,
    PHASES,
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
