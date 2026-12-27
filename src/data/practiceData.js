(function (GM) {
  'use strict';

  GM.data = GM.data || {};

  // Practice drills, four to a session. `kind` is what happens on the floor and matches DrillSpec in
  // unity/Assets/Match/Engine/MatchSim.Practice.cs. `reps` are shots each, runs, or trips down the floor.
  const DRILLS = {
    spots: { label: 'Spot shooting', kind: 'shooting', reps: 6, note: 'Open shots from five spots' },
    ones: { label: 'One on one', kind: 'ones', reps: 10, note: 'Pairs take turns to attack' },
    sets: { label: 'Run your offense', kind: 'offense', reps: 7, note: 'First group attacks the next opponent\'s defense' },
    walk: { label: 'Opponent walk-through', kind: 'offense', reps: 4, note: 'A few trips against what you will see next' },
    shell: { label: 'Get stops', kind: 'defense', reps: 7, note: 'First group defends the next opponent\'s offense' },
    sprints: { label: 'Line runs', kind: 'sprints', reps: 3, note: 'Up the floor and back against the clock' },
    scrimmage: { label: 'Scrimmage', kind: 'scrimmage', reps: 0, seconds: 150, note: 'Full court, two and a half minutes' }
  };

  // What each training session looks like when somebody stands there and coaches it.
  const SESSION_DRILLS = {
    rest: [],
    bonding: [],
    recovery: ['spots'],
    film: ['walk', 'spots'],
    shooting: ['spots', 'sets'],
    skills: ['ones', 'spots'],
    defense: ['shell', 'ones'],
    strength: ['sprints', 'ones'],
    offense_install: ['walk', 'sets'],
    defense_install: ['shell', 'scrimmage'],
    scrimmage: ['scrimmage', 'sets']
  };
  // Fills a working day up to four drills.
  const MORE_DRILLS = ['spots', 'sets', 'shell', 'scrimmage'];

  const PRACTICE_PACE = {
    light: { label: 'Light', load: 0.6, gain: 0.85, note: 'Saves legs, teaches less' },
    normal: { label: 'Normal', load: 1, gain: 1, note: 'As planned' },
    hard: { label: 'Hard', load: 1.4, gain: 1.15, note: 'Teaches more, costs fitness' }
  };

  // What people without a contract are called when they step in to make up two fives.
  const FILL_INS = ['Coach Reed', 'Coach Diaz', 'Coach Okoro', 'Coach Hall', 'Coach Novak', 'Coach Pierre', 'Coach Lund', 'Coach Bell'];

  // What the coach can call while a drill runs, in the words MatchSim.Practice.cs knows. Coverages are the names in DEFENSE_NEEDS.
  const DRILL_CALLS = {
    offense: [['pnr', 'Pick and roll'], ['iso', 'Isolate'], ['three', 'Set up a three'], ['post', 'Post up']],
    ones: [['crowd', 'Crowd him'], ['gap', 'Give him space'], ['low', 'Front the post']],
    sprints: [['push', 'Push them'], ['', 'Hold the pace'], ['ease', 'Ease off']]
  };

  Object.assign(GM.data, { DRILL_CALLS, DRILLS, SESSION_DRILLS, MORE_DRILLS, PRACTICE_PACE, FILL_INS });
})(window.GM = window.GM || {});
