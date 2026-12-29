'use strict';

/**
 * Writes every piece the announcers can say as JSON: { gus: [[words, loud], ...], nia: [...] }.
 *   node scripts/commentary/list-words.js > words.json
 */

const loadGame = require('../../tests/loadGame');

function wordsOf(GM) {
  const { COMMENTARY, COMMENTARY_LOUD, commentary: { piecesOf, scoreWords, clubWords } } = GM.data;
  const surnames = [...new Set(Object.values(GM.data.NAMES).flatMap(n => n.last))];
  const clubs = [...GM.data.TEAM_SEED, ...GM.data.EXPANSION_CITIES.map(c => ({ city: c.city, name: `${c.city} ${c.nickname}` }))].map(clubWords);
  // Nobody has scored more than these: a club in a game, a player in a game.
  const numbers = most => Array.from({ length: most + 1 }, (_, n) => scoreWords(n));
  const nicks = clubs.map(c => c.nick);
  const the = nicks.map(n => `the ${n}`);
  const slots = { p: surnames, q: surnames, k: numbers(169), t: nicks, o2: nicks, the, o: the, city: [...new Set(clubs.map(c => c.city))] };
  return Object.fromEntries(Object.entries(COMMENTARY).map(([who, kinds]) => {
    const words = new Map();
    const add = (text, loud) => words.set(text, words.get(text) || loud);
    Object.entries(kinds).forEach(([kind, lines]) => lines.forEach(line => piecesOf(line).forEach(piece => {
      if (typeof piece === 'string') return add(piece, COMMENTARY_LOUD.includes(kind));
      const values = piece.slot === 'n' ? numbers(kind === 'score' ? 169 : 70) : slots[piece.slot];
      values.forEach(value => add(value + piece.mark, piece.mark === '!'));
    })));
    return [who, [...words]];
  }));
}

module.exports = wordsOf;

if (require.main === module) process.stdout.write(JSON.stringify(wordsOf(loadGame())));
