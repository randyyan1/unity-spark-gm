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

  // Natural attribute and core bucket development from playing each offense set and defense shell.
  const TACTIC_GROWTH = {
    '5-Out Pace': { attrs: { three: 1.0, pass: 0.75, vision: 0.65, handle: 0.55, offball: 0.45, speed: 0.35 }, buckets: { shooting: 0.5, technical: 0.35, iq: 0.15 }, label: 'shooting and playmaking' },
    'Motion 2K': { attrs: { pass: 0.9, offball: 0.9, shotIq: 0.8, three: 0.55, vision: 0.55 }, buckets: { iq: 0.45, shooting: 0.3, technical: 0.25 }, label: 'passing, cutting and shot IQ' },
    'Horns Flare': { attrs: { mid: 0.95, three: 0.65, strength: 0.55, pass: 0.55, shotIq: 0.45 }, buckets: { shooting: 0.5, iq: 0.25, physical: 0.25 }, label: 'mid-range, spacing and screening' },
    'Triangle Split': { attrs: { post: 0.9, vision: 0.85, mid: 0.75, close: 0.6, pass: 0.6 }, buckets: { technical: 0.4, iq: 0.35, shooting: 0.25 }, label: 'post craft, mid-range and vision' },
    'Pick & Roll Spread': { attrs: { handle: 0.8, vision: 0.8, speedBall: 0.65, dunk: 0.65, three: 0.6, pass: 0.55 }, buckets: { technical: 0.45, physical: 0.25, shooting: 0.3 }, label: 'ball handling, finishing and spacing' },
    'Drop Coverage': { attrs: { interiorD: 0.95, block: 0.85, drb: 0.7, help: 0.55, perimD: 0.45 }, buckets: { physical: 0.45, iq: 0.55 }, label: 'rim protection and defensive rebounding' },
    'Switch Everything': { attrs: { perimD: 0.95, agility: 0.8, strength: 0.7, interiorD: 0.55, help: 0.45 }, buckets: { physical: 0.5, iq: 0.5 }, label: 'perimeter defense, agility and switchability' },
    'Ice Side P&R': { attrs: { help: 0.95, perimD: 0.85, steal: 0.65, agility: 0.45 }, buckets: { iq: 0.65, technical: 0.2, physical: 0.15 }, label: 'help rotations, containment and steals' },
    '2-3 Zone': { attrs: { help: 0.9, drb: 0.8, interiorD: 0.7, block: 0.6, steal: 0.45 }, buckets: { iq: 0.6, physical: 0.4 }, label: 'zone instincts, rebounding and paint defense' },
    'Full-Court Press': { attrs: { steal: 0.95, speed: 0.8, stamina: 0.8, perimD: 0.7, agility: 0.5 }, buckets: { physical: 0.55, iq: 0.25, technical: 0.2 }, label: 'steals, speed and pressure defense' }
  };

  // Playbook library categories (24 intricate plays across 5 groups). Classic ids pnr/iso/post/three/cut are preserved.
  const PLAYBOOK_CATEGORIES = [
    'Pick & Roll',
    'Off-Ball & Shooting',
    'Motion & DHO',
    'Post & Elbow',
    'Isolation & Clutch'
  ];

  // Diagrams use the 500x430 half-court coordinate system (hoop at 250, 52).
  // at: 5 player positions [1..5]. screens: perpendicular T-bars [from, to]. cuts/passes: directional arrows.
  const PLAYBOOK_PLAYS = {
    // ---- Pick & Roll (6) ----------------------------------------------------
    spain_pnr: {
      id: 'spain_pnr', label: 'Spain Pick & Roll', short: 'Spain P&R', category: 'Pick & Roll', engine: 'spain_pnr',
      hint: 'High ball screen plus a back screen on the roller\'s defender for lobs or trailing threes.',
      wants: 'handler, roller & shooting guard',
      bestAgainst: ['Drop Coverage', 'Ice Side P&R'], weakAgainst: ['Switch Everything'],
      mix: [0.46, 0.14, 0.40], role: 'roller', passes: 2, assistBonus: 0.14, makeBonus: 0.018,
      diagram: {
        at: [[250, 345], [250, 155], [75, 110], [425, 110], [215, 290]],
        screens: [[[215, 290], [248, 305]], [[250, 155], [220, 175]]],
        cuts: [[[250, 345], [165, 245]], [[215, 290], [245, 95]], [[250, 155], [250, 295]]],
        passes: [[[165, 245], [245, 95]], [[165, 245], [250, 295]]]
      }
    },
    horns_twist: {
      id: 'horns_twist', label: 'Horns Twist', short: 'Horns Twist', category: 'Pick & Roll', engine: 'horns_twist',
      hint: 'Double elbow alignment flipping the ball-screen angle into a downhill drive or flare three.',
      wants: 'two screeners & confident handler',
      bestAgainst: ['Drop Coverage', '2-3 Zone'], weakAgainst: ['Full-Court Press'],
      mix: [0.42, 0.22, 0.36], role: 'handler', passes: 1, assistBonus: 0.10, makeBonus: 0.014,
      diagram: {
        at: [[250, 355], [60, 95], [440, 95], [175, 215], [325, 215]],
        screens: [[[175, 215], [220, 285]], [[325, 215], [260, 280]]],
        cuts: [[[250, 355], [170, 250]], [[170, 250], [320, 200]], [[175, 215], [230, 95]]],
        passes: [[[320, 200], [230, 95]], [[320, 200], [440, 95]]]
      }
    },
    double_drag: {
      id: 'double_drag', label: 'Double Drag', short: 'Double Drag', category: 'Pick & Roll', engine: 'double_drag',
      hint: 'Two consecutive high trailing screens punishing retreating defenses in early offense.',
      wants: 'fast guard & stretch bigs',
      bestAgainst: ['Full-Court Press', 'Drop Coverage'], weakAgainst: ['Switch Everything'],
      mix: [0.48, 0.14, 0.38], role: 'handler', passes: 1, assistBonus: 0.09, makeBonus: 0.013,
      diagram: {
        at: [[180, 375], [435, 110], [65, 110], [225, 315], [285, 315]],
        screens: [[[225, 315], [202, 338]], [[285, 315], [262, 338]]],
        cuts: [[[180, 375], [345, 260]], [[225, 315], [260, 95]], [[285, 315], [170, 275]]],
        passes: [[[345, 260], [260, 95]], [[345, 260], [170, 275]]]
      }
    },
    pick_pop: {
      id: 'pick_pop', label: '5-Out Pick & Pop', short: 'Pick & Pop', category: 'Pick & Roll', engine: 'pick_pop',
      hint: 'High ball screen where the screener pops behind the arc to stretch the drop big.',
      wants: 'shooting big & playmaker',
      bestAgainst: ['Drop Coverage', '2-3 Zone'], weakAgainst: ['Switch Everything'],
      mix: [0.30, 0.14, 0.56], role: 'shooter', passes: 1, assistBonus: 0.13, makeBonus: 0.014,
      diagram: {
        at: [[250, 345], [85, 235], [415, 235], [60, 95], [295, 295]],
        screens: [[[295, 295], [268, 318]]],
        cuts: [[[250, 345], [340, 230]], [[295, 295], [205, 315]]],
        passes: [[[340, 230], [205, 315]], [[340, 230], [415, 235]]]
      }
    },
    ghost_screen: {
      id: 'ghost_screen', label: 'Ghost Screen', short: 'Ghost', category: 'Pick & Roll', engine: 'ghost_screen',
      hint: 'Guard or wing fakes contact on the ball screen and slips straight to an open three.',
      wants: 'versatile shooters',
      bestAgainst: ['Switch Everything', 'Ice Side P&R'], weakAgainst: ['2-3 Zone'],
      mix: [0.30, 0.12, 0.58], role: 'shooter', passes: 1, assistBonus: 0.12, makeBonus: 0.015,
      diagram: {
        at: [[250, 345], [295, 285], [435, 110], [65, 110], [95, 235]],
        screens: [[[295, 285], [272, 305]]],
        cuts: [[[250, 345], [160, 240]], [[295, 285], [380, 250]]],
        passes: [[[160, 240], [380, 250]]]
      }
    },
    pnr: {
      id: 'pnr', label: 'Spread Pick & Roll', short: 'Spread P&R', category: 'Pick & Roll', engine: 'pnr',
      hint: 'Your ball handler off a high big screen with shooters spaced in both corners.',
      wants: 'one great handler & finisher',
      bestAgainst: ['Full-Court Press'], weakAgainst: ['Switch Everything', 'Ice Side P&R'],
      mix: [0.52, 0.22, 0.26], role: 'roller', passes: 1, assistBonus: 0.08, makeBonus: 0.008,
      diagram: {
        at: [[250, 345], [95, 235], [440, 95], [60, 95], [290, 290]],
        screens: [[[290, 290], [264, 316]]],
        cuts: [[[250, 345], [345, 220]], [[290, 290], [265, 95]]],
        passes: [[[345, 220], [265, 95]]]
      }
    },

    // ---- Off-Ball & Shooting (6) --------------------------------------------
    elevator: {
      id: 'elevator', label: 'Elevator Doors', short: 'Elevator', category: 'Off-Ball & Shooting', engine: 'elevator',
      hint: 'Two bigs snap shut at the top of the key after a sniper sprints straight through the gap.',
      wants: 'elite movement shooter',
      bestAgainst: ['2-3 Zone', 'Drop Coverage'], weakAgainst: ['Switch Everything'],
      mix: [0.06, 0.12, 0.82], role: 'shooter', passes: 2, assistBonus: 0.16, makeBonus: 0.018,
      diagram: {
        at: [[140, 275], [250, 100], [435, 110], [218, 230], [282, 230]],
        screens: [[[218, 230], [238, 230]], [[282, 230], [262, 230]]],
        cuts: [[[250, 100], [250, 315]]],
        passes: [[[140, 275], [250, 315]]]
      }
    },
    hammer: {
      id: 'hammer', label: 'Hammer Corner 3', short: 'Hammer 3', category: 'Off-Ball & Shooting', engine: 'hammer',
      hint: 'Strongside baseline drive paired with a weakside pin-down for a wide-open corner three.',
      wants: 'slasher & corner sniper',
      bestAgainst: ['2-3 Zone', 'Ice Side P&R'], weakAgainst: ['Switch Everything'],
      mix: [0.22, 0.08, 0.70], role: 'shooter', passes: 2, assistBonus: 0.18, makeBonus: 0.017,
      diagram: {
        at: [[115, 275], [60, 115], [385, 195], [395, 145], [160, 200]],
        screens: [[[395, 145], [418, 130]]],
        cuts: [[[115, 275], [185, 110]], [[385, 195], [438, 95]]],
        passes: [[[185, 110], [438, 95]]]
      }
    },
    floppy: {
      id: 'floppy', label: 'Floppy Action', short: 'Floppy', category: 'Off-Ball & Shooting', engine: 'floppy',
      hint: 'Shooter starts under the hoop and reads either a single screen or a staggered pair to the wing.',
      wants: 'catch-and-shoot guard',
      bestAgainst: ['Drop Coverage', '2-3 Zone'], weakAgainst: ['Full-Court Press'],
      mix: [0.08, 0.22, 0.70], role: 'shooter', passes: 1, assistBonus: 0.14, makeBonus: 0.012,
      diagram: {
        at: [[250, 355], [250, 100], [440, 95], [175, 135], [325, 135]],
        screens: [[[175, 135], [150, 160]], [[325, 135], [350, 160]]],
        cuts: [[[250, 100], [405, 230]], [[250, 100], [95, 230]]],
        passes: [[[250, 355], [405, 230]]]
      }
    },
    stagger_away: {
      id: 'stagger_away', label: 'Staggered Pindown', short: 'Stagger 3', category: 'Off-Ball & Shooting', engine: 'stagger_away',
      hint: 'Double off-ball screens away from the ball freeing a wing shooter curling around the arc.',
      wants: 'off-ball scorer & sturdy screeners',
      bestAgainst: ['Drop Coverage', 'Ice Side P&R'], weakAgainst: ['Switch Everything'],
      mix: [0.10, 0.18, 0.72], role: 'shooter', passes: 2, assistBonus: 0.15, makeBonus: 0.013,
      diagram: {
        at: [[105, 240], [420, 110], [250, 355], [335, 155], [365, 215]],
        screens: [[[335, 155], [360, 145]], [[365, 215], [390, 200]]],
        cuts: [[[420, 110], [340, 275]]],
        passes: [[[105, 240], [250, 355]], [[250, 355], [340, 275]]]
      }
    },
    flare_slip: {
      id: 'flare_slip', label: 'Flare & Slip', short: 'Flare Slip', category: 'Off-Ball & Shooting', engine: 'flare_slip',
      hint: 'Wing flares backward to the arc off a high cross-screen while the screener slips to the rim.',
      wants: 'shooting wing & nimble big',
      bestAgainst: ['Drop Coverage', 'Ice Side P&R'], weakAgainst: ['2-3 Zone'],
      mix: [0.34, 0.10, 0.56], role: 'shooter', passes: 2, assistBonus: 0.15, makeBonus: 0.014,
      diagram: {
        at: [[155, 295], [360, 225], [60, 95], [435, 105], [315, 215]],
        screens: [[[315, 215], [338, 220]]],
        cuts: [[[360, 225], [395, 265]], [[315, 215], [260, 95]]],
        passes: [[[155, 295], [395, 265]], [[155, 295], [260, 95]]]
      }
    },
    three: {
      id: 'three', label: 'Pin-Down 3', short: 'Pin-Down 3', category: 'Off-Ball & Shooting', engine: 'three',
      hint: 'Quick baseline pin-down screen popping a shooter open above the wing arc.',
      wants: 'spot-up three-point shooter',
      bestAgainst: ['2-3 Zone'], weakAgainst: ['Switch Everything'],
      mix: [0.04, 0.10, 0.86], role: 'shooter', passes: 1, assistBonus: 0.12, makeBonus: 0.008,
      diagram: {
        at: [[250, 345], [420, 100], [60, 95], [140, 225], [350, 160]],
        screens: [[[350, 160], [380, 140]]],
        cuts: [[[420, 100], [385, 255]]],
        passes: [[[250, 345], [385, 255]]]
      }
    },

    // ---- Motion & DHO (5) ---------------------------------------------------
    chicago: {
      id: 'chicago', label: 'Chicago Action', short: 'Chicago', category: 'Motion & DHO', engine: 'chicago',
      hint: 'Pin-down screen flowing straight into a wing dribble hand-off for a pull-up three or drive.',
      wants: 'dynamic wing & passing big',
      bestAgainst: ['Drop Coverage', 'Ice Side P&R'], weakAgainst: ['Full-Court Press'],
      mix: [0.34, 0.24, 0.42], role: 'handler', passes: 2, assistBonus: 0.15, makeBonus: 0.015,
      diagram: {
        at: [[250, 355], [415, 95], [60, 95], [360, 150], [365, 235]],
        screens: [[[360, 150], [390, 130]]],
        cuts: [[[415, 95], [375, 255]], [[375, 255], [275, 190]]],
        passes: [[[250, 355], [365, 235]], [[365, 235], [375, 255]]]
      }
    },
    zoom_dho: {
      id: 'zoom_dho', label: 'Zoom DHO', short: 'Zoom DHO', category: 'Motion & DHO', engine: 'zoom_dho',
      hint: 'Guard rockets off an elbow pin-down straight into a high-speed hand-off at the arc.',
      wants: 'quick shooter & high-post big',
      bestAgainst: ['Drop Coverage', 'Full-Court Press'], weakAgainst: ['Switch Everything'],
      mix: [0.38, 0.20, 0.42], role: 'handler', passes: 2, assistBonus: 0.14, makeBonus: 0.014,
      diagram: {
        at: [[225, 345], [85, 105], [435, 105], [170, 165], [140, 245]],
        screens: [[[170, 165], [135, 150]]],
        cuts: [[[85, 105], [125, 260]], [[125, 260], [215, 170]]],
        passes: [[[225, 345], [140, 245]], [[140, 245], [125, 260]]]
      }
    },
    split_cuts: {
      id: 'split_cuts', label: 'Post Split Cuts', short: 'Split Cuts', category: 'Motion & DHO', engine: 'split_cuts',
      hint: 'Entry to the post triggers scissor screens on the strong side for layups and relocation threes.',
      wants: 'high-IQ passers & cutters',
      bestAgainst: ['Switch Everything', 'Full-Court Press'], weakAgainst: ['2-3 Zone'],
      mix: [0.46, 0.16, 0.38], role: 'cutter', passes: 2, assistBonus: 0.17, makeBonus: 0.015,
      diagram: {
        at: [[120, 270], [180, 195], [435, 105], [320, 215], [180, 105]],
        screens: [[[120, 270], [160, 245]]],
        cuts: [[[120, 270], [235, 95]], [[180, 195], [125, 265]]],
        passes: [[[120, 270], [180, 105]], [[180, 105], [235, 95]]]
      }
    },
    princeton_chin: {
      id: 'princeton_chin', label: 'Princeton Backdoor', short: 'Princeton', category: 'Motion & DHO', engine: 'princeton_chin',
      hint: 'High-post flash sets up a devastating weakside backdoor cut against overplaying defenders.',
      wants: 'passing big & athletic wings',
      bestAgainst: ['Full-Court Press', 'Ice Side P&R'], weakAgainst: ['2-3 Zone'],
      mix: [0.68, 0.14, 0.18], role: 'cutter', passes: 2, assistBonus: 0.16, makeBonus: 0.016,
      diagram: {
        at: [[135, 275], [395, 235], [440, 105], [60, 105], [250, 215]],
        screens: [[[250, 215], [275, 200]]],
        cuts: [[[395, 235], [275, 95]]],
        passes: [[[135, 275], [250, 215]], [[250, 215], [275, 95]]]
      }
    },
    cut: {
      id: 'cut', label: 'Backdoor Cut', short: 'Backdoor', category: 'Motion & DHO', engine: 'cut',
      hint: 'Sharp off-ball cut behind tight or pressing defenders straight to the rim.',
      wants: 'fast, smart off-ball cutters',
      bestAgainst: ['Full-Court Press'], weakAgainst: ['2-3 Zone'],
      mix: [0.82, 0.08, 0.10], role: 'cutter', passes: 1, assistBonus: 0.12, makeBonus: 0.008,
      diagram: {
        at: [[140, 280], [390, 235], [65, 110], [435, 100], [275, 185]],
        screens: [],
        cuts: [[[390, 235], [265, 85]]],
        passes: [[[140, 280], [265, 85]]]
      }
    },

    // ---- Post & Elbow (4) ---------------------------------------------------
    elbow_get: {
      id: 'elbow_get', label: 'Elbow Get Action', short: 'Elbow Get', category: 'Post & Elbow', engine: 'elbow_get',
      hint: 'Big catches at the elbow to hit cutters, hand it back, or face up in the mid-range.',
      wants: 'playmaking forward or center',
      bestAgainst: ['Drop Coverage', 'Switch Everything'], weakAgainst: ['2-3 Zone'],
      mix: [0.40, 0.36, 0.24], role: 'big', passes: 2, assistBonus: 0.15, makeBonus: 0.014,
      diagram: {
        at: [[160, 310], [415, 230], [60, 95], [435, 95], [310, 195]],
        screens: [[[310, 195], [275, 225]]],
        cuts: [[[160, 310], [295, 220]], [[295, 220], [265, 95]]],
        passes: [[[160, 310], [310, 195]], [[310, 195], [295, 220]]]
      }
    },
    high_low: {
      id: 'high_low', label: 'High-Low Seal', short: 'High-Low', category: 'Post & Elbow', engine: 'high_low',
      hint: 'Power forward flashes high post and lobs directly over the defense to a deep seal inside.',
      wants: 'two bigs who pass & seal',
      bestAgainst: ['Switch Everything', '2-3 Zone'], weakAgainst: ['Full-Court Press'],
      mix: [0.70, 0.22, 0.08], role: 'big', passes: 2, assistBonus: 0.14, makeBonus: 0.015,
      diagram: {
        at: [[100, 235], [405, 235], [435, 100], [250, 195], [250, 100]],
        screens: [],
        cuts: [[[250, 100], [220, 88]]],
        passes: [[[100, 235], [250, 195]], [[250, 195], [220, 88]]]
      }
    },
    duck_in: {
      id: 'duck_in', label: 'Cross-Screen Duck-In', short: 'Duck-In', category: 'Post & Elbow', engine: 'duck_in',
      hint: 'Guard sets a cross-screen across the lane so the center seals a mismatch deep on the block.',
      wants: 'strong interior scorer',
      bestAgainst: ['Switch Everything', 'Drop Coverage'], weakAgainst: ['2-3 Zone'],
      mix: [0.74, 0.20, 0.06], role: 'big', passes: 1, assistBonus: 0.10, makeBonus: 0.014,
      diagram: {
        at: [[140, 285], [335, 125], [435, 100], [60, 95], [195, 110]],
        screens: [[[335, 125], [260, 115]]],
        cuts: [[[195, 110], [295, 105]]],
        passes: [[[140, 285], [295, 105]]]
      }
    },
    post: {
      id: 'post', label: 'Low-Block Post Up', short: 'Low Post', category: 'Post & Elbow', engine: 'post',
      hint: 'Clear the strong side and feed a big man on the block to go to work.',
      wants: 'dominant post scorer',
      bestAgainst: ['Switch Everything'], weakAgainst: ['2-3 Zone'],
      mix: [0.62, 0.32, 0.06], role: 'big', passes: 1, assistBonus: 0.0, makeBonus: 0.008,
      diagram: {
        at: [[125, 275], [385, 240], [435, 100], [250, 355], [180, 110]],
        screens: [],
        cuts: [[[180, 110], [220, 88]]],
        passes: [[[125, 275], [180, 110]]]
      }
    },

    // ---- Isolation & Clutch (3) ---------------------------------------------
    mismatch_hunt: {
      id: 'mismatch_hunt', label: 'Switch Hunt Iso', short: 'Switch Hunt', category: 'Isolation & Clutch', engine: 'mismatch_hunt',
      hint: 'Quick guard screen forces the weak defender onto your star, then clears the floor 1-on-1.',
      wants: 'alpha scorer with handle',
      bestAgainst: ['Switch Everything', 'Drop Coverage'], weakAgainst: ['2-3 Zone'],
      mix: [0.42, 0.30, 0.28], role: 'iso', passes: 0, assistBonus: -0.22, makeBonus: 0.015,
      diagram: {
        at: [[250, 345], [210, 285], [435, 100], [65, 100], [405, 225]],
        screens: [[[210, 285], [238, 308]]],
        cuts: [[[250, 345], [250, 165]], [[210, 285], [85, 225]]],
        passes: []
      }
    },
    drive_kick: {
      id: 'drive_kick', label: '5-Out Drive & Kick', short: 'Drive & Kick', category: 'Isolation & Clutch', engine: 'drive_kick',
      hint: 'Spread five wide, collapse help into the paint, and kick to open shooters for extra-pass threes.',
      wants: 'rim pressure & 4 shooters',
      bestAgainst: ['2-3 Zone', 'Drop Coverage'], weakAgainst: ['Switch Everything'],
      mix: [0.40, 0.08, 0.52], role: 'handler', passes: 2, assistBonus: 0.16, makeBonus: 0.014,
      diagram: {
        at: [[250, 345], [85, 235], [415, 235], [60, 95], [440, 95]],
        screens: [],
        cuts: [[[250, 345], [250, 145]]],
        passes: [[[250, 145], [440, 95]], [[250, 145], [85, 235]]]
      }
    },
    iso: {
      id: 'iso', label: '5-Out Iso Clearout', short: 'Clear Iso', category: 'Isolation & Clutch', engine: 'iso',
      hint: 'Clear all four teammates to the weak side and corners for a pure 1-on-1 isolation.',
      wants: 'elite one-on-one scorer',
      bestAgainst: ['Switch Everything'], weakAgainst: ['2-3 Zone'],
      mix: [0.42, 0.36, 0.22], role: 'iso', passes: 0, assistBonus: -0.25, makeBonus: 0.008,
      diagram: {
        at: [[250, 325], [85, 235], [435, 100], [65, 100], [415, 235]],
        screens: [],
        cuts: [[[250, 325], [250, 140]]],
        passes: []
      }
    }
  };

  // Default 6-play playbooks tailored to each offensive system.
  const DEFAULT_PLAYBOOKS = {
    '5-Out Pace': ['drive_kick', 'pick_pop', 'ghost_screen', 'hammer', 'chicago', 'iso'],
    'Motion 2K': ['split_cuts', 'chicago', 'floppy', 'princeton_chin', 'flare_slip', 'elevator'],
    'Horns Flare': ['horns_twist', 'elbow_get', 'flare_slip', 'spain_pnr', 'stagger_away', 'high_low'],
    'Triangle Split': ['split_cuts', 'post', 'high_low', 'duck_in', 'elbow_get', 'princeton_chin'],
    'Pick & Roll Spread': ['spain_pnr', 'pnr', 'double_drag', 'pick_pop', 'hammer', 'mismatch_hunt']
  };

  Object.assign(GM.data, { OFFENSE_NEEDS, DEFENSE_NEEDS, COUNTERS, PLAN_WEIGHTS, MATCH_LEVEL, SQUAD_JOBS, CHOICE_NEEDS, TEMPOS, HABITS, PHILOSOPHIES, TACTIC_GROWTH, PLAYBOOK_CATEGORIES, PLAYBOOK_PLAYS, DEFAULT_PLAYBOOKS });
})(window.GM = window.GM || {});
