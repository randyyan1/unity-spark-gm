(function (GM) {
  'use strict';

  GM.data = GM.data || {};

  // Questions built from what actually happened. Each topic has several ways of asking, and the
  // reporter's style picks the sharper or softer one. `family` is the older topic the learning
  // network files it under, so a career's learned answer habits carry over.
  const TOPICS = {
    homecoming: {
      family: 'star_form',
      q: {
        soft: ['{player} grew up in {town}. What does tonight mean in your locker room?', '{player} is going home tonight. Have you talked about it?'],
        sharp: ['{player} has half of {town} asking for tickets. Is that a distraction?']
      },
      a: {
        confident: '{player} will love it. I expect a big night.',
        calm: 'Players handle that in their own way. Our job is to keep the day normal.',
        accountable: 'I will make sure {player} gets time with the family. That part is on us.',
        demanding: 'It is a work trip. {player} knows that.'
      }
    },
    target: {
      family: 'deadline',
      q: {
        soft: ['Your name keeps coming up next to {player}. Is there something in it?', 'We hear you like {player} of {club}. What do you see there?'],
        sharp: ['Is it fair on your own players that you keep talking about {player}?', '{player} plays for {club}. Should you be shopping there?']
      },
      a: {
        confident: '{player} is the kind of player we want here. I will not hide it.',
        calm: 'I respect {player} a lot. I will leave it at that.',
        accountable: 'Knowing who is good is my job, and {player} is very good.',
        demanding: 'I came to talk about my own players. Ask me about them.'
      }
    },
    old_club: {
      family: 'star_form',
      q: {
        soft: ['{player} used to play for {opp}. Does that give you anything extra?'],
        sharp: ['{opp} had {player} and let {player} go. What did they know that you do not?', 'Does {player} have something to prove to {opp} tonight?']
      },
      a: {
        confident: 'Their loss. I would not swap {player} for anyone over there.',
        calm: 'It is a good sign when a player still cares about an old club. We will keep it in the plan.',
        accountable: 'We asked {player} what we should know about them. That helped us prepare.',
        demanding: 'I want five players on the same page tonight, and no personal games.'
      }
    },
    backstory: {
      family: 'youth',
      q: {
        soft: ['{player} {story}. How much of that do you see every day?', 'Not everybody knows that {player} {story}. What does that bring to a team?'],
        sharp: ['{player} {story}. It makes a good story, but does it win games?']
      },
      a: {
        confident: 'It is the reason I trust {player} in the last two minutes.',
        calm: 'Everybody in that room has a road behind them. {player} does not talk about it much.',
        accountable: 'My job is to understand where players come from. With {player} it explains a lot.',
        demanding: 'It got {player} here. It does not get anybody minutes.'
      }
    },
    loss_detail: {
      family: 'result_loss',
      q: {
        soft: ['{opp} beat you {score}. What did you see from the bench?', 'A {margin}-point loss to {opp}. Where did it turn?'],
        sharp: ['{opp} scored {oppPts} on you tonight. Was anybody guarding?', '{margin} points between you and {opp}. Which part of that worries you?']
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
        sharp: ['It was there for you at the end. Do you trust this team to close?', 'Lost by {margin}. Was that last play the right call?']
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
        soft: ['{score} over {opp}. What pleased you most?', 'You beat {opp} by {margin}. What does tonight tell you about this group?'],
        sharp: ['You beat {opp}, but they are {weakRecord}. Does that tell us anything?', '{score}. What did you get away with tonight?']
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
        sharp: ['{margin} points. Were you running up the score on {opp}?']
      },
      a: {
        confident: 'That is what this team looks like when it is locked in.',
        calm: 'Nights like this happen. We will not get carried away.',
        accountable: 'The bench earned those minutes. That is the depth we built.',
        demanding: 'Fine, but I would trade the margin for {wish}.'
      }
    },
    star_line: {
      family: 'star_form',
      q: {
        soft: ['{player} put up {line}. What does that do for the group?', 'We just watched {player} go for {line}. What were you seeing from the bench?'],
        sharp: ['{player} carried you with {line}. What happens on the night that does not come?', '{line} from {player}. Are you asking too much of one player?']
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
        soft: ['{player} finished with {fg}. Is something bothering them?'],
        sharp: ['{player} finished with {fg} tonight. Is the starting spot safe?']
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
        soft: ['You have {opp} tonight. What worries you about them?', '{opp} tonight, {oppRecord} this season. What is the key?'],
        sharp: ['{opp} come in at {oppRecord}. Are you good enough to beat them?', 'Why should anyone expect you to beat {opp} tonight?']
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
        sharp: ['{opp} beat you by {lastMargin} and it was not pretty. Has that been on the board all week?']
      },
      a: {
        confident: 'It has not been forgotten. Watch tonight.',
        calm: 'That was a different night. We have learned from it.',
        accountable: 'We got that game plan wrong. I have looked at it a lot.',
        demanding: 'If that does not fire them up, nothing will.'
      }
    },
    rival_game: {
      family: 'outlook',
      q: {
        soft: ['It is {opp} tonight, a rivalry game. Does it feel different?'],
        sharp: ['Your fans care about {opp} more than anyone. Can you afford to lose this one?', 'Do you and {opp} actually dislike each other?']
      },
      a: {
        confident: 'We want this one more than they do. Tonight we show it.',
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
        soft: ['{seriesNote}. How do you approach the next one?', '{seriesNote}. What is the mood around the team?'],
        sharp: ['{seriesNote}. How much pressure is on this group right now?']
      },
      a: {
        confident: 'We are built for this. We will be there at the end.',
        calm: 'Same preparation, same habits. The occasion will not change us.',
        accountable: 'If we fall short, it will be on me, not them.',
        demanding: 'These games show you who people are. We find out now.'
      }
    },
    missing_player: {
      family: 'injury',
      q: {
        soft: ['How do you replace {player} while they are out?', 'No {player} again tonight. Who takes those minutes?'],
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
    },
    close_win: {
      family: 'result_win',
      q: {
        soft: ['You win it by {margin}. How did you get {opp} at the end?', '{score}. What did you say in the last timeout?'],
        sharp: ['{margin} points in it. Were you good at the end, or lucky?']
      },
      a: {
        confident: 'When it gets tight, I like our people. Tonight you saw why.',
        calm: 'We got one more stop than they did. That is what it comes down to.',
        accountable: 'The players bailed me out. I left us short of ideas late.',
        demanding: 'We should never have been in a one-shot game with {opp}.'
      }
    },
    rout_loss: {
      family: 'result_loss',
      q: {
        soft: ['{opp} won by {margin}. How do you pick a group up after that?'],
        sharp: ['{margin} points. Did they stop playing for you tonight?', '{score}. What do you say to the people who paid to watch that?']
      },
      a: {
        confident: 'It happens to every team once. It will not happen twice.',
        calm: 'It counts as one loss. We will treat it as one loss.',
        accountable: 'That is my plan and my lineup, so that is my loss.',
        demanding: 'We quit on plays tonight. That has nothing to do with talent.'
      }
    },
    comeback: {
      family: 'result_win',
      q: {
        soft: ['You were down {hole} after {when}. When did you feel it turn?'],
        sharp: ['Down {hole} after {when} and you still win. Why does it take that to wake you up?']
      },
      a: {
        confident: 'I never thought we would lose it. Ask them, they will tell you the same.',
        calm: 'We cut it into small pieces. Get it to ten, get it to five, then play.',
        accountable: 'My first plan did not work, so I changed it. The players did the hard part.',
        demanding: 'I am not going to celebrate digging a hole. We start games better than that.'
      }
    },
    collapse: {
      family: 'result_loss',
      q: {
        soft: ['You were up {lead} after {when}. What changed?'],
        sharp: ['A {lead}-point lead after {when}, gone. How does that happen?', 'Up {lead} after {when} and you lose. Who does that fall on?']
      },
      a: {
        confident: 'We were {lead} better than them for most of the night. I will take that team.',
        calm: 'They hit a few, we got tight, and we stopped moving the ball.',
        accountable: 'I was too slow with the timeouts. That run should have been cut off.',
        demanding: 'We thought it was over. I warned them, and they did not listen.'
      }
    },
    threes_night: {
      family: 'outlook',
      q: {
        soft: ['You shot {made} of {tries} from three. How do you look at a number like that?'],
        sharp: ['{made} of {tries} from three. Is this team living and dying by that shot?']
      },
      a: {
        confident: 'Those are our shots. I want them again next time.',
        calm: 'It swings from night to night. I look at who took them and how open they were.',
        accountable: 'I ask them to shoot those, so the number belongs to me.',
        demanding: 'There were shots in there I do not want to see again.'
      }
    },
    glass_night: {
      family: 'outlook',
      q: {
        soft: ['The rebounds finished {ourReb} to {theirReb}. How much did that decide?'],
        sharp: ['{ourReb} rebounds to {theirReb}. Was that size, or was that effort?']
      },
      a: {
        confident: 'We are a good rebounding team over a season. You will see.',
        calm: 'It is five people boxing out, not one big doing it all.',
        accountable: 'We sent people back early on my call. That costs you some.',
        demanding: 'Rebounding is wanting it. I will be saying that again tomorrow.'
      }
    },
    plan_result: {
      family: 'outlook',
      q: {
        soft: ['You ran {ours} into their {theirs}. What did you make of it?'],
        sharp: ['You ran {ours} against {theirs}, and that usually gives you {trouble}. Why stay with it?']
      },
      a: {
        confident: 'Because it is what we do best. They have to deal with us too.',
        calm: 'You pick a plan for a reason, and then you adjust. We adjusted.',
        accountable: 'If the plan was wrong, that is on my desk and nobody else’s.',
        demanding: 'The set does not matter if you jog through it.'
      }
    },
    huddle_words: {
      family: 'chemistry_low',
      q: {
        soft: ['{player} had a long word with you during the game about {about}. Can you share it?'],
        sharp: ['The cameras caught {player} talking to you about {about}. Do your players doubt the plan?']
      },
      a: {
        confident: 'I want players who speak up. That was a good conversation.',
        calm: 'It was a basketball question, and it got a basketball answer.',
        accountable: '{player} saw something I had missed. Good for us.',
        demanding: 'There is a time to ask and a time to run the play. We covered both.'
      }
    },
    stop_star: {
      family: 'outlook',
      q: {
        soft: ['{oppPlayer} is the name on everyone’s lips tonight. What is the plan?', 'How much of your week went into {oppPlayer}?'],
        sharp: ['Do you have anyone who can stay in front of {oppPlayer}?', '{oppPlayer} goes for thirty tonight. Whose fault is that?']
      },
      a: {
        confident: '{oppPlayer} has to guard us as well. I like that trade.',
        calm: 'You take away the easy ones and live with the hard ones.',
        accountable: 'If {oppPlayer} gets loose, blame the coverage, and the coverage is mine.',
        demanding: 'I have asked for a volunteer. I want to see who puts a hand up.'
      }
    },
    plan_matchup: {
      family: 'outlook',
      q: {
        soft: ['{opp} will probably show you {theirs}. How does {ours} work against that?', 'Your {ours} against their {theirs}. {edge} Will you change anything?'],
        sharp: ['Everybody knows you will run {ours}. Is it too easy to prepare for?', 'What do you do tonight if {theirs} takes away {ours}?', 'Is {ours} really the best you can get out of these players?']
      },
      a: {
        confident: 'Knowing it is coming and stopping it are two different things.',
        calm: 'We have a second look ready if they take the first one away.',
        accountable: 'It is my call, and you can hold me to it afterwards.',
        demanding: 'Run it hard and it works against anybody. Run it slow and it works against nobody.'
      }
    },
    missing_them: {
      family: 'injury',
      q: {
        soft: ['{opp} are without {oppPlayer}. How does that change your preparation?'],
        sharp: ['No {oppPlayer} for {opp}. Is there any excuse if you lose this one?']
      },
      a: {
        confident: 'We were ready for {opp} at full strength. We are ready for this.',
        calm: 'Someone else gets those shots, and that someone is a pro too.',
        accountable: 'No excuses either way. If we lose, come and find me.',
        demanding: 'This is when teams get lazy. I do not want to see it.'
      }
    },
    opener: {
      family: 'outlook',
      q: {
        soft: ['Opening night against {opp}. What have you learned about this group since camp?', 'A new season starts tonight. What would be a good year?'],
        sharp: ['No more practice. What have you actually got here?']
      },
      a: {
        confident: 'A team that can beat anybody. I will say it on day one.',
        calm: 'A group that works. The table will tell us the rest in time.',
        accountable: 'I put this roster together. Whatever it turns out to be, that is my name on it.',
        demanding: 'I will know more after tonight. I expect them to be ready.'
      }
    },
    eliminated: {
      family: 'result_loss',
      q: {
        soft: ['The season is over. What do you want to say about this group?'],
        sharp: ['It ends here. Was this season good enough?']
      },
      a: {
        confident: 'We will be back, and we will be better. Nobody in that room is done.',
        calm: 'It hurts tonight. In a week we will see what we built.',
        accountable: 'I did not get them far enough. That is the job, and I missed.',
        demanding: 'It was not good enough, and some things have to change this summer.'
      }
    },
    advanced: {
      family: 'result_win',
      q: {
        soft: ['You are through. What got you past {opp}?'],
        sharp: ['You are through, but it will be harder from here. Are you good enough?']
      },
      a: {
        confident: 'Yes. And I would not want to play us right now.',
        calm: 'We got better as it went on. That is all you can ask.',
        accountable: 'The players found the answers. I just tried not to get in their way.',
        demanding: 'We do not get to enjoy it long. There is film tomorrow.'
      }
    },
    champions: {
      family: 'result_win',
      q: {
        soft: ['You are champions. When did you know?', 'NBA champions. What do you say to the people who believed in this?'],
        sharp: ['You have your ring. Can you do it again?']
      },
      a: {
        confident: 'I knew in camp. I just had to wait for you all to see it.',
        calm: 'I want to sit down for a minute and look at it. Ask me tomorrow.',
        accountable: 'It belongs to the players. I was lucky to stand next to them.',
        demanding: 'We will celebrate properly. Then I want another one.'
      }
    },
    said_result: {
      family: 'outlook',
      q: {
        soft: ['Before the game you told us "{said}". You {outcome}. How does it look to you now?'],
        sharp: ['You said "{said}" today, and then you {regret}. Would you like to change anything?', 'You told this room "{said}". You {outcome}. Were you talking to us or to them?']
      },
      a: {
        confident: 'Not a word. I would say it again tomorrow.',
        calm: 'That was before the game and this is after. Both can be true.',
        accountable: 'You can hold me to it. That is why I say things out loud.',
        demanding: 'It was a message for the players. I will find out who heard it.'
      }
    },
    tired: {
      family: 'injury',
      q: {
        soft: ['The schedule has been heavy. How are the legs?'],
        sharp: ['Your players look worn out. Are you running them into the ground?']
      },
      a: {
        confident: 'They are fine. Watch how we finish tonight.',
        calm: 'We track it every day and we share the minutes around.',
        accountable: 'I have leaned on a few of them too much. I will fix that.',
        demanding: 'It is a long season for everyone. We do not get to be tired.'
      }
    },
    new_face: {
      family: 'deadline',
      q: {
        soft: ['{player} is settling in. What does the trade give you?'],
        sharp: ['You gave up a lot to get {player}. When does it start to pay off?']
      },
      a: {
        confident: '{player} makes us better today and better next year. Easy call.',
        calm: 'New places take a while. I like what I see in practice.',
        accountable: 'I made that trade. Judge me on it at the end of the season.',
        demanding: 'Nobody gets a settling-in period here. We need it now.'
      }
    },
    wants_out: {
      family: 'chemistry_low',
      q: {
        soft: ['There are reports that {player} would like a move. Where does that stand?'],
        sharp: ['{player} wants out. How did it get to this point?']
      },
      a: {
        confident: '{player} is under contract and playing for us. That is the story.',
        calm: 'We have talked, and we will keep talking. Not in here.',
        accountable: 'If a good player wants to leave, I have to ask what we did wrong.',
        demanding: 'You play hard until the day you leave. That is all I ask.'
      }
    }
  };

  // Questions put to the player who sits beside you. The player answers in their own voice.
  const PLAYER_TOPICS = {
    p_home: {
      q: ['{player}, you grew up in {town}. How many tickets did you have to find?', '{player}, what is it like to come back to {town} as a pro?'],
      a: {
        confident: ['This is my city. I plan to remind everybody.', 'I dreamed about this gym. Now I get to win in it.'],
        calm: ['I will see my family after. Before that it is a normal game.', 'It is nice. The rim is the same height, though.'],
        accountable: ['A lot of people here helped me. I want to play the right way for them.', 'My old coach will be watching my defense. So I had better play some.'],
        demanding: ['I did not come home to lose. I told the guys that.', 'They did not all believe in me here. I remember who.'],
        evasive: ['It is one game.', 'I turned my phone off. That is my answer.']
      }
    },
    p_old_club: {
      q: ['{player}, you used to wear the other shirt. Do you circle this one?', '{player}, what does it mean to face {opp} again?'],
      a: {
        confident: ['They know what I can do. I am better now.', 'I like seeing them. I like beating them more.'],
        calm: ['Good people over there. I am happy where I am.', 'It was a different time. No hard feelings.'],
        accountable: ['I learned a lot there. I owe them some of this.', 'I was young there. I did not always make it easy for them.'],
        demanding: ['They let me go. I have not forgotten that.', 'I want this one. Badly.'],
        evasive: ['Next question.', 'That was years ago.']
      }
    },
    // The answer is the player's own story, whatever the tone (GM.story.quote).
    p_story: {
      q: ['{player}, a lot of people do not know your story. What should they know?', '{player}, who were you before all this?'],
      a: { confident: [''], calm: [''], accountable: [''], demanding: [''], evasive: [''] }
    },
    p_big_night: {
      q: ['{player}, {line} tonight. What was working?', '{player}, how did it feel out there tonight?'],
      a: {
        confident: ['Honestly, I felt like nobody could stay in front of me.', 'When I am like that, just give me the ball.'],
        calm: ['I took what the defense gave me. Tomorrow it might be someone else.', 'The guys found me in good spots. That is all it was.'],
        accountable: ['Credit to my teammates. They set screens all night.', 'The coaches put me in great spots. I just finished it.'],
        demanding: ['I missed some easy ones. I want more than that.', 'Good night, but I am not satisfied. We have bigger goals.'],
        evasive: ['It was a good team win. Next question.', 'I do not really look at my numbers.']
      }
    },
    p_bad_night: {
      q: ['{player}, you finished with {fg}. What happened?', '{player}, you looked frustrated out there. Fair?'],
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
      q: ['{player}, your coach said "{said}" about you. Fair?', '{player}, did you hear what was said about you last time?'],
      a: {
        confident: ['I take that as a compliment. I can handle it.', 'Good. I want to be the one carrying it.'],
        calm: ['We talk every day. Nothing in the papers surprises me.', 'That is fine. I just play.'],
        accountable: ['It is fair. I have to earn it every night.', 'They are right. I can give more.'],
        demanding: ['I would rather hear that to my face than in a press room.', 'That stung. I will answer it on the court.'],
        evasive: ['I do not read that stuff.', 'You will have to ask the coach about that.']
      }
    },
    p_matchup: {
      q: ['{player}, you are likely to see {oppPlayer} tonight. How do you handle that?', '{player}, what is the mood going into {opp}?'],
      a: {
        confident: ['I like that matchup. I am looking forward to it.', 'They have to deal with me too.'],
        calm: ['We have a plan and I will stick to it.', 'Respect, but it is one game.'],
        accountable: ['I have to do my job on defense first. The rest follows.', 'It is on me to set the tone early.'],
        demanding: ['I do not want to hear about respect. I want to win it.', 'I want that assignment. Put me on them.'],
        evasive: ['Every game is the same to me.', 'We will see tonight.']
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

  Object.assign(GM.data, {
    PRESS_AGENDA: { TOPICS, PLAYER_TOPICS, PLAYER_TONE_LABELS }
  });
})(window.GM = window.GM || {});
