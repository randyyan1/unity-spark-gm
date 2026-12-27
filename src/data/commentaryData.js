(function (GM) {
  'use strict';

  GM.data = GM.data || {};

  /**
   * What the two announcers say. Both are invented, and so are their voices (scripts/commentary/README.md).
   *
   * A line is spoken in pieces, so any player can be in it: `{p}` is the player, `{q}` a second one, `{t}` a club
   * ("Celtics"), `{the}` the same with its article, `{o}` the other club with its article, `{city}` where it is played,
   * `{n}` and `{k}` numbers. The mark after the name is how it is said: `{p,}` goes on, `{p.}` comes to rest, `{p!}` is
   * called out. Names sound best at the start or the end of a line.
   *
   * After changing a word here, make the voices again. A test fails until that is done.
   */

  // gus calls the play, nia played the game and explains it.
  const ANNOUNCERS = {
    gus: { name: 'Gus Halloran', job: 'Play-by-play' },
    nia: { name: 'Nia Calloway', job: 'Analyst' }
  };

  const COMMENTARY = {
    gus: {
      welcome: ['Good evening from {city.} Gus Halloran here, alongside Nia Calloway.', 'We are live in {city.} I am Gus Halloran, and Nia Calloway is right here with me.', 'Welcome to {city.} Gus Halloran and Nia Calloway, courtside for you tonight.'],
      meet: ['It is {the,} at home to {o.}', 'Tonight, {the,} against {o.}'],
      tip: ['And we are under way!', 'The ball is up, and here we go!', 'Here is the tip, and this one is on!'],
      again: ['We are back, and the ball is in.', 'Back to the action.', 'And we play on.'],
      brings: ['{p,} brings it up.', '{p,} over half court.', '{p,} looks it over.', 'Here comes {p.}', '{p,} sizing it up.', '{p,} with the ball.'],
      late: ['Shot clock running down.', 'They need a shot here.', 'Five to shoot.'],

      three: ['{p,} for three! Got it!', '{p!} From way downtown!', '{p,} lets it fly, and it is good!', '{p,} from deep! Yes!', 'The three is up, and it is in! {p!}', '{p,} knocks down the three.', '{p,} buries it from outside.'],
      bigThree: ['{p!} Oh, what a shot!', '{p!} Are you kidding me?', 'He pulls up, and he drills it! {p!}', '{p!} This place is going wild!'],
      dunk: ['{p!} Throws it down!', '{p,} takes flight, and slams it home!', 'Hammer time! {p!}', '{p,} with the big dunk!', 'Look out below! {p!}'],
      poster: ['Oh my! {p!} Right on top of {q!}', '{p!} He just dunked all over {q!}', 'Somebody call for help! {p!}'],
      layup: ['{p,} gets inside, and lays it in.', '{p,} all the way to the rim. Good!', '{p,} finishes at the basket.', '{p,} off the glass and in.', 'Too easy for {p.}'],
      jumper: ['{p,} pulls up. Good.', '{p,} hits the jumper.', '{p,} from mid range. It drops.', '{p,} rises, and knocks it down.', 'Nothing but net for {p.}'],
      floater: ['{p,} floats one up, and in.', '{p,} with the soft touch.', 'A little floater from {p.}'],
      hook: ['{p,} turns, and hooks it in.', '{p,} goes to the hook. Good.'],
      fadeaway: ['{p,} fading away. Got it!', '{p,} falls back, and still makes it.'],
      stepBack: ['{p,} steps back, and buries it!', '{p,} creates the space. Good!'],
      from: ['Nice feed from {q.}', 'Set up by {q.}', 'Great look from {q.}'],
      score: ['{t,} {n,} {o2,} {k.}'],
      ties: ['And we are all tied up!', 'That ties the game!', 'Level again!'],
      leads: ['And {the,} take the lead!', '{the,} go in front!', 'We have a new leader! It is {the!}'],
      run: ['That is a run of {n,} straight points for {the!}'],

      miss3: ['{p,} for three. No good.', 'The three from {p,} will not fall.', '{p,} off the rim.', '{p,} fires from deep. Too strong.'],
      miss: ['{p,} cannot get it to go.', '{p,} misses.', 'Off the mark from {p.}', '{p,} leaves it short.', 'In and out for {p.}'],
      block: ['Blocked! {q!}', 'Rejected by {q!}', 'Get that out of here! {q!}', '{q!} With the big block!'],
      oreb: ['{p,} keeps it alive!', 'Second chance, thanks to {p.}', 'Rebound, {p.} They get another look.'],
      steal: ['Stolen! {q!}', 'Picked off by {q!}', '{q,} comes away with it!', '{q,} jumps the pass!'],
      strip: ['{q!} Picks his pocket!', '{q!} Rips it away!', 'He got the ball! {q!}'],
      away: ['{p,} throws it away.', 'Bad pass by {p.} Turnover.', '{p,} gives it right back.'],
      handle: ['{p,} loses the handle.', '{p,} fumbles it away.'],
      charge: ['Charge! It is going the other way.', 'Offensive foul on {p.}'],
      clock24: ['Shot clock violation. Great defense.', 'They run out of time on the shot clock.'],
      ankles: ['Oh! He put him on the floor! {p!}', '{p!} Broke his ankles!'],
      foul: ['Foul on {p.}', 'Whistle. That one is on {p.}', '{p,} is called for the foul.'],
      foulCount: ['Foul on {p.} That is number {n.}'],
      foulOut: ['{p,} is out of the game. That is six fouls.', 'And that is the end of the night for {p.}'],
      free0: ['{p,} comes up empty at the line.', '{p,} cannot make one at the line.'],
      freeAll: ['{p,} is perfect at the line.', '{p,} makes his free throws.'],
      freeSome: ['{p,} splits the free throws.'],

      timeout: ['Time out, {t.}', '{the,} want to talk it over.', 'And {the,} call time.'],
      minute: ['One minute to go!', 'Inside the final minute!'],
      clutch: ['This is crunch time.', 'We are heading for a wild finish.'],
      quarter: ['That is the end of the quarter.', 'And there is the buzzer.'],
      half: ['And that will do it for the first half.', 'We have reached half time.'],
      overtime: ['We need more basketball! Overtime!', 'It is not over yet! We are going to overtime!'],
      win: ['It is over! {the!} win it!', 'And that is the ball game! {the,} are your winners.', 'The final buzzer goes, and {the,} win it.'],
      goodnight: ['For Nia Calloway, I am Gus Halloran. Good night from {city.}']
    },

    nia: {
      opener: ['Opening night, Gus. Everybody is undefeated.', 'It is opening night. Nothing beats this feeling.'],
      rivalry: ['These two do not like each other, Gus.', 'You can throw out the records for this one.'],
      playoffs: ['This is the playoffs, Gus. Every possession matters.', 'Playoff basketball. This is why you put in the work.'],
      playin: ['Win or go home tonight. It does not get simpler.'],
      finals: ['This is the Finals, Gus. This is what they dreamed about.'],
      regular: ['I want to see who sets the tone early.', 'Keep an eye on the battle inside tonight.', 'I love this matchup, Gus.', 'Watch who wins the rebounding battle tonight.'],
      star: ['The one to watch tonight is {p.}', 'If you are the defense tonight, you lose sleep over {p.}'],

      hot: ['He has got it going, Gus. That is {n,} points already.', '{p,} is seeing a big basket right now.', 'You have to get the ball out of his hands. That is {n,} for him tonight.', 'They have no answer for {p.}'],
      feels: ['Good shot. Good rhythm.', 'That is just great shot making.', 'You cannot leave him that open.', 'That is a shot he works on every day.'],
      attack: ['Nobody stepped up to stop the ball.', 'That is what happens when you attack the rim.', 'Great body control in the air.', 'You have to put a body on him early.'],
      slam: ['He wanted all of that one.', 'Do not jump with him, Gus. Just get out of the way.', 'That will wake up the bench.'],
      passed: ['What a pass. That is unselfish basketball.', 'The ball moves faster than any defender.', 'He saw that before it was open.'],
      blocked: ['Beautiful timing at the rim.', 'He never bit on the fake.', 'You have to respect him in the paint.'],
      stolen: ['He read that pass the whole way.', 'Active hands. I love it.', 'You cannot be that casual with the ball.'],
      sloppy: ['That is a careless one.', 'You have to value the basketball.'],
      boards: ['That is pure effort.', 'Nobody boxed him out.', 'Extra chances will kill you.'],
      cold: ['{p,} is having a rough night. He has to keep shooting.', 'It is just not falling for {p.}'],
      trouble: ['Foul trouble now for {p.} That changes things.', '{p,} has to be careful from here.'],
      runOn: ['Somebody has to stop the bleeding.', 'I would call a time out right here.', 'You can feel the momentum in this building.'],
      zone: ['Look at this. They have gone to a zone.', 'They are going zone. They want jump shots.'],
      press: ['Here comes the press. They want to speed this game up.'],
      switching: ['They are switching everything now, to take away the three.'],
      offPress: ['They have called off the press. Those legs get heavy.'],

      afterRun: ['Smart time out. They needed to slow this down.', 'He had to stop that run.'],
      talk: ['Let us see what the coach draws up.', 'A chance to catch their breath.', 'I would love to be in that huddle.'],
      threesHot: ['{the,} are red hot from three tonight.', 'You cannot keep giving {the,} open threes.'],
      threesCold: ['{the,} cannot buy a three right now.'],
      glass: ['{the,} are winning it on the glass.', 'The difference is rebounding. {the,} want it more.'],
      careless: ['Too many turnovers from {the.} You cannot win like that.'],
      close: ['There is nothing between these two teams.', 'This one is going down to the wire.'],
      blowout: ['{the,} are in complete control.', 'This one is getting away from them.'],
      nerve: ['Now we find out who wants the ball.', 'Take care of the ball, and get a good shot. That is all.', 'One stop can win you this game.'],
      replay: ['Take another look at this.', 'Watch this again, Gus.', 'Here it is one more time.'],
      best: ['The story tonight is {p.} He finished with {n.}', '{p,} was the difference, with {n,} points.'],
      thriller: ['What a game, Gus. Both teams left it all out there.'],
      easy: ['They were better from start to finish.']
    }
  };

  // Who sounds excited when. The rest is said in a normal voice.
  const LOUD = ['three', 'bigThree', 'dunk', 'poster', 'block', 'steal', 'strip', 'ties', 'leads', 'run', 'ankles', 'tip', 'overtime', 'win', 'minute', 'stepBack'];

  const TOKEN = /\{(\w+)([,.!]?)\}/g;

  /** A line cut into what is said as it stands and what is filled in: ['Foul on', { slot: 'p', mark: '.' }]. */
  function piecesOf(line) {
    const out = [];
    let at = 0;
    for (const m of line.matchAll(TOKEN)) {
      const before = line.slice(at, m.index).trim();
      if (before) out.push(before);
      out.push({ slot: m[1], mark: m[2] || ',' });
      at = m.index + m[0].length;
    }
    const rest = line.slice(at).trim();
    if (rest) out.push(rest);
    return out;
  }

  /** How a number up to 199 is read out as a score: 102 is "one oh two". */
  function scoreWords(n) {
    if (n < 100) return String(n);
    const rest = n - 100;
    return rest === 0 ? 'one hundred' : rest < 10 ? `one oh ${rest}` : `one ${rest}`;
  }

  /** A club's name without its city, and its city as people say it. */
  function clubWords(team) {
    const city = team.name.startsWith(team.city) ? team.city : '';
    return { city: team.city, nick: city ? team.name.slice(city.length).trim() : team.name.split(' ').pop() };
  }

  Object.assign(GM.data, { ANNOUNCERS, COMMENTARY, COMMENTARY_LOUD: LOUD, commentary: { piecesOf, scoreWords, clubWords } });
})(window.GM = window.GM || {});
