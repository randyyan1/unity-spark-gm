(function (GM) {
  'use strict';

  GM.data = GM.data || {};

  /**
   * High-volume combinatorial + curated dialogue bank delivering 50x+ varied NBA lines
   * across press conferences, TV hits, locker rooms, timeouts, sideline shouts,
   * player 1-on-1 talks, concerns, team meetings, contract talks, film, practice, and commentary.
   */

  const SUB_TONES = {
    tactical: { label: 'Tactical', base: 'calm', effect: { fan: 0, media: 1, board: 0.5, squad: 0.5 } },
    shield: { label: 'Protect Locker Room', base: 'calm', effect: { fan: 0.5, media: 0, board: 0, squad: 1.5 } },
    witty: { label: 'Light / Witty', base: 'confident', effect: { fan: 1.5, media: 1, board: 0, squad: 0.5 } },
    fiery: { label: 'Fiery', base: 'demanding', effect: { fan: 1.5, media: 0.5, board: 0, squad: -0.5 } },
    analytical: { label: 'Analytical', base: 'accountable', effect: { fan: 0, media: 1.5, board: 1, squad: 0 } }
  };

  // Combinatorial press/TV clauses: 10 openers × 10 cores × 6 closers = 600 unique lines per stance (6,000+ total).
  const PRESS_CLAUSES = {
    confident: {
      open: [
        'We know what this locker room is capable of.',
        'Look at the body of work we are putting together.',
        'I have never doubted this group for one second.',
        'Nobody in the league works harder than our guys.',
        'We walked in expecting to set the tone.',
        'You saw the belief out there from the opening tip.',
        'We built this roster for nights exactly like this.',
        'The standard in our building is championship basketball.',
        'When we play our brand, we are a handful for anybody.',
        'Check the film—our confidence is earned, not borrowed.'
      ],
      core: [
        'We trust our spacing, our tempo, and the guys wearing {team} across their chest.',
        'Against {opp} or anybody else, we dictate the terms for forty-eight minutes.',
        '{player} and the rest of the core are built for these moments.',
        'We are not chasing headlines; we are stacking habits that win in May.',
        'Our ball movement creates shots teams simply cannot take away.',
        'When the game tightens up, our poise separates us from the pack.',
        'We can beat you in transition, in the halfcourt, or on the glass.',
        'Every single man in that room believes we belong at the top.',
        'We keep answering every run because nobody blinks on our bench.',
        'Give credit to {opp}, sure, but we control our own ceiling.'
      ],
      close: [
        'We are only getting sharper from here.',
        'Write that down and revisit it in April.',
        'Just wait until everything clicks at once.',
        'The best stretch of our season is still ahead.',
        'We like our chances against anybody, home or road.',
        'That is the expectation every night in {team} gear.'
      ]
    },
    calm: {
      open: [
        'We keep an even keel in this building.',
        'It is a long season, and perspective matters.',
        'We do not ride the rollercoaster after one result.',
        'Steady hands win basketball games.',
        'You take the good with the bad and get back to work.',
        'Noise from outside never sets our temperature.',
        'We zoom out and focus on the process.',
        'One night never defines an entire campaign.',
        'Calm minds make better reads under pressure.',
        'We stay grounded regardless of the scoreboard.'
      ],
      core: [
        'Our film session tomorrow will tell us everything we need to clean up.',
        'The matchup with {opp} gave us plenty of useful data to apply.',
        'We trust {player} to keep growing into the right reads every trip.',
        'Small details—boxouts, closeouts, pocket passes—carry the whole month.',
        'You stack quality possessions and let the standings take care of themselves.',
        'We respect every opponent on the schedule, especially {opp}.',
        'Our rotation is finding its rhythm without forcing anything.',
        'Consistency beats panic every single time in an 82-game grind.',
        'We just need to keep trusting the pass and sharing the floor.',
        'Health, rest, and sharp execution remain our north stars.'
      ],
      close: [
        'We will watch tape, turn the page, and prepare.',
        'Tomorrow is another chance to get one percent better.',
        'No panic, no shortcuts—just honest work.',
        'We stay locked on the next possession.',
        'Step by step, brick by brick.',
        'That is how sustainable teams operate.'
      ]
    },
    accountable: {
      open: [
        'That starts right at the top with me.',
        'No excuses from this podium.',
        'I have to put our guys in cleaner spots.',
        'We own every mistake on that stat sheet.',
        'Look in the mirror first—that is our rule.',
        'I did not do a good enough job preparing us early.',
        'We are not hiding behind injuries or the schedule.',
        'Accountability is non-negotiable in this franchise.',
        'When we drop a game like that, I take the hit first.',
        'You cannot fix what you refuse to admit.'
      ],
      core: [
        'Our rotations were a beat late against {opp}, and that falls on coaching.',
        'We left points on the floor and gave {opp} too many clean looks.',
        'I should have called a timeout sooner to settle the group.',
        '{player} gave us effort; my job is making sure the spacing helps him.',
        'Sixteen sloppy minutes undo thirty-two great ones in this league.',
        'We preach ball security and rim protection, and we fell short on both.',
        'I need to communicate our late-game coverage with crystal clarity.',
        'Every blown assignment starts with what we drill in practice.',
        'We got out-executed down the stretch, plain and simple.',
        'The responsibility to tighten up our habits is 100 percent mine.'
      ],
      close: [
        'We will fix it on the floor tomorrow morning.',
        'Judge us by how we respond next tip-off.',
        'Back to the drawing board—honest film, hard reps.',
        'That standard returns immediately.',
        'No finger-pointing; we solve it together.',
        'I owe this fanbase a sharper product next time out.'
      ]
    },
    demanding: {
      open: [
        'Not nearly good enough.',
        'We have to raise our edge starting tonight.',
        'I expect a whole lot more fight than what we showed.',
        'Talent means nothing without urgency.',
        'Comfort is the enemy of winning in this league.',
        'If you want heavy minutes, earn them on defense.',
        'We cannot flip a switch in the fourth quarter and expect magic.',
        'This league punishes soft possessions every single night.',
        'There is a higher gear sitting in that locker room.',
        'I am not grading this group on a curve.'
      ],
      core: [
        'Against {opp}, you either match the physicality or get run off the floor.',
        'Somebody has to step up and take ownership of the glass.',
        'We are leaving too much on {player} to rescue sluggish starts.',
        'Forty-eight minutes of pride—not twenty-four, not thirty-six.',
        'Closeouts have to be violent, screens have to hurt, cuts have to pop.',
        'Stop waiting for the whistle and finish through contact.',
        'Too many guys watched the ball instead of tagging a body.',
        'If the jumper is cold, sprint back and guard your yard.',
        'Championship teams do not hand away free paint touches.',
        'Practice habits showed up on the scoreboard, and it was unacceptable.'
      ],
      close: [
        'Practice tomorrow is going to be loud and physical.',
        'Find out quickly who wants to compete.',
        'The message in the room was unmistakable.',
        'Fix the effort first; the X\'s and O\'s follow.',
        'We will see who answers the bell next game.',
        'No passenger seats on this bus.'
      ]
    },
    evasive: {
      open: [
        'I am going to keep our locker room conversations in-house.',
        'Next question—I am already looking at the next opponent.',
        'I do not deal in hypotheticals from this chair.',
        'We have a game plan, and I am not handing it out on television.',
        'You guys can write the storylines; we just play the games.',
        'I am not reading too much into one quote or one stretch.',
        'Some decisions stay behind closed doors.',
        'That is a front-office conversation, not a podium one.',
        'We will announce the rotation when the card goes to the table.',
        'I will let the tape answer that one.'
      ],
      core: [
        'Every team tweaks matchups against {opp}, and we keep our cards close.',
        'I have learned not to make headlines out of a single Tuesday night.',
        'We evaluate {player} and every guy internally over a full sample.',
        'There are moving pieces we monitor every day with our medical staff.',
        'You can draw your own conclusions from the minutes chart.',
        'What matters is what happens between the lines at tip-off.',
        'I am focused solely on our group, not the league rumor mill.',
        'We have plenty of looks in the playbook we have not shown yet.',
        'Every roster has conversations behind the scenes—ours are healthy.',
        'I appreciate the question, truly, but I have nothing to add there.'
      ],
      close: [
        'Let us move on to the next one.',
        'Anything else about basketball tonight?',
        'We will see how it looks on the floor.',
        'That is all I have for you on that topic.',
        'Appreciate you guys coming out tonight.',
        'We leave it right there.'
      ]
    },
    tactical: {
      open: [
        'It came down to geometry and tag timings.',
        'We liked the angle of the screen-and-roll all night.',
        'The chess match shifted the moment they switched one-through-five.',
        'Look at the weak-side tagger—that was the whole puzzle.',
        'Spacing solved two separate coverages in the second half.',
        'We hunted the cross-match in early offense.',
        'Playing out of the high post opened every backdoor lane.',
        'Once we lifted the corner shooter, the nail shrunk completely.',
        'Our stunt-and-recover timing dictated their shot diet.',
        'We forced {opp} into contested mid-range pull-ups on purpose.'
      ],
      core: [
        'Putting {player} on the short roll forced their low man into impossible choices.',
        'Ghost screens against drop coverage freed up clean pull-up rhythm.',
        'We inverted our corners to pull their rim protector out of the paint.',
        'A quick hit-ahead pass beat their transition shell before it loaded.',
        'Flipping the screen angle late in the clock created downhill leverage.',
        'Switching the off-ball pin-down took away their favorite elbow action.',
        'We stacked two guards at the top to empty the strong-side post.',
        'Early peel-switching cleaned up the dump-off window at the dunker spot.',
        'When {opp} blitzed the ball, our second-side swing generated wide-open threes.',
        'Our pace-and-space menu kept their defenders guessing every trip.'
      ],
      close: [
        'Basketball is a game of half-steps and leverage.',
        'We have two more counters ready if they adjust again.',
        'Execution made the diagram come alive.',
        'We won the shot-quality battle clearly.',
        'That adjustment stays in the pocket for the playoffs.',
        'Smart reads win tight quarters.'
      ]
    },
    shield: {
      open: [
        'Do not put that on one guy—we win and lose as twelve.',
        'If you want to critique somebody, point the pen at me.',
        '{player} gives this club everything he has every single night.',
        'I will protect this locker room every day of the week.',
        'Stats never tell half the story of what a guy sacrifices.',
        'That box score is unfair to the dirty work our guys did.',
        'I am fiercely loyal to the men in those jerseys.',
        'Nobody cares more about getting it right than this group.',
        'We circle the wagons when people take shots from outside.',
        'Give our guys some grace—they emptied the tank.'
      ],
      core: [
        'You do not see the screens {player} set or the rotations he called out.',
        'Everybody in this room picks the next man up when shots rim out.',
        'Our chemistry is built on trust, and nights like this make it stronger.',
        'I have been in enough locker rooms to know who rides through storms.',
        '{opp} threw their best punch, and our guys kept fighting for each other.',
        'Minutes fluctuate, shots bounce out, but nobody pointed a single finger.',
        'I would go to war with this exact roster tomorrow night.',
        'A rough whistle or a cold shooting stretch never changes my belief in him.',
        'The unsung heroes in this group keep our whole culture upright.',
        'Keep that same energy when our shots start dropping again.'
      ],
      close: [
        'We have each other\'s backs—end of story.',
        'That guy will bounce back in a huge way.',
        'Critique the coach, leave my players alone.',
        'We stay united through all eighty-two.',
        'This room is rock solid.',
        'Count on him answering loudly next game.'
      ]
    },
    witty: {
      open: [
        'Well, my cardiologist definitely earned his paycheck tonight.',
        'If anybody wanted free stress, we delivered it in HD.',
        'I told the guys I am too young to go this grey in November.',
        'Let us just say the rim looked like a coffee mug for a quarter.',
        'My whistle finger got more exercise than the scorers table.',
        'We tried giving the fans a dramatic script—maybe too dramatic.',
        'If you blinked in the third quarter, congratulations, you missed three runs.',
        'I am tempted to frame that defensive possession and hang it in the hallway.',
        'Somewhere my old coach is nodding—or throwing a clipboard at his TV.',
        'Not quite Picasso, more like abstract art with a basketball.'
      ],
      core: [
        '{player} told me in the huddle he had it handled, and clearly he wasn\'t lying.',
        'At this point I might let {opp} shoot from the parking lot if it keeps us out of foul trouble.',
        'Half the arena lost their voices, and I am pretty sure I lost mine in the second quarter.',
        'We passed up three good shots to find a great one—and nearly scared me half to death doing it.',
        'If our shooting stays like that, I am buying the rebounding coach a steak dinner.',
        'Basketball has a funny way of humbling you five minutes after you feel smart.',
        'Credit to {opp}; they played like somebody owed them money in the second quarter.',
        'I drew up a masterpiece on the board, and they improvised an even better ending.',
        'My coffee budget is directly tied to our live-ball turnovers.',
        'Pretty wins and ugly wins count the exact same in the standings column.'
      ],
      close: [
        'We take the W and sleep like babies.',
        'Catch me at the practice gym before the sun comes up.',
        'At least nobody fell asleep in the lower bowl.',
        'I will smile about it once my blood pressure drops.',
        'Send the bill for the extra hair dye to the league office.',
        'See you all for round two.'
      ]
    },
    fiery: {
      open: [
        'Put the tape on—everybody saw what happened out there!',
        'We do not back down from anybody in this conference!',
        'I am tired of polite basketball when teams try to bully us!',
        'Show me a guy who hates losing more than he loves scoring!',
        'You think {opp} wants to see us again in a seven-game series?',
        'We punched back tonight and reminded the league who we are!',
        'Don\'t talk to me about moral victories—we keep score for a reason!',
        'Our edge has to burn hot every single night!',
        'Somebody had to light a fuse, and I am happy to strike the match!',
        'Respect is taken in this league, never politely requested!'
      ],
      core: [
        'Look at how {player} attacked their chest—zero fear, total fire!',
        'Every loose ball belongs to us when we decide to be the hungriest five on the floor!',
        'Teams try to test our jaw, and tonight we broke theirs right back!',
        'If we bring that physicality every night, good luck stopping us!',
        'I told them at halftime: stop tiptoeing and knock down the door!',
        'That crowd lit up because they felt real dawg mentality on defense!',
        'Against {opp}, you take every screen personally and finish every rebound!',
        'Leave the soft fouls and hesitant passes in the tunnel!',
        'We are building something mean, tough, and impossible to kill!',
        'Give me five guys fighting for every inch over ten guys chasing clips!'
      ],
      close: [
        'Bring it on—we are ready for war!',
        'Let the whole league take notice!',
        'Next game cannot get here fast enough!',
        'We are coming for every single board and every single stop!',
        'Zero mercy on the defensive glass!',
        'That is {team} basketball!'
      ]
    },
    analytical: {
      open: [
        'The expected shot quality tells a much clearer story than the raw percentage.',
        'When you strip out variance, the underlying numbers look strong.',
        'Four factors decide ninety percent of NBA games, and we tracked every one.',
        'Look at our rim frequency versus opponent free-throw rate.',
        'Our process metrics improved even where the box score looked bumpy.',
        'Over a ten-game rolling window, our net rating keeps climbing.',
        'Context matters—corner three volume swung that entire margin.',
        'Turnover percentage was the single biggest leverage point tonight.',
        'We monitor halfcourt points per possession before anything else.',
        'Variance hits individual quarters, but math wins over eighty-two.'
      ],
      core: [
        'Our paint touches translated directly into high-value looks against {opp}.',
        '{player}\'s true shooting and assist-to-turnover ratio anchored our offense.',
        'Giving up offensive rebound percentage above twenty-eight breaks any game plan.',
        'We generated cleaner catch-and-shoot threes while trimming low-efficiency pull-ups.',
        'Free-throw rate differential swung nearly ten expected points tonight.',
        'Our defensive rating stabilized the moment we stopped fouling in bonus.',
        'Lineup synergy data backed the second-unit stagger we rolled out.',
        'Shot-clock pressure forced {opp} into late-clock isolations below forty percent.',
        'When we win the possession battle by six or more, our win probability spikes.',
        'Pace control cut down their transition points per play drastically.'
      ],
      close: [
        'Regress the shooting luck and we like our profile.',
        'Track those trendlines over the next fifteen games.',
        'We trust repeatable inputs over noisy outputs.',
        'The film and the numbers are saying the exact same thing.',
        'Marginal gains compound fast across a full season.',
        'That is the edge we chase daily.'
      ]
    }
  };

  // Locker room speech pools (pre, half, post) — 8 distinct options/angles with huge phrasing depth.
  const SPEECH_OPEN_EXTRA = {
    pre: [
      { id: 'def_first', tone: 'demand', hint: 'Sets defensive identity', right: 0.7, effect: { effort: 0.45, calm: 0.2 }, lines: [
        'Defense travels every night. Lock up {them} before we worry about a single play call.',
        'No easy paint touches in the first six minutes. Make every basket feel expensive.',
        'Talk on every screen, close out high, finish every defensive possession with a boxout.'
      ] },
      { id: 'share_ball', tone: 'calm', hint: 'Emphasizes passing & rhythm', right: 0.65, effect: { effort: 0.15, calm: 0.55 }, lines: [
        'Move the ball side to side. Good-to-great shots bury teams over four quarters.',
        'Play off two feet, find the open teammate, trust that the ball finds energy.',
        'Twenty-five-plus assists wins this game comfortably. Share it early.'
      ] },
      { id: 'protect_home', tone: 'fire', hint: 'Rallies for the crowd / moment', right: 0.75, effect: { effort: 0.6, calm: 0 }, lines: [
        'Look at the jersey on your chest. Nobody comes in here and pushes us around.',
        'Make this building erupt in the first four minutes. Run them right off the floor.',
        'Set a physical tone from the opening tip and never give it back.'
      ] },
      { id: 'next_man', tone: 'praise', hint: 'Lifts bench & depth confidence', right: 0.55, effect: { effort: 0.25, calm: 0.45 }, lines: [
        'Every single name on the board matters tonight. Stay ready when your number is called.',
        'Our depth is our weapon. Second unit, bring relentless juice the second you check in.',
        'Believe in the man beside you. Pick each other up on every dead ball.'
      ] }
    ],
    half: [
      { id: 'def_adjust', tone: 'demand', hint: 'Locks down second-half defense', right: 0.75, effect: { effort: 0.45, calm: 0.25 }, lines: [
        'Cut their paint points in half. Wall up early and make them beat us over the top.',
        'Zero middle drives in the third quarter. Force every touch toward the baseline help.',
        'The first four minutes out of the break set the whole half. Bring lockdown focus.'
      ] },
      { id: 'move_it', tone: 'calm', hint: 'Fixes sticky offense', right: 0.65, effect: { effort: 0.1, calm: 0.6 }, lines: [
        'The ball got sticky. Snap it around the perimeter once more and watch the rim open up.',
        'Stop holding it two extra beats. Quick decisions beat loaded defenses.',
        'Trust the pass. You are one extra swing away from wide-open rhythm shots.'
      ] },
      { id: 'glass_war', tone: 'fire', hint: 'Attacks the boards', right: 0.7, effect: { effort: 0.65, calm: 0 }, lines: [
        'Put a body on somebody! No more second-chance gifts for {them}!',
        'Five men on the glass. If you are standing watching the ball bounce, sit next to me.',
        'Own the paint and you break their spirit by the fourth quarter.'
      ] },
      { id: 'trust_group', tone: 'praise', hint: 'Rebuilds composure & belief', right: 0.55, effect: { effort: 0.2, calm: 0.5 }, lines: [
        'Keep shooting your shots with confidence. The law of averages swings right back to us.',
        'We survived their best punch. Stay together and steal the third quarter.',
        'Eyes up. One possession, one stop, one bucket at a time.'
      ] }
    ],
    post: [
      { id: 'film_note', tone: 'calm', hint: 'Balanced film-first close', right: 0.7, effect: { effort: 0, calm: 0.3 }, lines: [
        'We will study the tape tomorrow morning—good and bad—with fresh eyes.',
        'Remember what worked in the fourth quarter and bottle that feeling.',
        'Respect the process. Rest your legs and bring that same focus to shootaround.'
      ] },
      { id: 'shout_vet', tone: 'praise', hint: 'Credits leadership & glue guys', right: 0.75, effect: { effort: 0, calm: 0.4 }, lines: [
        'Big shoutout to the guys who did the dirty work that never jumps off a box score.',
        'That kind of poise and leadership is why this locker room is special.',
        'Every time the game swung, somebody stepped up and steadied the ship.'
      ] },
      { id: 'standard_up', tone: 'demand', hint: 'Holds championship bar', right: 0.65, effect: { effort: 0.2, calm: 0.1 }, lines: [
        'Keep the hunger. Good teams celebrate for an hour; great teams chase the next one.',
        'Remember this exact feeling. Never slip back below this standard.',
        'We have another level inside us—let us go unlock it this week.'
      ] },
      { id: 'bounce_back', tone: 'fire', hint: 'Demands immediate response', right: 0.6, effect: { effort: 0.3, calm: 0 }, lines: [
        'Flush the disappointment, keep the edge. We owe the league a response next game.',
        'Let that sting burn until tip-off. Come out breathing fire.',
        'Nobody feels sorry for us. Stick together and go take the next one.'
      ] }
    ]
  };

  // Sideline shouts (8 shouts total: encourage, demand, calm, praise + focus, push, share, fire)
  const SHOUTS = {
    encourage: {
      label: 'Encourage', hint: 'Lifts players low on confidence',
      calls: ['Heads up, keep swinging!', 'Next play! You got the next one!', 'Trust your work—let it fly!', 'Shake it off, we need you!', 'Keep attacking! Great look!', 'Love the read, stick with it!'],
      good: ['They feed off the belief.', 'Body language perks right up.', 'A quick clap from the bench steadies their shoulders.', 'Confidence visibly climbs on the floor.'],
      bad: ['They nod politely, still tight.', 'It takes more than words right now.', 'A couple of players barely glance over.']
    },
    demand: {
      label: 'Demand More', hint: 'More effort, costs energy',
      calls: ['Wake up! Get down in a stance!', 'Stop walking back—sprint!', 'Hit somebody on the glass!', 'Show some pride on defense!', 'Faster! Beat your man!', 'Play with urgency right now!'],
      good: ['Defense tightens instantly.', 'Every foot slides sharper after your roar.', 'The bench erupts and the floor matches the edge.', 'You got an immediate jolt of effort.'],
      bad: ['A few heavy legs look worn thin.', 'The harsh tone rattles a tense group.', 'Effort flickers, but fatigue shows.']
    },
    calm: {
      label: 'Calm Down', hint: 'Steadies turnovers and nerves',
      calls: ['Breathe! Slow it down!', 'Value the rock—no hero ball!', 'Hands up, move your feet!', 'Run the set! Use the clock!', 'Eyes up, compose yourself!', 'Stay poised—one trip at a time!'],
      good: ['The tempo settles right into your pocket.', 'Crisper passes follow immediately.', 'Panic leaves the huddle as shoulders drop.', 'Smart, steady possessions return.'],
      bad: ['They slow down almost too much.', 'The fire cools a bit right as you needed pace.', 'They look hesitant attacking seams.']
    },
    praise: {
      label: 'Praise', hint: 'Works when you are playing well',
      calls: ['That is {team} basketball!', 'Beautiful extra pass!', 'What a stop—keep rolling!', 'Way to move the rock!', 'Yes! Make them call timeout!', 'Big-time hustle right there!'],
      good: ['They feed off the praise.', 'Energy surges across all five players.', 'Smiles and chest bumps spread across the court.', 'The crowd rides your wave.'],
      bad: ['It rings hollow with the way this is going.', 'Wrong scoreboard for pats on the back.', 'A couple veterans wave it off—stay locked in.']
    },
    focus: {
      label: 'Lock In', hint: 'Sharpens defensive rotations & attention',
      calls: ['Eyes on ball and man!', 'Talk on the switch!', 'No backdoor slips!', 'Tag the roller! Shrink the floor!', 'Know your personnel—run him off!', 'Stay attached! Zero sleep!'],
      good: ['Crisp echoes ring across the paint as rotations snap shut.', 'Every off-ball screen gets called out early.', 'You visibly sharpen their defensive IQ.', 'The gap tightens on the next three trips.'],
      bad: ['Too much chatter causes one awkward miscommunication.', 'They look slightly overthinking every cut.', 'Focus wavers slightly on heavy minutes.']
    },
    push: {
      label: 'Push Pace', hint: 'Accelerates transition attacks',
      calls: ['Go! Go! Beat them down!', 'Outlet quick—rim run!', 'Do not let them set the shell!', 'Attack before the defense loads!', 'Hit ahead! Sprint lanes!', 'Tempo! Make them gasp!'],
      good: ['They explode down the sidelines in transition.', 'Early offense catches the defense flat-footed.', 'The pace speeds up right into your legs\' advantage.', 'Fast-break lanes open up instantly.'],
      bad: ['A hurried outlet nearly sails out of bounds.', 'Fatigue hits a couple starters hard.', 'Rushing leads to an early, contested pull-up.']
    },
    share: {
      label: 'Move the Ball', hint: 'Boosts passing & assist creation',
      calls: ['One more swing!', 'Don\'t stick it—snap it!', 'Find the open shooter!', 'Cut hard, move bodies!', 'Trust your teammate!', 'Play off two feet and kick!'],
      good: ['The ball pops from corner to wing like a pinball.', 'Assist opportunities open up instantly.', 'Every guy touches it and engages.', 'Offense flows into rhythm looks.'],
      bad: ['One too many passes wastes shot clock.', 'They pass up an open shot trying to be unselfish.', 'Defenders jump a telegraphed extra swing.']
    },
    fire: {
      label: 'Fire Them Up', hint: 'Big momentum swing, high risk/reward',
      calls: ['Own this building right now!', 'Leave everything on that wood!', 'They cannot hold you—prove it!', 'No backing down! Take it!', 'Play like it is Game Seven!', 'Make them feel every inch!'],
      good: ['The whole roster detonates with intensity!', 'Momentum jolts violently in your favor!', 'Your floor unit plays fearless basketball!', 'The roar from your sideline shakes the rafters!'],
      bad: ['Emotion spills over into sloppy aggression.', 'A frustrated reach almost draws a cheap foul.', 'Overheated legs rush two straight possessions.']
    }
  };

  // Expanded 24 player 1-on-1 talk topics & 6 tones
  const TALK_TOPICS_EXTRA = {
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
    discuss_playoffs: { label: 'Set playoff expectations', good: () => true }
  };

  const TALK_TONES_EXTRA = {
    analytical: 'Analytical',
    empathetic: 'Empathetic',
    challenging: 'Challenging'
  };

  // Player talk response builders (combinatorial = 100+ lines per branch)
  const TALK_RESPONSES = {
    goodSoft: {
      open: ['{player} leans in with a grin.', '{player} nods seriously across the desk.', '{player} lets out a relaxed breath and appreciates the honesty.', '{player} shakes your hand firmly after hearing that.', '{player} lights up—you can tell the message hit home.', '{player} sits taller in the chair.'],
      mid: [
        '"Means a lot coming from you, coach. I am locked in."',
        '"I have been putting in extra work before shootaround—glad it shows."',
        '"You have my word I will keep raising the bar for this group."',
        '"That clarity helps a ton. I know exactly what you need from me."',
        '"Just tell me where to plug in and I am riding with you."',
        '"I want to win here badly. Count me all the way in."'
      ],
      tail: ['He leaves the office energized.', 'You sense real trust growing between you.', 'The whole vibe around him feels lighter.', 'He jogs back toward the weight room fired up.']
    },
    goodHarsh: {
      open: ['{player} pauses, exhales, and meets your eyes.', '{player} takes it on the chin without getting defensive.', '{player} absorbs every word in silence before nodding.', '{player} respects the directness immediately.'],
      mid: [
        '"Fair enough, coach. You are right—I have to be sharper."',
        '"Message received. Watch how I answer on the floor next game."',
        '"I hate hearing it, honestly, but I needed that push."',
        '"Put the tape on tomorrow. I am fixing those habits immediately."',
        '"No excuses. Hold me to that standard every single night."'
      ],
      tail: ['He leaves determined to prove a point.', 'Accountability landed cleanly without burning trust.', 'That edge might spark a huge bounce-back stretch.']
    },
    badSoft: {
      open: ['{player} offers a polite half-smile and shrugs.', '{player} looks unconvinced, glancing toward the door.', '{player} barely reacts to the pep talk.', '{player} folds his arms lightly.'],
      mid: [
        '"Sure, coach. We will see how it looks when the minutes drop."',
        '"I hear you, just feels like lip service right now."',
        '"Appreciate it, I guess. I would rather talk actions than speeches."',
        '"Look, I know what my game is. Let me go show it."'
      ],
      tail: ['The conversation ends flatter than you hoped.', 'It rings a little hollow to him today.', 'You may need a firmer angle next time.']
    },
    badHarsh: {
      open: ['{player}\'s jaw tightens immediately.', '{player} pushes back in his chair, visibly frustrated.', '{player} shakes his head before you even finish.', '{player} stares straight at the carpet.'],
      mid: [
        '"Come on, coach. Putting all of that on me is not fair."',
        '"I am busting my tail out there. Check the spacing before blaming me."',
        '"If you have a problem with my game, show me the film—not a lecture."',
        '"Plenty of guys got beat tonight, not just me."'
      ],
      tail: ['He walks out cool and tense.', 'Trust takes a noticeable ding.', 'You will have to smooth things over before it festers.']
    }
  };

  // Concern responses (7 choices: promise, explain, list, dismiss + reassure, challenge, tactical_role)
  const CONCERN_LINES = {
    promise: [
      '{player} appreciates the commitment and says he will hold you to it.',
      '"Deal, coach. Give me that shot and I will pay it back." — {player} leaves encouraged.',
      '{player} nods firmly. The promise buys calm, provided you follow through.'
    ],
    explain: {
      good: [
        '{player} weighs your logic and concedes it makes sense for the roster.',
        '"I may not love it, coach, but I respect you laying it out straight." — {player} buys in.',
        '{player} appreciates hearing the full picture rather than silence.'
      ],
      bad: [
        '{player} shakes his head—your explanation did not ring true.',
        '"Sounds like rotation talk to me." — {player} leaves skeptical.',
        '{player} cuts the chat short, still clearly unconvinced.'
      ]
    },
    reassure: {
      good: [
        'You remind {player} of his value to the core. He visibly relaxes and smiles.',
        '"Good to know you still believe in me." — {player} leaves steadier and ready.',
        '{player} appreciates the personal touch and backs off the frustration.'
      ],
      bad: [
        '{player} waves off the reassurance—"I need proof on the court, coach."',
        'Warm words do not quite erase {player}\'s frustration with the situation.'
      ]
    },
    challenge: {
      good: [
        'Your challenge lights a fire under {player}: "Say less. Watch me earn it."',
        '{player} grins at the push and vows to dominate practice this week.',
        'Direct competition clicks with {player}\'s edge—he wants the smoke.'
      ],
      bad: [
        'Challenging {player} right now backfires; he feels backed into a corner.',
        '"You think I am not competing already?" — {player} leaves steaming.'
      ]
    },
    tactical_role: {
      good: [
        'You pull up the playbook clip and map {player}\'s exact touches. His eyes light up.',
        '"Now I see where my looks come from." — {player} loves the X\'s-and-O\'s clarity.',
        'Seeing himself featured in the scheme immediately cools {player}\'s concerns.'
      ],
      bad: [
        '{player} squints at the whiteboard and doubts the touches will actually reach him.',
        '"Drawing it up is easy—calling it in the fourth quarter is different."'
      ]
    },
    list: [
      '{player} nods quietly and accepts being placed on the trade block.',
      'You tell {player} you will explore a clean fresh start. Both sides stay professional.'
    ],
    dismiss: [
      '{player} storms out, slamming the door hard enough to rattle the glass.',
      '"Unbelievable." — {player} leaves furious and trusts you less than ever.'
    ]
  };

  // Team meeting themes (8 themes)
  const MEETING_THEMES = {
    praise: { label: 'Praise the squad', good: ['The room erupts in applause and smiles—confidence is sky-high.', 'Veterans tap the tables in agreement. Great vibe across the roster.', 'Players leave proud of the culture you are building.'], bad: ['A few veterans roll their eyes—praise felt unearned right now.', 'Polite nods, not much fire. They know the tape has warts.'] },
    demand: { label: 'Demand higher standards', good: ['You got total silence, then fierce nods. Practice is about to jump a level.', 'The wake-up call landed right between the eyes.', 'Leaders echo your message immediately—zero complacency left.'], bad: ['Heads drop and arms cross. The scolding wore thin.', 'Tension hangs heavy as players filter out quietly.'] },
    relax: { label: 'Ease the pressure', good: ['Shoulders drop across the room. Laughter breaks the tension instantly.', 'The reset clears tired heads before a big stretch.', 'Players appreciate you reading the emotional toll of the schedule.'], bad: ['A couple competitors worry the team got too loose.', 'It feels slightly soft for guys itching to turn things around.'] },
    focus: { label: 'Lock in on details', good: ['Every player leans forward as you walk through execution targets.', 'Sharp film focus brings the entire roster onto one page.', 'Small habits—boxouts, tags, free throws—click into priority.'], bad: ['Half the room glazes over during the detail checklist.', 'Fatigued legs struggle to absorb extra homework today.'] },
    defense: { label: 'Defensive accountability', good: ['"No easy buckets!" becomes the room\'s instant mantra.', 'Perimeter and interior anchors speak up together to own the paint.', 'Defensive pride surges through the locker room.'], bad: ['Offensive-minded players look singled out and quiet.', 'Grumbling ripples near the back row about heavy load.'] },
    unselfish: { label: 'Trust the pass', good: ['Playmakers and scorers clap it up—chemistry jumps immediately.', 'The whole squad commits to swinging good shots into great ones.', 'Selfless ball movement energy fills the room.'], bad: ['A few scorers look uneasy about losing iso touches.', 'Nice slogan, lukewarm buy-in until the next tip-off.'] },
    reset: { label: 'Turn the page', good: ['Clean slate energy washes out the last week of noise.', 'Captains stand up and second the fresh-start mindset.', 'Heads lift and chatter turns back toward winning tomorrow.'], bad: ['Some guys feel past mistakes were swept under the rug too fast.', 'Muted response—they want to see results first.'] },
    championship: { label: 'Title standard speech', good: ['Goosebumps fill the room. Every player buys into the championship vision!', 'Intensity spikes instantly—this locker room believes it can beat anyone!', 'You deliver a speech they will still quote in May!'], bad: ['A few skeptics think talk of rings is way ahead of schedule.', 'Big words fall a touch flat against the current record.'] }
  };

  // Interactive contract pitches (4 buttons in office talks)
  const CONTRACT_PITCHES = {
    winning: { label: 'Sell Winning', gm: ['We are building a real contender right here—rings change everything.', 'Look at the core around you. You can chase banners with us for years.', 'Every dollar we keep flexible lets us put shooters and stoppers beside you.'], agent: ['Winning sells jerseys, sure, but my client still eats market value.', 'Contending matters to {first}. That buys a small bit of goodwill.', 'Show us the banner window and we can listen on a hair less.'], shift: -0.6, patience: 1 },
    role: { label: 'Sell Bigger Role', gm: ['We want the ball in your hands when the fourth quarter tightens up.', 'You are not a sidekick here—the playbook literally runs through you.', 'Heavy minutes, closing lineups, full green light. That is our pitch.'], agent: ['Now you are speaking {first}\'s language. Spotlight matters.', 'Put that usage in writing and the gap shrinks.', 'Respecting his role keeps us at the table.'], shift: -0.45, patience: 1 },
    legacy: { label: 'Sell Legacy', gm: ['Retire your jersey in our rafters. Build something nobody forgets.', 'One franchise, one city, your name etched into the history books.', 'Fans here never forget the stars who stayed and finished the job.'], agent: ['Loyalty is priceless—still, legacy works best alongside respect.', '{first} cares about how the city remembers him.', 'That hits home with {first}. Let us keep talking.'], shift: -0.5, patience: 2 },
    city: { label: 'Sell City & Lifestyle', gm: ['Best arena, best medical staff, best fans, and your family loves it here.', 'The endorsement doors in this market blow away the tax difference.', 'No better place in basketball to put down roots and thrive.'], agent: ['Off-court marketability helps close the math a little.', 'Fair point—the infrastructure here is top shelf.', '{first} enjoys the city. We are still watching the check though.'], shift: -0.35, patience: 1 }
  };

  // Expanded contract lines (10-16+ phrasings per key)
  const CONTRACT_LINES_EXTRA = {
    hello: [
      'Good to finally sit face to face, {first}.', 'Coffee, water? Let us get a deal done.',
      'We have been looking forward to this meeting, {first}.', 'You earned the right to be in this chair today.',
      'No games today—just straight talk about keeping you home.', 'Glad you brought your rep. Let us build a win-win.',
      'Always a pleasure. You know how high our front office is on {first}.', 'Door is closed, phones away. Let us talk your future.',
      'Appreciate you making time on a busy week.', 'Ready to hammer out the next chapter?'
    ],
    cares: [
      'For {first}, it all starts with {cares}.', 'Be honest with us about {cares}—that drives everything.',
      'Money is half the story; {cares} is the other half.', 'Every summer {first} puts {cares} right at the top of the list.',
      'Solve {cares} and the rest falls right into place.', 'You already know {first} lives for {cares}.',
      'Make us comfortable on {cares} and we listen closely.', '{Cares}. Keep that front and center in your offer.'
    ],
    cap: [
      'We asked around. The sheet says you have about {room}.',
      'Do not dress it up. We think the room is {room}.',
      '{first} knows what a capped-out club looks like. You have about {room}.',
      'Before the number: we make your room about {room}.'
    ],
    capwalk: [
      'You cannot get to {money} with {room} on the sheet. We are done.',
      'No sense talking {money} if the room is {room}. Call us when that changes.',
      '{first} will not sit here for a deal you cannot fund.',
      'We came for {money}. {room} does not cover it.'
    ],
    ask: [
      'Here is where our market comps land: {money} a year for {years}, as a {role}.',
      'We kept it clean and direct: {years} at {money} annually, {role} role.',
      'Two other clubs are sniffing around {money} for {years}. That is our bar—as a {role}.',
      'Match the player he is becoming: {money} per year, {years}, locked as a {role}.',
      'Fair value sits right at {money} a year over {years} with a {role} guarantee.',
      'Our starting anchor is {money} annually across {years}, starting as a {role}.'
    ],
    close: [
      'You are knocking on the door. One more nudge gets ink on paper.',
      'We are inches apart—sweeten it slightly and {first} signs today.',
      'Do not lose this over a rounding error. Find a touch more.',
      'Very close. Give my client the respect on that final bump.',
      'That is a serious offer. Step up a little and we celebrate.',
      'We like the structure—nudge the annual number slightly and it is yours.'
    ],
    low: [
      'We cannot sell that number to {first}. Market is {money}.',
      'That leaves too much on the table. Come back near {money}.',
      'Polite pass. We are anchored around {money}, not this.',
      'You know his production—{money} is the realistic floor.',
      'Not even in the same zip code. Let us talk {money}.',
      'Respect the film. {money} is what teams pay for this caliber.'
    ],
    role: [
      'Minutes matter as much as dollars. {Role} or we walk.',
      '{first} did not train all summer to watch from the bench. Needs {role}.',
      'Lock in {role} first, then we talk numbers.',
      'He is a {role} in this league. Put him there.'
    ],
    walk: [
      'We are too far apart. Pack your bag, {first}.',
      'No point spinning our wheels. Call us in a few weeks.',
      'I am pulling {first} out of the room. Find real money first.',
      'That insulted us, honestly. We are done for now.',
      'See you in free agency unless the tone changes.'
    ],
    signed: [
      'Hand me the pen—let us go chase a banner!',
      'Locked in! Best decision of my career.',
      'Done deal. Tell the fans we are coming back hungry.',
      'Respect to the front office. Let us get to work!',
      'That is right where I wanted to be. Ink it!'
    ],
    welcome: [
      'Thrilled to lock you in, {first}. Let us build something special.',
      'The city is going to erupt when this hits the wire!',
      'Best move of our offseason. Time to hang a banner.',
      'Glad you are ours for the long haul, {first}.'
    ]
  };

  // Extra commentary, film & practice flavor lines
  const FILM_LINES = [
    'Freeze it right there—watch the weak-side tag step two feet too deep.',
    'That extra swing pass turned a contested pull-up into a wide-open corner splash.',
    'See how the early screen seal bought three full feet of paint space?',
    'Eyes on the backline: great low-man communication wiped out the lob window.',
    'This is the exact pocket read we drill every morning at shootaround.',
    'Rewind two seconds—when he sprints the floor, their big never recovers.',
    'Notice the spacing: four toes outside the arc keeps the lane spotless.',
    'One lazy closeout snowballed into an open three. Fix the first domino.',
    'Look at the footwork on that catch—hips square before the pass arrived.',
    'Brilliant ghost screen; pulled both defenders right out of the nail.',
    'Two passes early he missed the roller; the next trip he nailed it.',
    'Defensive rebound isn\'t done until all five bodies touch glass.'
  ];

  const PRACTICE_NOTES = [
    'Competitive scrimmage ran hot—starters traded three straight stops with the bench.',
    'Sharp shooting drills today; corner percentages popped off the charts.',
    'Heavy defensive shell work kept voices echoing off the rafters.',
    'Smooth chemistry session on late-clock BLOB and SLOB execution.',
    'High-energy transition sprints tested everyone\'s second wind.',
    'Crisp film-to-floor carryover—new playbook wrinkles clicked quickly.',
    'Physical glass-cleaning session ended with a loud boxout competition.',
    'Veterans led rookies through pick-and-roll reads after formal practice wrapped.'
  ];

  const COMMENTARY_EXTRA = {
    three: ['Splash from deep!', 'Pure cotton from downtown!', 'Rains it down from beyond the arc!', 'Nothing but twine on that triple!', 'Knocks it down with a hand right in his face!', 'Pulls the trigger from way out—bulls-eye!'],
    dunk: ['Rises up and detonates at the rim!', 'Posterized! What a vicious finish!', 'Throws down the hammer with authority!', 'Shakes the stanchion on the jam!', 'Elevates past everybody for the flush!', 'Absolute electricity above the square!'],
    assist: ['Threads the needle for a gorgeous dime!', 'Finds him in full stride—pure vision!', 'Unbelievable whip pass to the weak-side corner!', 'Puts it right in the shooting pocket!', 'Extra pass unlocks the entire defense!', 'Precision dish on the short roll!'],
    steal: ['Jumps the passing lane like a cornerback!', 'Picks his pocket cleanly and takes off!', 'Active hands force a huge takeaway!', 'Anticipates the skip pass and swipes it!'],
    block: ['Sends it right into the third row!', 'Swatted clean at the summit!', 'Denied! Massive rim protection!', 'Meets him at the apex and says not today!'],
    travel: ['Whistle blows—shuffled the pivot foot for a traveling violation!', 'Extra step on the gather! Called for traveling!', 'Ref signals traveling—happy feet before putting it on the floor!', 'Caught sliding the pivot—turn it over for a travel!']
  };

  GM.data.DIALOGUE_BANK = {
    SUB_TONES,
    PRESS_CLAUSES,
    SPEECH_OPEN_EXTRA,
    SHOUTS,
    TALK_TOPICS_EXTRA,
    TALK_TONES_EXTRA,
    TALK_RESPONSES,
    CONCERN_LINES,
    MEETING_THEMES,
    CONTRACT_PITCHES,
    CONTRACT_LINES_EXTRA,
    FILM_LINES,
    PRACTICE_NOTES,
    COMMENTARY_EXTRA
  };
})(window.GM = window.GM || {});
