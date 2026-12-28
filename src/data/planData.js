(function (GM) {
  'use strict';

  GM.data = GM.data || {};

  /**
   * What each set asks of the five who run it. `team` counts everyone, `best` only the player who does it best,
   * because a pick and roll needs one great handler, not five.
   */
  const OFFENSE_NEEDS = {
    '5-Out Pace': { team: { three: 0.5, speed: 0.3 }, best: { handle: 0.2 }, about: 'Five shooters outside, driving into the space and running at every chance.', wants: 'shooters who can run' },
    'Motion 2K': { team: { pass: 0.35, shotIq: 0.3, offball: 0.35 }, best: {}, about: 'Constant cuts and screens until someone is left alone.', wants: 'smart passers and cutters' },
    'Horns Flare': { team: { mid: 0.35, three: 0.25, strength: 0.15 }, best: { mid: 0.25 }, about: 'Two bigs at the elbows open pull-ups and flares.', wants: 'mid-range shooters and solid screeners' },
    'Triangle Split': { team: { vision: 0.25, mid: 0.2 }, best: { post: 0.4, close: 0.15 }, about: 'Play through the post and read what the defense gives.', wants: 'a post scorer and good passers' },
    'Pick & Roll Spread': { team: { three: 0.2 }, best: { speedBall: 0.3, vision: 0.2, dunk: 0.3 }, about: 'Your best handler and a roller, with shooters spread around them.', wants: 'one great handler and a finisher' }
  };

  const DEFENSE_NEEDS = {
    'Drop Coverage': { team: { perimD: 0.2, drb: 0.15 }, best: { block: 0.35, interiorD: 0.3 }, about: 'The big stays home and protects the rim.', wants: 'a real rim protector' },
    'Switch Everything': { team: { perimD: 0.45, agility: 0.35, strength: 0.2 }, best: {}, about: 'Everyone takes whoever comes. No gaps, but mismatches.', wants: 'five quick, versatile defenders' },
    'Ice Side P&R': { team: { help: 0.45, perimD: 0.35, steal: 0.2 }, best: {}, about: 'Force the ball to the sideline, away from the screen.', wants: 'good help defenders' },
    '2-3 Zone': { team: { help: 0.35, drb: 0.25, interiorD: 0.2 }, best: { block: 0.2 }, about: 'Guard areas and pack the paint. Hides weak defenders.', wants: 'length and rebounding' },
    'Full-Court Press': { team: { speed: 0.35, stamina: 0.3, steal: 0.35 }, best: {}, about: 'Hound the ball for 94 feet. It wins turnovers and burns legs.', wants: 'speed, stamina and quick hands' }
  };

  // How each offense fares against each defense, from -1 to 1. Every row and column adds up to about nothing: no set is simply best.
  const COUNTERS = {
    '5-Out Pace': { 'Drop Coverage': 0.3, 'Switch Everything': -0.6, 'Ice Side P&R': 0, '2-3 Zone': 0.7, 'Full-Court Press': -0.4 },
    'Motion 2K': { 'Drop Coverage': -0.2, 'Switch Everything': 0.1, 'Ice Side P&R': 0.4, '2-3 Zone': -0.6, 'Full-Court Press': 0.3 },
    'Horns Flare': { 'Drop Coverage': 0.7, 'Switch Everything': -0.2, 'Ice Side P&R': 0.1, '2-3 Zone': -0.4, 'Full-Court Press': -0.2 },
    'Triangle Split': { 'Drop Coverage': -0.6, 'Switch Everything': 0.8, 'Ice Side P&R': 0.1, '2-3 Zone': 0, 'Full-Court Press': -0.3 },
    'Pick & Roll Spread': { 'Drop Coverage': -0.2, 'Switch Everything': -0.1, 'Ice Side P&R': -0.6, '2-3 Zone': 0.3, 'Full-Court Press': 0.6 }
  };

  /**
   * How much each part of a plan weighs, for the season and both match engines. The squad comes first: how well the set
   * suits it. A set that suits nobody costs `misfit` of what the right one gives, so any of them can win a night. Set
   * against set counts in full between equal squads, by half when `evenGap` rating points separate them.
   */
  const PLAN_WEIGHTS = { fit: 0.8, misfit: 0.25, fitScale: 4, counter: 0.4, know: 0.35, balance: 0.35, evenGap: 4 };

  // Points a game that even the sets out in the 3D match, where the way they move gives some of them more than others.
  // Measured there on twin squads: dotnet run -- <spec.json> sets 600 raw, in unity/EngineTests.
  const MATCH_LEVEL = {
    '5-Out Pace': 0.6, 'Motion 2K': 0, 'Horns Flare': 0.7, 'Triangle Split': 0, 'Pick & Roll Spread': -1.2,
    'Drop Coverage': -1.5, 'Switch Everything': 0.3, 'Ice Side P&R': -0.9, '2-3 Zone': 2.9, 'Full-Court Press': -0.8
  };

  // The jobs every five has to cover, whatever it runs: the ratings that show it and how many players it takes.
  const SQUAD_JOBS = [
    { id: 'creator', label: 'a playmaker', keys: ['handle', 'vision'], count: 1 },
    { id: 'spacing', label: 'shooting', keys: ['three'], count: 3 },
    { id: 'rim', label: 'a rim protector', keys: ['block', 'interiorD'], count: 1 },
    { id: 'glass', label: 'rebounding', keys: ['drb', 'orb'], count: 2 },
    { id: 'stopper', label: 'a perimeter stopper', keys: ['perimD'], count: 2 }
  ];

  // The smaller choices are worth something only to a squad made for them. Each pulls between two groups of ratings.
  const CHOICE_NEEDS = {
    crashBoards: { more: 'Crash', less: 'Get Back', up: ['orb', 'strength'], down: ['speed', 'agility'] },
    threeVolume: { more: 'High', less: 'Low', up: ['three'], down: ['close', 'mid', 'post'] },
    defIntensity: { more: 'Aggressive', less: 'Conservative', up: ['steal', 'stamina', 'perimD'], down: ['help', 'interiorD', 'drb'] }
  };

  // Tempo is five words instead of a number. The number is what the engines use.
  const TEMPOS = [
    { label: 'Walk it up', pace: 92, hint: 'Long possessions. Shortens the game against a better team and saves legs.' },
    { label: 'Patient', pace: 96, hint: 'Look for the best shot, run only when it is free.' },
    { label: 'Balanced', pace: 100, hint: 'Run when it is there.' },
    { label: 'Push', pace: 105, hint: 'Early offense. Good with depth and speed.' },
    { label: 'Run and gun', pace: 110, hint: 'Run on everything. Tires both teams.' }
  ];

  /**
   * How players decide once the ball is moving, whatever set they run: -1, 0 or 1 each. `up` and `down` are the ratings
   * that make one way or the other pay; `best` compares the best player with the rest instead.
   */
  const HABITS = [
    { id: 'shot', label: 'Shots', options: ['Early', 'Balanced', 'Patient'], up: ['shotIq', 'vision'], down: ['speed', 'three'] },
    { id: 'ball', label: 'Ball', options: ['Go yourself', 'Balanced', 'Share it'], up: ['pass', 'vision'], down: ['handle', 'speedBall'] },
    { id: 'look', label: 'Attack', options: ['Drive', 'Balanced', 'Pull up'], up: ['mid', 'three'], down: ['dunk', 'close'] },
    { id: 'star', label: 'Who shoots', options: ['Everyone', 'Balanced', 'Stars'], best: ['handle', 'mid', 'three', 'close'] },
    { id: 'risk', label: 'Defending', options: ['Stay home', 'Balanced', 'Gamble'], up: ['steal', 'speed'], down: ['help', 'interiorD'] }
  ];

  // A philosophy is a starting point for those habits. Sets, tempo and the match plan are chosen apart from it.
  const PHILOSOPHIES = [
    { id: 'pace-space', label: 'Pace and Space', hint: 'Let it fly at the first good look.', habits: { shot: -1, ball: 0, look: 1, star: 0, risk: 0 } },
    { id: 'grit', label: 'Grit and Grind', hint: 'Work for it, get to the rim, never gamble.', habits: { shot: 1, ball: 0, look: -1, star: 0, risk: -1 } },
    { id: 'beautiful', label: 'The Beautiful Game', hint: 'Turn down a good shot for a better one.', habits: { shot: 1, ball: 1, look: 0, star: -1, risk: 0 } },
    { id: 'star', label: 'Star Show', hint: 'Your best players decide the game.', habits: { shot: 0, ball: -1, look: 0, star: 1, risk: 0 } },
    { id: 'havoc', label: 'Havoc', hint: 'Go for steals and attack right away.', habits: { shot: -1, ball: 0, look: -1, star: 0, risk: 1 } },
    { id: 'elbow', label: 'Old School', hint: 'Patient, and at home in the mid-range.', habits: { shot: 1, ball: 0, look: 1, star: 0, risk: -1 } }
  ];

  Object.assign(GM.data, { OFFENSE_NEEDS, DEFENSE_NEEDS, COUNTERS, PLAN_WEIGHTS, MATCH_LEVEL, SQUAD_JOBS, CHOICE_NEEDS, TEMPOS, HABITS, PHILOSOPHIES });
})(window.GM = window.GM || {});
