(function (GM) {
  'use strict';

  GM.data = GM.data || {};

  // Contract talks: who the agents are and what everybody in the office says. All of them are invented.
  // {first} is the player's first name, {cares} what matters to them, {money}, {years} and {role} the deal in question.

  /** name, [people, face seed, what changes on it], age, height, suit, tie. The suits come from the coach's wardrobe. */
  const AGENTS = [
    ['Dana Whitlock', ['european', 'e0', { hairstyle: 'slick', beard: 'none', grey: 0.2, hairline: 0.1 }], 47, 181, '#1c2540', '#8c1f27'],
    ['Marcus Bell', ['african', 'a3', { hairstyle: 'bald', beard: 'short', grey: 0.3 }], 52, 186, '#474a53', '#1b2747'],
    ['Teo Marin', ['european', 'e3', { hairstyle: 'swept', hair: '#2a1b12', beard: 'stubble', grey: 0.1, hairline: 0.15 }], 41, 178, '#1e1f24', 'none'],
    ['Ray Okafor', ['nilotic', 'n0', { hairstyle: 'buzz', beard: 'goatee', grey: 0.15, hairline: 0.1 }], 45, 189, '#1c2540', '#b08a35'],
    ['Kenji Moore', ['asian', 'a3', { hairstyle: 'crop', beard: 'none', grey: 0.12, hairline: 0 }], 39, 176, '#6f737d', '#101114'],
    ['Leo Fontaine', ['mixed', 'm1', { hairstyle: 'curls', beard: 'short', grey: 0.2, hairline: 0 }], 43, 183, '#544639', 'none'],
    ['Sam Petrakis', ['european', 'e1', { hairstyle: 'slick', beard: 'full', grey: 0.65, hairline: 0.25 }], 60, 177, '#474a53', '#9ba0aa'],
    ['Andre Lyle', ['african', 'a0', { hairstyle: 'fade', beard: 'full', grey: 0.05, hairline: 0.05 }], 36, 184, '#1e1f24', '#8c1f27']
  ];

  const LINES = {
    hello: ['Thanks for coming in, {first}.', 'Good to see you both. Sit down.', 'Let’s talk about your future, {first}.'],
    cares: ['For me it comes down to {cares}.', 'You know what I want. {Cares}.', 'Money matters. So does {cares}.'],
    ties: ['{first} {tie}. That helps your price.'],
    ask: ['{money} a year for {years}, as a {role}.', 'We want {money} a year. {Years}, as a {role}.'],
    cap: ['We have looked at your cap. You have about {room}.', 'Your room looks like {room} from where we sit.'],
    capwalk: ['That does not get to {money}. We are not wasting {first}\'s afternoon.', 'You cannot meet {money}. Call us when the cap is there.'],
    extras: { playerOption: 'And a player option.', noTrade: 'And a no-trade clause.' },
    again: ['You have our number. {money} for {years}.'],
    offer: ['{Years} at {money} a year.', '{money} a year for {years}. That is our offer.'],
    close: ['We are close. Give me a little more.', 'Almost. Find us a bit extra.'],
    low: ['That is well short. We said {money}.', 'Come on. {money} is the number.'],
    role: ['{first} is not coming here to sit. {Role}, or no deal.', 'It is about the minutes. We need {role}.'],
    walk: ['We are done here. Come on, {first}.', 'You are wasting our time.'],
    signed: ['Where do I sign?', 'Deal. Let’s get to work.', 'That works for me. Give me the pen.'],
    welcome: ['Glad to have you, {first}.', 'Good. Now let’s win some games.']
  };

  Object.assign(GM.data, { AGENTS, CONTRACT_LINES: LINES });
})(window.GM = window.GM || {});
