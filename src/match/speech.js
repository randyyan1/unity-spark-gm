(function (GM) {
  'use strict';

  GM.match = GM.match || {};

  /**
   * Talking to the team in the locker room: before the game, at the half, and when it is over. Each talk is a few short
   * steps (how to open, what to change, who to single out, what comes next). What can be said comes out of the game itself,
   * and every player takes it his own way. The Unity picture is unity/Assets/Match/Show/Speech.cs.
   *
   * A step is { id, title, options: [{ id, label, hint, tone, right, orders, effect, single, next }] }. `right` runs from
   * -1 (wrong for the moment) to 1 (what they needed). `orders` are calls on the match object, so both engines
   * understand them.
   */

  const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
  const avg = list => list.reduce((s, x) => s + x, 0) / (list.length || 1);
  const NONE = { effort: 0, calm: 0 };
  // No talk is worth more than this to one player's confidence, however well it goes.
  const MOST = 8;
  const SECONDS = { pre: 300, half: 360, post: 0 };

  /** The same roll for the same player and words, so opening the talk again changes nothing. */
  function rollOf(m, playerId, salt) {
    return [...`${playerId}${salt}${m.q}${m.sides[0].score}`].reduce((h, c) => Math.imul(h ^ c.charCodeAt(0), 16777619) >>> 0, 2166136261) / 4294967296;
  }

  const personOf = id => {
    const p = GM.core.findPlayerById(id);
    return p ? { ...GM.core.ensurePersonality(p), age: p.age || 26, label: GM.core.personalityLabel(p) } : { temperament: 10, professionalism: 10, determination: 10, ambition: 10, leadership: 10, age: 26, label: 'Balanced' };
  };

  // How a tone sits with a character: about -2 to 2.
  const TONES = {
    fire: q => (q.determination - 10) * 0.16 + (q.professionalism - 10) * 0.08 - (q.temperament <= 6 ? 1.5 : 0),
    demand: q => (q.professionalism - 10) * 0.14 + (q.determination - 10) * 0.1 - (q.temperament <= 6 ? 0.8 : 0),
    calm: q => (10 - q.temperament) * 0.08 + (q.professionalism - 10) * 0.06 + 0.3,
    praise: q => (10 - q.determination) * 0.05 + (q.ambition - 10) * 0.06 + 0.4,
    back: q => (q.temperament <= 6 ? 1 : 0) + (q.ambition - 10) * 0.08 + 0.8,
    challenge: q => (q.determination - 10) * 0.26 + (q.professionalism - 10) * 0.16 + (q.temperament - 10) * 0.16
  };

  const TAKES = {
    back: q => (TONES.back(q) >= 1.2 ? 'Plays better when you believe in him' : 'Likes to hear it, does not need it'),
    challenge: q => (TONES.challenge(q) >= 1 ? 'Answers when he is pushed' : TONES.challenge(q) <= -1 ? 'Could take it badly' : 'Hard to say how he takes it')
  };

  // ---- the facts --------------------------------------------------------------

  const worth = l => l.pts + (l.oreb + l.dreb) * 0.8 + l.ast * 1.1 + (l.stl + l.blk) * 1.5 - l.to;
  const lineOf = l => [`${l.pts} points`, l.oreb + l.dreb >= 5 && `${l.oreb + l.dreb} rebounds`, l.ast >= 4 && `${l.ast} assists`].filter(Boolean).join(', ');
  const strengthOf = side => avg(Object.values(side.players).sort((a, b) => b.targetMin - a.targetMin).slice(0, 8).map(p => p.overall));
  const fiveOf = side => side.lineup.map(id => side.players[id]);
  const rating = (five, ...keys) => avg(five.map(p => avg(keys.map(k => p.ratings[k]))));

  function factsOf(m, moment, night) {
    const us = m.sides[m.userSide];
    const them = m.sides[1 - m.userSide];
    const d = m.margin(m.userSide);
    return {
      m, us, them, d, night,
      won: moment === 'post' && d > 0,
      edge: strengthOf(us) - strengthOf(them),
      big: ['finals', 'playoffs', 'playin', 'opener'].includes(night.kind) || !!night.rivalry,
      squad: Object.values(us.players).filter(p => p.targetMin > 0 || m.box[p.id].min > 0),
      box: m.box,
      name: us.name.split(' ').pop()
    };
  }

  /** One line under the score that says what kind of night it is. */
  function setting(moment, f) {
    const { night, edge, d } = f;
    if (moment === 'pre') {
      const kind = { finals: 'The Finals', playoffs: night.round || 'The playoffs', playin: 'Win or go home', opener: 'Opening night' }[night.kind];
      const odds = edge >= 2.5 ? 'You are the better team on paper' : edge <= -2.5 ? 'They are the better team on paper' : 'Little between the two teams';
      return `${kind ? `${kind}. ` : night.rivalry ? 'A rivalry game. ' : ''}${odds}.`;
    }
    const [mine, theirs] = [f.m.teamStats(f.m.userSide), f.m.teamStats(1 - f.m.userSide)];
    if (moment === 'half') return `Threes ${mine.tpm} of ${mine.tpa} to ${theirs.tpm} of ${theirs.tpa}. Rebounds ${mine.oreb + mine.dreb} to ${theirs.oreb + theirs.dreb}. Turnovers ${mine.to} to ${theirs.to}.`;
    return d > 0 ? (d <= 5 ? 'You held on.' : d >= 18 ? 'It was never close.' : 'A good night\'s work.') : (d >= -5 ? 'One or two plays away.' : d <= -18 ? 'You were beaten all over the floor.' : 'It got away from you.');
  }

  // ---- how to open --------------------------------------------------------------

  const OPENINGS = {
    pre: f => {
      const why = { finals: 'This is what we play for. Leave nothing in here.', playoffs: 'This is what we play for. Leave nothing in here.', playin: 'One game. Win it and we play on.', opener: 'Everyone starts at zero tonight. Show them who we are.' }[f.night.kind];
      return [
        f.big ? { id: 'stage', label: why || `You know what it means when ${f.them.short} come up on the schedule.`, hint: 'Uses the occasion', tone: 'fire', right: 1, effect: { effort: 0.5, calm: 0 } }
          : { id: 'first', label: 'Hit them first. Make them feel us from the tip.', hint: 'Energy from the start', tone: 'fire', right: 0.2, effect: { effort: 0.5, calm: 0 } },
        f.edge <= -1 ? { id: 'nobody', label: 'Nobody outside this room thinks we win this. Good.', hint: 'Us against everyone', tone: 'fire', right: f.edge <= -2.5 ? 1 : 0, effect: { effort: 0.6, calm: 0 } }
          : { id: 'respect', label: 'They will not hand us anything. Earn it.', hint: 'Keeps a favourite honest', tone: 'demand', right: f.edge >= 2.5 ? 1 : 0.2, effect: { effort: 0.4, calm: 0.2 } },
        { id: 'ours', label: 'We know who we are. Play our game.', hint: 'Settles them down', tone: 'calm', right: !f.big && Math.abs(f.edge) < 2.5 ? 1 : 0.3, effect: { effort: 0, calm: 0.6 } },
        { id: 'enjoy', label: 'You have earned this. Go and enjoy it.', hint: 'Takes the pressure off', tone: 'praise', right: f.streak <= -3 ? 1 : f.edge >= 2.5 && !f.big ? -0.6 : 0, effect: { effort: 0, calm: 0.4 } }
      ];
    },
    half: ({ d, edge }) => [
      { id: 'praise', label: d >= 0 ? 'That is how we play. Keep it going.' : 'I like what I see. It will turn.', hint: 'Praise', tone: 'praise', right: d >= 4 && d < 12 ? 1 : d >= 12 ? 0 : d > -4 ? 0.2 : -0.8, effect: { effort: 0, calm: 0.3 } },
      { id: 'zero', label: 'It is zero to zero. Win the second half.', hint: 'Keeps them hungry', tone: 'demand', right: d >= 10 ? 1 : d <= -14 ? 0.7 : 0.3, effect: { effort: 0.5, calm: 0 } },
      { id: 'fire', label: d > 2 ? 'You are getting comfortable. I hate it.' : 'That was not us. Where is the fight?', hint: 'Lets them have it', tone: 'fire', right: d <= -8 ? (edge > -4 ? 1 : 0.2) : d <= -3 ? 0.3 : d >= 14 ? 0 : -0.8, effect: { effort: 0.6, calm: 0 } },
      { id: 'calm', label: 'Breathe. The plan is fine. Trust it.', hint: 'Settles them down', tone: 'calm', right: Math.abs(d) < 8 ? 1 : d < 0 ? 0.4 : 0, effect: { effort: 0, calm: 0.7 } }
    ],
    post: ({ d, edge, won }) => (won ? [
      { id: 'proud', label: 'I am proud of every one of you.', hint: 'Lets them enjoy it', tone: 'praise', right: edge < 1 || d <= 6 ? 1 : 0.3 },
      { id: 'grounded', label: 'Enjoy tonight. Tomorrow we work.', hint: 'Feet on the ground', tone: 'calm', right: 0.6 },
      { id: 'more', label: 'We won, and we can play a lot better.', hint: 'Asks for more', tone: 'demand', right: edge >= 2.5 && d < 10 ? 1 : d >= 10 ? 0 : -0.6 }
    ] : [
      { id: 'mine', label: 'That one is on me. You gave me everything.', hint: 'Takes the blame off them', tone: 'calm', right: d >= -8 || edge < -2 ? 1 : 0.2 },
      { id: 'heads', label: 'Heads up. We were right there.', hint: 'Keeps belief', tone: 'praise', right: d >= -7 ? 1 : d <= -15 ? -0.8 : 0 },
      { id: 'account', label: 'That is not good enough, and you all know it.', hint: 'Holds them to account', tone: 'fire', right: d <= -14 || edge >= 2.5 ? 1 : d >= -6 ? -0.8 : 0 }
    ])
  };

  // ---- what to change -----------------------------------------------------------

  const order = (us, field, value) => (String(us.tactics[field]) === String(value) ? [] : [['setTactic', field, value]]);

  /** The key to the game, read from the two lineups. */
  function keysBefore(f) {
    const { us, them } = f;
    const [mine, theirs] = [fiveOf(us), fiveOf(them)];
    const star = [...theirs].sort((a, b) => b.overall - a.overall);
    const stopper = [...mine].filter(p => Math.abs(p.heightCm - star[0].heightCm) < 14).sort((a, b) => b.ratings.perimD - a.ratings.perimD)[0] || mine[0];
    const sets = GM.core.bestSet('offense', mine.map(p => p.ratings), them.tactics.defense, f.m.even);
    const now = sets.find(x => x.name === us.tactics.offense) || sets[0];
    const better = sets[0].worth - now.worth > 0.12;
    const [boards, theirBoards] = [mine, theirs].map(five => rating(five, 'orb', 'drb'));
    const [legs, theirLegs] = [mine, theirs].map(five => avg(five.map(p => p.physical)));
    return [
      { id: 'star', label: `Make ${star[0].last} work for everything. ${stopper.last}, he is yours.`, hint: `${Math.round(star[0].overall)} overall, their best player`, tone: 'demand', right: star[0].overall - star[1].overall >= 3 ? 1 : 0.2, orders: [['setMatchup', star[0].id, stopper.id]] },
      better ? { id: 'set', label: `They sit in ${them.tactics.defense}. We run ${sets[0].name}.`, hint: `Suits this squad and this night better than ${us.tactics.offense}`, tone: 'calm', right: 1, orders: order(us, 'offense', sets[0].name) }
        : { id: 'set', label: `${us.tactics.offense}, run clean. Make the extra pass.`, hint: 'Your set already suits this one', tone: 'calm', right: 0.6, orders: [] },
      boards - theirBoards >= theirLegs - legs + 1 || boards >= theirBoards
        ? { id: 'glass', label: 'Own the glass. Everybody goes.', hint: `Your five rebound ${Math.round(boards)}, theirs ${Math.round(theirBoards)}`, tone: 'fire', right: boards - theirBoards >= 3 ? 1 : boards >= theirBoards ? 0.2 : -0.4, orders: order(us, 'crashBoards', 'Crash') }
        : { id: 'run', label: 'Run on every miss. Do not let them set up.', hint: `Your five move ${Math.round(legs)}, theirs ${Math.round(theirLegs)}`, tone: 'fire', right: legs - theirLegs >= 2 ? 1 : legs >= theirLegs ? 0.2 : -0.4, orders: order(us, 'pace', '105') }
    ];
  }

  /** What the first half showed, most telling first. */
  function fixesAtHalf(f) {
    const { m, us, them } = f;
    const [mine, theirs] = [m.teamStats(m.userSide), m.teamStats(1 - m.userSide)];
    const [ours, zones] = [m.zoneTotals(m.userSide), m.zoneTotals(1 - m.userSide)];
    const hot = Object.values(them.players).sort((a, b) => m.box[b.id].pts - m.box[a.id].pts)[0];
    const hotLine = m.box[hot.id];
    const hand = Object.values(us.players).filter(p => m.box[p.id].fga >= 4 && !p.foulsOut).sort((a, b) => m.box[b.id].fgm / m.box[b.id].fga - m.box[a.id].fgm / m.box[a.id].fga)[0];
    const gap = (theirs.oreb + theirs.dreb) - (mine.oreb + mine.dreb);
    const list = [
      { id: 'arc', proof: (zones.three.pct - 0.36) * 6 + (zones.three.fga - 14) * 0.05, label: 'Run them off the line. No more open threes.', hint: `They are ${zones.three.fgm} of ${zones.three.fga} from three`, tone: 'demand', orders: order(us, 'defense', 'Switch Everything') },
      { id: 'paint', proof: (zones.rim.pct - 0.62) * 5 + (zones.rim.fga - 16) * 0.06, label: 'Close the paint. Make them shoot over us.', hint: `They are ${zones.rim.fgm} of ${zones.rim.fga} at the rim`, tone: 'demand', orders: order(us, 'defense', '2-3 Zone') },
      { id: 'care', proof: (mine.to - 7) * 0.22, label: 'Take care of the ball. One more pass, no hero plays.', hint: `${mine.to} turnovers so far`, tone: 'calm', orders: order(us, 'pace', '96'), effect: { effort: 0, calm: 0.7 } },
      { id: 'glass', proof: (gap - 2) * 0.16, label: 'Hit somebody and go get the ball.', hint: gap > 0 ? `${gap} rebounds behind` : `${-gap} rebounds ahead`, tone: 'fire', orders: order(us, 'crashBoards', 'Crash') },
      { id: 'hot', proof: (hotLine.pts - 13) * 0.14, label: `Get the ball out of ${hot.last}'s hands. Send two.`, hint: `${hot.last} has ${hotLine.pts}`, tone: 'demand', orders: [['setDouble', hot.id]] },
      { id: 'feed', proof: hand ? (m.box[hand.id].fgm / m.box[hand.id].fga - 0.55) * 3 + m.box[hand.id].fgm * 0.05 : -9, label: hand ? `${hand.last} is hot. Find him.` : '', hint: hand ? `${m.box[hand.id].fgm} of ${m.box[hand.id].fga} from the field` : '', tone: 'praise', orders: hand ? [['setFocus', hand.id]] : [] },
      { id: 'rim', proof: (0.4 - mine.fgm / Math.max(1, mine.fga)) * 5 + (ours.three.fga - 20) * 0.04, label: 'Stop settling. Attack the rim.', hint: `You are ${mine.fgm} of ${mine.fga} from the field`, tone: 'fire', orders: [['callPlay', 'cut', null, true]] }
    ];
    return list.filter(o => o.label && o.proof > -5).sort((a, b) => b.proof - a.proof).slice(0, 3)
      .map((o, i) => ({ ...o, right: clamp(0.3 + o.proof, i === 2 ? -0.3 : 0, 1) }));
  }

  // ---- one player -----------------------------------------------------------------

  const single = (p, how, id, label, hint, right) => ({ id: `${id}-${p.id}`, label, hint: how === 'ball' ? hint : `${hint}. ${TAKES[how](personOf(p.id))}`, tone: how === 'ball' ? 'back' : how, right, single: { id: p.id, how } });

  function leaders(f) {
    const five = fiveOf(f.us).sort((a, b) => b.overall - a.overall);
    const voice = [...f.squad].sort((a, b) => personOf(b.id).leadership - personOf(a.id).leadership).find(p => p !== five[0]);
    const quiet = [...f.squad].filter(p => p !== five[0] && p !== voice).sort((a, b) => a.confidence - b.confidence)[0];
    return [
      single(five[0], 'back', 'lead', `${five[0].last}, this is your night. We follow you.`, 'Your best player', 0.7),
      voice && single(voice, 'challenge', 'lead', `${voice.last}, keep them talking. Be loud.`, `Leads the room`, personOf(voice.id).leadership >= 13 ? 1 : 0.3),
      quiet && single(quiet, 'back', 'lead', `${quiet.last}, I believe in you. Shoot it when you are open.`, 'Low on confidence', quiet.confidence < 50 ? 1 : 0.4)
    ].filter(Boolean);
  }

  function atHalf(f) {
    const played = f.squad.filter(p => f.box[p.id].min >= 6);
    const best = [...played].sort((a, b) => worth(f.box[b.id]) - worth(f.box[a.id]))[0];
    const cold = [...played].filter(p => p !== best).sort((a, b) => (worth(f.box[a.id]) / 2 - a.overall * 0.2) - (worth(f.box[b.id]) / 2 - b.overall * 0.2))[0];
    if (!best || !cold) return [];
    const l = f.box[cold.id];
    const says = l.fga ? `${l.fgm} of ${l.fga} from the field` : `${l.pts} points`;
    return [
      single(cold, 'back', 'pickup', `${cold.last}, keep going. The next one drops.`, says, l.fga >= 4 ? 0.8 : 0.3),
      single(cold, 'challenge', 'push', `${cold.last}, I need a lot more from you.`, says, f.d < 0 ? 0.6 : 0.1),
      single(best, 'back', 'credit', `${best.last} is carrying us. Help him.`, lineOf(f.box[best.id]), 0.5)
    ];
  }

  function gameBall(f) {
    const played = f.squad.filter(p => f.box[p.id].min >= 6).sort((a, b) => worth(f.box[b.id]) - worth(f.box[a.id]));
    const unsung = played.slice(2).sort((a, b) => worth(f.box[b.id]) - b.overall * 0.35 - (worth(f.box[a.id]) - a.overall * 0.35))[0];
    const told = f.m.talks.find(t => t.lead)?.lead;
    const note = p => (p.id === told ? `You asked him to lead. ${lineOf(f.box[p.id])}` : lineOf(f.box[p.id]));
    return [...new Set([played[0], played[1], unsung])].filter(Boolean).map((p, i) => single(p, 'ball', 'ball', `Game ball: ${p.last}.`, note(p), i === 1 ? 0.5 : 1));
  }

  function afterLoss(f) {
    const [up, push] = atHalf(f);
    if (!up) return [];
    const best = f.squad.filter(p => f.box[p.id].min >= 6).sort((a, b) => worth(f.box[b.id]) - worth(f.box[a.id]))[0];
    const cold = f.us.players[up.single.id];
    return [
      { ...up, label: `${cold.last}, one bad night. I am going back to you.`, right: 0.9 },
      { ...push, label: `${cold.last}, look at the tape. You are better than that.`, right: f.d <= -10 ? 0.6 : 0.1 },
      single(best, 'back', 'credit', `If everyone competes like ${best.last}, we win that.`, lineOf(f.box[best.id]), 0.4)
    ];
  }

  function whatNext(f) {
    const tired = avg(f.squad.map(p => p.energy)) < 70;
    const vision = avg(f.squad.map(p => p.vision));
    return [
      { id: 'rest', label: 'Nobody in the gym tomorrow. Rest.', hint: 'Fresher legs for the next game', tone: 'praise', right: tired || f.won ? 0.7 : f.d <= -14 ? -0.4 : 0.2, next: 'rest' },
      { id: 'film', label: 'We watch the film together in the morning.', hint: `They read your plan ${Math.round(vision)}%. This helps`, tone: 'demand', right: f.won ? 0.2 : 0.7, next: 'film' },
      { id: 'forward', label: 'It is done. The next one is the only one that counts.', hint: 'Heads clear, spirits up', tone: 'calm', right: 0.5, next: 'forward' }
    ];
  }

  const STEPS = {
    pre: [['open', 'Set the tone', OPENINGS.pre], ['plan', 'The key to tonight', keysBefore], ['single', 'Who leads', leaders]],
    half: [['open', 'What they need to hear', OPENINGS.half], ['plan', 'What to change', fixesAtHalf], ['single', 'One player', atHalf]],
    post: [['open', 'What you say', OPENINGS.post], ['single', '', f => (f.won ? gameBall(f) : afterLoss(f))], ['next', 'What comes next', whatNext]]
  };

  // ---- the talk ---------------------------------------------------------------------

  /** Opens a talk. `night` is occasionFor() of the fixture; `heard` what was said lately: { pre: id, half: id, post: id }. */
  function openTalk(m, moment, { night = {}, heard = {} } = {}) {
    const facts = factsOf(m, moment, night);
    // homeStreak is the home side's, so on the road nothing is known.
    facts.streak = m.userSide === 0 ? night.homeStreak || 0 : 0;
    m.talks = m.talks || [];
    const talk = { moment, won: facts.won, setting: setting(moment, facts), at: 0, given: {}, feel: { ...NONE }, said: null, facts, heard: heard[moment] };
    talk.step = stepOf(talk);
    return talk;
  }

  function stepOf(talk) {
    while (talk.at < 3) {
      const [id, title, make] = STEPS[talk.moment][talk.at];
      let options = make(talk.facts);
      if (options.length) {
        if (id === 'open' && GM.dialogueEngine && GM.dialogueEngine.expandSpeechOpen) {
          options = GM.dialogueEngine.expandSpeechOpen(talk.moment, options, talk.facts, talk.page || 0);
        }
        const words = title || (talk.won ? 'The game ball' : 'One player');
        return { id, title: words, options: options.map(o => (id === 'open' && o.id === talk.heard ? { ...o, stale: true, hint: 'They heard this one last time' } : o)) };
      }
      talk.at++;
    }
    return null;
  }

  function cycleSpeechOptions(talk) {
    if (!talk || !talk.step) return null;
    talk.page = (talk.page || 0) + 1;
    talk.step = stepOf(talk);
    return talk.step;
  }

  const moodOf = d => (d >= 4 ? 'Fired up' : d >= 1 ? 'Focused' : d >= -1 ? 'Unmoved' : 'Deflated');

  /** How the room takes it: who gained and who lost, in points of confidence. */
  function reactionsTo(m, talk, step, o) {
    const one = o.single;
    return talk.facts.squad.map(p => {
      const q = personOf(p.id);
      const roll = rollOf(m, p.id, `${talk.moment}${o.id}`) * 2 - 1;
      let d;
      if (one && one.id === p.id) d = o.right * 3 + TONES[o.tone](q) * (o.tone === 'challenge' ? 1.6 : 1) + roll + (one.how === 'ball' ? 2 : 1);
      else if (one) d = one.how === 'ball' ? 1 : roll > 0.4 ? 1 : 0;
      else d = o.right * (step.id === 'open' ? 3.4 : 1.8) + TONES[o.tone](q) * (step.id === 'open' ? 1 : 0.5) + roll;
      if (o.stale) d = d > 0 ? d * 0.4 : d;
      const had = talk.given[p.id] || 0;
      const delta = Math.round(clamp(had + d, -MOST, MOST) - had);
      return { playerId: p.id, name: p.name, last: p.last, delta, mood: moodOf(delta) };
    });
  }

  const VERDICTS = [[0.55, 'good', 'That landed.'], [0.05, '', 'They nod along.'], [-9, 'bad', 'You lost some of them.']];

  // A talk from one of the staff reaches them, but not quite like yours.
  const STAFF_WEIGHT = 0.85;
  // The step each of them knows most about.
  const STRONG = { assistantOffense: 'plan', assistantDefense: 'plan', defenseCoach: 'plan', shootingCoach: 'single', skillsCoach: 'single' };
  const readsIt = (by, stepId) => clamp((by.rating - 55) / 35, 0.25, 0.92) + (STRONG[by.role] === stepId ? 0.08 : 0);

  /** What a member of staff says at this step. The better they are, the more often it is what the moment needs. */
  function staffLine(m, talk, by) {
    const { step } = talk;
    if (!step) return null;
    const ranked = [...step.options].sort((a, b) => (b.stale ? b.right - 1 : b.right) - (a.stale ? a.right - 1 : a.right));
    if (rollOf(m, by.name, `${talk.moment}${step.id}`) < readsIt(by, step.id)) return ranked[0];
    return ranked[1 + Math.floor(rollOf(m, step.id, by.name) * (ranked.length - 1))] || ranked[0];
  }

  /** How they answer a player's question. */
  function staffAnswer(m, q, by) {
    if (rollOf(m, by.name, q.playerId) < readsIt(by, 'plan')) return q.answer.id;
    return (q.options.find(o => o.id !== q.answer.id) || q.answer).id;
  }

  /** Says it. The orders take effect, the players react, and the talk moves on. `by` is the member of staff who speaks for you. */
  function say(m, talk, optionId, by) {
    const { step } = talk;
    const o = step && step.options.find(x => x.id === optionId);
    if (!o) return null;
    (o.orders || []).forEach(([name, ...args]) => m[name](...args));
    const reactions = reactionsTo(m, talk, step, o);
    if (by) reactions.forEach(r => { if (r.delta > 1) r.delta = Math.max(1, Math.round(r.delta * STAFF_WEIGHT)); r.mood = moodOf(r.delta); });
    reactions.forEach(r => { talk.given[r.playerId] = (talk.given[r.playerId] || 0) + r.delta; });
    // Words that miss the moment do not make anyone run harder.
    const effect = o.effect && o.right > -0.2 ? o.effect : NONE;
    const weight = (o.stale ? 0.4 : 1) * (by ? STAFF_WEIGHT : 1);
    ['effort', 'calm'].forEach(k => { talk.feel[k] = Math.max(talk.feel[k], effect[k] * weight); });
    const seconds = talk.feel.effort || talk.feel.calm ? SECONDS[talk.moment] : 0;
    m.lift(reactions.map(r => [r.playerId, r.delta]), { ...talk.feel, seconds }, !!o.single);
    if (step.id === 'plan' && o.right > 0.5) {
      // A plan that makes sense to them is a lesson too.
      talk.facts.squad.forEach(p => { (m.taught[p.id] = m.taught[p.id] || { vision: 0, topics: [] }).vision += 0.3; });
    }
    m.decisions.push({ q: m.q, clock: m.clockText(), margin: m.margin(m.userSide), type: 'talk', detail: { type: `${talk.moment}-${o.id}` }, auto: !!by });
    m.talks.push({ moment: talk.moment, step: step.id, id: o.id.split('-')[0], ...(o.next && { next: o.next }), ...(talk.moment === 'pre' && o.single && { lead: o.single.id }) });
    const him = o.single && reactions.find(r => r.playerId === o.single.id);
    const [, tone, verdict] = VERDICTS.find(([from]) => (him ? him.delta / 4 : avg(reactions.map(r => r.delta)) / 3) >= from);
    talk.said = { label: o.label, tone, verdict: him ? `${him.last}: ${him.mood.toLowerCase()}.` : verdict, reactions: him ? [] : reactions, single: o.single || null };
    talk.at++;
    talk.step = stepOf(talk);
    return talk.said;
  }

  Object.assign(GM.match, { openTalk, sayInTalk: say, staffLine, staffAnswer, cycleSpeechOptions });
})(window.GM = window.GM || {});
