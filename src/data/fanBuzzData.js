(function (GM) {
  'use strict';

  // The rest of the fans and most of what they say. It adds to fanTalkData.js, and the same rules hold:
  // saved messages point at fans and lines by place, so only add at the end of a list.

  GM.data.FAN_CAST.push(
    ...[
      ['Rosa', 1], ['Dev', 0], ['Tyrell', 1], ['Mr. Okafor', 0], ['Bex', -1], ['Cousin Vinny', -1], ['Hana', 1], ['Upper Deck Lou', 0],
      ['Zeke', -1], ['Marisol', 1], ['Old Man Pete', -1], ['Coop', 1], ['Nurse Joy', 1], ['Ty the Mailman', 0], ['Farah', 0], ['Gus', -1],
      ['Luka P', 1], ['Section 302', -1], ['Bibi', 1], ['Officer Dan', 0], ['Imani', 0], ['Frankie', -1]
    ].map(([name, lean]) => ({ name, lean }))
  );

  const MORE = {
    win: {
      up: [
        'Put {star} on the money',
        'Good night to everyone except the {opp}',
        'My neighbors know we won. The whole block knows',
        'I called this at breakfast. Ask my wife',
        'blowout|Starters got to sit. I got to breathe',
        'blowout|{them}? That’s all the {opp} could manage?',
        'blowout|I felt bad for the {opp} for about a second',
        'close|{margin} points. My heart rate was higher',
        'close|I watched the end through my fingers',
        'close|Refund my blood pressure medicine',
        'big|{pts}!! FROM {star}!!',
        'star|{star} is on another level right now',
        'kid|How is {kid} this good already',
        'kid|{kidPts} from {kid}. Calling it now, future All-Star',
        'home|Nobody comes into our building and does that',
        'home|Loudest I’ve heard it in years',
        'away|Took over their building. You could hear us on TV',
        'streaky|{streak} straight. I haven’t changed my socks',
        'streaky|{streak} in a row and I’m still wearing the same shirt',
        'upset|Print the shirts. We beat the {opp}',
        'upset|Everybody who picked against us, I have your names',
        'playoff|I’ve never screamed that loud in my life',
        'skid|The curse is broken. Nobody touch anything',
        'Winning fixes everything, even my Monday',
        'Now THAT is a basketball team',
        'I’m rewatching it right now',
        'Kid fell asleep, I did a silent victory lap in the hallway',
        'Love the energy tonight',
        'Can we play the {opp} every week',
        'fresh|{fresh} fits right in. {freshPts} points like it’s nothing'
      ],
      mid: [
        'I’ll take it',
        'Not pretty. Still counts',
        'Who has the next one on TV',
        'Two hours of stress for one line in the standings. Worth it I guess',
        'blowout|Turned it off early. In a good way',
        'close|Is everybody still breathing',
        'rival|{rivalPts} for {rival} and they still lost. Love that for him',
        'star|{star} can’t do this alone every night though',
        'What did the bench do? Asking politely',
        '{us} points is nice. Giving up {them} is less nice'
      ],
      down: [
        'We’re winning and I’m still nervous. What’s wrong with me',
        'Wake me when we beat somebody good',
        'close|That should have been over by halftime',
        'We gave up {them}. To the {opp}',
        'blowout|Save some of that for the next one',
        'I was ready to complain and now I can’t. Rude'
      ]
    },
    loss: {
      up: [
        'I still like this team. There, I said it',
        'Heads up. We get another go soon',
        'close|{margin} points. Flip a coin and that’s ours',
        'blowout|Throw the tape away. Next game',
        'star|{star} left it all out there',
        'It’s one game. Go hug your family',
        'kid|{kid} is the reason I keep watching',
        'Better now than in April',
        'home|Building was still loud at the end. Proud of us'
      ],
      mid: [
        'I need a snack and a new hobby',
        'So that happened',
        'The {opp} wanted it more. Simple as that',
        'Did the tactics change or did I imagine it',
        'Explain the rotation to me like I’m five',
        'star|{pts} from {star} and nobody else showed up',
        'Mute the group for an hour. Then we talk',
        'away|Long trip home for them. Short walk to the fridge for me'
      ],
      down: [
        'I want those two hours back',
        'Who do I send the bill to',
        'My barber is a {opp} fan. I can’t go in this week',
        'blowout|{margin} points. {margin}. Let it sink in',
        'blowout|I started folding laundry at halftime. I hate laundry',
        'blowout|My kid asked if we could watch cartoons. I said yes',
        'close|We had it. WE HAD IT',
        'close|One more basket. That’s all I asked for',
        'home|Paid good money to watch the {opp} celebrate on our floor',
        'home|The walk back to the car was silent',
        'streaky|{streak} in a row. I’m starting to think it’s me',
        'streaky|Nobody text me until we win. {streak} is enough',
        'favored|If we can’t beat the {opp}, who can we beat',
        'rival|{rival} is still scoring somewhere',
        'We gave up {them}. That’s not defense, that’s a donation',
        'Same story, different night',
        'I defended this team at work today. At WORK',
        'Somebody has to say it. That was soft',
        'I’m going to bed angry',
        'playoff|I can’t feel my face',
        'Turn the group notifications off. Please'
      ]
    },
    trade: {
      up: ['Refreshing my phone paid off', 'in|Welcome home {in}', 'I didn’t sleep, I just kept reading about it', 'steal|Don’t tell the {opp} they can say no', 'Somebody in that office is a genius', 'in|Already looking up {in} clips at work'],
      mid: ['What does this do to the bench', 'in|{in} seems like a nice guy at least', 'Every trade looks smart for one day', 'Okay but was that the last move or the first', 'My dad called me about this. He never calls'],
      down: ['out|{out} deserved a better goodbye', 'I leave my phone for ONE hour', 'robbed|Did we even call another team', 'out|What do I do with my {out} poster', 'Chemistry was good and we touched it. Never touch it']
    },
    drafted: {
      up: ['I love draft night', 'Look at that smile. He’s one of us now', '{kid}. Say it with me. {kid}', 'Give him the ball and two summers'],
      mid: ['Next pick please', 'My mock draft is in the bin', 'Somebody send me tape on {kid}'],
      down: ['I yelled at the TV. The TV did nothing', 'So we’re doing this. Okay', 'Every year I get my hopes up']
    },
    talk: {
      up: ['A mic for the coach, every day', 'Put it on a shirt', 'I’d follow that into battle. Or at least into the parking lot', 'Short and to the point. Love it'],
      mid: ['My uncle says the same thing every Thanksgiving', 'Reporters got one line and ran with it', 'We’ll see on the floor'],
      down: ['Somebody take the microphone away', 'Who wrote that for you', 'I read it twice. Still nothing']
    },
    hurt: {
      up: ['Sending soup', 'We’ll keep your seat warm {who}'],
      mid: ['Who’s up from the bench then', 'Do we sign somebody?'],
      down: ['Wrap them all in blankets. All of them', 'My stomach dropped when I saw it', 'Why is it always us']
    },
    start: {
      up: ['I bought two jerseys already. No pressure', 'Feels like the first day of school'],
      mid: ['Did they give you the good parking spot', 'I have a list of ideas. It is a long list'],
      down: ['The last one also had a plan', 'My grandfather is 91. Hurry up please']
    },
    title: {
      up: ['My voice is gone, my shoes are gone, we are CHAMPIONS', 'Kissing strangers’ foreheads out here', 'Frame the box score', 'I’m naming the dog after {star}', 'We did it. WE did it. Yes I’m counting myself', 'This one is for everyone who sat through the bad years'],
      mid: ['So what do people do now. In general', 'I have work in three hours'],
      down: ['I had a whole list of complaints ready. It’s useless now']
    },
    out: {
      up: ['Same seats next year', 'I’d do it all again', 'gone|They lost to a good team. No shame'],
      mid: ['What do I do with my evenings now', 'See you all in October', 'Who stays, who goes. Start the list'],
      down: ['Take the flag down. No, leave it. No, take it down', 'I’m not ready to talk about it', 'gone|I hope the {opp} lose every game forever']
    },
    through: {
      up: ['I scared the cat', 'Two rounds of high fives with my whole building', '{city} is awake tonight'],
      mid: ['Who do we play. Tell me who we play', 'Somebody find me tickets'],
      down: ['I’m too old for this']
    },
    back: {
      up: ['{to} smile, it won’t hurt you', '{to} you’re fun at parties huh', '{to} we heard you the first time', 'Not {to} again', '{to} who hurt you', '{to} go outside', 'Ignore {to}, everybody', '{to} have a little faith', '{to} you’ll be first in line for the parade'],
      mid: ['{to} let’s all calm down', '{to} says that every week', 'I’m muting {to} until Friday', '{to} is typing again. Here we go', 'Can someone explain to me what {to} means'],
      down: ['{to} it must be nice in there', 'I envy {to}. I really do', '{to} said that last year too', '{to} I have a bridge to sell you', '{to} come sit next to me for one game', 'Wake up {to}', '{to} have you SEEN our defense', '{to} put money on it then']
    },
    same: {
      up: ['Louder {to}', '100%', '{to} for president', 'Told you all. Me and {to}', '🙌', 'What {to} said, but in capitals', 'My thoughts exactly'],
      mid: ['Fair enough', 'Yeah', 'I’m with {to} I think', '👀'],
      down: ['I hate that {to} is right', 'Me and {to} are starting a support group', 'Finally somebody says it', '💀', '{to} speaks for all of us', 'Yep. Yep yep yep']
    }
  };

  // Things fans had nothing to say about before.
  const NEW = {
    // When someone takes an answer personally. {to} is who gave it.
    retort: {
      up: ['{to} watch me be right again', 'I’m having a great time {to}, thanks for asking', '{to} I will not be stopped', '{to} bookmark it', 'You’ll come around {to}', 'Love you too {to}'],
      mid: ['{to} I said what I said', 'Okay {to}', '{to} let’s take this outside. To the food court', '{to} that’s not what I meant'],
      down: ['{to} I’ve been watching since before you were born', '{to} give me one reason. ONE', '{to} I’m a realist', '{to} talk to me in April', 'Don’t start with me {to}', '{to} I hope you’re right. You won’t be']
    },
    eve: {
      up: [
        'I can already smell the popcorn',
        '{opp} next. Easy',
        'rivalry|{opp} week. I don’t need sleep, I need tickets',
        'rivalry|I don’t like them, I never liked them, let’s go',
        'revenge|Last time they got us. Not this time',
        'homeNext|Who’s going? I’m bringing the big sign',
        'homeNext|Be LOUD please',
        'weak|If we don’t win this one I’m eating my hat',
        'strong|Bring on the {opp}. I want the best ones',
        'awayNext|Road trip!! Who’s driving',
        'streaky|{streak} straight. Make it {plus}'
      ],
      mid: [
        'What time does it start',
        'theirStar|How do we slow down {theirStar}? Serious answers only',
        'theirStar|I’d put two men on {theirStar} and pray',
        'awayNext|Watching from the couch. Same spot as last time, for luck',
        'revenge|Did we learn anything from last time',
        'Predictions? I say we win by six',
        'I say we lose by two. That way I can’t be disappointed',
        'homeNext|Anybody selling two for this one'
      ],
      down: [
        'strong|The {opp} are {oppRecord}. I’m scared',
        'weak|This is exactly the kind of game we lose',
        'theirStar|{theirStar} always kills us. Always',
        'rivalry|If we lose to the {opp} I’m not going to work',
        'I have a bad feeling. I always have a bad feeling',
        'skidding|Please just let this be the one that ends it'
      ]
    },
    show: {
      up: [
        '{who}. That’s the text',
        'I’ve watched the {who} highlights four times',
        'triple|A TRIPLE-DOUBLE. {line}',
        'triple|{who} does everything. Does he sell hot dogs too',
        'huge|{pts} points. I dropped my phone',
        'huge|They put three men on {who} and he still scored',
        'young|{who} is {age}. Do you understand how scary that is',
        'young|We’ll tell our kids we saw {who} this early',
        'lostIt|We lost and I still had goosebumps',
        'Build the statue. I’ll bring the cement',
        'My mom doesn’t watch basketball and she just asked who {who} is',
        '{who} to the {opp}: goodnight',
        'Best thing I’ve seen all month'
      ],
      mid: [
        'Great game. Give him a day off now, please',
        'lostIt|Imagine if he had help',
        'And he looked so calm doing it',
        'What did he eat. I want some',
        'Is that his best game for us? Feels like it'
      ],
      down: [
        'lostIt|{pts} points in a loss. That’s a crime',
        'His price just went up',
        'If we ever trade him I’m moving away',
        'Now everybody will want him'
      ]
    },
    streak: {
      up: ['hot|{streak} WINS IN A ROW', 'hot|I’m scared to do anything differently', 'hot|I’ve eaten the same dinner for {streak} games. I’m not stopping', 'hot|Who’s going to stop us', 'hot|Remember when people had us finished', 'cold|It turns around. It always turns around', 'cold|I’ve seen worse. I’m still here'],
      mid: ['hot|It has to end someday. Not today though', 'hot|Let’s talk when the schedule gets hard', 'cold|What changed? Honest question', 'cold|Try something. Anything', 'cold|Different starting five. Just once'],
      down: ['hot|I don’t trust it. I don’t trust happiness', 'cold|{streak} straight. I’ve forgotten what our victory song is', 'cold|{streak} losses. My plants are dying too', 'cold|I’ll be under this blanket until we win', 'cold|Somebody call a meeting', 'cold|Is it legal to lose this many']
    },
    race: {
      up: ['first|FIRST PLACE. Take a picture', 'first|Look at the table. Look at the very top', 'climb|We’re moving up!', 'climb|{place}. I’ll take it', 'first|I never want the standings to update again', 'slip|Plenty of games left'],
      mid: ['first|Being first now pays nothing', 'climb|Don’t look down', 'slip|{place} now. Not great, not over', 'The standings are a mess this year'],
      down: ['slip|{place}?? We were fine a week ago', 'slip|Every time I check, we’re lower', 'climb|I give it a week', 'first|Now everybody plays us like it’s a final']
    },
    rumor: {
      up: ['in|{in} here? Yes. Yes please', 'Do it', 'in|I’d drive {in} from the airport myself', 'If the price is right, why not'],
      mid: ['Every week there’s a rumor', 'in,out|{out} for {in}. Say it slowly. Hmm', 'My cousin’s friend works there and he says nothing', 'Of course they want {out}. Who wouldn’t', 'I won’t believe it until I see the jersey'],
      down: ['fav|Hang up the phone. Now', 'Hands off {out}', 'If {out} goes, I go', 'Don’t you dare', 'out|Tell the {opp} to find their own {out}', 'I can’t live like this until the deadline']
    },
    wants: {
      up: ['Talk to him. This can be fixed', 'We love you {who}. Stay', 'One good week and this is forgotten'],
      mid: ['Can you blame him', 'What did we promise him', 'So who would want {who}'],
      down: ['{who} wants OUT?', 'And there it goes', 'fav|Not {who}. Anybody but {who}', 'Fine. Leave. (Please don’t leave)', 'How do you let it get this far']
    },
    award: {
      up: ['{award}!! {who}!!', 'Deserved. So deserved', 'That’s OUR guy', 'About time they noticed {who}', 'Wearing my {who} jersey to work tomorrow', 'Clear some space on the shelf', 'Everyone at the bar just cheered'],
      mid: ['Nice. Now the one for the whole team', 'He’ll say it’s about the team. He always does', 'I thought they’d give it to somebody from a bigger market'],
      down: ['His agent is smiling somewhere', 'Took them long enough']
    },
    league: {
      up: ['We’re still better', 'near|Good, that makes the {club} worse', 'More fun for us', 'Good for him honestly', 'The rest of the league is panicking'],
      mid: ['Did anybody see that coming', 'I had to read it twice', 'So the {club} are going for it', '{who} in that jersey looks wrong', 'And what are WE doing'],
      down: ['Why wasn’t that us', 'near|Great. Now we have to see {who} all the time', 'Everyone’s getting better except us', 'We could have used {who}', 'I wanted {who} so bad']
    },

    // ---- everyday talk, one bank for each topic in FAN_TOPICS
    t_best: {
      up: ['Yes. Next question', 'Not even close. {star}', 'Show me one player who does more', 'I’d take {star} over anybody', 'Ask the people who have to guard him'],
      mid: ['Top five. Don’t get greedy', 'On his night, yes', 'Win something first, then we talk', 'Depends what you like'],
      down: ['We say this every year about somebody', 'I love him but no', 'Come on. Be serious', 'He’s ours, so I’m not allowed to answer']
    },
    t_kid: {
      up: ['Give {kid} the keys', 'YES. How is this a question', 'He plays like he’s got something to prove', 'You only learn by playing', 'I like how he moves without the ball'],
      mid: ['Ten more minutes. Not thirty', 'When the game is safe, sure', 'Let him learn first', 'Whose minutes does he take though'],
      down: ['He’s not ready. Stop it', 'We want to win games, not run a school', 'Remember the last kid we rushed']
    },
    t_need: {
      up: ['Nothing. I like this team', 'One small move and we’re there', 'Get a real {thin} and it’s over for everyone'],
      mid: ['Shooting. It’s always shooting', 'Somebody who rebounds. Please', 'A {thin}. Obviously a {thin}', 'A veteran who yells at people', 'Rest. They need rest'],
      down: ['How long do you have', 'A {thin}, a bench and a miracle', 'A time machine']
    },
    t_title: {
      up: ['Yes and I’ve already picked the parade route', 'If {star} stays healthy, yes', 'Who’s better than us? Exactly', 'I’ve got goosebumps thinking about it'],
      mid: ['Ask me after the All-Star break', 'We’re one good player away', 'Don’t jinx it. Delete this'],
      down: ['Not with that bench', 'We’ll break my heart in round two. Tradition', 'You people never learn']
    },
    t_draft: {
      up: ['{prospect} in our colors. I can see it', 'I’ve watched {prospect} twice. I’m in love', 'Every loss is one step closer to {prospect}. I’m kidding. Mostly'],
      mid: ['The lottery will do what it wants', 'Don’t lose on purpose. That’s how you stay bad', 'Who’s after {prospect}? We won’t be that lucky'],
      down: ['It’s sad that we’re already on this', 'We’d pick somebody else anyway', 'I’m tired of the word “lottery”']
    },
    t_deadline: {
      up: ['BUY. Go all in', 'Leave the team alone, it’s good', 'I trust the front office. Look at me, growing up'],
      mid: ['Not sleeping until it’s over', 'One bench guy. That’s all', 'My battery is at 4% and I can’t leave this app'],
      down: ['Sell. Be honest about it', 'We’ll do nothing. Watch', 'Whatever we do, I’ll hate it']
    },
    t_jersey: {
      up: ['{star}. Easy', '{second}. Be different', 'Already have {star}. Getting {second} next', 'Both. I have a problem'],
      mid: ['The old school one with no name', 'Whoever I buy gets traded. So nobody, I’m protecting them', 'My name. Number 12. Don’t judge me'],
      down: ['At those prices? A sock', 'I still have three jerseys of guys who left']
    },
    t_bench: {
      up: ['{bench}. No contest', '{bench} dives for everything. My hero', 'I’d let {bench} babysit my kids', '{bench} would start for half the league'],
      mid: ['The guy who waves the towel', 'Whoever hit that last three', '{bench} when he’s hot. Only when he’s hot'],
      down: ['We have a bench?', 'Next question']
    },
    t_food: {
      up: ['Nachos. Extra everything', 'The pretzel on level two changed my life', 'Hot dog, mustard, done'],
      mid: ['I eat before I go. I have rent', 'Smuggled sandwich. You didn’t hear it from me', 'Popcorn, but only until tip-off. After that I throw it'],
      down: ['Fourteen dollars for a soda and nobody goes to jail', 'The nachos are cold and so is my heart']
    },
    t_luck: {
      up: ['Lucky socks. Never washed. You’re welcome', 'Same seat, same shirt, same snack', 'I shoot one free throw in the driveway. If I miss, I shoot again', 'My daughter kisses the TV. It works'],
      mid: ['I leave the room when it’s close. You owe me at least ten wins', 'I don’t believe in it. I also won’t stop'],
      down: ['I had a ritual. Then I watched our defense', 'Nothing works. I’ve tried everything']
    },
    t_live: {
      up: ['My first one. I was seven. Dad put me on his shoulders', 'Any game where the whole building stands', 'Two overtimes. I lost my hat and didn’t care', 'The next one. Always the next one'],
      mid: ['I went for the mascot, I stayed for the basketball', 'I fell asleep at one once. Long week'],
      down: ['We lost that night and it’s still my favorite', 'Every time I go, they lose. I’ve stopped going for you all']
    },
    t_coach: {
      up: ['The coach has my vote', 'The players run through walls for this coach', 'Give it time, it’s working', 'Best timeouts in the league'],
      mid: ['Good some nights, strange on others', 'I’d like to see more of a plan in the fourth', 'Better than me, and I coach under-tens'],
      down: ['My seat is hotter than the coach’s. Should be the other way round', 'I coach this team from my couch every night, for free', 'Whoever picks that rotation, explain yourself']
    },
    t_first: {
      up: ['Dad’s knee, 1994. I spilled a soda on a stranger', 'I came for one game and never left', 'My mom played this team’s games instead of lullabies', 'A free ticket from work. Most expensive free thing I ever got'],
      mid: ['I moved to {city}. It was this or the weather', 'My wife. She made me choose. I chose right', 'I liked the colors. That’s the whole story'],
      down: ['Bad luck, mostly', 'I was born into it. Nobody asked me']
    },
    t_look: {
      up: ['The old ones. Bring them back', 'All of them. I need a bigger closet', 'The road jersey is the prettiest in the league'],
      mid: ['White at home. That’s the law', 'Whatever we win in', 'Just don’t put another ad on it'],
      down: ['The new ones look like pajamas', 'My cat designed better']
    },
    t_opp: {
      up: ['The {rivalClub}. And I respect them. No I don’t', 'All of them. I have room in my heart', 'The {rivalClub}, and my brother in law knows it'],
      mid: ['The {rivalClub}, but it’s a healthy hate', 'Whoever we play next', 'The referees count as a team, right?'],
      down: ['Us, in the fourth quarter', 'The {rivalClub}. I still have nightmares']
    },
    t_shot: {
      up: ['{star}. Clear out and watch', '{star} from the corner. Goodnight', '{second}. Nobody expects it'],
      mid: ['Whoever is open. That’s how it works', '{star} drives, kicks it out, {second} hits it. I’ve drawn it on a napkin'],
      down: ['Not my problem, I’ll have my eyes closed', 'Does it matter? We’d miss']
    },
    t_seat: {
      up: ['Way up top. You see everything and you make friends', 'Behind the bench. I heard things I can’t repeat', 'Any seat next to my dad'],
      mid: ['Courtside once. A player landed on my nachos', 'Aisle. Always the aisle', 'My couch. No line for the bathroom'],
      down: ['Behind a pole. Paid full price for the pole', 'Next to the drum guy']
    },
    t_song: {
      up: ['Something with a big bass. Shake the roof', 'The old one from the title years', 'Let the drum line do it live'],
      mid: ['Anything but that one song. You know the one', 'As long as they play it loud'],
      down: ['Silence. So we can hear ourselves worry', 'A sad violin, to be honest']
    },
    t_old: {
      up: ['Give the ball to the old guys, they know things', '{vet}. Class every single night', '{vet} should coach here one day', 'I’d keep {vet} until he’s fifty'],
      mid: ['{vet} at {vetAge} still beats me to everything', 'Twenty good minutes a night. That’s plenty'],
      down: ['{vetAge} is {vetAge}. My knees hurt just watching', 'We can’t live in the past']
    },
    t_half: {
      up: ['The dogs that catch frisbees. Every time', 'The kids’ game. They play harder than anyone', 'The half court shot. One day it’s me'],
      mid: ['Bathroom, food, back in my seat. It’s a sport', 'I just sit there and think about our defense'],
      down: ['The T-shirt cannon has never once come my way', 'I use it to complain']
    },
    t_fix: {
      up: ['Free throws. Easy points', 'Nothing big. We’re close'],
      mid: ['Boxing out. It’s free!', 'Fewer dribbles, more passes', 'Hands up on defense. My coach yelled it in 2003 and he was right', 'Slow down in the fourth'],
      down: ['Where do I start', 'The first quarter. And the third. And the others']
    },
    t_work: {
      up: ['Big screen in the meeting room. My boss loves us too', 'My whole shift is fans. We get nothing done', 'I changed jobs for the schedule. True story'],
      mid: ['Phone under the table', 'I say it’s a dentist appointment. I’ve had 30 this year', 'Radio, one earbud, straight face'],
      down: ['I work with a {rivalClub} fan. Pray for me', 'I can’t look at anyone the day after a loss']
    }
  };

  Object.entries(MORE).forEach(([kind, bank]) => Object.entries(bank).forEach(([side, lines]) => GM.data.FAN_LINES[kind][side].push(...lines)));
  Object.assign(GM.data.FAN_LINES, NEW);

  /**
   * What fans argue about when nothing has happened. `ask` is how it starts, and its words must be known.
   * `when` names something that must be true: a good or a poor season, or a deadline close by.
   */
  const FAN_TOPICS = [
    { k: 't_best', ask: 'Is {star} the best player in the league?', when: 'elite' },
    { k: 't_food', ask: 'Best thing to eat at the arena?' },
    { k: 't_kid', ask: 'More minutes for {kid}?' },
    { k: 't_need', ask: 'What does this team still need?' },
    { k: 't_luck', ask: 'What’s your game day ritual?' },
    { k: 't_title', ask: 'Can we win it all this year?', when: 'good' },
    { k: 't_jersey', ask: 'Whose jersey do I buy?' },
    { k: 't_draft', ask: 'Too early to talk about {prospect}?', when: 'poor' },
    { k: 't_bench', ask: 'Favorite player off the bench?' },
    { k: 't_deadline', ask: 'Deadline in {left}. Buy or sell?', when: 'deadline' },
    { k: 't_coach', ask: 'How do we feel about the coach?', when: 'settled' },
    { k: 't_live', ask: 'Best game you ever saw live?' },
    { k: 't_shot', ask: 'One shot to win it. Who takes it?' },
    { k: 't_opp', ask: 'Which team do you hate the most?' },
    { k: 't_first', ask: 'How did you become a fan?' },
    { k: 't_fix', ask: 'One thing to work on in practice?' },
    { k: 't_seat', ask: 'Best seat you ever had?' },
    { k: 't_old', ask: 'How long do we keep {vet}?' },
    { k: 't_look', ask: 'Best jersey we ever had?' },
    { k: 't_work', ask: 'How do you follow games at work?' },
    { k: 't_song', ask: 'What should they play when we run out?' },
    { k: 't_half', ask: 'Best thing about halftime?' }
  ];

  Object.assign(GM.data, { FAN_TOPICS });
})(window.GM = window.GM || {});
