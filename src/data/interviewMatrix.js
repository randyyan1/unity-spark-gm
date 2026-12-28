(function (GM) {
  'use strict';

  GM.data = GM.data || {};

  /**
   * The interview matrix. Rows are things that can be true about your club right now (src/core/interviewContext.js reads
   * them out of the save, or out of the match being played). Columns are the moments you are interviewed. A cell is
   * [how much that moment cares, which question it becomes]. A row without a cell never comes up there.
   *
   * Sit-down questions live in PRESS_AGENDA.TOPICS (five answers), television ones in TV below (three answers).
   */
  const SLOTS = {
    pressPre: { label: 'Pregame interview', short: 'Before', tv: false, questions: 3 },
    tvPre: { label: 'On air before the tip', short: 'TV, pregame', tv: true, questions: 2 },
    tvHalf: { label: 'On air at halftime', short: 'TV, half', tv: true, questions: 1 },
    tvPost: { label: 'On air after the buzzer', short: 'TV, postgame', tv: true, questions: 2 },
    pressPost: { label: 'Postgame press conference', short: 'After', tv: false, questions: 3 }
  };

  // `theme` keeps one interview from asking the same thing twice in other words. `rest` is how many interviews a subject
  // is left alone after it came up (3 unless it says so).
  const ROWS = [
    // ---- tonight's game, once it has been played
    { id: 'close_win', rest: 0, label: 'A close win', theme: 'result', cells: { tvPost: [10, 'tv_close_win'], pressPost: [9, 'close_win'] } },
    { id: 'win', rest: 0, label: 'The win', theme: 'result', cells: { tvPost: [9, 'tv_win'], pressPost: [8, 'win_detail'] } },
    { id: 'big_win', rest: 0, label: 'A big win', theme: 'result', cells: { tvPost: [9, 'tv_blowout_win'], pressPost: [8, 'blowout_win'] } },
    { id: 'close_loss', rest: 0, label: 'A close loss', theme: 'result', cells: { tvPost: [10, 'tv_close_loss'], pressPost: [10, 'close_loss'] } },
    { id: 'loss', rest: 0, label: 'The loss', theme: 'result', cells: { tvPost: [9, 'tv_loss'], pressPost: [10, 'loss_detail'] } },
    { id: 'big_loss', rest: 0, label: 'A heavy loss', theme: 'result', cells: { tvPost: [9, 'tv_blowout_loss'], pressPost: [10, 'rout_loss'] } },
    { id: 'comeback', rest: 0, label: 'The comeback', theme: 'swing', cells: { tvPost: [10, 'tv_comeback'], pressPost: [9, 'comeback'] } },
    { id: 'collapse', rest: 0, label: 'The lead that got away', theme: 'swing', cells: { tvPost: [9, 'tv_collapse'], pressPost: [10, 'collapse'] } },
    { id: 'star_night', rest: 2, label: 'Your best player’s night', theme: 'star', cells: { tvPost: [8, 'tv_star_night'], pressPost: [7, 'star_line'] } },
    { id: 'cold_night', label: 'A starter who went cold', theme: 'cold', cells: { pressPost: [7, 'cold_player'] } },
    { id: 'opp_star_night', rest: 2, label: 'Their best player’s night', theme: 'oppstar', cells: { tvPost: [5, 'tv_opp_star_night'], pressPost: [7, 'opp_star'] } },
    { id: 'threes', rest: 4, label: 'Shooting from three', theme: 'shooting', cells: { tvHalf: [6, 'tv_half_threes'], pressPost: [5, 'threes_night'] } },
    { id: 'glass', rest: 5, label: 'The rebounds', theme: 'glass', cells: { tvHalf: [5, 'tv_half_glass'], pressPost: [4, 'glass_night'] } },
    { id: 'plan_result', rest: 4, label: 'How your game plan went', theme: 'plan', cells: { tvPost: [5, 'tv_plan_result'], pressPost: [6, 'plan_result'] } },
    { id: 'huddle', label: 'What you told a player', theme: 'huddle', cells: { tvPost: [6, 'tv_huddle'], pressPost: [6, 'huddle_words'] } },

    // ---- the game while it is being played
    { id: 'half_down', rest: 0, label: 'Trailing at the half', theme: 'result', cells: { tvHalf: [9, 'half_down'] } },
    { id: 'half_up', rest: 0, label: 'Leading at the half', theme: 'result', cells: { tvHalf: [8, 'half_up'] } },
    { id: 'half_close', rest: 0, label: 'Level at the half', theme: 'result', cells: { tvHalf: [8, 'half_close'] } },
    { id: 'half_hot', rest: 0, label: 'A hot hand', theme: 'star', cells: { tvHalf: [9, 'half_hot'] } },
    { id: 'half_fouls', rest: 0, label: 'Foul trouble', theme: 'fouls', cells: { tvHalf: [10, 'half_fouls'] } },
    { id: 'half_opp_hot', rest: 0, label: 'Their hot hand', theme: 'oppstar', cells: { tvHalf: [8, 'tv_half_opp_hot'] } },

    // ---- the game that is coming
    { id: 'next_game', label: 'The next opponent', theme: 'opponent', cells: { pressPre: [6, 'next_opp'], tvPre: [5, 'tv_next'] } },
    { id: 'opp_star', label: 'Stopping their best player', theme: 'oppstar', cells: { pressPre: [6, 'stop_star'], tvPre: [8, 'tv_opp_star'] } },
    { id: 'plan', label: 'Your game plan against theirs', theme: 'plan', cells: { pressPre: [6, 'plan_matchup'], tvPre: [8, 'tv_plan'] } },
    { id: 'rival', label: 'A division rival', theme: 'opponent', cells: { pressPre: [8, 'rival_game'], tvPre: [8, 'tv_rival'] } },
    { id: 'rematch', label: 'The last time you met', theme: 'opponent', cells: { pressPre: [9, 'rematch'], tvPre: [8, 'tv_rematch'] } },
    { id: 'missing_them', label: 'Who they are missing', theme: 'missing', cells: { pressPre: [5, 'missing_them'], tvPre: [6, 'tv_missing_them'] } },
    { id: 'opener', rest: 0, label: 'Opening night', theme: 'stage', cells: { pressPre: [10, 'opener'], tvPre: [10, 'tv_opener'] } },
    { id: 'building', rest: 4, label: 'The building tonight', theme: 'stage', cells: { tvPre: [4, 'tv_building'] } },
    { id: 'stakes', rest: 0, label: 'The playoff series', theme: 'stage', cells: { pressPre: [10, 'playoff_game'], tvPre: [10, 'tv_stakes'], tvPost: [9, 'tv_series'], pressPost: [9, 'playoff_game'] } },
    { id: 'eliminated', rest: 0, label: 'The end of your season', theme: 'stage', cells: { tvPost: [10, 'tv_eliminated'], pressPost: [10, 'eliminated'] } },
    { id: 'champions', rest: 0, label: 'The title', theme: 'stage', cells: { tvPost: [10, 'tv_champions'], pressPost: [10, 'champions'] } },
    { id: 'advanced', rest: 0, label: 'Going through', theme: 'stage', cells: { tvPost: [10, 'tv_advanced'], pressPost: [10, 'advanced'] } },

    // ---- where a player comes from (src/core/story.js)
    { id: 'homecoming', rest: 6, label: 'A player going home', theme: 'past', cells: { pressPre: [8, 'homecoming'], tvPre: [8, 'tv_homecoming'] } },
    { id: 'old_club', rest: 6, label: 'A player against a former club', theme: 'past', cells: { pressPre: [7, 'old_club'], tvPre: [7, 'tv_old_club'] } },
    { id: 'past', rest: 10, label: 'A player’s backstory', theme: 'past', cells: { pressPre: [6, 'backstory'], tvPre: [5, 'tv_backstory'] } },

    // ---- your own words
    { id: 'said_today', rest: 4, label: 'What you said before the game', theme: 'words', cells: { tvPre: [8, 'tv_said_today'], tvHalf: [5, 'tv_half_said'], tvPost: [7, 'tv_said_result'], pressPost: [9, 'said_result'] } },
    { id: 'said_half', rest: 0, label: 'What you said at halftime', theme: 'words', cells: { tvPost: [7, 'tv_said_half'], pressPost: [7, 'sideline_callback'] } },
    { id: 'said_before', rest: 0, label: 'Something you said weeks ago', theme: 'words', cells: { pressPre: [8, 'your_words'], pressPost: [7, 'your_words'] } },

    // ---- the season around it
    { id: 'winning_run', rest: 4, label: 'The winning run', theme: 'run', cells: { pressPre: [7, 'streak_win'], tvPre: [7, 'tv_streak_win'], tvPost: [7, 'tv_streak_win_after'], pressPost: [6, 'streak_win'] } },
    { id: 'losing_run', rest: 4, label: 'The losing run', theme: 'run', cells: { pressPre: [8, 'streak_loss'], tvPre: [7, 'tv_streak_loss'], tvPost: [7, 'tv_streak_loss_after'], pressPost: [9, 'streak_loss'] } },
    { id: 'race', rest: 5, label: 'The playoff race', theme: 'stage', cells: { pressPre: [8, 'playoff_race'], tvPre: [6, 'tv_race'], pressPost: [6, 'playoff_race'] } },
    { id: 'missing_us', rest: 6, label: 'Who you are missing', theme: 'missing', cells: { pressPre: [8, 'missing_player'], tvPre: [8, 'tv_missing_us'], pressPost: [5, 'missing_player'] } },
    { id: 'injuries', rest: 7, label: 'The injury list', theme: 'missing', cells: { pressPre: [6, 'injury'], pressPost: [4, 'injury'] } },
    { id: 'tired', rest: 9, label: 'Tired legs', theme: 'fitness', cells: { pressPre: [5, 'tired'], tvPre: [5, 'tv_tired'] } },
    { id: 'in_form', rest: 7, label: 'A player in form', theme: 'star', cells: { pressPre: [6, 'star_form'], tvPre: [6, 'tv_star_form'], pressPost: [3, 'star_form'] } },
    { id: 'slump', rest: 6, label: 'A player in a slump', theme: 'cold', cells: { pressPre: [6, 'star_slump'], tvPre: [4, 'tv_slump'], pressPost: [4, 'star_slump'] } },
    { id: 'kid', rest: 9, label: 'A young player', theme: 'youth', cells: { pressPre: [4, 'youth'], tvPre: [4, 'tv_kid'], pressPost: [3, 'youth'] } },
    { id: 'new_face', rest: 6, label: 'The trade you made', theme: 'market', cells: { pressPre: [9, 'new_face'], tvPre: [7, 'tv_new_face'], pressPost: [5, 'new_face'] } },
    { id: 'wants_out', rest: 5, label: 'A player who wants out', theme: 'market', cells: { pressPre: [9, 'wants_out'], tvPre: [3, 'tv_wants_out'], pressPost: [8, 'wants_out'] } },
    { id: 'target', rest: 4, label: 'A player you are after', theme: 'market', cells: { pressPre: [8, 'target'], pressPost: [5, 'target'] } },
    { id: 'expiring', rest: 12, label: 'A deal running out', theme: 'market', cells: { pressPre: [5, 'expiring'], pressPost: [4, 'expiring'] } },
    { id: 'deadline', rest: 2, label: 'The trade deadline', theme: 'market', cells: { pressPre: [10, 'deadline'], pressPost: [4, 'deadline'] } },
    { id: 'draft', rest: 8, label: 'The draft class', theme: 'draft', cells: { pressPre: [4, 'draft'], pressPost: [2, 'draft'] } },
    { id: 'locker_room', rest: 6, label: 'The mood in the locker room', theme: 'room', cells: { pressPre: [7, 'chemistry_low'], pressPost: [8, 'chemistry_low'] } },
    { id: 'board', rest: 6, label: 'Your job security', theme: 'job', cells: { pressPre: [7, 'board'], pressPost: [8, 'board'] } },
    { id: 'promise', rest: 12, label: 'A promise you made', theme: 'words', cells: { pressPre: [4, 'promise'], pressPost: [3, 'promise'] } },
    { id: 'money', rest: 12, label: 'The wage bill', theme: 'money', cells: { pressPre: [4, 'money'], pressPost: [3, 'money'] } },
    { id: 'record', rest: 5, label: 'Your record so far', theme: 'record', cells: { pressPre: [3, 'outlook'], pressPost: [3, 'outlook'] } }
  ];

  const TV_LABELS = { calm: 'Keep it calm', confident: 'Back the team', demanding: 'Call them out' };

  // Said into a microphone with the clock running: one breath each. {names} come from the row that asked.
  const TV = {
    // ---- before the tip
    tv_next: {
      q: ['Coach, {opp} tonight, {oppRecord} on the season. What is the first thing you need to take away from them?', 'What does a good start look like for you against {opp}?'],
      a: { calm: 'Their first look. Make them play deep into the clock and we will be fine.', confident: 'It is less about them. If we play our game, that is enough.', demanding: 'Effort. If we do not bring it from the tip, nothing on the board matters.' }
    },
    tv_opp_star: {
      q: ['{oppPlayer} is on the other side tonight. How do you keep that under control?', 'Everything {opp} do runs through {oppPlayer}. What is the answer?'],
      a: { calm: 'You do not stop {oppPlayer}. You make every shot a hard one.', confident: 'They have to guard our people too. I like our side of that.', demanding: 'Somebody has to want that assignment. I am about to find out who.' }
    },
    tv_plan: {
      q: ['You run {ours}, they defend with {theirs}. {edge} What do you expect to see?', 'We expect {theirs} from {opp} tonight. How does {ours} handle that?'],
      a: { calm: 'We have looked at it. First read, second read, take what is there.', confident: 'We have seen it before and we have answers for it.', demanding: 'It only works if all five move. No standing around tonight.' }
    },
    tv_rival: {
      q: ['Division game, {opp} in front of you. Does this one feel different?', 'You know {opp} better than anybody. What do these games come down to?'],
      a: { calm: 'It counts the same as the others. We keep our heads.', confident: 'It does. And we love it.', demanding: 'If you need waking up for this one, sit next to me and watch.' }
    },
    tv_rematch: {
      q: ['{opp} beat you by {lastMargin} last time. What have you changed?', 'That {lastMargin}-point loss to {opp}. Has it come up this week?'],
      a: { calm: 'Two or three small things. You will see them early.', confident: 'That was one night. This is a different team now.', demanding: 'We put the film on. Nobody enjoyed it.' }
    },
    tv_missing_them: {
      q: ['{opp} are without {oppPlayer} tonight. Does that change your night?'],
      a: { calm: 'It changes who we guard, not how we guard.', confident: 'It is a chance, and we plan to take it.', demanding: 'It is a trap if we relax. I have told them that.' }
    },
    tv_opener: {
      q: ['Opening night, coach. What are you feeling right now?', 'First game of the year. What do you want people to say about this team tonight?'],
      a: { calm: 'Nerves, the good kind. It is one of eighty-two.', confident: 'That we are for real. I have seen it in camp.', demanding: 'That nobody outworked us. I will not accept less.' }
    },
    tv_building: {
      q: ['Listen to this place. What does a crowd like this do for your group?', 'You have the home floor tonight. How do you use it?'],
      away: ['You hear this building. How do you quiet it down?', 'Tough place to play. What have you told them about tonight?'],
      a: { calm: 'You enjoy it for a second, then you get back to the details.', confident: 'Our players love this. Watch the first five minutes.', demanding: 'Noise does not get you stops. We do.' }
    },
    tv_stakes: {
      q: ['{seriesNote}. What did you tell them in there?', '{seriesNote}. How tight is that locker room?'],
      a: { calm: 'Same routine, same words. Tonight is one game.', confident: 'They are ready. You can see it on their faces.', demanding: 'That this is what they work for. Now show me.' }
    },
    tv_said_today: {
      q: ['Earlier today you said "{said}". Have you told the team the same thing?', 'You were quoted this afternoon: "{said}". Is that the message tonight?'],
      a: { calm: 'They heard it from me first, and quieter.', confident: 'Word for word. I meant it.', demanding: 'They know. Now it is on them to back it up.' }
    },
    tv_streak_win: {
      q: ['{streak} in a row. How do you keep it from getting into their heads?', 'Winners of {streak} straight. What is behind it?'],
      a: { calm: 'We do not talk about it. We talk about tonight.', confident: 'They believe. That is a hard thing to beat.', demanding: 'We have been getting away with things. That ends sometime.' }
    },
    tv_streak_loss: {
      q: ['{streak} straight losses. What do you need to see tonight?', 'It has been a rough stretch, {streak} in a row. How is the mood?'],
      a: { calm: 'One good quarter. Then another one. That is how you climb out.', confident: 'We are closer than it looks. Tonight we turn it.', demanding: 'Pride. I need to see some pride.' }
    },
    tv_race: {
      q: ['{seed} in the table with {left} games left. How much is that on their minds?'],
      a: { calm: 'They can count. We just do not talk about it.', confident: 'It should be on everybody else’s mind too. We are coming.', demanding: 'Every night from here is a must. I have been clear about that.' }
    },
    tv_missing_us: {
      q: ['No {player} tonight. Who picks that up?', 'You are without {player} again. How do you cover it?'],
      a: { calm: 'A little from everybody. Nobody has to be a hero.', confident: 'Next one up. We have people waiting for this.', demanding: 'Somebody has been asking me for minutes. Here they are.' }
    },
    tv_tired: {
      q: ['Your group looks heavy in the legs. How do you manage that tonight?'],
      a: { calm: 'Shorter shifts and a deeper bench. We have a plan.', confident: 'Legs come back when the lights come on.', demanding: 'Everybody in this league is tired. I do not want to hear it.' }
    },
    tv_star_form: {
      q: ['{player} has been on a tear. What are you seeing up close?'],
      a: { calm: 'Good habits. The shots are just what you notice.', confident: 'One of the best in the league right now. Simple.', demanding: 'Great, and I want it on defense too.' }
    },
    tv_slump: {
      q: ['{player} has been searching for it lately. What is your message?'],
      a: { calm: 'Trust the work. It comes back.', confident: 'Shoot the next one. I am not worried for a second.', demanding: 'Find another way to help us. Scoring is one job.' }
    },
    tv_kid: {
      q: ['{player} is {age} years old. How much are you asking of a player that young?'],
      a: { calm: 'Just the next right play. The rest comes with time.', confident: 'A lot, because {player} can handle it.', demanding: 'The same as everyone else. The game does not check your age.' }
    },
    tv_new_face: {
      q: ['Fans are still getting to know {player}. What will they see tonight?', '{player} is new in the building. How has it gone so far?'],
      a: { calm: 'Give it a few weeks. We are still learning each other.', confident: 'They are going to love {player}. That is why we made the deal.', demanding: 'I did not bring anybody here to settle in slowly.' }
    },
    tv_wants_out: {
      q: ['There is noise around {player} and a trade. Is that a distraction tonight?'],
      a: { calm: 'Not in that room. We are here to play.', confident: '{player} is one of ours, and you will see it tonight.', demanding: 'If you wear the shirt, you play for the shirt.' }
    },

    tv_homecoming: {
      q: ['{player} grew up in {town}. How do you keep tonight normal?', 'Plenty of people here have known {player} since school. Does that help or hurt?'],
      a: { calm: 'Say hello early, then it is a game like any other.', confident: '{player} has been waiting for this one. Watch.', demanding: 'Family can wait until the buzzer. I said that this morning.' }
    },
    tv_old_club: {
      q: ['{player} used to play for {opp}. Is there something extra tonight?'],
      a: { calm: 'A little, and that is healthy. We keep it in the plan.', confident: 'They let {player} go. Tonight they see what they missed.', demanding: 'I do not want a revenge game. I want good shots.' }
    },
    tv_backstory: {
      q: ['Not everyone knows that {player} {story}. Do you see that out there?'],
      a: { calm: 'Every day. It is in the small habits.', confident: 'That is why I would never bet against {player}.', demanding: 'It is a good story. I still need the next chapter tonight.' }
    },

    // ---- halftime
    half_down: {
      q: ['Down {margin} at the half. What are you telling them?', '{opp} are on top by {margin}. What has to change?'],
      a: { calm: 'Small adjustments. We are getting the shots we want.', confident: 'We are fine. This is a forty-eight minute game.', demanding: 'We have been soft. That changes right now.' }
    },
    half_up: {
      q: ['Up {margin} at the half. What has worked?', 'You lead {opp} by {margin}. How do you keep it going?'],
      a: { calm: 'Stick to it. They will make a run.', confident: 'We are the better team tonight and it shows.', demanding: 'It means nothing yet. I want a better second half than the first.' }
    },
    half_close: {
      q: ['It is {gap} at the half. What decides it?', 'Tight at the break. Who needs to step up?'],
      a: { calm: 'Rebounds and turnovers. Win those and we win.', confident: 'Our best players will take over. Watch.', demanding: 'Somebody has to want it more. I am waiting.' }
    },
    half_hot: {
      q: ['{player} has {pts} at the half. Do you ride that?', 'What has {player} been seeing out there?'],
      a: { calm: 'We keep the ball moving. If it finds {player}, great.', confident: '{player} gets the ball until the shots stop falling.', demanding: 'Great, but {player} has to defend too.' }
    },
    half_fouls: {
      q: ['{player} has {fouls} fouls. How do you manage that?'],
      a: { calm: 'We will pick the moments. The bench is ready.', confident: '{player} is smart enough to play through it.', demanding: '{player} knows better. Those were lazy fouls.' }
    },
    tv_half_opp_hot: {
      q: ['{oppPlayer} has {oppPts} already. What do you do about it?'],
      a: { calm: 'A few of those were tough shots. We change the angle a little.', confident: 'Let {oppPlayer} have it. Nobody else has beaten us.', demanding: 'We make it uncomfortable. It has been far too easy.' }
    },
    tv_half_threes: {
      q: ['You are {made} of {tries} from three. {mood}'],
      a: { calm: 'Same shots, second half. We trust the look, not the result.', confident: 'Good shooters keep shooting.', demanding: 'Some of those were lazy shots. Get to the rim.' }
    },
    tv_half_glass: {
      q: ['The rebounds are {ourReb} to {theirReb}. How much does that matter in here?'],
      a: { calm: 'A lot. It is on the board in there already.', confident: 'It evens out. We finish these games well.', demanding: 'It is effort. There is no play for that one.' }
    },
    tv_half_said: {
      q: ['Before the game you told us "{said}". Are you seeing it?'],
      a: { calm: 'In stretches. We need it for longer.', confident: 'Yes. Give it the second half.', demanding: 'Not yet, and they will hear about it.' }
    },

    // ---- after the buzzer
    tv_win: {
      q: ['Congratulations, coach. {score} over {opp}. What did you like most?', 'Good win tonight. What did you say to them at the end?'],
      a: { calm: 'We stayed with it. Good win, on to the next one.', confident: 'That is the team I know we are.', demanding: 'Enjoy it tonight. Tomorrow we fix the mistakes.' }
    },
    tv_close_win: {
      q: ['{score}, and you can breathe now. What was going through your head in that last minute?', 'You win it by {margin}. How did you close that out?'],
      a: { calm: 'Next possession. Only ever the next possession.', confident: 'I knew. I had the right five out there.', demanding: 'That we should never have been in that spot.' }
    },
    tv_blowout_win: {
      q: ['{margin} points. Did you see that coming?', 'That was one-way traffic. What got into them tonight?'],
      a: { calm: 'It was one of those nights. We will not get carried away.', confident: 'Yes. When we defend like that, this is what happens.', demanding: 'Ask me about the last six minutes. I did not love those.' }
    },
    tv_loss: {
      q: ['Tough one against {opp}. First thoughts?', '{score}. Where did it slip away?'],
      a: { calm: 'Not our night. We will look at it with clear heads.', confident: 'We will bounce back. Nobody is panicking.', demanding: 'Not good enough. Everyone, me included.' }
    },
    tv_close_loss: {
      q: ['So close. What will stay with you from that last minute?', 'You lose it by {margin}. What was missing at the end?'],
      a: { calm: 'One stop, one shot. That is the league.', confident: 'We were right there. Those turn our way.', demanding: 'Someone has to want the ball. I did not see enough hands go up.' }
    },
    tv_blowout_loss: {
      q: ['{margin} points tonight. How do you explain that one?', 'Hard to watch from there, I am sure. What do you say to them?'],
      a: { calm: 'You flush it. We have another one coming.', confident: 'That is not us. You will not see that again.', demanding: 'We got embarrassed, and I hope they feel it.' }
    },
    tv_comeback: {
      q: ['You were down {hole} after {when}. What turned it?', '{hole} down, and you win it. What was said in that huddle?'],
      a: { calm: 'Nobody tried to get it all back at once.', confident: 'This group does not quit. I have told you that all year.', demanding: 'I was not polite. It seemed to work.' }
    },
    tv_collapse: {
      q: ['You led by {lead} after {when}. What happened?'],
      a: { calm: 'We stopped getting stops, and they got comfortable.', confident: 'We proved we can be {lead} better than them. Hold on to that.', demanding: 'We started playing not to lose. I cannot stand that.' }
    },
    tv_star_night: {
      q: ['{player}: {line}. Where does that one rank?', 'What does it do for you when {player} plays like that?'],
      a: { calm: 'A great night, and the group made it possible.', confident: 'That is a special player. Enjoy it.', demanding: 'I want that every night. {player} can do it.' }
    },
    tv_opp_star_night: {
      q: ['{oppPlayer} had {oppPts} on you. What could you have done?'],
      a: { calm: 'Some nights you tip your hat.', confident: 'Give credit, but we get another look at that.', demanding: 'We could have made it hurt a little. We did not.' }
    },
    tv_plan_result: {
      q: ['You went with {ours} against their {theirs} tonight. Happy with that call?'],
      a: { calm: 'Parts of it. We will look at the film.', confident: 'It got us what we wanted. I would do it again.', demanding: 'The plan was fine. We did not run it hard enough.' }
    },
    tv_huddle: {
      q: ['We saw {player} come to you during the game about {about}. What was your answer?'],
      a: { calm: 'We talked it through. I like players who ask.', confident: 'I told {player} what I saw. That is trust, both ways.', demanding: 'I told {player} straight. There is no time for nice in a game.' }
    },
    tv_said_result: {
      q: ['Before the game you said "{said}". You {outcome}. Do you stand by it?'],
      a: { calm: 'It was the right message. One night does not change it.', confident: 'Every word.', demanding: 'I stand by it. They have to live up to it.' }
    },
    tv_said_half: {
      q: ['At halftime you told us "{said}". Did you get the answer you wanted?'],
      a: { calm: 'We got some of it. That is a start.', confident: 'I did. Watch that second half again.', demanding: 'Not from everyone, and they know who.' }
    },
    tv_series: {
      q: ['{seriesNote}. What changes for the next one?'],
      a: { calm: 'Not much. Rest, film, same habits.', confident: 'Nothing. We know what works against them.', demanding: 'We cannot play like that again and expect to go through.' }
    },
    tv_advanced: {
      q: ['You are through! What does this one mean?', 'You take the series {series}. What do you say to them in there?'],
      a: { calm: 'I am proud of them. Give me tonight, then back to work.', confident: 'We are not done. Not even close.', demanding: 'It means we get to practice tomorrow. We need it.' }
    },
    tv_champions: {
      q: ['You are NBA champions! Put it into words for us.', 'Coach, you have done it. What is going through your mind?'],
      a: { calm: 'I am looking at their faces. That is all I need.', confident: 'I told you. I told everybody. This team is special.', demanding: 'Every hard practice, every hard word. This is what it was for.' }
    },
    tv_eliminated: {
      q: ['Coach, the season ends here. What do you say to that group tonight?'],
      a: { calm: 'Thank you. They gave us everything they had.', confident: 'We will be back here, and it will end differently.', demanding: 'Remember this feeling. Carry it all summer.' }
    },
    tv_streak_win_after: {
      q: ['That makes it {streak} in a row. How good is this team?'],
      a: { calm: 'Good enough for tonight. Ask me again in the spring.', confident: 'As good as anyone in this league.', demanding: 'Not as good as we think we are. That is what I tell them.' }
    },
    tv_streak_loss_after: {
      q: ['{streak} straight now. Where does the next win come from?'],
      a: { calm: 'From practice tomorrow. There is no shortcut.', confident: 'From that room. They still believe.', demanding: 'From someone getting angry. I am tired of being the only one.' }
    }
  };

  // When you win, the player of the game comes first and answers in their own voice (src/core/playerVoice.js).
  const TV_STAR = {
    q: ['{player}: {line}. What got you going tonight?', '{player}, {line} and a win. What was working out there?', '{player}, when did you feel you had it tonight?'],
    a: {
      confident: ['I felt it in warm-ups. After that it was just basketball.', 'When I get going like that, good luck to them.', 'I like the big moments. Give me the ball.'],
      calm: ['I took what was there. My teammates found me.', 'We just played our game and it opened up.', 'It was one of those nights. Tomorrow it is someone else.'],
      accountable: ['All credit to the guys. They set me up all night.', 'Coach put me in good spots. I only had to finish.', 'I owed the fans one. I hope they enjoyed it.'],
      demanding: ['We won, but I left some out there. I can be better.', 'I am tired of people sleeping on this team.', 'It is one win. We want a lot more than one.'],
      evasive: ['We got the win. That is all that matters.', 'I just hoop. Ask the coach about the rest.', 'I do not know my numbers. We won.']
    }
  };

  // How the person holding the microphone opens and closes.
  const TV_LINES = {
    tvPre: {
      openStar: ['We are courtside in {city}, and {star} has a minute for us.', '{star} just came out of the layup line. Thanks for stopping.'],
      open: ['We are courtside in {city} with {coach}, just before the tip.', '{coach} is with me down on the floor. Coach, thanks for the time.'],
      close: ['Good luck tonight, coach. Back to the booth.', 'Thanks, coach. We are moments away.']
    },
    tvHalf: {
      open: ['{coach} is with me on the way to the tunnel.'],
      close: ['Thanks, coach. Back in fifteen.']
    },
    tvPost: {
      open: ['I am here with {coach} after the final buzzer.', '{coach} joins me on the floor.'],
      openStar: ['I am on the floor with the player of the game, {star}.', '{star} is with me. What a night.'],
      close: ['Thanks for your time, coach. Back to you upstairs.', 'Coach, thank you. That is all from the floor.']
    }
  };

  // What players come to you about in a timeout (src/match/questions.js), in the words a reporter would use.
  const HUDDLE_TOPICS = {
    'last-shot': 'the last shot',
    'counter-set': 'changing the set',
    'cold-shooter': 'the shots not falling',
    'open-shooter': 'being left open',
    'roll-man': 'the pick and roll',
    'screen-coverage': 'how to cover the screen',
    'hot-opponent': 'the matchup',
    'foul-trouble': 'foul trouble',
    'tired-legs': 'tired legs',
    mismatch: 'the mismatch',
    'my-role': 'where to be on offense',
    'my-man': 'guarding their shooter'
  };

  Object.assign(GM.data, { INTERVIEWS: { SLOTS, ROWS, TV, TV_STAR, TV_LABELS, TV_LINES, HUDDLE_TOPICS, NETWORK: 'BM Sports' } });
})(window.GM = window.GM || {});
