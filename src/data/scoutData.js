(function (GM) {
  'use strict';

  GM.data = GM.data || {};

  /** What you can ask a scout to do. Everything left on its first choice is up to the scout. */
  GM.data.SCOUT_JOBS = {
    where: { label: 'Assignment', options: [['', 'Anywhere'], ['draft', 'Draft prospects'], ['league', 'Other clubs'], ['free', 'Free agents'], ['world', 'Overseas'], ['rival', 'Next opponent']] },
    look: { label: 'Focus', options: [['', 'Best available'], ['potential', 'High potential'], ['late', 'Late bloomers'], ['now', 'Ready now'], ['expiring', 'Expiring deals']] },
    pos: { label: 'Position', options: [['', 'Any'], ...['PG', 'SG', 'SF', 'PF', 'C'].map(p => [p, p])] },
    age: { label: 'Age', options: [['', 'Any'], ['20', '20 or under'], ['22', '22 or under'], ['25', '25 or under'], ['29', '29 or under']] }
  };
})(window.GM = window.GM || {});
