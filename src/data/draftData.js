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
    { upTo: 3, star: 0.42, starter: 0.33, rotation: 0.17 },
    { upTo: 8, star: 0.19, starter: 0.33, rotation: 0.29 },
    { upTo: 16, star: 0.08, starter: 0.24, rotation: 0.33 },
    { upTo: 24, star: 0.045, starter: 0.19, rotation: 0.3 },
    { upTo: 99, star: 0.02, starter: 0.1, rotation: 0.24 }
  ];

  // Highest rating each outcome can reach.
  const DRAFT_CEILINGS = {
    star: [89, 97],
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

  Object.assign(GM.data, { DRAFT, DRAFT_OUTCOMES, DRAFT_CEILINGS, DRAFT_STAGES, OUTCOME_LABELS });
})(window.GM = window.GM || {});
