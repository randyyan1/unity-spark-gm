(function (GM) {
  'use strict';

  GM.data = GM.data || {};

  // Detailed 1-20 attributes. Each belongs to one of the four rating buckets.
  // `bias` tilts the attribute towards guards (negative) or bigs (positive).
  const ATTRIBUTES = {
    close: { label: 'Close Shot', bucket: 'shooting', bias: 0.9 },
    mid: { label: 'Mid-Range', bucket: 'shooting', bias: -0.2 },
    three: { label: 'Three-Point', bucket: 'shooting', bias: -0.8 },
    ft: { label: 'Free Throw', bucket: 'shooting', bias: -0.4 },
    offball: { label: 'Off-Ball Movement', bucket: 'shooting', bias: 0 },
    handle: { label: 'Ball Handling', bucket: 'technical', bias: -1.4 },
    pass: { label: 'Passing', bucket: 'technical', bias: -1.1 },
    post: { label: 'Post Moves', bucket: 'technical', bias: 1.3 },
    finish: { label: 'Finishing', bucket: 'technical', bias: 0.2 },
    screen: { label: 'Screening', bucket: 'technical', bias: 1.2 },
    vision: { label: 'Vision', bucket: 'iq', bias: -1.0 },
    decisions: { label: 'Decisions', bucket: 'iq', bias: -0.3 },
    perimD: { label: 'Perimeter Defense', bucket: 'iq', bias: -0.9 },
    interiorD: { label: 'Interior Defense', bucket: 'iq', bias: 1.4 },
    help: { label: 'Help Defense', bucket: 'iq', bias: 0.4 },
    speed: { label: 'Speed', bucket: 'physical', bias: -1.1 },
    vertical: { label: 'Vertical', bucket: 'physical', bias: 0.1 },
    strength: { label: 'Strength', bucket: 'physical', bias: 1.1 },
    stamina: { label: 'Stamina', bucket: 'physical', bias: -0.3 },
    rebound: { label: 'Rebounding', bucket: 'physical', bias: 1.3 }
  };

  const BUCKET_LABELS = { shooting: 'Shooting', technical: 'Playmaking', iq: 'Defense & IQ', physical: 'Physical' };

  const PERSONALITY_KEYS = ['professionalism', 'ambition', 'loyalty', 'temperament', 'determination', 'leadership', 'consistency'];

  // Roles are split by phase, like FM26's in-possession and out-of-possession roles.
  const ROLES_ON = {
    primary_creator: { label: 'Primary Creator', pos: ['PG', 'SG', 'SF'], attrs: { handle: 3, vision: 2, pass: 2, decisions: 2, mid: 1 } },
    pick_roll_handler: { label: 'Pick & Roll Handler', pos: ['PG', 'SG'], attrs: { handle: 3, pass: 3, speed: 2, finish: 1 } },
    shot_creator: { label: 'Isolation Scorer', pos: ['SG', 'SF', 'PG'], attrs: { mid: 3, handle: 2, three: 2, finish: 2 } },
    movement_shooter: { label: 'Movement Shooter', pos: ['SG', 'SF', 'PG'], attrs: { three: 4, offball: 3, stamina: 1 } },
    spot_up: { label: 'Spot-Up Shooter', pos: ['SF', 'SG', 'PF'], attrs: { three: 4, offball: 1, decisions: 1 } },
    slasher: { label: 'Slasher', pos: ['SF', 'SG', 'PG'], attrs: { finish: 3, speed: 3, vertical: 2 } },
    connector: { label: 'Connector', pos: ['SF', 'PF', 'SG'], attrs: { pass: 2, decisions: 3, offball: 2, three: 1 } },
    stretch_big: { label: 'Stretch Big', pos: ['PF', 'C'], attrs: { three: 4, screen: 2, offball: 1 } },
    post_scorer: { label: 'Post Scorer', pos: ['C', 'PF'], attrs: { post: 4, close: 2, strength: 2 } },
    roll_man: { label: 'Roll Man', pos: ['C', 'PF'], attrs: { screen: 3, finish: 3, vertical: 2, close: 1 } },
    hub_big: { label: 'Playmaking Hub', pos: ['C', 'PF'], attrs: { pass: 3, vision: 3, screen: 1, post: 1 } }
  };

  const ROLES_OFF = {
    point_of_attack: { label: 'Point-of-Attack Stopper', pos: ['PG', 'SG'], attrs: { perimD: 4, speed: 2, stamina: 2 } },
    chaser: { label: 'Chaser', pos: ['SG', 'PG', 'SF'], attrs: { perimD: 2, speed: 2, stamina: 3 } },
    wing_stopper: { label: 'Wing Stopper', pos: ['SF', 'SG', 'PF'], attrs: { perimD: 4, strength: 2, help: 1 } },
    helper: { label: 'Low Man Helper', pos: ['PF', 'SF', 'C'], attrs: { help: 4, vertical: 1, decisions: 2 } },
    switch_defender: { label: 'Switch Defender', pos: ['PF', 'SF', 'SG'], attrs: { perimD: 2, interiorD: 2, speed: 1, strength: 1 } },
    drop_big: { label: 'Drop Big', pos: ['C', 'PF'], attrs: { interiorD: 4, rebound: 2, help: 2 } },
    rim_protector: { label: 'Rim Protector', pos: ['C', 'PF'], attrs: { interiorD: 4, vertical: 3 } },
    glass_cleaner: { label: 'Glass Cleaner', pos: ['C', 'PF'], attrs: { rebound: 4, strength: 2 } }
  };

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
    strength: { label: 'Strength & Conditioning', load: 2.2, gains: { physical: 1 }, note: 'Weights and running' },
    offense_install: { label: 'Offense Install', load: 1, gains: { iq: 0.3 }, famOff: 1.6, note: 'Familiarity with your offense' },
    defense_install: { label: 'Defense Install', load: 1, gains: { iq: 0.3 }, famDef: 1.6, note: 'Familiarity with your defense' },
    film: { label: 'Film Session', load: -0.5, gains: { iq: 0.4 }, famOff: 0.6, famDef: 0.6, note: 'Next-opponent preparation' },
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
    BUCKET_LABELS,
    PERSONALITY_KEYS,
    ROLES_ON,
    ROLES_OFF,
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
