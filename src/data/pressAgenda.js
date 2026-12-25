(function (GM) {
  'use strict';

  GM.data = GM.data || {};

  // Questions built from what actually happened. Each topic has several ways of asking, and the
  // reporter's style picks the sharper or softer one. `family` is the older topic the learning
  // network files it under, so a career's learned answer habits carry over.
  const TOPICS = {
    loss_detail: {
      family: 'result_loss',
      q: {
        soft: ['{opp} beat you {score}. What did you see from the bench?', 'A {margin}-point loss to {opp}. Where did it turn?'],
        sharp: ['{opp} scored {oppPts} on you tonight. Was anybody guarding?', '{margin} points. Is that the worst you have looked this season?']
      },
      a: {
        confident: 'One bad night against a good team. I would take this group against {opp} again tomorrow.',
        calm: 'We will watch the film, find the three or four things that cost us, and fix them.',
        accountable: 'That one is on me. I did not have them ready for what {opp} threw at us.',
        demanding: 'Some of what I saw tonight is not acceptable, and the players know who I mean.'
      }
    },
    close_loss: {
      family: 'result_loss',
      q: {
        soft: ['You lost by {margin} to {opp}. What happened in the last few possessions?'],
        sharp: ['Another one-possession game slips away. Do you trust this team to close?', 'Lost by {margin}. Was that last play the right call?']
      },
      a: {
        confident: 'We were right there against {opp}. Those games start falling our way soon.',
        calm: 'Two or three possessions. We will look at execution, not effort.',
        accountable: 'The late-game call was mine and it did not work. I own it.',
        demanding: 'Close is not good enough. We need someone to want the ball at the end.'
      }
    },
    win_detail: {
      family: 'result_win',
      q: {
        soft: ['{score} over {opp}. What pleased you most?', '{player} had {line}. Is that the best you have seen?'],
        sharp: ['You beat {opp}, but they were {oppRecord}. Does that tell us anything?', 'Nice win. Can you do that against a real contender?']
      },
      a: {
        confident: 'We beat {opp} and we can beat anybody in this league on our night.',
        calm: 'A good win. The schedule does not care, so we go again.',
        accountable: 'Credit {player} and the group. The staff will clean up the mistakes.',
        demanding: 'We won and we still left plenty out there. I want a full forty-eight.'
      }
    },
    blowout_win: {
      family: 'result_win',
      q: {
        soft: ['A {margin}-point win over {opp}. Did that go exactly to plan?'],
        sharp: ['You ran {opp} out of the building. Were you running up the score?']
      },
      a: {
        confident: 'That is what this team looks like when it is locked in.',
        calm: 'Nights like this happen. We will not get carried away.',
        accountable: 'The bench earned those minutes. That is the depth we built.',
        demanding: 'Fine, but I would trade the margin for a better second quarter.'
      }
    },
    star_line: {
      family: 'star_form',
      q: {
        soft: ['{player} put up {line}. What does that do for the group?'],
        sharp: ['{player} carried you again with {line}. What happens on the night that does not come?']
      },
      a: {
        confident: '{player} is one of the best in the league. Nights like that are normal now.',
        calm: 'Great to see. We need everyone else around {player} as well.',
        accountable: 'We have to build more for {player}. One player cannot do it every night.',
        demanding: 'Great line. I want the same {player} on the defensive end.'
      }
    },
    cold_player: {
      family: 'star_slump',
      q: {
        soft: ['{player} went {fg} from the field. Is something bothering them?'],
        sharp: ['{player} went {fg} tonight and is in a cold run. Is the starting spot safe?']
      },
      a: {
        confident: 'I would not swap {player} for anyone. The shots will fall.',
        calm: 'Shooters have nights like that. We will keep feeding the hot hand and the right shot.',
        accountable: 'We are not getting {player} good looks. That is on the staff.',
        demanding: 'Nobody has a guaranteed spot, {player} included.'
      }
    },
    opp_star: {
      family: 'result_loss',
      q: {
        soft: ['{oppPlayer} scored {oppPts} against you. What was the plan for them?'],
        sharp: ['{oppPlayer} had {oppPts}. Did you ever think about sending a second defender?']
      },
      a: {
        confident: '{oppPlayer} hit tough shots. We can live with that.',
        calm: 'We had a plan for {oppPlayer}. Execution was not good enough.',
        accountable: 'I should have changed the coverage on {oppPlayer} sooner.',
        demanding: 'We let one player beat us. That cannot happen again.'
      }
    },
    sideline_callback: {
      family: 'outlook',
      q: {
        soft: ['At halftime you told us "{said}". Did they respond?'],
        sharp: ['At halftime you said "{said}". Looking at the second half, do you regret that?']
      },
      a: {
        confident: 'They responded. That is why I said it out loud.',
        calm: 'It was one message among many. The group heard it.',
        accountable: 'Maybe it was not the right message. That is on me.',
        demanding: 'I meant it then and I mean it now.'
      }
    },
    your_words: {
      family: 'outlook',
      q: {
        soft: ['{days} days ago you said "{said}". Do you still feel that way?'],
        sharp: ['{days} days ago you told this room "{said}". Since then you are {since}. Was that just talk?']
      },
      a: {
        confident: 'Every word of it. Judge us at the end, not in the middle.',
        calm: 'Seasons move. The direction has not changed.',
        accountable: 'Fair question. We have not backed it up yet.',
        demanding: 'I said it to push them. Some have answered, some have not.'
      }
    },
    next_opp: {
      family: 'outlook',
      q: {
        soft: ['{opp} are next. What worries you about them?', 'You see {opp} next, {oppRecord} this season. What is the key?'],
        sharp: ['{opp} come in at {oppRecord}. Are you good enough to beat them?']
      },
      a: {
        confident: 'We are the better team. We have to show it.',
        calm: 'Respect them, prepare properly, play our game.',
        accountable: 'If we are not ready for {opp}, that is my job to fix.',
        demanding: 'I want to see who wants this one.'
      }
    },
    rematch: {
      family: 'result_loss',
      q: {
        soft: ['Last time {opp} beat you by {lastMargin}. What is different this time?'],
        sharp: ['{opp} embarrassed you by {lastMargin} last time. Has that been on the board all week?']
      },
      a: {
        confident: 'It has not been forgotten. Watch tomorrow.',
        calm: 'That was a different night. We have learned from it.',
        accountable: 'We got that game plan wrong. I have looked at it a lot.',
        demanding: 'If that does not fire them up, nothing will.'
      }
    },
    rival_game: {
      family: 'outlook',
      q: {
        soft: ['It is {opp} next, a division game. Does it feel different?'],
        sharp: ['Your fans care about {opp} more than anyone. Can you afford to lose this one?']
      },
      a: {
        confident: 'We own this division. Tomorrow we remind them.',
        calm: 'It counts as one win. We will not make it bigger than it is.',
        accountable: 'Our fans deserve to win this one. We know it.',
        demanding: 'Anyone who needs motivation for {opp} should not be in the room.'
      }
    },
    playoff_race: {
      family: 'outlook',
      q: {
        soft: ['You sit {seed} with {left} games left. What is the target?'],
        sharp: ['You are {seed} with {left} to play. Is it playoffs or bust?']
      },
      a: {
        confident: 'We will be in the playoffs. Print it.',
        calm: 'Win the next one, and the table takes care of itself.',
        accountable: 'If we miss out, I will take that on the chin.',
        demanding: 'Every game is a final now. I expect them to play like it.'
      }
    },
    playoff_game: {
      family: 'deadline',
      q: {
        soft: ['{seriesNote}. How do you approach the next one?'],
        sharp: ['{seriesNote}. Is this the biggest game of your career?']
      },
      a: {
        confident: 'We are built for this. We will be there at the end.',
        calm: 'Same preparation, same habits. The occasion will not change us.',
        accountable: 'If we fall short, it will be on me, not them.',
        demanding: 'Playoff basketball shows you who people are. We find out now.'
      }
    },
    missing_player: {
      family: 'injury',
      q: {
        soft: ['How do you replace {player} while they are out?'],
        sharp: ['Without {player} you look ordinary. What is the plan?']
      },
      a: {
        confident: 'Next one up. We have the depth.',
        calm: 'We follow the medical team and rush nobody.',
        accountable: 'We have to look at how we managed {player}\'s minutes.',
        demanding: 'It is a chance for somebody. I want to see who takes it.'
      }
    },
    expiring: {
      family: 'deadline',
      q: {
        soft: ['{player} is in the last year of the deal. Will you get it done?'],
        sharp: ['{player} can walk this summer. Are you about to lose them for nothing?']
      },
      a: {
        confident: '{player} wants to be here and we want {player} here. It will happen.',
        calm: 'Those talks stay private. The relationship is good.',
        accountable: 'If we lose {player}, that is on the front office. On me.',
        demanding: '{player} knows what it takes to earn the next deal.'
      }
    }
  };

  // Questions put to the player who sits beside you. The player answers in their own voice.
  const PLAYER_TOPICS = {
    p_big_night: {
      q: ['{player}, {line} tonight. What was working?', '{player}, was that the best you have felt all season?'],
      a: {
        confident: ['Honestly, I felt like nobody could stay in front of me.', 'When I am like that, just give me the ball.'],
        calm: ['I took what the defense gave me. Tomorrow it might be someone else.', 'The guys found me in good spots. That is all it was.'],
        accountable: ['Credit to my teammates. They set screens all night.', 'The coaches put me in great spots. I just finished it.'],
        demanding: ['I missed some easy ones. I want more than that.', 'Good night, but I am not satisfied. We have bigger goals.'],
        evasive: ['It was a good team win. Next question.', 'I do not really look at my numbers.']
      }
    },
    p_bad_night: {
      q: ['{player}, {fg} from the field. What happened?', '{player}, you looked frustrated out there. Fair?'],
      a: {
        confident: ['Next game I hit those. Shooters shoot.', 'I am not worried. I will be fine.'],
        calm: ['Some nights it does not fall. I will get my work in tomorrow.', 'Just one of those games. I will watch the film.'],
        accountable: ['That is on me. I let the team down tonight.', 'I have to be better. Simple as that.'],
        demanding: ['I need the ball in better spots. We all saw it.', 'It is hard to find a rhythm when you do not know your minutes.'],
        evasive: ['I am not going to get into it.', 'Ask me about the team.']
      }
    },
    p_after_loss: {
      q: ['{player}, what was said in the locker room after that?', '{player}, how does the group bounce back from this?'],
      a: {
        confident: ['We are still a good team. Everyone in there believes it.', 'Nobody is panicking. We will be fine.'],
        calm: ['We talked it through. We know what to fix.', 'Quiet room. Everybody knows we can play better.'],
        accountable: ['The leaders have to set the tone, and that starts with me.', 'We owe the fans a better effort. Me first.'],
        demanding: ['Some guys need to look in the mirror. I will leave it at that.', 'Effort is not a skill. We did not bring it tonight.'],
        evasive: ['What is said in the room stays in the room.', 'Not going to share that.']
      }
    },
    p_coach_said: {
      q: ['{player}, your GM said "{said}" about you. Fair?', '{player}, did you hear what was said about you last time?'],
      a: {
        confident: ['I take that as a compliment. I can handle it.', 'Good. I want to be the one carrying it.'],
        calm: ['We talk every day. Nothing in the papers surprises me.', 'That is fine. I just play.'],
        accountable: ['It is fair. I have to earn it every night.', 'They are right. I can give more.'],
        demanding: ['I would rather hear that to my face than in a press room.', 'That stung. I will answer it on the court.'],
        evasive: ['I do not read that stuff.', 'You will have to ask the GM about that.']
      }
    },
    p_matchup: {
      q: ['{player}, you are likely to see {oppPlayer} tomorrow. How do you handle that?', '{player}, what is the mood going into {opp}?'],
      a: {
        confident: ['I like that matchup. I am looking forward to it.', 'They have to deal with me too.'],
        calm: ['We have a plan and I will stick to it.', 'Respect, but it is one game.'],
        accountable: ['I did not do my job last time. Tomorrow I have to.', 'It is on me to set the tone early.'],
        demanding: ['We owe them one. Everybody knows it.', 'I want that assignment. Put me on them.'],
        evasive: ['Every game is the same to me.', 'We will see tomorrow.']
      }
    },
    p_contract: {
      q: ['{player}, your deal is up this summer. Do you want to stay?'],
      a: {
        confident: ['I know what I am worth. We will see.', 'I am going to have options, and that is a good thing.'],
        calm: ['My agent handles that. I am focused on the season.', 'I am not thinking about it right now.'],
        accountable: ['I love this city. I want to finish what we started.', 'This is home. I hope we get it done.'],
        demanding: ['I want to win. I need to see that we are serious about it.', 'It depends on whether we are going for it.'],
        evasive: ['No comment on that.', 'Not today.']
      }
    }
  };

  const PLAYER_TONE_LABELS = {
    confident: 'Confident',
    calm: 'Level-headed',
    accountable: 'Owns it',
    demanding: 'Fiery',
    evasive: 'Deflects'
  };

  // Courtside questions during and right after the game. Short, live, three answers.
  const SIDELINE = {
    half_down: {
      q: ['Down {margin} at the half. What are you telling them?', '{opp} are on top by {margin}. What has to change?'],
      a: { calm: 'Small adjustments. We are getting the shots we want.', confident: 'We are fine. This is a forty-eight minute game.', demanding: 'We have been soft. That changes right now.' }
    },
    half_up: {
      q: ['Up {margin} at the half. What has worked?', 'You lead {opp} by {margin}. How do you keep it going?'],
      a: { calm: 'Stick to it. They will make a run.', confident: 'We are the better team tonight and it shows.', demanding: 'It should be more. We let them hang around.' }
    },
    half_close: {
      q: ['A {margin}-point game at the half. What decides it?', 'Tight at the break. Who needs to step up?'],
      a: { calm: 'Rebounds and turnovers. Win those and we win.', confident: 'Our best players will take over. Watch.', demanding: 'Somebody has to want it more. I am waiting.' }
    },
    half_hot: {
      q: ['{player} has {pts} at the half. Do you ride that?', 'What has {player} been seeing out there?'],
      a: { calm: 'We keep the ball moving. If it finds {player}, great.', confident: '{player} gets the ball until they miss.', demanding: 'Great, but {player} has to defend too.' }
    },
    half_fouls: {
      q: ['{player} has {fouls} fouls. How do you manage that?'],
      a: { calm: 'We will pick the moments. The bench is ready.', confident: '{player} is smart. They will play through it.', demanding: '{player} knows better. Those were lazy fouls.' }
    },
    final_win: {
      q: ['Great win over {opp}! What did you say to them at the end?', 'You close it out {score}. How does that feel?'],
      a: { calm: 'Good win. On to the next one.', confident: 'That is the team I know we are.', demanding: 'Enjoy it tonight. Tomorrow we fix the mistakes.' }
    },
    final_loss: {
      q: ['A tough one against {opp}. First thoughts?', '{score}. What went wrong?'],
      a: { calm: 'Not our night. We will look at it calmly.', confident: 'We will bounce back. Nobody is panicking.', demanding: 'Not good enough. Everyone, me included.' }
    }
  };

  const SIDELINE_LABELS = { calm: 'Keep it calm', confident: 'Back the team', demanding: 'Call them out' };

  Object.assign(GM.data, {
    PRESS_AGENDA: { TOPICS, PLAYER_TOPICS, PLAYER_TONE_LABELS, SIDELINE, SIDELINE_LABELS }
  });
})(window.GM = window.GM || {});
