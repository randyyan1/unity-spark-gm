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
    'Triangle Split': { team: { vision: 0.25, mid: 0.2 }, best: { post: 0.4, close: 0.15 }, about: 'Play through the post and read what the defence gives.', wants: 'a post scorer and good passers' },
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

  // Tempo is five words instead of a number. The number is what the engines use.
  const TEMPOS = [
    { label: 'Walk it up', pace: 92, hint: 'Long possessions. Shortens the game against a better team and saves legs.' },
    { label: 'Patient', pace: 96, hint: 'Look for the best shot, run only when it is free.' },
    { label: 'Balanced', pace: 100, hint: 'Run when it is there.' },
    { label: 'Push', pace: 105, hint: 'Early offense. Good with depth and speed.' },
    { label: 'Run and gun', pace: 110, hint: 'Run on everything. Tires both teams.' }
  ];

  // Whole identities at one press. Each sets every choice below it.
  const PHILOSOPHIES = [
    { id: 'pace-space', label: 'Pace and Space', hint: 'Five out, early threes, switch it all behind.', offense: '5-Out Pace', defense: 'Switch Everything', pace: 105, threeVolume: 'High', defIntensity: 'Balanced', crashBoards: 'Get Back' },
    { id: 'grit', label: 'Grit and Grind', hint: 'Slow it down, protect the rim, own the glass.', offense: 'Triangle Split', defense: 'Drop Coverage', pace: 92, threeVolume: 'Low', defIntensity: 'Aggressive', crashBoards: 'Crash' },
    { id: 'beautiful', label: 'The Beautiful Game', hint: 'Everyone moves, everyone passes.', offense: 'Motion 2K', defense: 'Ice Side P&R', pace: 100, threeVolume: 'Balanced', defIntensity: 'Balanced', crashBoards: 'Balanced' },
    { id: 'star', label: 'Star Show', hint: 'The ball in your best hands, shooters around them.', offense: 'Pick & Roll Spread', defense: 'Drop Coverage', pace: 96, threeVolume: 'Balanced', defIntensity: 'Balanced', crashBoards: 'Balanced' },
    { id: 'havoc', label: 'Havoc', hint: 'Press, steal, run. Needs a deep bench.', offense: '5-Out Pace', defense: 'Full-Court Press', pace: 110, threeVolume: 'Balanced', defIntensity: 'Aggressive', crashBoards: 'Crash' },
    { id: 'elbow', label: 'Old School', hint: 'Elbows, mid-range and a zone that dares them to shoot.', offense: 'Horns Flare', defense: '2-3 Zone', pace: 96, threeVolume: 'Low', defIntensity: 'Conservative', crashBoards: 'Balanced' }
  ];

  // Playing time by job. The minutes add up to 240 on their own.
  const MINUTE_ROLES = [
    { id: 'star', label: 'Star', minutes: 37 },
    { id: 'starter', label: 'Starter', minutes: 31 },
    { id: 'sixth', label: 'Sixth man', minutes: 25 },
    { id: 'bench', label: 'Rotation', minutes: 16 },
    { id: 'spot', label: 'Spot', minutes: 8 },
    { id: 'out', label: 'Out', minutes: 0 }
  ];

  Object.assign(GM.data, { OFFENSE_NEEDS, DEFENSE_NEEDS, COUNTERS, TEMPOS, PHILOSOPHIES, MINUTE_ROLES });
})(window.GM = window.GM || {});
