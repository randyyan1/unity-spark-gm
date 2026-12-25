(function (GM) {
  'use strict';

  GM.data = GM.data || {};

  const DRAFT = {
    ROUNDS: 3,
    CLASS_SIZE: 40,
    LOTTERY_ODDS: [40, 30, 20, 10],
    LOTTERY_DRAWS: 2,
    WORKOUTS: 6,
    FUTURE_YEARS: 3,
    UNDRAFTED_SLOTS: 3,
    AI_UNDRAFTED_SLOTS: 2,
    HISTORY_YEARS: 12
  };

  /**
   * How a prospect's career can top out, by where the media rank them before the draft.
   * All-Star rates follow the real NBA pattern: about half of top-three picks, a fifth of picks four to ten,
   * a tenth of the teens and a twentieth of the twenties. Undrafted players still make it now and then.
   */
  const DRAFT_OUTCOMES = [
    { upTo: 3, star: 0.22, starter: 0.38, rotation: 0.24 },
    { upTo: 8, star: 0.1, starter: 0.26, rotation: 0.33 },
    { upTo: 16, star: 0.06, starter: 0.2, rotation: 0.34 },
    { upTo: 24, star: 0.05, starter: 0.19, rotation: 0.3 },
    { upTo: 99, star: 0.025, starter: 0.12, rotation: 0.24 }
  ];

  // Highest rating each outcome can reach. A star is either Franchise (90 or better) or Elite.
  const FRANCHISE_SHARE = { top: 0.6, upTo: 3, rest: 0.45 };
  const DRAFT_CEILINGS = {
    franchise: [90, 97],
    elite: [87, 89],
    starter: [82, 88],
    rotation: [75, 80],
    fringe: [66, 74]
  };

  const DRAFT_STAGES = {
    season: { label: 'Scouting season', next: 'Draft Lottery' },
    combine: { label: 'Combine and workouts', next: 'Draft Night' },
    live: { label: 'Draft night', next: 'Finish Draft' },
    undrafted: { label: 'Undrafted signings', next: 'Close Signings' },
    done: { label: 'Draft complete', next: 'Next Season' }
  };

  const OUTCOME_LABELS = {
    star: 'Star',
    starter: 'Starter',
    rotation: 'Rotation',
    bench: 'Bench',
    gleague: 'G League',
    free: 'Free agent',
    gone: 'Out of the league'
  };

  Object.assign(GM.data, { DRAFT, DRAFT_OUTCOMES, FRANCHISE_SHARE, DRAFT_CEILINGS, DRAFT_STAGES, OUTCOME_LABELS });
})(window.GM = window.GM || {});
