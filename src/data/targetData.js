(function (GM) {
  'use strict';

  GM.data = GM.data || {};

  /** Words and numbers for main targets (src/sim/targetSim.js). {t} is the target, {link} how the speaker knows them. */
  GM.data.MAIN_TARGETS = {
    MAX: 10,
    STAFF_AWAY: 2,
    // How much of a target has to be watched before you learn each thing.
    LEARN: { cares: 25, you: 40, ask: 60 },
    INTEREST: [[72, 'Keen', 'good'], [55, 'Interested', 'good'], [38, 'Open to it', 'slate'], [0, 'Not interested', 'warn']],
    // What you can say to the media. `lift` is what it does to the target's interest.
    MEDIA: {
      praise: { label: 'Praise', lift: 6, says: ['{t} is a joy to watch. Any coach would tell you that.', 'I have a lot of time for {t}. A real player.'], note: 'A small lift, no risk.' },
      place: { label: 'Say there is a place', lift: 10, says: ['The way we play would suit {t}. I can see the fit.', 'We have minutes for a player like {t}.'], note: 'Your own players in that position will not like it.' },
      want: { label: 'Say you want them', lift: 15, says: ['I will be honest, I want {t} here.', '{t} is at the top of my list.'], note: 'The league can fine you $0.5M if they are under contract.' }
    },
    // What an answer in the press room does, when a reporter brings up a target.
    PRESS: { confident: 8, accountable: 4, calm: 2, demanding: -2, evasive: 0 },
    OPINION: {
      close: ['{link}. Sign {t} tomorrow. Best at {best}, and a good person to have around.', '{link}. You would love {t}. Really good at {best}. Needs help with {worst}.'],
      fair: ['Tough to play against. {t} is best at {best}. Go after the {worst}.', 'Good player. I respect the {best}. The {worst} can be better.'],
      rival: ['{t}? That is my position, coach. Good at {best}, sure. Not at {worst}.', 'I do not see why we need {t}. But yes, the {best} is real.']
    },
    VOUCH: {
      close: ['{link}. I would love to play with {t} here.', '{link}. {t}, come join us. You know my number.'],
      fair: ['{t} would fit right in with us. I hope it happens.', 'I would share the floor with {t} any day.']
    },
    REFUSE: {
      rival: ['You want me to sell the player who takes my minutes? No.', 'That is my position. Ask someone else.'],
      trust: ['We are not there yet, you and me. Ask me another time.', 'I would rather stay out of it, coach.']
    },
    WISH: {
      close: ['{link}. Get {t} if you can.', '{t}. {link}, and I would vouch for it.'],
      need: ['We are thin at {pos}. I would look at {t}.', '{t}. We need another {pos}.']
    }
  };
})(window.GM = window.GM || {});
