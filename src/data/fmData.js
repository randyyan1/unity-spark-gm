(function (GM) {
  'use strict';

  GM.data = GM.data || {};

  // 2K-style ratings from 25 to 99. `mix` says which of the four core buckets feed the rating,
  // `tilt` is how many points it gains per step from guard to center.
  const ATTRIBUTE_GROUPS = {
    inside: 'Inside Scoring',
    outside: 'Outside Scoring',
    playmaking: 'Playmaking',
    defense: 'Defense',
    rebounding: 'Rebounding',
    athletic: 'Athleticism'
  };

  const ATTRIBUTES = {
    close: { label: 'Close Shot', group: 'inside', mix: { shooting: 0.6, technical: 0.4 }, tilt: 3 },
    layup: { label: 'Driving Layup', group: 'inside', mix: { technical: 0.6, physical: 0.4 }, tilt: -3 },
    dunk: { label: 'Driving Dunk', group: 'inside', mix: { physical: 0.8, technical: 0.2 }, tilt: 1 },
    standDunk: { label: 'Standing Dunk', group: 'inside', mix: { physical: 1 }, tilt: 8 },
    post: { label: 'Post Control', group: 'inside', mix: { technical: 0.6, shooting: 0.4 }, tilt: 8 },
    mid: { label: 'Mid-Range', group: 'outside', mix: { shooting: 1 }, tilt: -2 },
    three: { label: 'Three-Point', group: 'outside', mix: { shooting: 1 }, tilt: -5 },
    ft: { label: 'Free Throw', group: 'outside', mix: { shooting: 0.9, iq: 0.1 }, tilt: -3 },
    shotIq: { label: 'Shot IQ', group: 'outside', mix: { iq: 0.6, shooting: 0.4 }, tilt: 0 },
    offball: { label: 'Off-Ball Movement', group: 'outside', mix: { shooting: 0.5, iq: 0.5 }, tilt: -2 },
    pass: { label: 'Pass Accuracy', group: 'playmaking', mix: { technical: 0.8, iq: 0.2 }, tilt: -5 },
    handle: { label: 'Ball Handle', group: 'playmaking', mix: { technical: 1 }, tilt: -8 },
    speedBall: { label: 'Speed With Ball', group: 'playmaking', mix: { technical: 0.5, physical: 0.5 }, tilt: -8 },
    vision: { label: 'Pass Vision', group: 'playmaking', mix: { iq: 0.6, technical: 0.4 }, tilt: -5 },
    interiorD: { label: 'Interior Defense', group: 'defense', mix: { iq: 0.6, physical: 0.4 }, tilt: 8 },
    perimD: { label: 'Perimeter Defense', group: 'defense', mix: { iq: 0.7, physical: 0.3 }, tilt: -5 },
    steal: { label: 'Steal', group: 'defense', mix: { iq: 0.5, technical: 0.5 }, tilt: -6 },
    block: { label: 'Block', group: 'defense', mix: { physical: 0.7, iq: 0.3 }, tilt: 7 },
    help: { label: 'Help Defense', group: 'defense', mix: { iq: 1 }, tilt: 2 },
    orb: { label: 'Offensive Rebound', group: 'rebounding', mix: { physical: 0.9, iq: 0.1 }, tilt: 8 },
    drb: { label: 'Defensive Rebound', group: 'rebounding', mix: { physical: 0.7, iq: 0.3 }, tilt: 9 },
    speed: { label: 'Speed', group: 'athletic', mix: { physical: 1 }, tilt: -6 },
    agility: { label: 'Agility', group: 'athletic', mix: { physical: 0.9, technical: 0.1 }, tilt: -6 },
    strength: { label: 'Strength', group: 'athletic', mix: { physical: 1 }, tilt: 7 },
    vertical: { label: 'Vertical', group: 'athletic', mix: { physical: 1 }, tilt: 0 },
    stamina: { label: 'Stamina', group: 'athletic', mix: { physical: 0.8, iq: 0.2 }, tilt: -1 }
  };

  // Each archetype has things it does better and worse than its core ratings suggest.
  const ARCHETYPE_SHAPE = {
    'Shot Creator': { mid: 7, three: 4, handle: 5, layup: 3, help: -5, interiorD: -6, orb: -5 },
    '3&D Wing': { three: 7, perimD: 7, steal: 4, offball: 4, handle: -6, post: -7, vision: -4 },
    'Rim Runner': { dunk: 9, standDunk: 7, vertical: 6, orb: 5, block: 4, three: -14, mid: -10, ft: -9, pass: -6 },
    'Floor General': { pass: 8, vision: 8, handle: 5, shotIq: 4, dunk: -7, block: -6, strength: -4 },
    'Two-Way Anchor': { interiorD: 8, block: 7, drb: 5, strength: 5, help: 5, three: -10, speedBall: -7, handle: -6 }
  };

  // What a player's takeover is called, by the group they are best at.
  const TAKEOVERS = {
    inside: 'Bully Ball',
    outside: 'Heat Check',
    playmaking: 'Puppet Master',
    defense: 'No-Fly Zone',
    rebounding: 'Glass Eater',
    athletic: 'Jet Fuel'
  };

  const INTANGIBLES = {
    clutch: { label: 'Clutch', note: 'Makes a takeover stronger' },
    swagger: { label: 'Swagger', note: 'At 85 or more, takeover needs two straight wins instead of three' },
    motor: { label: 'Motor', note: 'Recovers fitness faster between games' }
  };

  const PERSONALITY_KEYS = ['professionalism', 'ambition', 'loyalty', 'temperament', 'determination', 'leadership', 'consistency'];

  const SQUAD_ROLES = {
    star: { label: 'Star Player', minutes: 32, rank: 5 },
    starter: { label: 'Starter', minutes: 28, rank: 4 },
    sixth: { label: 'Sixth Man', minutes: 22, rank: 3 },
    rotation: { label: 'Rotation', minutes: 15, rank: 2 },
    prospect: { label: 'Prospect', minutes: 6, rank: 1 },
    depth: { label: 'Deep Bench', minutes: 0, rank: 0 }
  };

  const TRAINING_SESSIONS = {
    rest: { label: 'Rest', load: -4, gains: {}, note: 'Restores fitness' },
    recovery: { label: 'Recovery', load: -2.5, gains: { physical: 0.1 }, note: 'Pool, treatment and stretching' },
    shooting: { label: 'Shooting', load: 1.2, gains: { shooting: 1 }, note: 'Spot-up, movement and free throws' },
    skills: { label: 'Skill Work', load: 1.2, gains: { technical: 1 }, note: 'Handle, passing and finishing' },
    defense: { label: 'Defense', load: 1.6, gains: { iq: 0.8, physical: 0.2 }, note: 'Closeouts, help and box-outs' },
    strength: { label: 'Weight Training', load: 2.2, gains: { physical: 1 }, note: 'Everyone on his own program in the weight room' },
    offense_install: { label: 'Offense Sets', load: 1, gains: { iq: 0.3 }, famOff: 1.6, note: 'Familiarity with your offense' },
    defense_install: { label: 'Defense Sets', load: 1, gains: { iq: 0.3 }, famDef: 1.6, note: 'Familiarity with your defense' },
    film: { label: 'Film Session', load: -0.5, gains: { iq: 0.4 }, famOff: 0.6, famDef: 0.6, note: 'Extra time on the next opponent, on top of the daily film' },
    scrimmage: { label: 'Scrimmage', load: 2.4, gains: { shooting: 0.3, technical: 0.3, iq: 0.3, physical: 0.2 }, famOff: 0.5, famDef: 0.5, note: 'A bit of everything, at a cost' },
    bonding: { label: 'Team Bonding', load: -0.5, gains: {}, cohesion: 1.2, note: 'Builds team cohesion' }
  };

  const TRAINING_TEMPLATES = {
    balanced: {
      label: 'Balanced',
      days: [['shooting', 'offense_install'], ['skills', 'defense'], ['film', 'recovery'], ['strength', 'shooting'], ['defense_install', 'skills'], ['scrimmage', 'recovery'], ['rest', 'bonding']]
    },
    development: {
      label: 'Player Development',
      days: [['shooting', 'skills'], ['strength', 'defense'], ['skills', 'recovery'], ['shooting', 'strength'], ['defense', 'skills'], ['scrimmage', 'shooting'], ['rest', 'recovery']]
    },
    tactical: {
      label: 'Tactical Focus',
      days: [['offense_install', 'film'], ['defense_install', 'shooting'], ['offense_install', 'recovery'], ['defense_install', 'film'], ['scrimmage', 'recovery'], ['film', 'offense_install'], ['rest', 'defense_install']]
    },
    recovery: {
      label: 'Fixture Congestion',
      days: [['recovery', 'film'], ['rest', 'shooting'], ['recovery', 'offense_install'], ['rest', 'film'], ['recovery', 'shooting'], ['rest', 'defense_install'], ['rest', 'bonding']]
    }
  };

  const STAFF_ROLES = {
    headCoach: { label: 'Head Coach', effect: 'Chemistry and all training' },
    assistant: { label: 'Assistant Coach', effect: 'Tactical familiarity and delegated duties' },
    shootingCoach: { label: 'Shooting Coach', effect: 'Shooting growth' },
    skillsCoach: { label: 'Skills Coach', effect: 'Playmaking growth' },
    defenseCoach: { label: 'Defensive Coach', effect: 'Defense and IQ growth' },
    trainer: { label: 'Head Trainer', effect: 'Fitness recovery and injury time' },
    scoutLead: { label: 'Lead Scout', effect: 'Scouting speed and suggestions' },
    analyst: { label: 'Data Analyst', effect: 'Opponent reports and data hub' }
  };

  const DUTIES = {
    training: { label: 'Training schedule', by: 'assistant', note: 'Picks a weekly template from fixtures and fitness' },
    rotation: { label: 'Rotation and minutes', by: 'headCoach', note: 'Sets minutes from form, fitness and playing-time promises' },
    roomTalks: { label: 'Locker room talks', by: 'assistant', note: 'Speaks to the team before games, at the half and after. You can step in at any time' },
    talks: { label: 'Player concerns', by: 'assistant', note: 'Answers unhappy players for you, less well than you could' },
    scouting: { label: 'Scouting assignments', by: 'scoutLead', note: 'Sends scouts after players who fit your requirements' },
    renewals: { label: 'Role-player renewals', by: 'headCoach', note: 'Extends useful bench players at market value' },
    gleague: { label: 'G League movement', by: 'assistant', note: 'Sends unused young players down to get minutes' }
  };

  const FACILITIES = {
    training: { label: 'Training Facility', effect: 'Faster player growth' },
    medical: { label: 'Medical Center', effect: 'Shorter injuries, better recovery' },
    youth: { label: 'G League Campus', effect: 'Faster growth for G League players' },
    analytics: { label: 'Analytics Department', effect: 'Quicker scouting knowledge' },
    arena: { label: 'Arena', effect: 'Higher gate income' }
  };

  const TALK_TOPICS = {
    praise_form: { label: 'Praise recent form', good: p => (p.form || 74) >= 78 },
    praise_training: { label: 'Praise training', good: p => (p.trainRating || 6.5) >= 7 },
    criticise_form: { label: 'Criticise recent form', good: p => (p.form || 74) <= 70, harsh: true },
    criticise_training: { label: 'Criticise training', good: p => (p.trainRating || 6.5) < 6.2, harsh: true },
    encourage: { label: 'Offer encouragement', good: p => (p.morale || 75) < 74 }
  };

  const TALK_TONES = { calm: 'Calm', assertive: 'Assertive', passionate: 'Passionate' };

  const MANAGER_ATTRS = {
    tactics: { label: 'Tactical Knowledge', effect: 'Tactical familiarity' },
    development: { label: 'Player Development', effect: 'Training growth' },
    people: { label: 'People Management', effect: 'Player talks and team meetings' },
    negotiation: { label: 'Negotiation', effect: 'Contracts and trades' },
    judgement: { label: 'Judging Players', effect: 'Scouting speed' },
    boardroom: { label: 'Boardroom Influence', effect: 'Board requests and job interviews' }
  };

  const MANAGER_BACKGROUNDS = {
    former_pro: { label: 'Former pro', attrs: { tactics: 10, development: 9, people: 14, negotiation: 7, judgement: 10, boardroom: 8 }, rep: 55 },
    analyst: { label: 'Analytics executive', attrs: { tactics: 12, development: 8, people: 7, negotiation: 10, judgement: 14, boardroom: 9 }, rep: 45 },
    agent: { label: 'Former agent', attrs: { tactics: 7, development: 7, people: 11, negotiation: 15, judgement: 9, boardroom: 11 }, rep: 48 },
    coach: { label: 'Career coach', attrs: { tactics: 14, development: 14, people: 10, negotiation: 6, judgement: 9, boardroom: 6 }, rep: 50 }
  };

  const SPONSOR_BRANDS = ['Northline Bank', 'Voltside Energy', 'Peak & Pine Outfitters', 'Harbor Mobile', 'Redwing Air', 'Cobalt Motors', 'Greenfork Foods', 'Lumen Insurance', 'Tideway Travel', 'Arcwell Tech'];
  const SPONSOR_SLOTS = { jersey: { label: 'Jersey patch', base: 7 }, arena: { label: 'Arena naming rights', base: 9 }, practice: { label: 'Practice facility', base: 3 } };

  Object.assign(GM.data, {
    ATTRIBUTES,
    ATTRIBUTE_GROUPS,
    ARCHETYPE_SHAPE,
    TAKEOVERS,
    INTANGIBLES,
    PERSONALITY_KEYS,
    SQUAD_ROLES,
    TRAINING_SESSIONS,
    TRAINING_TEMPLATES,
    STAFF_ROLES,
    DUTIES,
    FACILITIES,
    TALK_TOPICS,
    TALK_TONES,
    MANAGER_ATTRS,
    MANAGER_BACKGROUNDS,
    SPONSOR_BRANDS,
    SPONSOR_SLOTS
  });
})(window.GM = window.GM || {});
