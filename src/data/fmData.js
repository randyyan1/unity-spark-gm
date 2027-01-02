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
    // Common (16)
    'Shot Creator': { mid: 7, three: 4, handle: 5, layup: 3, help: -5, interiorD: -6, orb: -5 },
    '3&D Wing': { three: 7, perimD: 7, steal: 4, offball: 4, handle: -6, post: -7, vision: -4 },
    'Rim Runner': { dunk: 9, standDunk: 7, vertical: 6, orb: 5, block: 4, three: -14, mid: -10, ft: -9, pass: -6 },
    'Floor General': { pass: 8, vision: 8, handle: 5, shotIq: 4, dunk: -7, block: -6, strength: -4 },
    'Two-Way Anchor': { interiorD: 8, block: 7, drb: 5, strength: 5, help: 5, three: -10, speedBall: -7, handle: -6 },
    'Sharpshooter': { three: 10, ft: 6, offball: 6, mid: 4, dunk: -7, interiorD: -6, orb: -5 },
    'Slasher': { layup: 8, dunk: 8, speedBall: 5, vertical: 5, three: -9, post: -5, block: -4 },
    'Combo Guard': { three: 5, mid: 4, handle: 5, pass: 4, layup: 3, orb: -6, interiorD: -6, block: -5 },
    'Spot-Up Shooter': { three: 9, offball: 7, shotIq: 4, ft: 4, handle: -6, speedBall: -5, post: -6 },
    'Perimeter Lockdown': { perimD: 10, steal: 7, agility: 6, help: 5, three: -5, mid: -5, handle: -5 },
    'Glue Guy': { help: 6, offball: 5, shotIq: 5, perimD: 4, drb: 4, handle: -5, post: -5, dunk: -4 },
    'Stretch Four': { three: 9, mid: 5, offball: 4, ft: 4, orb: -6, dunk: -5, post: -4 },
    'Glass Cleaner': { drb: 10, orb: 10, strength: 6, interiorD: 4, three: -12, handle: -7, pass: -5 },
    'Paint Beast': { standDunk: 9, close: 7, strength: 7, orb: 6, post: 4, three: -13, speedBall: -7, ft: -7 },
    'Post Scorer': { post: 10, close: 7, mid: 5, strength: 5, ft: 3, speed: -6, three: -7, steal: -5 },
    '3&D Guard': { three: 7, perimD: 7, steal: 5, shotIq: 4, dunk: -6, post: -7, orb: -5 },
    // Uncommon (17)
    '3-Level Scorer': { three: 7, mid: 7, layup: 6, close: 4, handle: 3, help: -6, interiorD: -6 },
    'Playmaking Shot Creator': { mid: 6, three: 5, handle: 7, pass: 6, vision: 5, interiorD: -6, orb: -6 },
    'Slashing Playmaker': { layup: 7, dunk: 5, handle: 6, pass: 6, speedBall: 6, three: -7, interiorD: -5 },
    'Point Forward': { pass: 8, vision: 8, handle: 6, shotIq: 4, drb: 3, standDunk: -5, block: -5 },
    'Stretch Five': { three: 10, mid: 6, ft: 5, offball: 4, orb: -7, dunk: -6, speedBall: -5 },
    'Switchable Wing': { perimD: 7, interiorD: 6, agility: 6, help: 5, strength: 4, handle: -5, post: -5 },
    'High-Flyer': { dunk: 10, vertical: 10, speed: 6, layup: 5, three: -7, shotIq: -5, post: -6 },
    'Mid-Range Maestro': { mid: 10, shotIq: 6, ft: 5, close: 4, handle: 4, dunk: -6, orb: -5 },
    'Facilitating Finisher': { layup: 7, pass: 6, vision: 5, dunk: 5, handle: 4, three: -7, block: -5 },
    'Paint Protector': { block: 10, interiorD: 9, help: 6, drb: 5, three: -12, handle: -7, pass: -5 },
    'Power Bully': { strength: 9, close: 6, post: 6, standDunk: 6, dunk: 5, three: -10, speed: -6 },
    'Movement Shooter': { three: 9, offball: 10, stamina: 6, mid: 5, shotIq: 4, dunk: -7, post: -6, strength: -5 },
    'Ball Hawk': { steal: 10, perimD: 7, agility: 5, speed: 5, help: 4, post: -7, three: -5, strength: -5 },
    'Small-Ball Five': { perimD: 6, agility: 6, help: 6, drb: 5, three: 4, pass: 3, standDunk: -6, post: -5 },
    'Two-Way Slasher': { layup: 7, dunk: 6, perimD: 6, steal: 5, speed: 4, three: -8, mid: -6 },
    'Two-Way Shot Creator': { mid: 6, three: 4, handle: 4, perimD: 6, steal: 4, orb: -6, post: -6 },
    'Playmaking Wing': { pass: 7, vision: 6, handle: 5, offball: 4, three: 4, standDunk: -6, block: -6 },
    // Rare (12)
    '2-Way Slashing Playmaker': { layup: 6, pass: 6, vision: 6, handle: 5, perimD: 6, steal: 5, three: -6, post: -6 },
    '2-Way 3-Level Scorer': { three: 6, mid: 6, layup: 5, perimD: 6, help: 4, orb: -5, standDunk: -5 },
    'Point Center': { pass: 11, vision: 11, handle: 5, post: 5, shotIq: 5, speed: -5, perimD: -5 },
    'Stretch Rim Protector': { three: 8, block: 9, interiorD: 6, help: 4, handle: -6, speedBall: -6 },
    'Defensive Playmaker': { pass: 7, vision: 7, steal: 7, help: 7, perimD: 6, three: -5, dunk: -5 },
    '3-Level Point Forward': { pass: 7, vision: 7, three: 5, mid: 5, layup: 5, block: -6, standDunk: -6 },
    'Post Playmaker': { post: 9, pass: 9, vision: 8, close: 5, mid: 4, speed: -6, steal: -5 },
    'Deep-Range Playmaker': { three: 10, pass: 8, vision: 7, handle: 6, offball: 4, interiorD: -7, orb: -7, dunk: -6 },
    'Lockdown Shot Creator': { perimD: 8, steal: 6, mid: 6, handle: 5, three: 4, orb: -6, post: -6 },
    '2-Way Stretch Four': { three: 8, perimD: 6, interiorD: 5, help: 5, drb: 4, handle: -6, speedBall: -5 },
    'Glass-Cleaning Playmaker': { drb: 9, orb: 7, pass: 7, vision: 7, strength: 4, three: -9, speedBall: -5 },
    'Shot-Creating Big': { mid: 8, post: 7, three: 5, close: 5, handle: 4, perimD: -6, steal: -5 },
    // Unicorn (5)
    'Unicorn': { three: 9, block: 8, handle: 6, agility: 5, mid: 5, strength: -5 },
    '2-Way Point Center': { pass: 10, vision: 10, block: 8, interiorD: 7, handle: 5, speed: -5, steal: -4 },
    'Generational 2-Way Creator': { three: 6, mid: 6, layup: 6, handle: 6, pass: 5, perimD: 6, steal: 5, standDunk: -5 },
    'Positionless Maestro': { pass: 8, vision: 8, handle: 6, perimD: 5, drb: 5, three: 4, interiorD: 3, post: -4 },
    '7-Foot Sniper': { three: 13, mid: 10, ft: 8, offball: 5, orb: -5, strength: -5 }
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

  const DUTIES = {
    training: { label: 'Training schedule', by: 'assistantDefense', note: 'Picks a weekly template from fixtures and fitness' },
    rotation: { label: 'Rotation and minutes', by: 'assistantOffense', note: 'Sets minutes from form, fitness and playing-time promises' },
    roomTalks: { label: 'Locker room talks', by: 'assistantOffense', note: 'Speaks to the team before games, at the half and after. You can step in at any time' },
    talks: { label: 'Player concerns', by: 'assistantDefense', note: 'Answers unhappy players for you, less well than you could' },
    scouting: { label: 'Scouting assignments', by: 'scoutLead', note: 'Sends scouts after players who fit your requirements' },
    renewals: { label: 'Role-player renewals', by: 'assistantOffense', note: 'Extends useful bench players at market value' },
    gleague: { label: 'G League movement', by: 'developmentCoach', note: 'Sends unused young players down to get minutes' }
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
    encourage: { label: 'Offer encouragement', good: p => (p.morale || 75) < 74 },
    praise_defense: { label: 'Praise defensive grit', good: p => ((p.ratings?.perimD || 70) + (p.ratings?.interiorD || 70)) / 2 >= 72 },
    praise_playmaking: { label: 'Praise playmaking', good: p => ((p.ratings?.pass || 70) + (p.ratings?.vision || 70)) / 2 >= 72 },
    praise_hustle: { label: 'Praise hustle & boards', good: p => ((p.ratings?.orb || 65) + (p.ratings?.drb || 65)) / 2 >= 70 },
    praise_leadership: { label: 'Praise leadership', good: p => (p.personality?.leadership || 10) >= 11 },
    praise_clutch: { label: 'Praise clutch poise', good: p => (p.ratings?.clutch || 70) >= 75 },
    praise_efficiency: { label: 'Praise shot efficiency', good: p => (p.form || 74) >= 75 },
    praise_conditioning: { label: 'Praise conditioning', good: p => (p.ratings?.stamina || 70) >= 74 },
    praise_mentorship: { label: 'Thank for mentoring youth', good: p => (p.age || 25) >= 27 },
    criticise_defense: { label: 'Challenge defensive effort', good: p => ((p.ratings?.perimD || 70) + (p.ratings?.interiorD || 70)) / 2 <= 69, harsh: true },
    criticise_turnovers: { label: 'Address sloppy turnovers', good: p => (p.ratings?.handle || 70) <= 72, harsh: true },
    criticise_shots: { label: 'Critique shot selection', good: p => (p.ratings?.shotIq || 70) <= 72, harsh: true },
    criticise_effort: { label: 'Demand more intensity', good: p => (p.morale || 75) <= 68 || (p.form || 74) <= 70, harsh: true },
    criticise_fouls: { label: 'Warn on foul discipline', good: p => (p.personality?.temperament || 10) <= 9, harsh: true },
    criticise_body: { label: 'Address body language', good: p => (p.morale || 75) <= 65, harsh: true },
    discuss_minutes: { label: 'Explain rotation minutes', good: () => true },
    discuss_role: { label: 'Clarify offensive role', good: () => true },
    discuss_rumors: { label: 'Quell trade rumors', good: p => !p.wantsOut },
    discuss_contract: { label: 'Talk contract year focus', good: p => (p.contract?.yearsLeft ?? p.contractYears ?? 2) <= 1 },
    discuss_playoffs: { label: 'Set playoff expectations', good: () => true },
    discuss_gleague: { label: 'Discuss G League role', when: p => p.league === 'GLEAGUE' || Boolean(p.calledUp), good: p => Boolean(p.calledUp) || p.age <= 23 }
  };

  const TALK_TONES = {
    calm: 'Calm',
    assertive: 'Assertive',
    passionate: 'Passionate',
    analytical: 'Analytical',
    empathetic: 'Empathetic',
    challenging: 'Challenging'
  };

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
