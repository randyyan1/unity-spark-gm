(function (GM) {
  'use strict';

  GM.data = GM.data || {};

  const FAN_ACCOUNTS = [
    { author: '{city} Hoops Pod', handle: '@{short}HoopsPod' },
    { author: 'Section 114', handle: '@section114' },
    { author: '{nick} Film Room', handle: '@{short}film' },
    { author: 'Upper Deck Dana', handle: '@upperdeckdana' },
    { author: 'Box Score Ben', handle: '@boxscoreben' },
    { author: '{nick} Nation', handle: '@{short}nation' }
  ];

  // Fan posts by how the season is going. A post only appears when every name in its brackets is known.
  const FAN_POSTS = {
    flying: [
      '{record}. I keep checking the standings just to look at them.',
      '{streak} straight wins. Nobody wake us up.',
      'Told everyone in October that this {nick} team was for real. {record} says hi.',
      'The building was shaking tonight. {star} is must-see right now.',
      'Name a better duo than {star} and {second}. I will wait.',
      'At {record} I am allowed to say the word "title" out loud, right?',
      'The bench is winning us games. That is what a real contender looks like.',
      'The {opp} had no answer for {star}. Nobody does this month.'
    ],
    steady: [
      '{record}. Good nights, bad nights, no idea what this team is yet.',
      'One more shooter and I believe in this group.',
      'We beat good teams and then play down to everyone else. Classic {nick}.',
      '{star} needs help late in games. Somebody else has to want the ball.',
      'More minutes for {kid}, please. The future is right there on the bench.',
      'Solid effort against the {opp}. Would love to see that every night.',
      'Can we talk about how good {second} has been without any headlines?',
      'Deadline question: is this roster one move away or two?'
    ],
    falling: [
      '{record}. I love this team and this team does not love me back.',
      '{streak} losses in a row. The effort is there for about a quarter and a half.',
      'What is the plan here? Honest question for the {nick} front office.',
      'If we are losing anyway, play {kid} 30 minutes and let us dream.',
      '{star} deserves better than this.',
      'That game against the {opp} was hard to watch. I watched all of it, obviously.',
      'Already reading mock drafts. Do not judge me.',
      'Somebody has to say something in that locker room.'
    ],
    // These look ahead to the next game. {next} is the opponent.
    favoured: [
      'The {next} are next. If we play our game, we win that one.',
      'Looked at the {next} at {nextRecord}. We should take care of business.',
      'Expecting a comfortable night against the {next}. Get {kid} some minutes.',
      'No excuses against the {next}. That is a game good teams win.'
    ],
    tossup: [
      'The {next} next, and I honestly have no idea who wins that.',
      'Feels like the {next} game comes down to {star} in the last two minutes.',
      'The {next} are {nextRecord}. Coin flip. I am already nervous.',
      'Whoever wins the boards wins the {next} game. Book it.'
    ],
    underdog: [
      'The {next} are next. Not feeling great about it.',
      '{star} will need a huge night if we are going to beat the {next}.',
      'Nobody is picking us against the {next}. Good. Shock everyone.',
      'If we are still in it against the {next} after three quarters, I will take that.'
    ]
  };

  Object.assign(GM.data, { FAN_ACCOUNTS, FAN_POSTS });
})(window.GM = window.GM || {});
