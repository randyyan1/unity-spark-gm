(function (GM) {
  'use strict';

  GM.data = GM.data || {};

  // Where players come from and what made them. The players are invented, so none of this is about a real person.
  // src/core/story.js picks from these lists and works out what a past does to a player.

  const list = text => text.trim().split(/\s*,\s*/);

  // Town, state and the NBA club people there follow. A * marks a small town.
  const usTowns = text => list(text).map(entry => {
    const [name, state, club] = entry.split('/');
    return { name: `${name.replace('*', '')}${state ? `, ${state}` : ''}`, club: club || null, small: name.endsWith('*') };
  });

  const TOWNS = {
    USA: usTowns(`Boston//BOS, Brockton/Massachusetts/BOS, Brooklyn//BKN, Queens//NYK, Mount Vernon/New York/NYK, Newark/New Jersey/BKN, Philadelphia//PHI, Camden/New Jersey/PHI, Chicago//CHI, Peoria/Illinois/CHI,
      Cleveland//CLE, Akron/Ohio/CLE, Detroit//DET, Flint/Michigan/DET, Saginaw/Michigan/DET, Indianapolis//IND, Gary/Indiana/CHI, French Lick*/Indiana/IND, Milwaukee//MIL, Atlanta//ATL, College Park/Georgia/ATL,
      Charlotte//CHA, Durham/North Carolina/CHA, Kinston*/North Carolina/CHA, Miami//MIA, Fort Lauderdale/Florida/MIA, Orlando//ORL, Belle Glade*/Florida/MIA, Baltimore//WAS, Washington DC//WAS, Capitol Heights/Maryland/WAS,
      Richmond/Virginia/WAS, Denver//DEN, Minneapolis//MIN, Oklahoma City//OKC, Tulsa/Oklahoma/OKC, Portland/Oregon/POR, Salt Lake City//UTA, Oakland//GSW, Vallejo/California/GSW, Los Angeles//LAL, Compton/California/LAL,
      Inglewood/California/LAC, Long Beach/California/LAL, San Diego//, Phoenix//PHX, Sacramento//SAC, Stockton/California/SAC, Dallas//DAL, Fort Worth/Texas/DAL, Houston//HOU, Beaumont/Texas/HOU, San Antonio//SAS,
      Austin/Texas/SAS, Memphis//MEM, Clarksdale*/Mississippi/MEM, New Orleans//NOP, Baton Rouge/Louisiana/NOP, Opelousas*/Louisiana/NOP, Seattle//SEA, Tacoma/Washington/SEA, Las Vegas//LVG, Kansas City//KCK, St. Louis//STL,
      Louisville//LOU, Harlan*/Kentucky/, Pittsburgh//PIT, Nashville//NSH, Birmingham/Alabama/, Selma*/Alabama/, Columbia/South Carolina/CHA, Dillon*/South Carolina/CHA, Omaha/Nebraska/, Wichita/Kansas/, Pine Bluff/Arkansas/MEM`),
    CAN: usTowns('Toronto//TOR, Brampton//TOR, Scarborough//TOR, Mississauga//TOR, Hamilton//TOR, Montreal//MTL, Vancouver//VAN, Halifax//, Winnipeg//, Moose Jaw*//'),
    FRA: usTowns('Paris//, Bondy//, Lyon//, Marseille//, Lille//, Strasbourg//, Rouen//, Fort-de-France//, Pointe-a-Pitre//, Cholet*//'),
    SRB: usTowns('Belgrade//, Novi Sad//, Nis//, Kragujevac//, Cacak//, Sombor*//, Vrsac*//, Zrenjanin//'),
    GER: usTowns('Berlin//, Hamburg//, Munich//, Cologne//, Frankfurt//, Braunschweig//, Leipzig//, Wurzburg//, Oldenburg//, Crailsheim*//'),
    AUS: usTowns('Melbourne//, Sydney//, Adelaide//, Perth//, Brisbane//, Canberra//, Hobart//, Cairns//, Bendigo*//, Alice Springs*//'),
    ESP: usTowns('Madrid//, Barcelona//, Badalona//, Malaga//, Valencia//, Seville//, Vitoria//, Las Palmas//, Zaragoza//, Melilla*//'),
    GRE: usTowns('Athens//, Thessaloniki//, Patras//, Heraklion//, Piraeus//, Larissa//, Rhodes*//'),
    NGA: usTowns('Lagos//, Abuja//, Kano//, Ibadan//, Enugu//, Port Harcourt//, Benin City//, Kaduna//, Ogbomosho*//'),
    SSD: usTowns('Juba//, Wau//, Malakal//, Bor//, Rumbek*//, Yei*//'),
    BRA: usTowns('Sao Paulo//, Rio de Janeiro//, Franca//, Belo Horizonte//, Brasilia//, Salvador//, Fortaleza//, Bauru//, Assis*//'),
    JPN: usTowns('Tokyo//, Osaka//, Nagoya//, Fukuoka//, Sendai//, Sapporo//, Okinawa//, Akita*//')
  };

  // Where they played before the NBA draft.
  const COLLEGES = {
    big: list('Duke, Kentucky, North Carolina, Kansas, UCLA, Michigan State, Arizona, UConn, Villanova, Michigan, Texas, Baylor, Gonzaga, Indiana, Alabama, Houston, Auburn, Arkansas, Florida, Tennessee, Purdue, Syracuse, Memphis, Georgetown, LSU'),
    small: list(`Davidson, Murray State, Wichita State, Belmont, Saint Mary's, Dayton, VCU, Loyola Chicago, San Diego State, Boise State, Drake, Lehigh, Weber State, Santa Clara, Florida Atlantic, Oral Roberts, Furman, Vermont,
      Iona, Colgate, Bradley, Toledo, Ohio, Morehead State, Norfolk State, Grambling State, Jackson State, Howard, Chattanooga, UC Irvine, Utah State, Louisiana Tech, Marshall, Hofstra, Tulane, Nevada`)
  };

  // `college`: how many out of ten go to a US college instead of a club at home.
  const CLUBS = {
    CAN: { college: 9, names: list('Orangeville Prep, Niagara River Lions') },
    FRA: { college: 1, names: list('INSEP, ASVEL, Cholet, Paris Basketball, Le Mans, Nanterre') },
    SRB: { college: 1, names: list('Mega Basket, Partizan, Red Star Belgrade, FMP') },
    GER: { college: 4, names: list('Alba Berlin, Ratiopharm Ulm, Bayern Munich, Bamberg') },
    AUS: { college: 5, names: list('the NBA Global Academy, Perth Wildcats, Sydney Kings, Adelaide 36ers, Melbourne United') },
    ESP: { college: 2, names: list('Real Madrid, Barcelona, Joventut Badalona, Unicaja, Valencia Basket') },
    GRE: { college: 3, names: list('Panathinaikos, Olympiacos, Aris, PAOK, Peristeri') },
    NGA: { college: 7, names: list('NBA Academy Africa, Rivers Hoopers') },
    SSD: { college: 6, names: list('NBA Academy Africa, Cobra Sport') },
    BRA: { college: 2, names: list('Franca, Flamengo, Minas, Pinheiros') },
    JPN: { college: 5, names: list('Chiba Jets, Alvark Tokyo, Ryukyu Golden Kings') }
  };

  // Clubs with fans everywhere, for players who grew up far from the NBA.
  const FOLLOWED = list('LAL, LAL, BOS, CHI, GSW, NYK, MIA, SAS, DAL, HOU');

  // Junior colleges, for those who had to start over.
  const JUNIOR = list('Arizona Western, Indian Hills, Northwest Florida State, Salt Lake CC, Hutchinson CC, Moberly Area CC');

  /**
   * What made the player, one each. The kinds of story are the ones real NBA players have told: a late start, a rebuilt
   * jump shot, a house without power, a school nobody called from. The people and the details here are made up. This is the backstory matrix: a row for every past, a column for everything it touches.
   *   is      follows the name in a sentence ("Cole Vance was cut from the school team at 15")
   *   then    one more sentence for the player's page
   *   quote   what the player says about it
   *   likes   who tends to have this past: traits and ratings (0 is average, 1 is a lot), and the three below
   *             star: talked about early, late: grows late, sleeper: better than people think
   *   needs   what matters more (up to 1) or less (down to -1): minutes, winning, contract, training, treatment
   *   voice   how it comes out in front of a microphone: confident, calm, accountable, demanding, evasive
   *   moves   moves this player takes to more than others with the same ratings
   *   who     who believed first, when it is not just anyone from BELIEVERS
   *   only    college, abroad, moved (abroad, and not from the biggest city), tall, short, small (town), undrafted: who can have this past
   *   stay    the least number of years at the school
   */
  const PASTS = {
    cut: {
      label: 'Cut from the team', is: 'was cut from the school team at 15', then: 'Trained alone every morning until nobody could say no.',
      quote: 'I was cut at fifteen. I still know the coach’s phone number.',
      share: 1.2, likes: { determination: 1.2, sleeper: 0.6 }, needs: { minutes: 0.6, treatment: 0.4 }, voice: { demanding: 0.4 }, moves: { 'shot.catch': 1.3, 'finish.power': 1.3 }
    },
    walk_on: {
      label: 'Walk-on', is: 'joined {school} without a scholarship', then: 'Was a starter two years later.',
      quote: 'I paid to be on that team. Nobody has to tell me what a roster spot is worth.',
      share: 2, only: 'college', stay: 3, likes: { determination: 0.8, professionalism: 0.6, star: -2, sleeper: 1 }, needs: { training: 0.5, contract: -0.4, minutes: -0.2 }, voice: { accountable: 0.4 }, moves: { 'shot.catch': 1.4, 'dribble.hesi': 1.2 }
    },
    overlooked: {
      label: 'One offer', is: 'had one college offer, from {school}', then: 'Keeps a list of the schools that did not call.',
      quote: 'One school called. I remember all the ones that did not.',
      share: 1.1, only: 'college', likes: { ambition: 0.6, star: -2, sleeper: 1.2 }, needs: { treatment: 0.6, contract: 0.3 }, voice: { confident: 0.3, demanding: 0.2 }, moves: { 'dribble.stepback': 1.4, 'shot.pullup': 1.3 }
    },
    prodigy: {
      label: 'Famous at 14', is: 'has had cameras at every game since the age of 14', then: 'Has never known basketball without a crowd.',
      quote: 'People have been filming me since I was fourteen. You learn to play through it.',
      share: 0.7, likes: { star: 2.4, ambition: 0.6, late: -1 }, needs: { minutes: 0.7, winning: 0.3, contract: 0.4 }, voice: { confident: 0.5 }, moves: { 'finish.windmill': 1.8, 'dribble.legs': 1.4, 'pass.nolook': 1.5 }
    },
    late_start: {
      label: 'Late start', is: 'did not play organised basketball until 16', then: 'Everyone else had a ten-year head start.',
      quote: 'I am still finding things out. That is the fun part.', hint: 'Late starters often peak late.',
      share: 0.8, likes: { late: 2, physical: 0.5, sleeper: 1.2, star: -0.6 }, needs: { training: 0.8, minutes: -0.4 }, voice: { calm: 0.2, accountable: 0.2 }, moves: { 'finish.two': 1.4, 'shot.hook': 1.3 }
    },
    growth_spurt: {
      label: 'Growth spurt', is: 'grew six inches in one summer', then: 'Was a point guard before that, and still has the handle.',
      quote: 'I went to bed a guard and woke up a big. I kept the handle.', hint: 'Players who grew late often peak late.',
      share: 1, only: 'tall', likes: { late: 1.2, technical: 0.8, sleeper: 0.6 }, needs: { training: 0.4 }, voice: { calm: 0.2 }, moves: { 'dribble.cross': 1.4, 'dribble.behind': 1.5, 'finish.euro': 1.5, 'pass.whip': 1.3 }
    },
    coach_home: {
      label: 'Coach’s kid', who: 'a parent with a whistle', is: 'grew up on the bench next to a parent who coached', then: 'Could draw a play before writing a full sentence.',
      quote: 'Dinner at home was a film session. I thought every family did that.',
      share: 0.9, likes: { iq: 1, leadership: 0.7, temperament: 0.4 }, needs: { training: 0.4, winning: 0.4, treatment: -0.3 }, voice: { accountable: 0.4, calm: 0.2 }, moves: { 'pass.bounce': 1.5, 'finish.floater': 1.3 }
    },
    family_game: {
      label: 'Family of players', who: 'a grandparent who played too', is: 'comes from a family of professional players', then: 'Knows the league’s good and bad sides from home.',
      quote: 'I grew up in locker rooms. This is the family business.',
      share: 0.8, likes: { professionalism: 0.7, star: 0.5 }, needs: { contract: 0.5, winning: 0.2 }, voice: { calm: 0.4 }, moves: { 'shot.fade': 1.5, 'finish.roll': 1.3 }
    },
    big_siblings: {
      label: 'The youngest one', who: 'the brother who lost first', is: 'learned the game losing to two older brothers', then: 'The driveway games ended in arguments. Some still do.',
      quote: 'Two older brothers, one hoop, no fouls. This is easy.',
      share: 1.1, likes: { determination: 0.5, physical: 0.3, temperament: -0.3 }, needs: { winning: 0.6 }, voice: { confident: 0.3 }, moves: { 'finish.floater': 1.5, 'finish.scoop': 1.6, 'shot.fade': 1.3 }
    },
    other_sport: {
      label: 'Two sports', is: 'could have gone pro in {sport}', then: 'Chose basketball at 18. The footwork came along.',
      quote: 'I miss {sport} sometimes. Then I dunk on somebody.', hint: 'Players who chose late often have more to come.',
      share: 1, likes: { physical: 1, late: 0.8, sleeper: 0.4 }, needs: { training: 0.3 }, voice: { confident: 0.2 }, moves: { 'dribble.spin': 1.6, 'finish.power': 1.4, 'finish.one': 1.3 }
    },
    lost_year: {
      label: 'Lost year', is: 'missed a whole season at 18 with a knee injury', then: 'Spent the months shooting from a chair.',
      quote: 'They took a year from me. I came back with a jump shot.',
      share: 0.9, likes: { shooting: 0.9, professionalism: 0.3, temperament: 0.3 }, needs: { contract: 0.6, minutes: -0.3 }, years: 1, voice: { calm: 0.3 }, moves: { 'shot.catch': 1.6, 'form.compact': 1.6, 'dribble.hesi': 1.2 }
    },
    playground: {
      label: 'Playground name', is: 'made a name on the outdoor courts of {town}', then: 'Still plays there every summer.',
      quote: 'Where I learned, you lose and you wait two hours. So you do not lose.',
      share: 1, likes: { technical: 0.8, temperament: -0.7, ambition: 0.4 }, needs: { minutes: 0.5, training: -0.3 }, voice: { confident: 0.5, demanding: 0.3 }, moves: { 'dribble.legs': 1.6, 'dribble.cross': 1.4, 'pass.nolook': 1.8, 'pass.behind': 1.8, 'handle.shifty': 1.6 }
    },
    small_town: {
      label: 'Small town', is: 'is the first pro from {town}', then: 'The whole town still stops for the games.',
      quote: 'Everybody in {town} knows my shooting numbers. Everybody.',
      share: 9, only: 'small', likes: { loyalty: 0.6 }, needs: { treatment: 0.4, contract: -0.3 }, voice: { accountable: 0.4 }, moves: { 'shot.pullup': 1.3, 'form.classic': 1.4 }
    },
    left_home: {
      label: 'Left home early', is: 'left home at 14 to join {school}', then: 'Learned to cook, wash and defend, in that order.',
      quote: 'I was fourteen, with one bag. After that a road trip is nothing.',
      share: 1.6, only: 'moved', likes: { determination: 0.5, professionalism: 0.4 }, needs: { treatment: 0.6 }, voice: { calm: 0.3, evasive: 0.2 }, moves: { 'finish.euro': 1.6, 'pass.bounce': 1.3 }
    },
    grown_men: {
      label: 'Among adults', is: 'played against adults for {school} at 16', then: 'Took the bruises and learned where to stand.',
      quote: 'At sixteen I guarded a man with three kids. He did not go easy.',
      share: 1.2, only: 'abroad', likes: { iq: 0.7, star: 0.7 }, needs: { winning: 0.5, minutes: 0.3 }, voice: { calm: 0.3 }, moves: { 'shot.hook': 1.5, 'finish.floater': 1.3, 'pass.over': 1.3 }
    },
    classroom: {
      label: 'Classroom first', is: 'finished a degree in {subject} while playing for {school}', then: 'Reads defenses the same way.',
      quote: 'My professor wanted me to stay in the lab. I said maybe after basketball.',
      share: 1.8, only: 'college', stay: 3, likes: { iq: 0.9, professionalism: 0.6, star: -1 }, needs: { training: 0.3, contract: -0.3, treatment: 0.2 }, voice: { calm: 0.4 }, moves: { 'pass.chest': 1.3, 'shot.catch': 1.3 }
    },
    one_shot: {
      label: 'One shot', is: 'hit the shot that knocked out a No. 1 seed for {school}', then: 'Has been asked about it every week since.',
      quote: 'I have made better shots. Nobody has ever asked about those.',
      share: 0.9, only: 'college', likes: { consistency: 0.5, shooting: 0.5 }, needs: { minutes: 0.4, winning: 0.2 }, voice: { confident: 0.4 }, moves: { 'shot.stepback': 1.6, 'shot.pullup': 1.3 }
    },
    night_shift: {
      label: 'Night shifts', is: 'stacked shelves at night to pay for gym time', then: 'Sent the first pro wage straight home.',
      quote: 'I know what tired is. This is not tired.',
      share: 1, likes: { professionalism: 0.9, determination: 0.4, star: -1, sleeper: 0.5 }, needs: { contract: 0.8, training: 0.3 }, voice: { accountable: 0.4 }, moves: { 'finish.power': 1.4, 'finish.layup': 1.2 }
    },
    old_tapes: {
      label: 'Old tapes', is: 'learned every move from old game tapes', then: 'Can name the game each one comes from.',
      quote: 'Ask me about any playoff game from the nineties. Go on.',
      share: 1, likes: { technical: 0.7, iq: 0.4 }, needs: { training: 0.5, winning: 0.2 }, voice: { evasive: 0.2, calm: 0.2 }, moves: { 'shot.fade': 1.7, 'shot.hook': 1.5, 'finish.roll': 1.4, 'finish.cradle': 1.6 }
    },
    walked_away: {
      label: 'Walked away', is: 'quit basketball at 17 and came back a year later', then: 'Plays for the fun of it now, and says so.',
      quote: 'I stopped because I hated it. I came back because I missed it.', hint: 'Players who lost a year often peak late.',
      share: 0.7, likes: { late: 1.2, temperament: -0.4, professionalism: -0.4, sleeper: 0.5 }, needs: { treatment: 0.8, winning: -0.4 }, voice: { evasive: 0.5 }, moves: { 'pass.whip': 1.4, 'dribble.inout': 1.4 }
    },
    rebuilt_shot: {
      label: 'Rebuilt jump shot', is: 'took the jump shot apart at 16 and built a new one', then: 'Could not score from outside the paint for a month. Nearly quit.', who: 'a parent under the hoop',
      quote: 'I cried in the driveway that summer. Then it started going in.',
      share: 1, likes: { shooting: 1.3, determination: 0.4 }, needs: { training: 0.6, minutes: 0.2 }, voice: { calm: 0.3, confident: 0.2 }, moves: { 'shot.stepback': 1.5, 'shot.catch': 1.3, 'form.high': 1.8, 'dribble.behind': 1.3 }
    },
    too_small: {
      label: 'Too small', is: 'was told by every big school to come back when taller', then: 'Never got much taller. Got better.',
      quote: 'They measured my height. They forgot to measure the rest.', hint: 'Players who were written off often have more to come.',
      share: 1.6, only: 'short', likes: { technical: 0.7, shooting: 0.6, star: -0.6, sleeper: 1 }, needs: { treatment: 0.5, minutes: 0.3 }, voice: { confident: 0.4 }, moves: { 'finish.floater': 1.8, 'finish.scoop': 1.4, 'handle.shifty': 1.5, 'shot.pullup': 1.3 }
    },
    second_chance: {
      label: 'Second chance', is: 'played 11 games in high school and started again at {junior}', then: 'Somebody at home filled in the forms without asking.', who: 'a parent who signed the forms',
      quote: 'I was mostly playing video games. Somebody at home had a better plan.', hint: 'Players who started again often peak late.',
      share: 2.5, only: 'college', stay: 3, likes: { late: 1.6, sleeper: 1.3, professionalism: -0.3, star: -0.8, physical: 0.3 }, needs: { treatment: 0.6, training: 0.4, contract: -0.2 }, voice: { accountable: 0.4 }, moves: { 'dribble.inout': 1.3, 'finish.power': 1.3, 'pass.whip': 1.3 }
    },
    generator: {
      label: 'Lights out', is: 'grew up in a house that ran on a generator', then: 'When it went off, there was always the court outside.', who: 'a mother with two jobs',
      quote: 'When the lights went out we went outside and played. So I liked it when the lights went out.',
      share: 0.9, likes: { determination: 0.6, physical: 0.6, temperament: 0.3 }, needs: { contract: 0.6, winning: 0.2 }, voice: { calm: 0.4, accountable: 0.2 }, moves: { 'finish.one': 1.5, 'finish.hawk': 1.5, 'dribble.hesi': 1.3 }
    },
    raised_by_siblings: {
      label: 'Raised by siblings', is: 'was raised by an older brother and sister', then: 'They took turns driving to practice.', who: 'an older sister',
      quote: 'My brother and sister gave up a lot of evenings. I play for those evenings.',
      share: 0.8, likes: { ambition: 0.7, leadership: 0.4 }, needs: { winning: 0.5, treatment: 0.4 }, voice: { confident: 0.4 }, moves: { 'shot.stepback': 1.4, 'finish.two': 1.4, 'dribble.cross': 1.2 }
    },
    many_schools: {
      label: 'Always moving', is: 'moved house a dozen times before turning ten', then: 'A youth coach made room at the kitchen table, and that was that.', who: 'a youth coach’s whole family',
      quote: 'The gym was the only address that never changed.',
      share: 0.8, likes: { leadership: 0.8, iq: 0.5, star: 0.8 }, needs: { treatment: 0.5, winning: 0.5 }, voice: { accountable: 0.4 }, moves: { 'pass.nolook': 1.4, 'pass.whip': 1.4, 'finish.hawk': 1.4 }
    },
    early_exam: {
      label: 'A year early', is: 'finished school a year early because nobody there was a challenge', then: 'Has been the youngest in every room since.', who: 'a twin who guarded every shot',
      quote: 'I was bored. So I skipped a year and got beaten up. Much better.',
      share: 0.8, likes: { star: 1.6, iq: 0.6, professionalism: 0.4 }, needs: { winning: 0.6, training: 0.4 }, voice: { calm: 0.4 }, moves: { 'shot.pullup': 1.3, 'finish.euro': 1.3, 'finish.two': 1.2 }
    },
    slow_and_smart: {
      label: 'Slow and smart', is: 'was the slowest player in every youth team', then: 'Learned to pass because running was no use.', who: 'a coach who liked passing',
      quote: 'The ball is faster than everybody. I figured that out early.', hint: 'Bodies like this often come together late.',
      share: 1.1, only: 'tall', likes: { iq: 1.1, technical: 0.7, physical: -1.2, sleeper: 1, late: 0.5 }, needs: { minutes: -0.5, winning: 0.2, treatment: 0.2 }, voice: { evasive: 0.4, calm: 0.3 }, moves: { 'pass.nolook': 1.8, 'pass.over': 1.6, 'pass.behind': 1.6, 'finish.floater': 1.6, 'shot.hook': 1.4, 'form.push': 1.5 }
    },
    dawn: {
      label: 'Five in the morning', is: 'was on the court at five every morning before school', then: 'Somebody was always there to rebound.', who: 'a stepfather with a thermos',
      quote: 'Five in the morning, every day. Now practice starts at eleven. That is a holiday.',
      share: 1, likes: { professionalism: 1, physical: 0.4 }, needs: { training: 0.7 }, voice: { accountable: 0.3 }, moves: { 'finish.windmill': 1.3, 'finish.power': 1.3, 'dribble.spin': 1.3 }
    },
    teen_pro: {
      label: 'Pro at 16', is: 'left school at 16 to turn pro overseas', then: 'Did homework on the team bus.', who: 'an uncle who drove the bus',
      quote: 'My first boss was a small forward with a mortgage.',
      share: 1, only: 'abroad', likes: { ambition: 0.8, technical: 0.7, star: 0.8 }, needs: { minutes: 0.6, contract: 0.4 }, voice: { confident: 0.5 }, moves: { 'pass.behind': 1.7, 'pass.whip': 1.6, 'finish.floater': 1.4, 'shot.pullup': 1.4 }
    },
    other_calling: {
      label: 'Another calling', is: 'was studying to become {calling} until one summer camp', then: 'Went for the free shirt. Stayed for the game.', who: 'a camp coach who paid the bus fare',
      quote: 'I was going to be {calling}. I tell my mother there is still time.', hint: 'Players who came to it late often peak late.',
      share: 0.9, likes: { late: 1.4, professionalism: 0.7, physical: 0.4, sleeper: 1, star: -0.4 }, needs: { training: 0.7, treatment: 0.2, contract: -0.2 }, voice: { calm: 0.4 }, moves: { 'dribble.spin': 1.8, 'finish.euro': 1.3, 'finish.layup': 1.2 }
    },
    long_road: {
      label: 'The long road', is: 'played in four countries before an NBA club called', then: 'Never unpacks the last bag.',
      quote: 'Four countries, eleven roommates, one goal.',
      share: 5, only: 'undrafted', likes: { determination: 0.6 }, needs: { contract: 0.6, minutes: -0.4, treatment: 0.2 }, years: 1, voice: { accountable: 0.3, calm: 0.2 }, moves: { 'dribble.hesi': 1.3, 'finish.scoop': 1.4 }
    }
  };

  // Who saw it first. Everybody has somebody.
  const BELIEVERS = list(`a grandmother, an older sister, a gym teacher, the school janitor, an uncle, a neighbour with a hoop, a librarian who opened the gym, the coach of a rival school, a bus driver, a cousin, a mother with two jobs, a father who kept the score`);

  /**
   * What a past leaves on the clothes: how much likelier each piece of gear is (src/core/appearance.js decides), and how the
   * player thinks about shoes. brands: early (signed young), late (paid for every pair for years). cut: low, mid, high.
   * taste: plain, loud, old (retro models), worn (the same model for ever).
   */
  const GEAR = {
    cut: { leg: { kneepad: 2.5 }, tint: { black: 2 }, shoe: { brands: 'late', taste: 'worn' } },
    walk_on: { leg: { kneepad: 2.5 }, arm: { none: 1.5 }, tint: { white: 2 }, shoe: { brands: 'late', taste: 'plain' } },
    overlooked: { band: { tied: 1.8 }, tint: { black: 1.6 }, shoe: { brands: 'late', taste: 'loud' } },
    prodigy: { arm: { full: 2.2 }, leg: { tights: 1.8 }, band: { slim: 1.6 }, shoe: { brands: 'early', taste: 'loud' } },
    late_start: { arm: { none: 1.6 }, leg: { none: 1.5 }, shoe: { brands: 'late', cut: 'high', taste: 'plain' } },
    growth_spurt: { leg: { knee: 2.6, tights: 1.4 }, shoe: { cut: 'low', taste: 'plain' } },
    coach_home: { arm: { none: 1.8 }, leg: { none: 1.8 }, tint: { white: 1.8 }, shoe: { taste: 'plain' } },
    family_game: { wrist: { both: 1.8 }, band: { terry: 1.5 }, shoe: { brands: 'early', taste: 'old' } },
    big_siblings: { arm: { pad: 2.5 }, leg: { kneepad: 2 }, shoe: { cut: 'mid', taste: 'worn' } },
    other_sport: { arm: { forearm: 2.5, pad: 2 }, leg: { calf: 2 }, shoe: { cut: 'high' } },
    lost_year: { leg: { knee: 5, none: 0.3 }, shoe: { cut: 'high', taste: 'worn' } },
    playground: { band: { tied: 2.5 }, wrist: { both: 1.6 }, tint: { team: 1.5 }, shoe: { cut: 'low', taste: 'loud' } },
    small_town: { arm: { none: 1.5 }, tint: { white: 1.8 }, shoe: { brands: 'late', taste: 'plain' } },
    left_home: { leg: { tights: 1.5 }, shoe: { brands: 'late', taste: 'worn' } },
    grown_men: { arm: { pad: 2.2 }, leg: { capri: 1.6 }, shoe: { cut: 'mid', taste: 'plain' } },
    classroom: { arm: { none: 1.6 }, wrist: { shooting: 1.6 }, shoe: { taste: 'plain' } },
    one_shot: { arm: { full: 1.8 }, wrist: { shooting: 2 }, shoe: { taste: 'worn' } },
    night_shift: { tint: { black: 1.8 }, leg: { none: 1.4 }, shoe: { brands: 'late', taste: 'worn' } },
    old_tapes: { band: { terry: 2.2 }, wrist: { both: 2.2 }, arm: { none: 1.4 }, shoe: { cut: 'high', taste: 'old' } },
    walked_away: { arm: { half: 2 }, leg: { capri: 1.8 }, shoe: { taste: 'loud' } },
    rebuilt_shot: { arm: { half: 1.8 }, wrist: { shooting: 1.8 }, shoe: { cut: 'low' } },
    too_small: { leg: { tights: 1.6 }, wrist: { other: 1.5 }, shoe: { brands: 'late', cut: 'low', taste: 'loud' } },
    second_chance: { arm: { full: 1.5 }, leg: { capri: 1.6 }, shoe: { brands: 'late', taste: 'loud' } },
    generator: { leg: { calf: 1.6 }, tint: { white: 1.4 }, shoe: { brands: 'late', taste: 'plain' } },
    raised_by_siblings: { arm: { full: 1.8 }, leg: { tights: 1.7 }, shoe: { brands: 'early', taste: 'loud' } },
    many_schools: { band: { terry: 2.2 }, arm: { full: 1.7 }, shoe: { brands: 'early', cut: 'high' } },
    early_exam: { leg: { tights: 1.5 }, shoe: { brands: 'early', cut: 'low', taste: 'plain' } },
    slow_and_smart: { arm: { none: 1.4 }, leg: { knee: 1.8 }, wrist: { none: 1.5 }, shoe: { brands: 'late', cut: 'mid', taste: 'worn' } },
    dawn: { leg: { kneepad: 1.8, tights: 1.4 }, shoe: { cut: 'high', taste: 'worn' } },
    teen_pro: { arm: { half: 1.8 }, leg: { calf: 1.6 }, tint: { team: 2 }, shoe: { brands: 'early', cut: 'low', taste: 'loud' } },
    other_calling: { arm: { none: 1.5 }, tint: { white: 1.6 }, shoe: { brands: 'late', taste: 'plain' } },
    long_road: { leg: { knee: 1.8 }, wrist: { both: 1.4 }, shoe: { brands: 'late', taste: 'worn' } }
  };

  const CALLINGS = list('a priest, a doctor, a pilot, a carpenter, a teacher');
  const SPORTS = {
    USA: list('football, track, baseball, volleyball'),
    CAN: list('ice hockey, volleyball, track'),
    AUS: list('Australian football, swimming, rugby'),
    JPN: list('volleyball, baseball, judo'),
    SRB: list('water polo, soccer, handball'),
    other: list('soccer, handball, volleyball, track')
  };
  const SUBJECTS = list('engineering, mathematics, biology, economics, history, architecture');

  Object.assign(GM.data, { STORY: { TOWNS, COLLEGES, CLUBS, FOLLOWED, PASTS, GEAR, JUNIOR, BELIEVERS, CALLINGS, SPORTS, SUBJECTS } });
})(window.GM = window.GM || {});
