(function (GM) {
  'use strict';

  GM.data = GM.data || {};

  const ANSWERS = ['confident', 'calm', 'accountable', 'demanding', 'evasive'];

  const ANSWER_LABELS = {
    confident: 'Confident',
    calm: 'Calm',
    accountable: 'Take responsibility',
    demanding: 'Demand more',
    evasive: 'No comment'
  };

  const NO_COMMENT = 'I will keep that one in the building.';

  // Each topic: q is the question and also holds other ways to ask it, a holds one line per answer. {names} are filled in from the context.
  const TOPICS = {
    result_win: {
      q: '{score} tonight. What made the difference?',
      a: { confident: 'We are better than people think, and tonight you saw it.', calm: 'We stuck to the plan. One win, back to work.', accountable: 'Credit the players. The staff still left points out there.', demanding: 'We won and we were sloppy. That will not hold up in the spring.' }
    },
    result_loss: {
      q: '{score} tonight. Where did it get away from you?',
      a: { confident: 'I would play that game again tomorrow and back us to win it.', calm: 'It is one night in a long season. We will look at the film.', accountable: 'That one is on me. I did not put them in the right spots.', demanding: 'Some people in that room need to look at their effort.' }
    },
    streak_win: {
      q: 'That is {streak} in a row. Is this team a contender?',
      also: ['Winners of {streak} straight. What has clicked?', '{streak} in a row now. Who beats you when you play like this?'],
      a: { confident: 'Yes. Put it on the front page.', calm: 'Ask me in April. We take them one at a time.', accountable: 'The players built this. My job is not to get in the way.', demanding: 'Streaks end when you start reading about them. We have to be sharper.' }
    },
    streak_loss: {
      q: '{streak} straight losses. Are you worried about your job?',
      also: ['{streak} losses in a row. What is the first thing you change?', 'Where does the next win come from after {streak} straight losses?'],
      a: { confident: 'No. We are close, and I will be here when it turns.', calm: 'Every season has a stretch like this. We stay steady.', accountable: 'I built this roster, so I own this run.', demanding: 'Nobody in that room should feel comfortable, me included.' }
    },
    star_form: {
      q: '{player} has been outstanding. How good can this get?',
      also: ['{player} looks like a different player lately. What changed?', 'How do you keep {player} playing at this level?'],
      a: { confident: 'There is no ceiling. That is an All-Star.', calm: 'Good players have good spells. We keep the workload sensible.', accountable: 'We owe {player} a better team around that form.', demanding: 'I want the same standard on defence, every night.' }
    },
    star_slump: {
      q: '{player} looks short of confidence. Is the starting spot safe?',
      also: ['It has been a hard stretch for {player}. What do you tell a player in that spot?'],
      a: { confident: 'I would not swap {player} for anyone. It will come.', calm: 'Form comes and goes. We will be patient.', accountable: 'We have not made it easy for {player}. That is on the staff.', demanding: 'Nobody has a guaranteed spot. {player} knows that.' }
    },
    injury: {
      q: 'You have {injuries} out injured. How do you get through it?',
      also: ['{injuries} players in street clothes tonight. Who has to step up?'],
      a: { confident: 'Next one up. We have the depth to win anyway.', calm: 'We follow the medical advice and rush nobody.', accountable: 'We have to look at our workload. That is our responsibility.', demanding: 'It is a chance for somebody. I expect them to take it.' }
    },
    chemistry_low: {
      q: 'There is talk of an unhappy locker room. Is there a problem?',
      also: ['We hear that not everyone in there gets along. How do you handle that?'],
      a: { confident: 'None at all. That group is tight.', calm: 'Honest teams have honest conversations. That is all it is.', accountable: 'I need to listen better, and I am going to.', demanding: 'Anyone unhappy can come and see me. The door is open both ways.' }
    },
    promise: {
      q: 'You told supporters: "{promise}". Will you deliver?',
      also: ['You promised the fans: "{promise}". How is that going?'],
      a: { confident: 'I said it because I meant it. It will happen.', calm: 'We are on the path. I will not put a date on it.', accountable: 'Judge me on it. That is why I said it publicly.', demanding: 'It takes everyone in this club to get there, not one person.' }
    },
    board: {
      q: 'How much patience does the ownership have left?',
      also: ['Have you spoken to the ownership about your future?'],
      a: { confident: 'They hired me to win here and I will.', calm: 'We talk every week. It is a good working relationship.', accountable: 'They are right to expect more, and so do I.', demanding: 'If we want to compete, we all need to back it, upstairs too.' }
    },
    money: {
      q: 'You are ${overspend}M over the wage budget. Is that sustainable?',
      a: { confident: 'Winning pays for itself.', calm: 'We have a plan to bring it down in stages.', accountable: 'I signed those deals. I will fix it.', demanding: 'I need players to play up to their contracts.' }
    },
    deadline: {
      q: 'The deadline is close. Will you make a move?',
      also: ['Your phone must be busy this week. Is this roster finished?'],
      a: { confident: 'We will be aggressive. This group deserves help.', calm: 'We will listen, and we are happy with who we have.', accountable: 'If the roster has holes, it is my job to fill them.', demanding: 'Some players have a few weeks to show me they belong.' }
    },
    draft: {
      q: 'Scouts call this a "{grade}". How much do you like {prospect}?',
      a: { confident: 'I love that kid. You are looking at a future star.', calm: 'We have a long list and we will trust our work.', accountable: 'We have missed on picks before. We have learned from it.', demanding: 'Talent is one thing. I want to see who works.' }
    },
    youth: {
      q: '{player} is only {age}. Is it time for a bigger role?',
      also: ['{player} is {age} and learning on the job. What do you see that we do not?'],
      a: { confident: 'Yes. Give {player} the ball and watch.', calm: 'There is no rush. We bring young players on properly.', accountable: 'I should have found those minutes earlier.', demanding: 'Minutes are earned in practice. The offer is there.' }
    },
    outlook: {
      q: 'You are {record}. What should supporters expect from here?',
      also: ['Your record is {record}. Is that a fair picture of this team?'],
      a: { confident: 'Expect a deep run. I would not be here otherwise.', calm: 'Steady progress and a team that competes.', accountable: 'More than we have shown them so far.', demanding: 'A harder team to play against. I am asking for that every day.' }
    }
  };

  const FOLLOW_UPS = {
    habit: {
      q: 'We hear that answer from you a lot. What would you say to someone who has stopped believing it?',
      a: { confident: 'Come to the next game and I will change their mind.', calm: 'I would say it again, because it is true.', accountable: 'Fair point. Talk is cheap and we have to show it.', demanding: 'I would tell them to look at the work, not the words.' }
    },
    contradiction: {
      q: 'Earlier this season, on the same subject, you said: "{past}" What changed?',
      a: { confident: 'Nothing. I still believe it.', calm: 'Seasons move. We adjust.', accountable: 'I got that one wrong.', demanding: 'What changed is that I expected more from people.' }
    }
  };

  const JOURNALIST_STYLES = {
    friendly: { label: 'Supportive', bite: 0.7, followUp: 0.15 },
    analyst: { label: 'Analytical', bite: 0.9, followUp: 0.35 },
    probing: { label: 'Probing', bite: 1.15, followUp: 0.6 },
    tabloid: { label: 'Sensational', bite: 1.4, followUp: 0.45 }
  };

  // What each kind of reporter likes to hear, in points of how they see you.
  const TASTE = {
    friendly: { confident: 2, calm: 2, accountable: 2, demanding: -1, evasive: -3 },
    analyst: { confident: -1, calm: 2, accountable: 3, demanding: 0, evasive: -4 },
    probing: { confident: 0, calm: -1, accountable: 3, demanding: 2, evasive: -6 },
    tabloid: { confident: 3, calm: -2, accountable: 0, demanding: 4, evasive: -4 }
  };

  // Columns by reporters with an opinion of you: a friend or an enemy, with the club up or down. [headline, first line].
  const COLUMNS = {
    friendUp: [
      ['{you} is getting this right', '{record}, and it is no accident.'],
      ['Give {you} some credit', 'Straight answers, a clear plan, {record}. More of this, please.']
    ],
    friendDown: [
      ['Give {you} time', '{record} looks bad. The work behind it does not.'],
      ['Do not blame {you} for all of this', 'I have been in that press room. This club knows what is wrong at {record}.']
    ],
    enemyUp: [
      ['{record}, and still no answers', '{you} wins games and treats questions as an insult.'],
      ['Winning hides a lot at {club}', '{record} looks fine today. Ask {you} about tomorrow and see what you get.']
    ],
    enemyDown: [
      ['How long does {you} get?', '{record}. The excuses are getting longer than the highlights.'],
      ['{club} deserve better than this', '{you} had every chance to explain {record}. We are still waiting.']
    ]
  };

  const OUTLETS = [
    { outlet: '{city} Courier', style: 'friendly' },
    { outlet: 'Hardwood Analytics', style: 'analyst' },
    { outlet: 'The Sixth Man Report', style: 'probing' },
    { outlet: 'Buzzer Beat Daily', style: 'tabloid' }
  ];

  Object.assign(GM.data, {
    PRESS: { ANSWERS, ANSWER_LABELS, NO_COMMENT, TOPICS, FOLLOW_UPS, JOURNALIST_STYLES, TASTE, COLUMNS, OUTLETS }
  });
})(window.GM = window.GM || {});
