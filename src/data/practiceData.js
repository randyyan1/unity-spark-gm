(function (GM) {
  'use strict';

  GM.data = GM.data || {};

  // Practice drills, four to a session. `kind` is what happens on the floor and matches DrillSpec in
  // unity/Assets/Match/Engine/MatchSim.Practice.cs. `reps` are shots each, runs, or trips down the floor.
  const DRILLS = {
    spots: { label: 'Perimeter Catch & Shoot', kind: 'shooting', reps: 6, note: 'Open shots from five perimeter spots' },
    ones: { label: '1v1 Wing Closeouts (15:00)', kind: 'ones', reps: 10, seconds: 900, note: 'Pairs hold one side — 15-minute clock, no full-squad swap' },
    sets: { label: 'Half-Court Set Install', kind: 'offense', reps: 7, note: 'First unit executes against the next opponent defense' },
    walk: { label: 'Scout Walk-Through', kind: 'offense', reps: 4, note: 'Rehearse tonight\'s game plan against scout looks' },
    shell: { label: 'Shell Defense & Closeouts', kind: 'defense', reps: 7, note: 'First unit defends the next opponent offense' },
    sprints: { label: 'Conditioning Suicides', kind: 'sprints', reps: 3, note: 'Full-court down-and-back against the clock' },
    scrimmage: { label: '5v5 Full-Court Scrimmage', kind: 'scrimmage', reps: 0, seconds: 150, note: 'Dark vs White full court, separate scoreboard' }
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

  // What the coach can call while a drill runs, mapped cleanly to the engine keys in MatchSim.Practice.cs and canonical tactical sets.
  const DRILL_CALLS = {
    offense: [['pnr', 'Pick & Roll Spread'], ['iso', 'Iso / Triangle Split'], ['three', '5-Out Pace (3PT)'], ['post', 'Horns Flare (Post)']],
    ones: [['crowd', 'Crowd Jumper'], ['gap', 'Gap / Contain Drive'], ['low', 'Front the Post']],
    sprints: [['push', 'Push Tempo'], ['', 'Hold Pace'], ['ease', 'Ease Off']]
  };

  Object.assign(GM.data, { DRILL_CALLS, DRILLS, SESSION_DRILLS, MORE_DRILLS, PRACTICE_PACE, FILL_INS });
})(window.GM = window.GM || {});
