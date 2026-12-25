(function (GM) {
  'use strict';

  GM.data = GM.data || {};

  const DRAFT = {
    ROUNDS: 2,
    CLASS_SIZE: 84,
    WORKOUTS: 10,
    FUTURE_YEARS: 3,
    UNDRAFTED_SLOTS: 3,
    AI_UNDRAFTED_SLOTS: 2,
    HISTORY_YEARS: 12,
    // From this media rank down a prospect may agree to go undrafted.
    LATE_RANK: 41
  };

  /**
   * The NBA's lottery from the 2027 draft on. Every club that misses the first round is in it, and so are the two that lose the 7 against 8 games.
   * Clubs that miss the play-in as well hold the most balls, except the three worst, who hold fewer but cannot fall far.
   */
  const LOTTERY = {
    PLAYOFF_CLUBS: 14,
    BALLS: { out: 3, worst: 2, playIn: 2, seventhGame: 1 },
    WORST: 3,
    // The worst clubs pick this many places before the end of the lottery at the latest.
    FLOOR_FROM_END: 4,
    TOP: 5,
    // Balls and draws for a league without conferences.
    SMALL: { balls: [4, 3, 2, 1], draws: 2 }
  };

  /**
   * How a prospect's career can top out, by where the media rank them before the draft.
   * A star is rated 89 or more, which about 25 players in a league of 30 clubs are. As in the NBA, a good third of the
   * top three picks get there, far fewer after that, and undrafted players still make it now and then.
   * These rates decide how strong the whole league is ten years on, so simulate a dozen seasons after changing them.
   */
  const DRAFT_OUTCOMES = [
    { upTo: 3, star: 0.36, starter: 0.38, rotation: 0.18 },
    { upTo: 10, star: 0.09, starter: 0.29, rotation: 0.36 },
    { upTo: 20, star: 0.04, starter: 0.17, rotation: 0.4 },
    { upTo: 30, star: 0.02, starter: 0.13, rotation: 0.4 },
    { upTo: 45, star: 0.02, starter: 0.15, rotation: 0.35 },
    { upTo: 60, star: 0.016, starter: 0.12, rotation: 0.3 },
    { upTo: 99, star: 0.01, starter: 0.07, rotation: 0.22 }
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

  Object.assign(GM.data, { DRAFT, LOTTERY, DRAFT_OUTCOMES, FRANCHISE_SHARE, DRAFT_CEILINGS, DRAFT_STAGES, OUTCOME_LABELS });
})(window.GM = window.GM || {});
