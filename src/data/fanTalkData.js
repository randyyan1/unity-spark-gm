(function (GM) {
  'use strict';

  GM.data = GM.data || {};

  /**
   * The people in the fans' group chat. `lean` is how they take things: 1 sees the good side, -1 expects the worst.
   * Only add people at the end: saved messages point at them by place.
   */
  const FAN_CAST = [
    { name: 'Dana', lean: 1 },
    { name: 'Big Tone', lean: -1 },
    { name: 'Priya', lean: 0 },
    { name: 'Uncle Ray', lean: -1 },
    { name: 'Jojo', lean: 1 },
    { name: 'Box Score Ben', lean: 0 },
    { name: 'Mika', lean: 1 },
    { name: 'Section 114', lean: 0 },
    { name: 'Coach Karen', lean: -1 },
    { name: 'Lil Marcus', lean: 1 },
    { name: 'Nate', lean: -1 },
    { name: 'Grandma Lou', lean: 1 },
    { name: 'Teo', lean: 0 },
    { name: 'Sal', lean: -1 },
    { name: 'Kenji', lean: 0 },
    { name: 'Amara', lean: 1 }
  ];

  /**
   * What fans text about each thing, by whether they like it (up), can see both sides (mid) or do not (down).
   *   {word}   a name or number from what happened. A line whose words are not known is never sent.
   *   a,b|text the line needs a and b to be true, and "!a" needs a not to be.
   * Only add lines at the end of a list: saved messages point at them by place.
   */
  const FAN_LINES = {
    win: {
      up: [
        '{us}-{them}. Goodnight everybody',
        '{star} with {pts}. Hang it in the museum',
        'I love this team so much it is unhealthy',
        'home|My voice is gone. Worth it',
        'away|Winning on the road just hits different',
        'streaky|{streak} in a row!! Nobody say anything, nobody move',
        'close|I aged ten years in that fourth quarter. Beautiful',
        'close|That is how you close a game',
        'blowout|Up {margin}. I started cleaning the kitchen in the third',
        'blowout|The {opp} should be embarrassed. {margin} points!',
        'upset|NOBODY had us winning that one',
        'big|{star} dropped {pts} and it looked easy',
        'kid|{kid} had {kidPts}. The future is here already',
        'fresh|{fresh} with {freshPts} for us. Still can’t believe we got him',
        'Beat the {opp}, eat a snack, sleep like a baby',
        'Watched it with my dad. Best night in weeks',
        'playoff|PLAYOFF WIN. I’m not sleeping',
        'playoff|These are the nights you wait all year for',
        '{record} now. Let that sink in',
        'That was fun. More of that please',
        'home|Whole row was hugging strangers at the end',
        'Someone send me that {star} highlight. All of them actually',
        'skid|FINALLY. I forgot what this feels like',
        'mvp|{star} is the best player I’ve ever watched live. Yes I’m serious'
      ],
      mid: [
        'A win is a win. Moving on',
        'close|We made that way harder than it had to be',
        'Good win. Long season though',
        'cold|We won with {cold} only getting {coldPts}. Not sure how to feel',
        'rival|{rival} got {rivalPts} on us though. Someone guard that man',
        'Nice. Now do it again next game',
        'blowout|Let’s see it against a real team',
        '{record}. I’ll believe it in April',
        'Defense was okay. I said okay, not good'
      ],
      down: [
        'close|We got away with one tonight',
        'close|You can’t need a miracle every night',
        'rival|{rival} did whatever he wanted. {rivalPts} points!',
        'Not celebrating the {opp}. Sorry',
        'cold|{coldPts} from {cold}. That worries me more than the win helps',
        'I’ve seen this movie. They win one and then drop three'
      ]
    },
    loss: {
      up: [
        'Shake it off. Next one',
        'close|Lost by {margin}. We were right there',
        'star|{star} fought. {pts} points. I can live with that',
        'kid|At least {kid} looked great. {kidPts} points!',
        'Still love them. Still watching the next one',
        '{record}. Long season, breathe',
        'playoff|It’s a series. Nobody panic',
        'fresh|{fresh} gave us {freshPts}. That part I liked',
        'away|Tough building. We’ll get them at our place'
      ],
      mid: [
        'Credit to the {opp}, they made shots',
        'rival|{rival} had {rivalPts}. Not much you can do about that. Or is there?',
        'close|One stop. That’s all we needed. One',
        'We’ll have forgotten this one by Friday',
        'cold|{cold} with {coldPts}. Everybody has those nights',
        'I want to be mad but I’m just tired',
        'Did anybody box out? Honest question',
        '{us} points. You figure it out'
      ],
      down: [
        '{us}-{them}. Turned it off, turned it back on, regretted it',
        'blowout|Down {margin}. My dog left the room',
        'blowout|I paid for parking to see that?',
        'streaky|That’s {streak} straight losses. STRAIGHT',
        'streaky|{streak} in a row. Somebody do something',
        'home|You can’t lose that one at home',
        'cold|{cold} had {coldPts}. We needed him tonight',
        'rival|Who was supposed to be guarding {rival}? {rivalPts}!!',
        'star|{star} scores {pts} and we still lose. Get him some help',
        'close|A close one, gone. I can’t take these',
        'favored|We lost to the {opp}. The {opp}!',
        'Same mistakes every game',
        'Good thing I have other hobbies. I don’t, but I should',
        'playoff|Not in the playoffs. Not like that',
        '{record}. Whose idea was this',
        'I’m not mad. I’m calling my therapist, but I’m not mad',
        'streaky|Do we get a refund after {streak} losses or is it five',
        'Effort. That’s it. That’s the whole complaint'
      ]
    },
    trade: {
      up: [
        'WE GOT {in}???',
        'in|{in} in our jersey. I need a minute',
        'in|Ordering the {in} jersey right now',
        'steal|How did the {opp} say yes to this',
        'steal|Robbery. Call the police',
        'pickIn|And we got draft picks too? Yes please',
        'young|{in} is only {inAge}. We’re set for years',
        'out|I’ll miss {out}, but I trust you on this one',
        'in|{in} next to {star}. Picture it',
        'Front office cooked today',
        'Okay okay okay. I see the plan',
        'dump|Honestly, thank you. It was time'
      ],
      mid: [
        'in|{in} is good. Is he the one we needed though',
        'out,in|{out} for {in}. I could argue both sides all night',
        'Let me see them play ten games first',
        'in|Where does {in} even play in this lineup',
        'out|Good luck to {out}. Always gave us everything',
        'pickOut|Fine, but those picks had better not come back to bite us',
        'My phone blew up and I still don’t know if I’m happy',
        'pickIn|So we’re collecting picks now. Okay'
      ],
      down: [
        'out|You traded {out}. I’m sick',
        'fav|{out} is my kid’s favorite player. You tell her',
        'out,in|{out} for {in}?? Who got the better player? Not us',
        'robbed|The {opp} are laughing at us right now',
        'robbed|Undo it. Is there an undo button',
        'out|I just bought the {out} jersey. JUST',
        'pickOut|There goes our draft pick',
        'old|{in} is {inAge}. Are we buying him a rocking chair too',
        'fav|You don’t trade {out}. You just don’t',
        'What are we doing. Seriously, what are we doing',
        'out|Watch {out} drop 40 on us next time',
        'out|I give it a month before we all miss {out}'
      ]
    },
    drafted: {
      up: [
        'Welcome {kid}!!',
        'steal|{kid} at {no}?? He was supposed to be gone by {rank}',
        'steal|Steal of the night. I’m telling you',
        'Already watched every {kid} clip there is. I’m in',
        'top|Pick number {no} and we didn’t overthink it. Thank you',
        'late|Late picks turn into starters all the time. Remember the name {kid}',
        '{kid} hugging his family got me. Good luck kid',
        'need|We needed a {pos}. We got a {pos}'
      ],
      mid: [
        'I’ll be honest, I had to look up {kid}',
        '{kid} is a project. How patient are we feeling',
        'late|It’s pick {no}. Relax, everyone',
        'Ask me about {kid} in three years',
        'Fine pick. Not exciting. Fine'
      ],
      down: [
        'reach|Ranked {rank} and we took him at {no}. Okay',
        'reach|He would’ve been there later. Way later',
        'I wanted somebody else. I always want somebody else',
        'top|You get pick {no} and that’s the name you call?',
        '!need|We already have a {pos}. We have several',
        'Screaming into a pillow. Go {nick} I guess'
      ]
    },
    signed: {
      up: [
        '{in} is ours!!',
        'Welcome to {city}, {in}',
        'big|No way {in} picked US',
        '{in} on this team is going to be fun',
        'Smart. Didn’t even cost us a player',
        'cheap|${wage}M for {in}? Sign me up'
      ],
      mid: [
        '{in} helps. How much, no idea',
        '{years} for {in}. Let’s see',
        'Okay but who sits so {in} can play',
        'old|{in} is {inAge} now, but he knows how to play'
      ],
      down: [
        'pricey|${wage}M?! For {in}?',
        'old|{in} is {inAge}. That’s a lot of ice packs',
        'So {in} was the big plan',
        '!need|Did we even need another {pos}'
      ]
    },
    stays: {
      up: [
        '{in} STAYS. Exhale',
        '{years} more with {in}. Best news all month',
        'fav|You could not let {in} walk. You didn’t. Thank you',
        'Loyalty still exists. Love you {in}',
        'My {in} jersey is safe'
      ],
      mid: [
        'Good. Now fix the rest of the roster',
        '${wage}M is a lot, but so is losing him',
        'Fair for both sides I guess'
      ],
      down: [
        'pricey|${wage}M a year. Hope he likes carrying us',
        'old|{in} is {inAge}. {years} is long',
        'I’d have let someone else pay that'
      ]
    },
    left: {
      up: ['Thank you for everything {out}', 'Opens up a spot for a young guy at least', 'Always one of us, {out}'],
      mid: ['Did we even make {out} an offer', 'It’s a business. I hate that it’s a business', 'So who plays {pos} now'],
      down: ['{out} is gone for NOTHING?', 'We let {out} walk. Unreal', 'fav|Never thought I’d see {out} leave. This one hurts', 'Not even a trade. Just gone', 'Take the poster down kids']
    },
    talk: {
      up: [
        'That’s our coach right there',
        'said_confident|Say it louder for the people in the back',
        'said_confident|THAT is the energy I want',
        'said_calm|So calm. I’d be throwing chairs',
        'said_accountable|Straight answer. Respect',
        'said_accountable|Wish my boss talked like that',
        'said_demanding|Finally someone tells them',
        'said_demanding|Good. Light a fire under them',
        'Ran through a wall for that quote',
        'lost|Needed to hear that tonight'
      ],
      mid: [
        'Nice words. Now win',
        'said_confident|Bold. I’m saving this one',
        'said_calm|Said a lot without saying anything',
        'said_accountable|Okay, so what changes?',
        'said_demanding|Could’ve said that in the locker room, no?',
        'said_evasive|“No comment” is also a comment',
        'I just like the suit'
      ],
      down: [
        'said_confident,lost|You lost. Maybe not tonight, coach',
        'said_confident|Put it on the other team’s wall while you’re at it',
        'said_calm,lost|How are you calm right now. I’m not calm',
        'said_calm|My printer has more fire than that',
        'said_accountable|Nice, but that doesn’t show up in the standings',
        'said_demanding|Don’t throw your own players under the bus',
        'said_evasive|Just answer the question!',
        'said_evasive|We pay for tickets and we get “no comment”',
        'Less talking, more rebounding'
      ]
    },
    hurt: {
      up: ['Get well soon {who}', 'Take your time {who}. We need you healthy', 'We’ve got you {who}', 'Next man up. We’ll hold it down'],
      mid: ['So who starts now', '{days}. Okay. Survivable', 'long|{days} without {who}. Somebody has to grow up fast', 'The trainers have a job to do'],
      down: ['No no no no not {who}', 'long|{days}?! Season’s cooked', 'Every time we get going, this happens', 'I can’t look at the injury report anymore']
    },
    kept: {
      up: ['“{promise}”. Said it, did it', 'A front office that keeps its word. Where am I', 'Told my brother you’d do it. He owes me lunch'],
      mid: ['Okay, credit where it’s due', 'Good. What’s the next one?'],
      down: ['Set the bar a bit higher next time']
    },
    broke: {
      up: ['They tried. I saw them try', 'Happens. Next year'],
      mid: ['Maybe don’t promise things', 'I had a feeling'],
      down: ['“{promise}”. Remember that? I do', 'I believed you!!', 'Screenshots are forever by the way', 'So your word means nothing. Got it']
    },
    cheaper: {
      up: ['${price}?! I’m bringing the whole family', 'Cheaper seats. You just made a lot of friends', 'Okay THAT is how you fill a building', 'First game for my little one. Thank you'],
      mid: ['Great. Now the hot dogs', 'Do season tickets get money back or'],
      down: ['Seats get cheaper when the team is bad. Just saying']
    },
    dearer: {
      up: ['I’d pay anything to see this team. Don’t tell them'],
      mid: ['${price}. Good thing I have a couch', 'If it pays for players, okay. IF'],
      down: ['${price} a seat?? In this economy?', 'So I choose between rent and the upper deck', 'My family of four is now a family of TV watchers', 'Price goes up, what goes up with it? Not us']
    },
    title: {
      up: [
        'CHAMPIONS. WE ARE THE CHAMPIONS',
        'I’m crying at a bus stop and I don’t care',
        '{star}. Statue. Now',
        'Called my dad. Neither of us said a word. We just cried',
        'Whole street is honking',
        'Parade when? I already took the day off',
        'Nobody can ever take this one from us',
        'I take back everything I said in November',
        '{city} doesn’t sleep tonight'
      ],
      mid: ['Okay. I have no complaints. I feel strange'],
      down: ['So… can we do it again?']
    },
    out: {
      up: [
        'Thank you for the season. I mean it',
        'gone|One round short of where I dreamed. Still proud',
        'We’ll be back',
        '{star} gave us everything this year',
        'missed|Good draft pick at least. Right?'
      ],
      mid: [
        'Long summer. Get some rest everyone',
        '{record}. Better or worse than you expected? Discuss',
        'missed|So who are we watching in college games now'
      ],
      down: [
        'gone|Out to the {opp}. I’ll be hearing about it all summer',
        'missed|No playoffs. Again with this',
        'Blow it up. No don’t. I don’t know',
        'You had all year to fix the bench',
        'Not watching the rest. (I’ll watch the rest)'
      ]
    },
    through: {
      up: ['WE ARE GOING THROUGH', 'Bye {opp}!! Drive safe', 'final|THE FINALS. I need to sit down', 'Don’t wake me up', 'Next round, who wants it', '{star} was not letting us go home'],
      mid: ['final|Four more wins. Nobody breathe', 'Good. Job’s not done'],
      down: ['We made that harder than it had to be', 'My heart can’t do another series like that']
    },
    start: {
      up: ['New front office! Good luck, truly', 'Clean slate. I’m excited again', 'Just look after {star} and we’ll get along', 'Welcome to {city}. Eat something good first'],
      mid: ['Same seats, new boss. Show us something', 'I’ll give it until December', 'What’s the plan? Asking for 19,000 friends'],
      down: ['Another rebuild speech incoming', 'I’ve seen four of you come and go', 'Win something and we’ll talk']
    },
    // Follows the network's own post about how the season is going.
    buzz: {
      up: ['This is our year. I said it', '{star} makes it all worth it', 'I like this group. I really do', 'kid|More {kid}. That’s the message', 'Bought tickets for next month already', 'I check the standings before I check the weather', 'We’re fun to watch. When did that happen', 'My whole office is talking about us', 'Trust me on this team'],
      mid: ['One day at a time', 'Ask me again in a week', 'Somewhere between fine and terrible', 'Depends who’s healthy', 'Good team, bad team, I’m watching either way', 'It’s a long season', 'Nobody knows anything. Me included'],
      down: ['I can’t get excited yet', 'Good teams don’t play like this', 'We’re one injury from a disaster', 'I want to believe. I can’t', 'Same problems as last month', 'My expectations are on the floor. Keep them there', 'Somebody wake me when we play defense', 'I said what I said']
    },
    // An answer to someone who sees it the other way. {to} is who they answer.
    back: {
      up: ['{to} you say that every time', '{to} be nice, it’s free', '{to} log off and drink some water', 'Come on {to}', '{to} we will remember this when we win', 'Someone take {to}’s phone away'],
      mid: ['{to} you’re kind of right', 'Can we get through one night without {to} starting something', '{to} okay fair'],
      down: ['{to} I want what you’re drinking', '{to} are we watching the same team', 'Bless you {to}, you never learn', '{to} set a reminder, we’ll see who’s right', '{to} please. Please.']
    },
    // Short nods to someone who sees it the same way.
    same: {
      up: ['This', 'YES {to}', '{to} gets it', 'Couldn’t agree more', '❤️'],
      mid: ['Pretty much', 'What {to} said', '🤷'],
      down: ['{to} is right and I hate it', 'Thank you {to}. Finally', 'Exactly', '😭']
    }
  };

  /** How the group takes it, from worst to best, for the mark on each chat. */
  const FAN_MOODS = [['Furious', 'bad'], ['Unhappy', 'bad'], ['Split', 'warn'], ['Pleased', 'good'], ['Delighted', 'good']];

  Object.assign(GM.data, { FAN_CAST, FAN_LINES, FAN_MOODS });
})(window.GM = window.GM || {});
